import { randomBytes } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { HiwayClient, HiwayDenied } from '../src/connectors/hiway/hiway.client.js';
import type { HiwayTransaction } from '../src/connectors/hiway/hiway.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { createUser, client, type Http } from './auth.js';

type Tx = { id: number; date: string; amount: number; memo: string; merchant: string; category: string | null; classifiedBy: string | null };

const CSV = `Date,Name,Type,Amount
02/12/2026,DUPONT-PROD 10,TRANSFER_IN,13200.00
08/12/2026,WWW.HOSTINGER.COM,CREDIT_CARD_PAYMENT,-22.46
09/12/2026,CHEZ PERSONNE,CREDIT_CARD_PAYMENT,-5.00
10/12/2026,Paul Martin,TRANSFER_OUT,-1974.00
10/12/2026,Paul Martin,TRANSFER_OUT,-1974.00
`;

let n = 0;
const tx = (day: string, label: string, amount: number, extra: Partial<HiwayTransaction> = {}): HiwayTransaction => ({
  id: `h${++n}`,
  date: `2026-12-${day}T08:00:00.000Z`,
  label,
  amount: String(Math.abs(amount)),
  currency: 'EUR',
  side: amount < 0 ? 'DEBIT' : 'CREDIT',
  status: 'BOOKED',
  category: 'OTHER',
  ...extra,
});

/** Hiway simulé : aucune requête ne sort des tests. */
const fake = {
  transactions: [] as HiwayTransaction[],
  denied: false,
  revoked: [] as string[],
};
const fakeClient = {
  register: () => Promise.resolve('client-1'),
  newFlow: () => ({ state: 'etat', verifier: 'verif' }),
  authorizeUrl: () => Promise.resolve('https://hiway.test/authorize'),
  exchange: (_: string, url: URL) =>
    url.searchParams.get('state') === 'etat' ? Promise.resolve('jeton-secret') : Promise.reject(new Error('state')),
  revoke: (_: string, token: string) => Promise.resolve(void fake.revoked.push(token)),
  refresh: () => (fake.denied ? Promise.reject(new HiwayDenied('expiré')) : Promise.resolve({ accessToken: 'acces' })),
  transactions: () => Promise.resolve(fake.transactions),
};

async function createApp(key: string) {
  const before = process.env.CONNECTORS_KEY;
  process.env.CONNECTORS_KEY = key;
  try {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(HiwayClient)
      .useValue(fakeClient)
      .compile();
    const app: INestApplication<App> = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    return app;
  } finally {
    if (before === undefined) delete process.env.CONNECTORS_KEY;
    else process.env.CONNECTORS_KEY = before;
  }
}

