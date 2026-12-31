import {
  BadGatewayException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthConfig } from '../../auth/auth.config.js';
import { BankService } from '../../finance/bank.service.js';
import { InvoicesService } from '../../finance/invoices.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { decrypt, encrypt, parseKey } from '../crypto.js';
import { HiwayClient, HiwayDenied, type Flow } from './hiway.client.js';
import { toInvoice, toOperation, type HiwayInvoice } from './hiway.js';

const PROVIDER = 'HIWAY';
const RECONNECT = 'Hiway demande de te reconnecter';

/**
 * Connecteur facultatif : relie le compte pro à Hiway. Sans CONNECTORS_KEY, ou tant que
 * l'utilisateur ne s'est pas connecté, l'appli fonctionne sans lui, avec l'import CSV.
 */
@Injectable()
export class HiwayService {
  private readonly logger = new Logger(HiwayService.name);
  private readonly key: Buffer | null;

  constructor(
    config: ConfigService,
    private readonly auth: AuthConfig,
    private readonly prisma: PrismaService,
    private readonly hiway: HiwayClient,
    private readonly bank: BankService,
    private readonly invoices: InvoicesService,
  ) {
    const raw = config.get<string>('CONNECTORS_KEY');
    this.key = parseKey(raw);
    if (raw && !this.key) this.logger.error('CONNECTORS_KEY invalide (32 octets en base64) : connecteurs désactivés');
  }

  get configured() {
    return this.key !== null;
  }

  private get redirectUri() {
    return new URL('/api/connectors/hiway/callback', this.auth.appUrl).toString();
  }

  private requireKey() {
    if (!this.key) throw new NotFoundException('Connecteur Hiway non configuré');
    return this.key;
  }

  private context = (userId: number) => `${PROVIDER}:${userId}`;
  private where = (userId: number) => ({ userId_provider: { userId, provider: PROVIDER } });

  async status(userId: number) {
    const c = this.configured ? await this.prisma.connection.findUnique({ where: this.where(userId) }) : null;
    return {
      configured: this.configured,
      connected: !!c,
      expired: c?.expired ?? false,
      lastSyncAt: c?.lastSyncAt ?? null,
    };
  }

  /** Adresse de connexion Hiway ; inscrit l'appli la première fois. */
  async start(): Promise<{ url: string; flow: Flow; clientId: string }> {
    this.requireKey();
    const where = { provider_redirectUri: { provider: PROVIDER, redirectUri: this.redirectUri } };
    const known = await this.prisma.connectorClient.findUnique({ where });
    const clientId = known?.clientId ?? (await this.hiway.register(this.redirectUri));
    if (!known)
      await this.prisma.connectorClient.upsert({
        where,
        create: { ...where.provider_redirectUri, clientId },
        update: { clientId },
      });
    const flow = this.hiway.newFlow();
    return { url: await this.hiway.authorizeUrl(clientId, this.redirectUri, flow), flow, clientId };
  }

  /** Termine la connexion ; query : paramètres renvoyés par Hiway. */
  async finish(userId: number, clientId: string, flow: Flow, query: string) {
    const key = this.requireKey();
    const url = new URL(this.redirectUri);
    url.search = query;
    const token = await this.hiway.exchange(clientId, url, flow);
    const data = { clientId, refreshToken: encrypt(key, token, this.context(userId)), expired: false };
    await this.prisma.connection.upsert({
      where: this.where(userId),
      create: { userId, provider: PROVIDER, ...data },
      update: data,
    });
  }

  /** Oublie la connexion ; les opérations déjà importées restent. */
  async disconnect(userId: number) {
    const c = await this.prisma.connection.findUnique({ where: this.where(userId) });
    if (!c) return;
    await this.prisma.connection.delete({ where: { id: c.id } });
    try {
      await this.hiway.revoke(c.clientId, decrypt(this.requireKey(), c.refreshToken, this.context(userId)));
    } catch (e) {
      this.logger.warn(`Accès Hiway oublié ici, mais pas retiré chez Hiway : ${(e as Error).message}`);
    }
  }

  /** Met à jour les factures ; null si Hiway ne les a pas données comme prévu. */
  private async syncInvoices(userId: number, read: HiwayInvoice[] | Error): Promise<number | null> {
    try {
      if (read instanceof Error) throw read;
      return await this.invoices.sync(userId, read.map(toInvoice).filter((i) => i !== null));
    } catch (e) {
      this.logger.error('Lecture des factures Hiway en échec', e as Error);
      return null;
    }
  }

  /** Lit les opérations et les factures chez Hiway, et met à jour le compte pro. */
  async sync(userId: number) {
    const key = this.requireKey();
    const c = await this.prisma.connection.findUnique({ where: this.where(userId) });
    if (!c) throw new NotFoundException('Hiway n’est pas connecté');
    if (c.expired) throw new ConflictException(RECONNECT);
    let token: string;
    try {
      token = decrypt(key, c.refreshToken, this.context(userId));
    } catch {
      // Autre clé (base copiée, API locale sur la base de production) : la connexion reste
      // valable là où elle a été faite, on ne la marque donc pas expirée.
      throw new ConflictException('Connexion Hiway faite avec une autre clé (CONNECTORS_KEY) : reconnecte-toi');
    }

    let operations;
    let invoices;
    try {
      const access = await this.hiway.refresh(c.clientId, token);
      if (access.refreshToken && access.refreshToken !== token)
        await this.prisma.connection.update({
          where: { id: c.id },
          data: { refreshToken: encrypt(key, access.refreshToken, this.context(userId)) },
        });
      const read = await this.hiway.read(access.accessToken);
      operations = read.transactions.map(toOperation).filter((o) => o !== null);
      invoices = read.invoices;
    } catch (e) {
      if (e instanceof HiwayDenied) {
        await this.prisma.connection.updateMany({ where: { id: c.id }, data: { expired: true } });
        if (e.unknownClient)
          await this.prisma.connectorClient.deleteMany({ where: { provider: PROVIDER, clientId: c.clientId } });
        // 409 et non 401 : un 401 déconnecterait de l'appli.
        throw new ConflictException(RECONNECT);
      }
      this.logger.error('Lecture des opérations Hiway en échec', e as Error);
      throw new BadGatewayException('Hiway ne répond pas comme prévu : réessaie, ou importe le CSV');
    }
    const result = { ...(await this.bank.syncExternal(userId, operations)), invoices: await this.syncInvoices(userId, invoices) };
    await this.prisma.connection.updateMany({ where: { id: c.id }, data: { lastSyncAt: new Date() } });
    return result;
  }
}
