import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuthConfig } from './auth.config.js';
import { type Access, cleanAccess } from './sharing.js';

/**
 * Partage de pages des finances avec une autre personne (le conjoint) : elle se connecte avec
 * son compte Google et consulte, ou modifie, les données de celui qui partage.
 */
@Injectable()
export class SharesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AuthConfig,
  ) {}

  /** Partages reçus par une adresse, avec qui les a faits. */
  async received(email: string) {
    const shares = await this.prisma.share.findMany({
      where: { guestEmail: email.toLowerCase() },
      include: { owner: { select: { id: true, name: true, email: true } } },
      orderBy: { id: 'asc' },
    });
    return shares
      .map((s) => ({ ownerId: s.owner.id, ownerName: s.owner.name ?? s.owner.email, access: cleanAccess(s.access) }))
      .filter((s) => Object.keys(s.access).length > 0);
  }

  /** Accès d'une adresse aux données d'un utilisateur ; null : rien de partagé. */
  async accessOf(ownerId: number, email: string): Promise<Access | null> {
    const share = await this.prisma.share.findUnique({
      where: { ownerId_guestEmail: { ownerId, guestEmail: email.toLowerCase() } },
    });
    return share ? cleanAccess(share.access) : null;
  }

  /**
   * Personne invitée seulement : hors de la liste d'accès, elle ne voit que ce qu'on lui
   * partage, jamais un espace à elle.
   */
  async guestOnly(email: string) {
    if (this.config.isAllowed(email)) return false;
    return (await this.prisma.share.count({ where: { guestEmail: email.toLowerCase() } })) > 0;
  }

  /** Connexion permise : adresse de la liste d'accès, ou qui a reçu un partage. */
  async canSignIn(email: string) {
    return this.config.isAllowed(email) || (await this.received(email)).length > 0;
  }

  async list(ownerId: number) {
    const shares = await this.prisma.share.findMany({ where: { ownerId }, orderBy: { id: 'asc' } });
    return shares.map((s) => ({ id: s.id, guestEmail: s.guestEmail, access: cleanAccess(s.access), createdAt: s.createdAt }));
  }

  async create(owner: { id: number; email: string }, guestEmail: string, access: unknown) {
    const email = guestEmail.trim().toLowerCase();
    if (email === owner.email.toLowerCase()) throw new BadRequestException('Tu ne peux pas partager avec toi-même');
    const exists = await this.prisma.share.findUnique({
      where: { ownerId_guestEmail: { ownerId: owner.id, guestEmail: email } },
    });
    if (exists) throw new BadRequestException(`Déjà partagé avec ${email} : modifie ses accès`);
    await this.prisma.share.create({ data: { ownerId: owner.id, guestEmail: email, access: cleanAccess(access) } });
    return this.list(owner.id);
  }

  async update(ownerId: number, id: number, access: unknown) {
    const share = await this.prisma.share.findFirst({ where: { id, ownerId } });
    if (!share) throw new NotFoundException('Partage introuvable');
    await this.prisma.share.update({ where: { id }, data: { access: cleanAccess(access) } });
    return this.list(ownerId);
  }

  /** Retire un partage ; une personne qui n'a plus rien de partagé est déconnectée aussitôt. */
  async remove(ownerId: number, id: number) {
    const share = await this.prisma.share.findFirst({ where: { id, ownerId } });
    if (!share) throw new NotFoundException('Partage introuvable');
    await this.prisma.share.delete({ where: { id } });
    const left = await this.prisma.share.count({ where: { guestEmail: share.guestEmail } });
    if (left === 0 && !this.config.isAllowed(share.guestEmail))
      await this.prisma.session.deleteMany({ where: { user: { email: share.guestEmail } } });
    return this.list(ownerId);
  }
}