describe('Connecteur Hiway (e2e)', () => {
  let app: INestApplication<App>;
  let http: Http;
  let userId: number;
  let session: string;

  const year = async () =>
    ((await http().get('/finance/bank/year?year=2026&account=PRO').expect(200)).body as { transactions: Tx[] }).transactions;
  const importCsv = (content: string) => http().post('/finance/bank/import?account=PRO').send({ content }).expect(200);
  const sync = () => http().post('/connectors/hiway/sync').send({});

  const connect = async () => {
    const start = await http().get('/connectors/hiway/connect').expect(302);
    expect(start.headers.location).toBe('https://hiway.test/authorize');
    const flow = String(start.headers['set-cookie']).split(';')[0];
    return (state: string) =>
      request(app.getHttpServer())
        .get(`/connectors/hiway/callback?code=x&state=${state}`)
        .set('Cookie', `${session}; ${flow}`)
        .expect(302);
  };

  beforeAll(async () => {
    app = await createApp(randomBytes(32).toString('base64'));
    const { user, cookie } = await createUser(app, 'hiway');
    userId = user.id;
    session = cookie;
    await app.get(PrismaService).user.update({ where: { id: userId }, data: { name: 'Jean Dupont' } });
    http = () => client(app, cookie);
  });

  afterAll(async () => {
    await app.close();
  });

  it('se connecte, et garde le jeton chiffré', async () => {
    await sync().expect(404);
    const refused = await (await connect())('autre');
    expect(refused.headers.location).toMatch(/\/finances\/operations\?hiway=failed$/);
    expect((await http().get('/connectors/hiway').expect(200)).body).toMatchObject({ configured: true, connected: false });

    const done = await (await connect())('etat');
    expect(done.headers.location).toMatch(/\/finances\/operations\?hiway=connected$/);
    expect((await http().get('/connectors/hiway').expect(200)).body).toEqual({
      configured: true,
      connected: true,
      expired: false,
      lastSyncAt: null,
    });
    const row = await app.get(PrismaService).connection.findFirstOrThrow({ where: { userId } });
    expect(row.refreshToken).not.toContain('jeton-secret');
  });

  it('relie les opérations du CSV, ajoute les nouvelles et marque la refusée', async () => {
    await importCsv(CSV);
    await http()
      .post('/finance/bank/merchants/classify?account=PRO')
      .send({ merchant: 'HOSTINGER', category: 'Hébergement web', remember: true })
      .expect(200);
    fake.transactions = [
      tx('02', 'DUPONT-PROD 10', 13200, { category: 'INVOICE' }),
      tx('08', 'WWW.HOSTINGER.COM', -22.46),
      tx('10', 'Paul Martin', -1974, { status: 'REJECTED' }),
      tx('10', 'Paul Martin', -1974),
      tx('11', 'Jean Dupont', -3000, { category: 'MANAGERS_INCOME_N' }),
      tx('12', 'WWW.HOSTINGER.COM', -30),
      tx('13', 'Autre refusé', -50, { status: 'REJECTED' }),
      tx('14', 'En attente', -12, { status: 'PENDING' }),
    ];
    const res = await sync().expect(200);
    expect(res.body).toMatchObject({ added: 2, linked: 4, rejected: 1, unknown: [{ memo: 'CHEZ PERSONNE' }] });
    const txs = await year();
    expect(txs).toHaveLength(7);
    expect(txs.filter((t) => t.merchant === 'PAUL MARTIN').map((t) => t.category ?? '').sort((a, b) => a.localeCompare(b))).toEqual(['', 'Refusé']);
    expect(txs.find((t) => t.merchant === 'JEAN DUPONT')).toMatchObject({ category: 'Rémunération', amount: -3000, date: '2026-12-11' });
    expect(txs.filter((t) => t.merchant === 'HOSTINGER').map((t) => t.category)).toEqual(['Hébergement web', 'Hébergement web']);
  });

  it('ne change rien à la synchronisation suivante, ni au CSV réimporté', async () => {
    expect((await sync().expect(200)).body).toMatchObject({ added: 0, linked: 0, rejected: 0 });
    const csv = `${CSV}11/12/2026,Jean Dupont,TRANSFER_OUT,-3000.00\n12/12/2026,WWW.HOSTINGER.COM,CREDIT_CARD_PAYMENT,-30.00\n`;
    expect((await importCsv(csv)).body).toMatchObject({ added: 0, known: 7 });
    expect((await importCsv(csv)).body).toMatchObject({ added: 0, known: 7 });
    expect((await sync().expect(200)).body).toMatchObject({ added: 0, linked: 0 });
    expect(await year()).toHaveLength(7);
  });

  it('passe en Refusé une opération rejetée après coup, sauf classée à la main', async () => {
    const pay = fake.transactions.find((t) => t.label === 'Jean Dupont')!;
    pay.status = 'REJECTED';
    const paul = fake.transactions.find((t) => t.label === 'Paul Martin' && t.status === 'BOOKED')!;
    const row = (await year()).find((t) => t.merchant === 'PAUL MARTIN' && t.category === null)!;
    await http().patch(`/finance/bank/transactions/${row.id}`).send({ category: 'Formation', remember: false }).expect(200);
    paul.status = 'REJECTED';
    expect((await sync().expect(200)).body).toMatchObject({ rejected: 1 });
    const txs = await year();
    expect(txs.find((t) => t.merchant === 'JEAN DUPONT')).toMatchObject({ category: 'Refusé', classifiedBy: 'MANUAL' });
    expect(txs.find((t) => t.id === row.id)!.category).toBe('Formation');
  });

  it('reste privé : ni une autre personne, ni un partage n’y ont accès', async () => {
    const other = await createUser(app, 'hiway-autre');
    const c = client(app, other.cookie);
    expect((await c.get('/connectors/hiway').expect(200)).body).toMatchObject({ connected: false });
    await c.post('/connectors/hiway/sync').set('x-act-as', String(userId)).send({}).expect(403);
    await request(app.getHttpServer()).post('/connectors/hiway/sync').expect(401);
  });

  it('demande de se reconnecter quand Hiway refuse, puis oublie la connexion', async () => {
    fake.denied = true;
    // Jamais 401, qui déconnecterait de l'appli.
    await sync().expect(409);
    expect((await http().get('/connectors/hiway').expect(200)).body).toMatchObject({ connected: true, expired: true });
    fake.denied = false;
    await (await connect())('etat');
    await sync().expect(200);
    await http().delete('/connectors/hiway').expect(204);
    expect(fake.revoked).toEqual(['jeton-secret']);
    expect((await http().get('/connectors/hiway').expect(200)).body).toMatchObject({ connected: false });
    expect(await year()).toHaveLength(7);
  });
});

describe('Sans connecteur configuré (e2e)', () => {
  it('garde l’import CSV et n’annonce aucun connecteur', async () => {
    const app = await createApp('');
    try {
      const { cookie } = await createUser(app, 'sans-hiway');
      const http = client(app, cookie);
      expect((await http.get('/connectors/hiway').expect(200)).body).toMatchObject({ configured: false, connected: false });
      await http.post('/connectors/hiway/sync').send({}).expect(404);
      const res = await http.post('/finance/bank/import?account=PRO').send({ content: CSV }).expect(200);
      expect(res.body).toMatchObject({ added: 5, known: 0 });
    } finally {
      await app.close();
    }
  });
});
