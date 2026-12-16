import { INestApplication, ValidationPipe } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { PrismaExceptionFilter } from '../src/common/prisma-exception.filter.js';
import { client, createUser, type Http } from './auth.js';
import { SAMPLE_OFX } from './bank-sample.js';

type Share = { id: number; guestEmail: string; access: Record<string, string> };

const GOALS = {
  per: true,
  caf: true,
  reserveMonths: 0,
  needOn: true,
  need: 6000,
  payoutRate: 0.11,
  retirementRate: 0.11,
  lockRate: 0.1,
  cafMargin: 1000,
};

describe('Partage des finances (e2e)', () => {
  let app: INestApplication<App>;
  let owner: Http;
  let ownerId: number;
  let guest: Http;
  let guestEmail: string;
  let shareId: number;

  /** Requêtes de la personne invitée sur les données du propriétaire. */
  const as = {
    get: (url: string, id = ownerId) => guest().get(url).set('x-act-as', String(id)),
    put: (url: string) => guest().put(url).set('x-act-as', String(ownerId)),
    post: (url: string) => guest().post(url).set('x-act-as', String(ownerId)),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalFilters(new PrismaExceptionFilter(app.get(HttpAdapterHost).httpAdapter));
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    const o = await createUser(app, 'share-owner');
    owner = () => client(app, o.cookie);
    ownerId = o.user.id;
    const g = await createUser(app, 'share-guest');
    guest = () => client(app, g.cookie);
    guestEmail = g.user.email;
    await owner()
      .put('/finance/budget/2026')
      .send({
        lines: [{ label: 'Loyer', category: 'Logement', rhythm: 'MONTH', recurring: true, amounts: Array(12).fill(1200) }],
        removedIds: [],
      })
      .expect(200);
    await owner().put('/finance/goals').send(GOALS).expect(200);
  });

  afterAll(async () => {
    await app.close();
  });

  it('partage des pages, en gardant seulement les accès connus', async () => {
    const res = await owner()
      .post('/shares')
      .send({
        guestEmail: guestEmail.toUpperCase(),
        access: { summary: 'WRITE', budget: 'READ', operations: 'WRITE', missions: 'WRITE', caf: 'X' },
      })
      .expect(201);
    const [share] = res.body as Share[];
    shareId = share.id;
    // Une synthèse ne se modifie pas : lecture.
    expect(share).toMatchObject({ guestEmail, access: { summary: 'READ', budget: 'READ', operations: 'WRITE' } });
    await owner().post('/shares').send({ guestEmail, access: {} }).expect(400);
    const me = (await owner().get('/auth/me').expect(200)).body as { email: string };
    await owner().post('/shares').send({ guestEmail: me.email, access: {} }).expect(400);
    await owner().post('/shares').send({ guestEmail: 'pas-une-adresse', access: {} }).expect(400);
  });

  it('montre à la personne invitée ce qui est partagé avec elle', async () => {
    const me = (await guest().get('/auth/me').expect(200)).body as {
      guestOnly: boolean;
      sharedWithMe: { ownerId: number; access: Record<string, string> }[];
    };
    expect(me.guestOnly).toBe(true);
    expect(me.sharedWithMe).toEqual([
      { ownerId, ownerName: expect.any(String), access: { summary: 'READ', budget: 'READ', operations: 'WRITE' } },
    ]);
  });

  it('limite la personne invitée aux pages partagées', async () => {
    // Sans en-tête : pas d'espace à elle.
    await guest().get('/finance/budget?year=2026').expect(403);
    await guest().get('/contacts').expect(403);
    await guest().post('/shares').send({ guestEmail: 'x@test.local', access: {} }).expect(403);
    // Pages non partagées, même avec l'en-tête.
    await as.get('/finance/missions').expect(403);
    await as.get('/finance/parameters').expect(403);
    await as.get('/shares').expect(403);
    await as.get('/contacts').expect(403);
    // Pas de partage de cet utilisateur-là.
    await as.get('/finance/budget?year=2026', ownerId + 100_000).expect(403);
  });

  it('lit les données partagées, et ne modifie qu’en modification', async () => {
    const budget = (await as.get('/finance/budget?year=2026').expect(200)).body as { lines: { label: string }[] };
    expect(budget.lines.map((l) => l.label)).toEqual(['Loyer']);
    expect((await as.get('/finance/goals').expect(200)).body).toEqual({ goals: GOALS });
    await as.get('/finance/summary?year=2026').expect(200);
    // Budget en lecture seule.
    const denied = await as.put('/finance/budget/2026').send({ lines: [], removedIds: [] }).expect(403);
    expect((denied.body as { message: string }).message).toMatch(/lecture seule/);
    await as.put('/finance/goals').send(GOALS).expect(403);
    // Opérations en modification : l'import va chez le propriétaire.
    await as.post('/finance/bank/import').send({ content: SAMPLE_OFX }).expect(200);
    const ops = (await owner().get('/finance/bank/transactions?year=2026&month=12').expect(200)).body as {
      transactions: unknown[];
    };
    expect(ops.transactions).toHaveLength(5);
    expect((await guest().get('/auth/me').expect(200)).body).toMatchObject({ email: guestEmail });
  });

  it('applique tout de suite un changement d’accès', async () => {
    await owner().put(`/shares/${shareId}`).send({ access: { budget: 'WRITE' } }).expect(200);
    await as.put('/finance/budget/2026').send({ lines: [], removedIds: [] }).expect(200);
    await as.get('/finance/bank/rules').expect(200);
    await as.post('/finance/bank/import').send({ content: SAMPLE_OFX }).expect(403);
    // Le budget lit les rentrées dans la synthèse : elle reste lisible.
    await as.get('/finance/summary?year=2026').expect(200);
    await as.get('/finance/goals').expect(200);
    // Un autre utilisateur ne touche pas à ce partage.
    const other = await createUser(app, 'share-other');
    await client(app, other.cookie).delete(`/shares/${shareId}`).expect(404);
  });

  it('déconnecte la personne invitée quand plus rien n’est partagé', async () => {
    await owner().delete(`/shares/${shareId}`).expect(200);
    await guest().get('/auth/me').expect(401);
    expect((await owner().get('/shares').expect(200)).body).toEqual([]);
  });
});
