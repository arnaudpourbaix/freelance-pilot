import { INestApplication, ValidationPipe } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { PrismaExceptionFilter } from '../src/common/prisma-exception.filter.js';
import { type Http, signIn } from './auth.js';
import { SAMPLE_OFX } from './bank-sample.js';

type Tx = {
  id: number;
  date: string;
  amount: number;
  label: string;
  memo: string;
  merchant: string;
  category: string | null;
  classifiedBy: 'RULE' | 'DEFAULT' | 'MANUAL' | null;
  cash: boolean;
};
type Month = { transactions: Tx[]; toClassify: number; firstDay: string | null; lastDay: string | null };
type Group = { merchant: string; count: number; total: number; transactions: Tx[] };
type ToClassify = { groups: Group[]; otherYears: { year: number; count: number }[] };
type Rule = { id: number; merchant: string; category: string; count: number };
type CategoryYear = { category: string; months: { month: number; planned: number; actual: number; estimated: number }[] };

/** Relevé suivant : une nouvelle opération chez un commerce déjà vu. */
const NEXT_OFX = `<OFX>
<STMTTRN>
<DTPOSTED>20261219
<TRNAMT>-8.00
<FITID>20261219_-8.00_CARTE_1
<NAME>CARTE X1234 18/12
<MEMO>CARTE X1234 18/12 LIBRAIRIE DU COIN 12345678901
</STMTTRN>
</OFX>`;

