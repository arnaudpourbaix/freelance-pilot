import { INestApplication, ValidationPipe } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { PrismaExceptionFilter } from '../src/common/prisma-exception.filter.js';
import { type Http, signIn } from './auth.js';

type Period = { date: string; planned: number; actual: number | null };
type LineMonth = { month: number; planned: number; actual: number | null; estimated: number; periods: Period[] };
type Line = {
  id: number;
  label: string;
  category: string;
  rhythm: 'MONTH' | 'WEEK';
  recurring: boolean;
  amounts: number[];
  hasActuals: boolean;
  months: LineMonth[];
};
type Budget = {
  year: number;
  lines: Line[];
  totals: { month: number; planned: number; actual: number; estimated: number }[];
  categories: string[];
  copyYears: number[];
};

const twelve = (x: number) => Array<number>(12).fill(x);
const line = (label: string, category: string, rhythm: 'MONTH' | 'WEEK', amount: number, recurring = true) => ({
  label,
  category,
  rhythm,
  recurring,
  amounts: twelve(amount),
});

describe('Budget (e2e)', () => {
  let app: INestApplication<App>;
  let http: Http;
  let other: Http;

  const budget = async (year: number, as = http) =>
    (await as().get(`/finance/budget?year=${year}`).expect(200)).body as Budget;
  const save = (year: number, lines: unknown[], removedIds: number[] = []) =>
    http().put(`/finance/budget/${year}`).send({ lines, removedIds });
  const byLabel = (b: Budget, label: string) => b.lines.find((l) => l.label === label)!;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalFilters(new PrismaExceptionFilter(app.get(HttpAdapterHost).httpAdapter));
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    http = await signIn(app, 'budget');
    other = await signIn(app, 'budget-other');
  });

  afterAll(async () => {
    await app.close();
  });

  it('crée la grille et calcule le prévu par mois', async () => {
    const b = (
      await save(2026, [line('Loyer', 'Logement', 'MONTH', 1200), line('Courses', 'Courses', 'WEEK', 150)]).expect(200)
    ).body as Budget;
    expect(b.lines.map((l) => l.label)).toEqual(['Loyer', 'Courses']);
    // Décembre 2026 : 4 lundis ; juin 2026 : 5.
    expect(byLabel(b, 'Courses').months[11].planned).toBe(600);
    expect(byLabel(b, 'Courses').months[5].planned).toBe(750);
    expect(b.totals[5]).toEqual({ month: 6, planned: 1950, actual: 0, estimated: 1950 });
    expect(b.categories).toEqual(['Courses', 'Logement']);
  });

  it('refuse une grille invalide', async () => {
    const res = await save(2026, [{ ...line('', 'Logement', 'MONTH', 10) }, { ...line('X', 'Y', 'DAY' as 'MONTH', 1) }]).expect(400);
    expect(JSON.stringify(res.body)).toMatch(/libellé/);
    await save(2026, [{ ...line('X', 'Y', 'MONTH', 1), amounts: [1, 2] }]).expect(400);
    await save(2026, [{ ...line('X', 'Y', 'MONTH', 1), amounts: twelve(-5) }]).expect(400);
  });

  it('saisit un réel puis l’efface', async () => {
    const loyer = byLabel(await budget(2026), 'Loyer');
    let b = (
      await http().put(`/finance/budget/lines/${loyer.id}/actuals/2026-03-01`).send({ amount: 1180.456 }).expect(200)
    ).body as Budget;
    expect(byLabel(b, 'Loyer').months[2]).toMatchObject({ planned: 1200, actual: 1180.46, estimated: 1180.46 });
    // 0 : rien dépensé, ce n'est pas « non saisi ».
    b = (await http().put(`/finance/budget/lines/${loyer.id}/actuals/2026-03-01`).send({ amount: 0 }).expect(200))
      .body as Budget;
    expect(byLabel(b, 'Loyer').months[2]).toMatchObject({ actual: 0, estimated: 0 });
    b = (await http().put(`/finance/budget/lines/${loyer.id}/actuals/2026-03-01`).send({ amount: null }).expect(200))
      .body as Budget;
    expect(byLabel(b, 'Loyer').months[2]).toMatchObject({ actual: null, estimated: 1200 });
    expect(byLabel(b, 'Loyer').hasActuals).toBe(false);
  });

  it('estime une ligne à la semaine semaine par semaine', async () => {
    const courses = byLabel(await budget(2026), 'Courses');
    await http().put(`/finance/budget/lines/${courses.id}/actuals/2026-12-07`).send({ amount: 180 }).expect(200);
    const b = (
      await http().put(`/finance/budget/lines/${courses.id}/actuals/2026-12-28`).send({ amount: 90 }).expect(200)
    ).body as Budget;
    expect(byLabel(b, 'Courses').months[11]).toMatchObject({ planned: 600, actual: 270, estimated: 180 + 150 + 150 + 90 });
    // Les totaux viennent des opérations du compte : aucune importée, l'estimé reste le prévu.
    expect(b.totals[11]).toMatchObject({ planned: 1800, actual: 0, estimated: 1800 });
  });

  it('refuse une date qui n’est pas celle d’une période de la ligne', async () => {
    const b = await budget(2026);
    const [loyer, courses] = [byLabel(b, 'Loyer'), byLabel(b, 'Courses')];
    const put = (id: number, date: string) => http().put(`/finance/budget/lines/${id}/actuals/${date}`).send({ amount: 1 });
    expect((await put(loyer.id, '2026-03-02').expect(400)).body.message).toMatch(/1er du mois/);
    expect((await put(courses.id, '2026-12-08').expect(400)).body.message).toMatch(/lundi/);
    expect((await put(courses.id, '2027-01-04').expect(400)).body.message).toMatch(/en 2026/);
    await put(loyer.id, 'demain').expect(400);
  });

  it('refuse de changer le rythme d’une ligne qui a des réels', async () => {
    const b = await budget(2026);
    const courses = byLabel(b, 'Courses');
    const loyer = byLabel(b, 'Loyer');
    const res = await save(2026, [
      { ...line('Loyer', 'Logement', 'WEEK', 300), id: loyer.id },
      { ...line('Courses', 'Courses', 'MONTH', 600), id: courses.id },
    ]).expect(400);
    expect(res.body.message).toMatch(/Courses : Le rythme/);
    // Rien n'a changé : la transaction est annulée.
    expect(byLabel(await budget(2026), 'Loyer').rhythm).toBe('MONTH');
  });

  it('ne supprime que les lignes de removedIds', async () => {
    const b = await budget(2026);
    // Dépense ajoutée « sur le téléphone », absente de la grille enregistrée ensuite.
    await http()
      .post('/finance/budget/2026/lines')
      .send({ label: 'Cadeau', category: 'Divers', month: 5, amount: 80, paid: true })
      .expect(201);
    const loyer = byLabel(b, 'Loyer');
    const courses = byLabel(b, 'Courses');
    let after = (
      await save(2026, [{ ...line('Loyer', 'Logement', 'MONTH', 1250), id: loyer.id }, { ...line('Courses', 'Courses', 'WEEK', 150), id: courses.id }]).expect(200)
    ).body as Budget;
    const cadeau = byLabel(after, 'Cadeau');
    expect(cadeau).toMatchObject({ recurring: false, rhythm: 'MONTH' });
    expect(cadeau.months[4]).toMatchObject({ planned: 80, actual: 80 });
    expect(cadeau.months[5].planned).toBe(0);
    expect(byLabel(after, 'Loyer').amounts[0]).toBe(1250);
    after = (
      await save(2026, [{ ...line('Loyer', 'Logement', 'MONTH', 1250), id: loyer.id }, { ...line('Courses', 'Courses', 'WEEK', 150), id: courses.id }], [cadeau.id]).expect(200)
    ).body as Budget;
    expect(after.lines.map((l) => l.label)).toEqual(['Loyer', 'Courses']);
  });

  it('ajoute une dépense ponctuelle seulement prévue', async () => {
    const b = (
      await http()
        .post('/finance/budget/2026/lines')
        .send({ label: 'Garagiste', category: 'Transport', month: 12, amount: 300, paid: false })
        .expect(201)
    ).body as Budget;
    expect(byLabel(b, 'Garagiste').months[11]).toMatchObject({ planned: 300, actual: null, estimated: 300 });
    await http()
      .post('/finance/budget/2026/lines')
      .send({ label: 'X', category: 'Y', month: 13, amount: 3, paid: false })
      .expect(400);
  });

  it('reprend les lignes récurrentes d’une autre année, sans réels ni doublon', async () => {
    await save(2027, [line('Loyer', 'logement', 'MONTH', 1300)]).expect(200);
    expect((await budget(2027)).copyYears).toEqual([2026]);
    const res = (await http().post('/finance/budget/2027/copy').send({ from: 2026 }).expect(200)).body as Budget & {
      copied: number;
    };
    // Loyer existe déjà (même libellé et catégorie) ; Garagiste n'est pas récurrent.
    expect(res.copied).toBe(1);
    expect(res.lines.map((l) => l.label)).toEqual(['Loyer', 'Courses']);
    expect(byLabel(res, 'Loyer').amounts[0]).toBe(1300);
    expect(byLabel(res, 'Courses')).toMatchObject({ rhythm: 'WEEK', hasActuals: false });
    // Reprise répétée : rien de plus.
    const again = (await http().post('/finance/budget/2027/copy').send({ from: 2026 }).expect(200)).body as { copied: number };
    expect(again.copied).toBe(0);
    await http().post('/finance/budget/2027/copy').send({ from: 2027 }).expect(400);
    await http().post('/finance/budget/2027/copy').send({ from: 2030 }).expect(404);
  });

  it('isole les budgets de chaque utilisateur', async () => {
    const mine = await budget(2026);
    const loyer = byLabel(mine, 'Loyer');
    expect((await budget(2026, other)).lines).toEqual([]);
    expect((await budget(2026, other)).categories).toEqual([]);
    await other().put(`/finance/budget/lines/${loyer.id}/actuals/2026-01-01`).send({ amount: 1 }).expect(404);
    // Ses ids ne touchent pas mes lignes : ni modifiées, ni supprimées.
    await other()
      .put('/finance/budget/2026')
      .send({ lines: [{ ...line('Pirate', 'X', 'MONTH', 1), id: loyer.id }], removedIds: mine.lines.map((l) => l.id) })
      .expect(200);
    expect((await budget(2026)).lines.map((l) => l.label)).toEqual(mine.lines.map((l) => l.label));
    expect(byLabel(await budget(2026), 'Loyer').amounts[0]).toBe(1250);
    await other().post('/finance/budget/2026/copy').send({ from: 2027 }).expect(404);
  });
});
