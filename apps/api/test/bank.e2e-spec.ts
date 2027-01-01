import { INestApplication, ValidationPipe } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { PrismaExceptionFilter } from '../src/common/prisma-exception.filter.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { BankService } from '../src/finance/bank.service.js';
import { BudgetService } from '../src/finance/budget.service.js';
import { type Http, createUser, client, signIn } from './auth.js';
import { SAMPLE_OFX } from './bank-sample.js';

type Tx = {
  id: number;
  date: string;
  amount: number;
  label: string;
  memo: string;
  merchant: string;
  category: string | null;
  classifiedBy: 'RULE' | 'CONDITION' | 'DEFAULT' | 'MANUAL' | null;
  cash: boolean;
};
type Month = { transactions: Tx[]; toClassify: number; firstDay: string | null; lastDay: string | null };
type Group = { merchant: string; count: number; total: number; transactions: Tx[] };
type ToClassify = { groups: Group[]; otherYears: { year: number; count: number }[] };
type Rule = { id: number; merchant: string; category: string; count: number };
type Categories = {
  categories: {
    name: string;
    transactions: number;
    lines: number;
    lineYears: number[];
    fixed: boolean;
    exceptional: boolean;
    parent: string | null;
  }[];
  renames: Record<string, string>;
};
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

  it('renomme une catégorie partout, et les prochains relevés suivent', async () => {
    const list = async () => (await http().get('/finance/bank/categories').expect(200)).body as Categories;
    const rename = (from: string, to: string) => http().post('/finance/bank/categories/rename').send({ from, to });
    expect((await list()).categories.find((c) => c.name === 'Courses')).toMatchObject({
      transactions: 1,
      lines: 1,
      lineYears: [2026],
      fixed: false,
    });
    // Ses opérations, toutes années : celles que le compteur annonce.
    const ops = async (name: string) =>
      (await http().get(`/finance/bank/categories/transactions?name=${encodeURIComponent(name)}`).expect(200)).body as {
        category: string;
        transactions: { category: string; date: string }[];
      };
    const courses = await ops('Courses');
    expect(courses.transactions).toHaveLength(1);
    expect(courses.transactions.every((t) => t.category === 'Courses')).toBe(true);
    expect((await ops('Absente')).transactions).toEqual([]);
    await http().get('/finance/bank/categories/transactions?name=%20').expect(400);
    expect(((await other().get('/finance/bank/categories/transactions?name=Courses').expect(200)).body as { transactions: unknown[] }).transactions).toEqual([]);
    await rename('Hors budget', 'Revenus').expect(400);
    await rename('Absente', 'Autre').expect(404);
    expect((await rename('Courses', 'Alimentation').expect(200)).body).toEqual({ transactions: 1, rules: 0, lines: 1 });
    const after = await list();
    expect(after.renames).toEqual({ Courses: 'Alimentation' });
    expect(after.categories.map((c) => c.name)).not.toContain('Courses');
    const b = (await http().get('/finance/budget?year=2026').expect(200)).body as { byCategory: CategoryYear[] };
    expect(b.byCategory.find((c) => c.category === 'Alimentation')!.months[10]).toMatchObject({ planned: 600, actual: 52.3 });
    // Un supermarché du relevé suivant est classé d'office sous le nouveau nom.
    const shop = NEXT_OFX.replace('LIBRAIRIE DU COIN', 'MONOPRIX PARIS')
      .replace('CARTE_1', 'CARTE_2')
      .replace('<TRNAMT>-8.00', '<TRNAMT>-9.00');
    await http().post('/finance/bank/import').send({ content: shop }).expect(200);
    expect((await december()).find((t) => t.memo.includes('MONOPRIX'))).toMatchObject({
      category: 'Alimentation',
      classifiedBy: 'DEFAULT',
    });
    // Revenir à l'ancien nom efface le renommage.
    await rename('Alimentation', 'Courses').expect(200);
    expect((await list()).renames).toEqual({});
  });

  it('marque une catégorie exceptionnelle, qui suit les renommages', async () => {
    const list = async () => (await http().get('/finance/bank/categories').expect(200)).body as Categories;
    const mark = (category: string, exceptional: boolean) =>
      http().post('/finance/bank/categories/exceptional').send({ category, exceptional });
    type Budget = { exceptional: string[]; exceptionalTotals: { planned: number; actual: number }[] };
    const budget = async () => (await http().get('/finance/budget?year=2026').expect(200)).body as Budget;
    await mark('Hors budget', true).expect(400);
    await mark('Courses', true).expect(200);
    expect((await list()).categories.find((c) => c.name === 'Courses')).toMatchObject({ exceptional: true });
    const b = await budget();
    expect(b.exceptional).toEqual(['Courses']);
    expect(b.exceptionalTotals[10]).toMatchObject({ planned: 600, actual: 52.3 });
    // Renommée, elle reste exceptionnelle sous son nouveau nom.
    await http().post('/finance/bank/categories/rename').send({ from: 'Courses', to: 'Vacances' }).expect(200);
    expect((await budget()).exceptional).toEqual(['Vacances']);
    await http().post('/finance/bank/categories/rename').send({ from: 'Vacances', to: 'Courses' }).expect(200);
    expect((await budget()).exceptional).toEqual(['Courses']);
    await mark('Courses', false).expect(200);
    const after = await budget();
    expect(after.exceptional).toEqual([]);
    expect(after.exceptionalTotals[10]).toMatchObject({ planned: 0, actual: 0 });
    // Chez un autre utilisateur, rien n'est marqué.
    await mark('Courses', true).expect(200);
    expect(((await other().get('/finance/budget?year=2026').expect(200)).body as Budget).exceptional).toEqual([]);
    await mark('Courses', false).expect(200);
  });

  it('crée une catégorie sans usage, la renomme et la supprime', async () => {
    const list = async () => (await http().get('/finance/bank/categories').expect(200)).body as Categories;
    const create = (name: string, exceptional?: boolean) =>
      http().post('/finance/bank/categories').send({ name, exceptional });
    const remove = (name: string) => http().delete(`/finance/bank/categories?name=${encodeURIComponent(name)}`);
    await create('Hors budget').expect(400);
    await create('Épargne').expect(400);
    await http().post('/finance/bank/categories/rename').send({ from: 'Courses', to: 'Épargne' }).expect(400);
    await create('Courses').expect(409);
    await create('  Voyages   lointains ', true).expect(201);
    expect((await list()).categories.find((c) => c.name === 'Voyages lointains')).toMatchObject({
      transactions: 0,
      lines: 0,
      exceptional: true,
    });
    await create('Voyages lointains').expect(409);
    // Sans usage, elle se renomme (et garde sa marque), puis se supprime.
    await http().post('/finance/bank/categories/rename').send({ from: 'Voyages lointains', to: 'Vacances' }).expect(200);
    const b = (await http().get('/finance/budget?year=2026').expect(200)).body as { exceptional: string[] };
    expect(b.exceptional).toEqual(['Vacances']);
    await remove('Courses').expect(409);
    await remove('Vacances').expect(204);
    await remove('Vacances').expect(404);
    expect((await list()).categories.map((c) => c.name)).not.toContain('Vacances');
    expect((await other().get('/finance/bank/categories').expect(200)).body.categories).toEqual([]);
  });

  it('rattache une sous-catégorie, sur un seul niveau, qui suit les renommages', async () => {
    const list = async () => (await http().get('/finance/bank/categories').expect(200)).body as Categories;
    const parentOf = async (name: string) => (await list()).categories.find((c) => c.name === name)?.parent;
    const attach = (category: string, parent: string | null) =>
      http().post('/finance/bank/categories/parent').send({ category, parent });
    type Budget = { parents: Record<string, string>; byGroup: CategoryYear[]; byCategory: CategoryYear[] };
    const budget = async () => (await http().get('/finance/budget?year=2026').expect(200)).body as Budget;
    await http().post('/finance/bank/categories').send({ name: 'Épicerie fine' }).expect(201);
    await http().post('/finance/bank/categories').send({ name: 'Bio' }).expect(201);
    await attach('Épicerie fine', 'Courses').expect(200);
    expect(await parentOf('Épicerie fine')).toBe('Courses');
    const b = await budget();
    expect(b.parents).toEqual({ 'Épicerie fine': 'Courses' });
    expect(b.byGroup.find((c) => c.category === 'Courses')!.months[10]).toEqual(
      b.byCategory.find((c) => c.category === 'Courses')!.months[10],
    );
    // Un seul niveau, pas de catégorie traitée à part, un parent connu.
    await attach('Bio', 'Épicerie fine').expect(400);
    await attach('Courses', 'Bio').expect(400);
    await attach('Hors budget', 'Courses').expect(400);
    await attach('Bio', 'Bio').expect(400);
    await attach('Bio', 'Absente').expect(404);
    // Le parent renommé : ses sous-catégories le suivent.
    await http().post('/finance/bank/categories/rename').send({ from: 'Courses', to: 'Alimentation' }).expect(200);
    expect(await parentOf('Épicerie fine')).toBe('Alimentation');
    await http().post('/finance/bank/categories/rename').send({ from: 'Alimentation', to: 'Courses' }).expect(200);
    expect(await parentOf('Épicerie fine')).toBe('Courses');
    // Détachée, elle redevient de premier niveau ; un autre utilisateur ne voit rien.
    await attach('Épicerie fine', null).expect(200);
    expect(await parentOf('Épicerie fine')).toBeNull();
    expect(((await other().get('/finance/budget?year=2026').expect(200)).body as Budget).parents).toEqual({});
    // Créée directement sous un parent ; pas sous une sous-catégorie ni un parent inconnu.
    await http().post('/finance/bank/categories').send({ name: 'Primeur', parent: 'Courses' }).expect(201);
    expect(await parentOf('Primeur')).toBe('Courses');
    await http().post('/finance/bank/categories').send({ name: 'Marché', parent: 'Primeur' }).expect(400);
    await http().post('/finance/bank/categories').send({ name: 'Marché', parent: 'Absente' }).expect(404);
    expect((await list()).categories.map((c) => c.name)).not.toContain('Marché');
    await http().delete('/finance/bank/categories?name=Primeur').expect(204);
    // Un parent sans usage propre reste listé tant qu'il a des sous-catégories ; on peut encore
    // y rattacher, et le supprimer détache ses sous-catégories.
    await http().post('/finance/bank/categories').send({ name: 'Abonnements' }).expect(201);
    await http().post('/finance/bank/categories').send({ name: 'Musique', parent: 'Abonnements' }).expect(201);
    // Comme en prod : le parent n'a plus de ligne à lui (ni usage), seulement des sous-catégories.
    await app.get(PrismaService).householdCategory.deleteMany({ where: { category: 'Abonnements' } });
    expect((await list()).categories.find((c) => c.name === 'Abonnements')).toMatchObject({ transactions: 0, parent: null });
    await attach('Bio', 'Abonnements').expect(200);
    await http().delete('/finance/bank/categories?name=Abonnements').expect(204);
    expect(await parentOf('Musique')).toBeNull();
    expect((await list()).categories.map((c) => c.name)).not.toContain('Abonnements');
    await http().delete('/finance/bank/categories?name=Musique').expect(204);
    await http().delete('/finance/bank/categories?name=Bio').expect(204);
    await http().delete(`/finance/bank/categories?name=${encodeURIComponent('Épicerie fine')}`).expect(204);
  });

  it('classe selon le montant et le jour, devant la règle du commerce', async () => {
    const user = await signIn(app, 'bank-conditions');
    // 4 décembre 2026 : vendredi ; 5 : samedi.
    const line = (id: number, day: string, amount: string) =>
      `<STMTTRN><DTPOSTED>202612${day}\n<TRNAMT>${amount}\n<FITID>c${id}\n<NAME>CARTE X1234 ${day}/12\n<MEMO>CARTE X1234 ${day}/12 BOULANGERIE DU PONT\n</STMTTRN>`;
    const load = (...lines: string[]) =>
      user().post('/finance/bank/import').send({ content: `<OFX>${lines.join('')}</OFX>` }).expect(200);
    const state = async () =>
      Object.fromEntries((await month(2026, 12, user)).transactions.map((t) => [t.amount, [t.category, t.classifiedBy]]));
    const post = (body: object) => user().post('/finance/bank/conditions').send(body);
    type Cond = { id: number; category: string; count: number };
    const list = async () => (await user().get('/finance/bank/conditions').expect(200)).body as Cond[];

    await load(line(1, '04', '-1.20'), line(2, '04', '-8.50'), line(3, '05', '-9.50'));
    await post({ text: 'boulangerie', category: 'Courses' }).expect(400);
    await post({ text: 'boulangerie', minAmount: 5, maxAmount: 3, category: 'Courses' }).expect(400);

    expect((await post({ text: 'boulangerie', days: 'WEEKDAY', category: 'Repas au travail' }).expect(201)).body).toEqual({ updated: 2 });
    // Ajoutée après : la première remplie garde l'opération, jusqu'à ce que celle-ci passe devant.
    expect((await post({ text: 'boulangerie', maxAmount: 3, category: 'Pain' }).expect(201)).body).toEqual({ updated: 0 });
    const pain = (await list())[1];
    expect((await user().post(`/finance/bank/conditions/${pain.id}/raise`).expect(200)).body).toEqual({ updated: 1 });
    expect((await list()).map((c) => [c.category, c.count])).toEqual([
      ['Pain', 1],
      ['Repas au travail', 1],
    ]);
    expect(await state()).toEqual({
      '-1.2': ['Pain', 'CONDITION'],
      '-8.5': ['Repas au travail', 'CONDITION'],
      '-9.5': ['Courses', 'DEFAULT'],
    });

    // La règle du commerce ne prend que le reste ; un nouveau relevé suit les conditions.
    const saturday = (await month(2026, 12, user)).transactions.find((t) => t.amount === -9.5)!;
    await user().patch(`/finance/bank/transactions/${saturday.id}`).send({ category: 'Loisirs', remember: true }).expect(200);
    await load(line(4, '07', '-7.00'), line(5, '06', '-6.00'));
    expect(await state()).toEqual({
      '-1.2': ['Pain', 'CONDITION'],
      '-8.5': ['Repas au travail', 'CONDITION'],
      '-9.5': ['Loisirs', 'RULE'],
      '-7': ['Repas au travail', 'CONDITION'],
      '-6': ['Loisirs', 'RULE'],
    });
    // Le compteur de chaque règle ouvre exactement ses opérations.
    const opsOf = async (path: string) =>
      ((await user().get(path).expect(200)).body as { amount: number }[]).map((t) => t.amount);
    const work = (await list()).find((c) => c.category === 'Repas au travail')!;
    expect(await opsOf(`/finance/bank/conditions/${work.id}/transactions`)).toEqual([-7, -8.5]);
    const [shopRule] = (await user().get('/finance/bank/rules').expect(200)).body as Rule[];
    expect(await opsOf(`/finance/bank/rules/${shopRule.id}/transactions`)).toEqual([-6, -9.5]);
    await other().get(`/finance/bank/conditions/${work.id}/transactions`).expect(404);
    await other().get(`/finance/bank/rules/${shopRule.id}/transactions`).expect(404);

    // Les conditions suivent un renommage, et une catégorie utilisée ne se supprime pas.
    const renamed = await user().post('/finance/bank/categories/rename').send({ from: 'Pain', to: 'Petits achats' }).expect(200);
    expect(renamed.body).toMatchObject({ transactions: 1, rules: 1 });
    // Un autre utilisateur ne les voit ni ne les change.
    expect((await other().get('/finance/bank/conditions').expect(200)).body).toEqual([]);
    await other().delete(`/finance/bank/conditions/${pain.id}`).expect(404);

    // Modifiée puis supprimée : les opérations reprennent la règle suivante, sinon celle du commerce.
    await user().put(`/finance/bank/conditions/${pain.id}`).send({ text: 'boulangerie', maxAmount: 1, category: 'Petits achats' }).expect(200);
    expect((await state())['-1.2']).toEqual(['Repas au travail', 'CONDITION']);
    for (const c of await list()) await user().delete(`/finance/bank/conditions/${c.id}`).expect(200);
    expect(Object.values(await state())).toEqual(Array(5).fill(['Loisirs', 'RULE']));
  });

  it('alerte sur un budget dépassé et un relevé à importer', async () => {
    const { user, cookie } = await createUser(app, 'bank-alerts');
    const as = client(app, cookie);
    const [bank, budget] = [app.get(BankService), app.get(BudgetService)];
    expect(await bank.alerts(user.id)).toEqual([]);
    expect(await budget.alerts(user.id)).toEqual([]);

    await as.post('/finance/bank/import').send({ content: SAMPLE_OFX }).expect(200);
    await as.put('/finance/budget/2026').send({
      lines: [{ label: 'Courses', category: 'Courses', rhythm: 'MONTH', recurring: true, amounts: Array(12).fill(40) }],
      removedIds: [],
    }).expect(200);
    // 52,30 € de courses en novembre : signalés en novembre et en décembre, plus en janvier.
    const at = async (day: string) => (await budget.alerts(user.id, new Date(`${day}T12:00:00`))).map((a) => a.message);
    const alert = 'Courses : 52,30 € dépensés en novembre pour 40 € prévus (+12,30 €)';
    expect(await at('2026-11-30')).toEqual([alert]);
    expect(await at('2026-12-31')).toEqual([alert]);
    expect(await at('2027-01-05')).toEqual([]);

    // Import du jour : rien avant plus de 30 jours, puis un rappel par mois.
    const later = (days: number) => bank.alerts(user.id, new Date(Date.now() + days * 86_400_000));
    expect(await later(29)).toEqual([]);
    const [first] = await later(35);
    expect(first).toMatchObject({ type: 'IMPORT_REMINDER', message: expect.stringMatching(/^Compte du foyer pas à jour depuis/) });
    expect((await later(70))[0].dedupeKey).not.toBe(first.dedupeKey);
    // La cloche les accepte (type connu de la base).
    await as.get('/notifications').expect(200);
  });

  it('reconnaît les paiements récurrents et signale une hausse', async () => {
    const { user, cookie } = await createUser(app, 'bank-recurring');
    const as = client(app, cookie);
    const empty = await as.get('/finance/bank/recurring').expect(200);
    expect(empty.body).toEqual({ lastDay: null, monthly: 0, items: [], overlaps: [] });
    const line = (month: string, amount: string) =>
      `<STMTTRN><DTPOSTED>2026${month}05\n<TRNAMT>-${amount}\n<FITID>r${month}\n<NAME>PRELEVEMENT\n<MEMO>PRELEVEMENT EUROPEEN DE: SALLE DE SPORT ID: X1\n</STMTTRN>`;
    const content = `<OFX>${line('09', '30.00')}${line('10', '30.00')}${line('11', '30.00')}${line('12', '35.00')}</OFX>`;
    await as.post('/finance/bank/import').send({ content }).expect(200);
    expect((await as.get('/finance/bank/recurring').expect(200)).body).toMatchObject({
      lastDay: '2026-12-05',
      monthly: 35,
      items: [{ supplier: 'SALLE DE SPORT', active: true, increase: { from: 30, to: 35, since: '2026-12-05' } }],
    });
    const alerts = async (day: string) => (await app.get(BankService).alerts(user.id, new Date(`${day}T12:00:00`))).filter((a) => a.type === 'RECURRING_INCREASE');
    expect((await alerts('2026-12-31')).map((a) => a.message)).toEqual(['SALLE DE SPORT : 35 € prélevés le 05/12/2026 au lieu de 30 €']);
    expect(await alerts('2027-03-01')).toEqual([]);
    await as.get('/notifications').expect(200);
  });

  it('suit l’épargne versée, sans la compter en dépense', async () => {
    const as = await signIn(app, 'bank-savings');
    const line = (id: number, day: string, who: string, amount: string) =>
      `<STMTTRN><DTPOSTED>2026${day}\n<TRNAMT>${amount}\n<FITID>s${id}\n<NAME>VIR PERM\n<MEMO>000001 VIR PERM POUR: ${who} REF: 1\n</STMTTRN>`;
    const content = `<OFX>${line(1, '0901', 'JEAN MARTIN', '-250.00')}${line(2, '1001', 'JEAN MARTIN', '-250.00')}${line(3, '1002', 'LOUIS', '-30.00')}${line(4, '1101', 'JEAN MARTIN', '-250.00')}</OFX>`;
    await as().post('/finance/bank/import').send({ content }).expect(200);
    type Saved = { saved: { savings: number[]; per: number[]; actual: string[] } };
    const saved = async () => ((await as().get('/finance/summary?year=2026').expect(200)).body as Saved).saved;
    const actual = async () =>
      ((await as().get('/finance/budget?year=2026').expect(200)).body as { totals: { actual: number }[] }).totals[9].actual;
    expect(await saved()).toMatchObject({ savings: Array(12).fill(0), actual: [] });
    expect(await actual()).toBe(280);

    await as()
      .post('/finance/bank/merchants/classify')
      .send({ merchant: 'VIR → JEAN MARTIN', category: 'Épargne (livrets)', remember: true })
      .expect(200);
    expect(await saved()).toMatchObject({
      savings: [0, 0, 0, 0, 0, 0, 0, 0, 250, 250, 250, 0],
      per: Array(12).fill(0),
      actual: ['savings'],
    });
    expect(await actual()).toBe(30);
    // Catégorie traitée à part : ni créée, ni renommée.
    await as().post('/finance/bank/categories').send({ name: 'Épargne (PER)' }).expect(400);
    await as().post('/finance/bank/categories/rename').send({ from: 'Épargne (livrets)', to: 'Livrets' }).expect(400);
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