describe('Opérations du compte (e2e)', () => {
  let app: INestApplication<App>;
  let http: Http;
  let other: Http;

  const month = async (year: number, m: number, as = http) =>
    (await as().get(`/finance/bank/transactions?year=${year}&month=${m}`).expect(200)).body as Month;
  const december = async () => (await month(2026, 12)).transactions;
  const byMerchant = (txs: Tx[], merchant: string) => txs.filter((t) => t.merchant === merchant);

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalFilters(new PrismaExceptionFilter(app.get(HttpAdapterHost).httpAdapter));
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    http = await signIn(app, 'bank');
    other = await signIn(app, 'bank-other');
  });

  afterAll(async () => {
    await app.close();
  });

  it('importe un relevé, puis ignore les opérations déjà connues', async () => {
    const first = await http().post('/finance/bank/import').send({ content: SAMPLE_OFX }).expect(200);
    expect(first.body).toEqual({ added: 6, known: 0, toClassify: 2, from: '2026-12-02', to: '2026-12-15' });
    const again = await http().post('/finance/bank/import').send({ content: SAMPLE_OFX }).expect(200);
    expect(again.body).toMatchObject({ added: 0, known: 6, toClassify: 2 });
    await http().post('/finance/bank/import').send({ content: 'date;montant' }).expect(400);
    await http().post('/finance/bank/import').send({ content: '' }).expect(400);
  });

  it('range les achats par carte au jour de l’achat et masque les numéros', async () => {
    const nov = await month(2026, 11);
    expect(nov.transactions).toHaveLength(1);
    expect(nov.transactions[0]).toMatchObject({
      date: '2026-11-29',
      amount: -52.3,
      merchant: 'CARREFOUR VILLIERS',
      category: 'Courses',
      classifiedBy: 'DEFAULT',
      cash: false,
    });
    expect(nov).toMatchObject({ toClassify: 2, firstDay: '2026-11-29', lastDay: '2026-12-15' });
    const dec = await december();
    expect(dec.map((t) => t.date)).toEqual(['2026-12-15', '2026-12-12', '2026-12-10', '2026-12-05', '2026-12-02']);
    for (const t of dec) expect(t.memo).not.toMatch(/\d{8,}/);
  });

  it('regroupe les opérations à classer de l’année par commerce', async () => {
    const { groups, otherYears } = (await http().get('/finance/bank/to-classify?year=2026').expect(200)).body as ToClassify;
    expect(otherYears).toEqual([]);
    expect(groups.map((g) => [g.merchant, g.count, g.total])).toEqual(
      expect.arrayContaining([
        ['LIBRAIRIE DU COIN', 1, -19.99],
        ['VIR → MME JEANNE MARTIN', 1, -30],
      ]),
    );
    // Une autre année : rien à classer, mais le reste à classer en 2026 est signalé.
    const next = (await http().get('/finance/bank/to-classify?year=2027').expect(200)).body as ToClassify;
    expect(next).toEqual({ groups: [], otherYears: [{ year: 2026, count: 2 }] });
    await http().get('/finance/bank/to-classify').expect(400);
  });

  it('mémorise le classement pour les opérations suivantes du commerce', async () => {
    const [book] = byMerchant(await december(), 'LIBRAIRIE DU COIN');
    await http().patch(`/finance/bank/transactions/${book.id}`).send({ category: 'Loisirs', remember: true }).expect(200);
    const res = await http().post('/finance/bank/import').send({ content: NEXT_OFX }).expect(200);
    expect(res.body).toMatchObject({ added: 1, toClassify: 1 });
    const books = byMerchant(await december(), 'LIBRAIRIE DU COIN');
    expect(books.map((t) => [t.date, t.category, t.classifiedBy])).toEqual([
      ['2026-12-18', 'Loisirs', 'RULE'],
      ['2026-12-02', 'Loisirs', 'RULE'],
    ]);
    const rules = (await http().get('/finance/bank/rules').expect(200)).body as Rule[];
    expect(rules).toEqual([{ id: expect.any(Number), merchant: 'LIBRAIRIE DU COIN', category: 'Loisirs', count: 2 }]);
  });

  it('classe une opération seule, sans que la règle la change ensuite', async () => {
    const [latest] = byMerchant(await december(), 'LIBRAIRIE DU COIN');
    await http().patch(`/finance/bank/transactions/${latest.id}`).send({ category: 'Cadeaux', remember: false }).expect(200);
    const [rule] = (await http().get('/finance/bank/rules').expect(200)).body as Rule[];
    await http().put(`/finance/bank/rules/${rule.id}`).send({ category: 'Livres' }).expect(200);
    let books = byMerchant(await december(), 'LIBRAIRIE DU COIN');
    expect(books.map((t) => [t.category, t.classifiedBy])).toEqual([
      ['Cadeaux', 'MANUAL'],
      ['Livres', 'RULE'],
    ]);
    // Règle supprimée : ses opérations redeviennent à classer, pas celle classée à la main.
    await http().delete(`/finance/bank/rules/${rule.id}`).expect(204);
    books = byMerchant(await december(), 'LIBRAIRIE DU COIN');
    expect(books.map((t) => [t.category, t.classifiedBy])).toEqual([
      ['Cadeaux', 'MANUAL'],
      [null, null],
    ]);
    expect((await http().get('/finance/bank/rules').expect(200)).body).toEqual([]);
  });

  it('classe d’un coup les opérations à classer d’un commerce', async () => {
    // Limité à une autre année : rien ne change.
    const none = await http()
      .post('/finance/bank/merchants/classify')
      .send({ merchant: 'VIR → MME JEANNE MARTIN', category: 'Cadeaux', remember: false, year: 2027 })
      .expect(200);
    expect(none.body).toEqual({ updated: 0 });
    await http()
      .post('/finance/bank/merchants/classify')
      .send({ merchant: 'VIR → MME JEANNE MARTIN', category: 'Cadeaux', remember: false, year: 2026 })
      .expect(200);
    const [vir] = byMerchant(await december(), 'VIR → MME JEANNE MARTIN');
    expect(vir).toMatchObject({ category: 'Cadeaux', classifiedBy: 'MANUAL' });
    expect((await http().get('/finance/bank/rules').expect(200)).body).toEqual([]);
    // Remise à classer.
    await http().patch(`/finance/bank/transactions/${vir.id}`).send({ category: null, remember: false }).expect(200);
    expect(byMerchant(await december(), 'VIR → MME JEANNE MARTIN')[0].category).toBeNull();
  });

  it('saisit et supprime une dépense en espèces, pas une opération importée', async () => {
    const cash = (
      await http()
        .post('/finance/bank/cash')
        .send({ date: '2026-12-20', amount: 20, label: 'Marché', category: 'Courses' })
        .expect(201)
    ).body as Tx;
    expect(cash).toMatchObject({ amount: -20, merchant: 'ESPECES', classifiedBy: 'MANUAL', cash: true });
    await http()
      .post('/finance/bank/cash')
      .send({ date: '2026-02-30', amount: 20, label: 'X', category: 'Courses' })
      .expect(400);
    await http().post('/finance/bank/cash').send({ date: '2026-12-20', amount: -5, label: 'X', category: 'Courses' }).expect(400);
    // Les espèces ne déplacent pas la dernière opération importée.
    expect((await month(2026, 12)).lastDay).toBe('2026-12-18');
    const imported = (await december()).find((t) => !t.cash)!;
    await http().delete(`/finance/bank/transactions/${imported.id}`).expect(400);
    await http().delete(`/finance/bank/transactions/${cash.id}`).expect(204);
  });

  it('donne au budget le réel de chaque catégorie', async () => {
    await http()
      .put('/finance/budget/2026')
      .send({
        lines: [
          { label: 'Courses', category: 'Courses', rhythm: 'MONTH', recurring: true, amounts: Array(12).fill(600) },
          { label: 'Mutuelle', category: 'Santé', rhythm: 'MONTH', recurring: true, amounts: Array(12).fill(50) },
        ],
        removedIds: [],
      })
      .expect(200);
    const b = (await http().get('/finance/budget?year=2026').expect(200)).body as {
      byCategory: CategoryYear[];
      totals: CategoryYear['months'];
      lastDay: string;
      toClassify: number;
    };
    const of = (c: string) => b.byCategory.find((x) => x.category === c)!;
    expect(b).toMatchObject({ lastDay: '2026-12-18', toClassify: 2 });
    expect(of('Courses').months[10]).toEqual({ month: 11, planned: 600, actual: 52.3, estimated: 52.3 });
    expect(of('Courses').months[11]).toMatchObject({ actual: 0, estimated: 600 });
    // Un remboursement réduit la catégorie, sans la rendre négative.
    expect(of('Santé').months[11]).toMatchObject({ actual: 0, estimated: 50 });
    expect(of('À classer').months[11]).toMatchObject({ actual: 49.99, planned: 0 });
    expect(b.byCategory.some((c) => c.category === 'Hors budget')).toBe(false);
  });

  it('isole les opérations de chaque utilisateur', async () => {
    const [mine] = await december();
    expect((await month(2026, 12, other)).transactions).toEqual([]);
    expect((await other().get('/finance/bank/to-classify?year=2026').expect(200)).body).toEqual({
      groups: [],
      otherYears: [],
    });
    await other().patch(`/finance/bank/transactions/${mine.id}`).send({ category: 'X', remember: true }).expect(404);
    await other().delete(`/finance/bank/transactions/${mine.id}`).expect(404);
    // Même relevé chez un autre : ses propres opérations, sans les règles des autres.
    const res = await other().post('/finance/bank/import').send({ content: NEXT_OFX }).expect(200);
    expect(res.body).toMatchObject({ added: 1, toClassify: 1 });
    expect((await december()).find((t) => t.id === mine.id)).toMatchObject({ category: mine.category });
  });
});
