import { INestApplication, ValidationPipe } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { PrismaExceptionFilter } from '../src/common/prisma-exception.filter.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { createUser, client, type Http } from './auth.js';
import { SAMPLE_OFX } from './bank-sample.js';

type Tx = { id: number; date: string; amount: number; label: string; memo: string; merchant: string; category: string | null };
type Group = { merchant: string; count: number; total: number; transactions: Tx[] };

/** Export CSV Swan fictif du compte pro. */
const SWAN = `Date,Name,Type,Amount
02/12/2026,DUPONT-PROD 10,TRANSFER_IN,13200.00
03/12/2026,Jean Dupont,TRANSFER_OUT,-4000.00
05/12/2026,UR 117000001584836983    DEC 26326439550420071226,DIRECT_DEBIT,-665.00
08/12/2026,WWW.HOSTINGER.COM,CREDIT_CARD_PAYMENT,-22.46
10/12/2026,PRE-SwissLife AR-A12,DIRECT_DEBIT,-150.00
`;

describe('Opérations du compte pro (e2e)', () => {
  let app: INestApplication<App>;
  let http: Http;

  const proYear = async () =>
    ((await http().get('/finance/bank/year?year=2026&account=PRO').expect(200)).body as { transactions: Tx[] })
      .transactions;
  const of = (txs: Tx[], merchant: string) => txs.find((t) => t.merchant === merchant)!;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalFilters(new PrismaExceptionFilter(app.get(HttpAdapterHost).httpAdapter));
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
    const { user, cookie } = await createUser(app, 'bank-pro');
    // Nom du gérant : reconnaît le virement de sa rémunération.
    await app.get(PrismaService).user.update({ where: { id: user.id }, data: { name: 'Jean Dupont' } });
    http = () => client(app, cookie);
  });

  afterAll(async () => {
    await app.close();
  });

  it('importe un export Swan, puis ignore les opérations déjà connues', async () => {
    const res = await http().post('/finance/bank/import?account=PRO').send({ content: SWAN }).expect(200);
    expect(res.body).toMatchObject({ added: 5, known: 0, toClassify: 2, from: '2026-12-02', to: '2026-12-10' });
    const again = await http().post('/finance/bank/import?account=PRO').send({ content: SWAN }).expect(200);
    expect(again.body).toMatchObject({ added: 0, known: 5 });
    // Un relevé OFX n'est pas un export Swan.
    await http().post('/finance/bank/import?account=PRO').send({ content: SAMPLE_OFX }).expect(400);
  });

  it('rattache d’office factures, rémunération et cotisations', async () => {
    const txs = await proYear();
    expect(of(txs, 'DUPONT PROD')).toMatchObject({ category: 'Encaissements clients', label: 'Virement reçu' });
    expect(of(txs, 'JEAN DUPONT')).toMatchObject({ category: 'Rémunération' });
    expect(of(txs, 'URSSAF')).toMatchObject({ category: 'Cotisations URSSAF', amount: -665 });
    // Numéros longs masqués dans le détail.
    expect(of(txs, 'URSSAF').memo).not.toMatch(/\d{8,}/);
    expect(of(txs, 'HOSTINGER').category).toBeNull();
  });

  it('garde le compte du foyer à part', async () => {
    const perso = await http().get('/finance/bank/transactions?year=2026&month=12').expect(200);
    expect(perso.body.transactions).toEqual([]);
    const groups = (await http().get('/finance/bank/to-classify?year=2026&account=PRO').expect(200)).body
      .groups as Group[];
    expect(groups.map((g) => g.merchant).sort()).toEqual(['HOSTINGER', 'SWISSLIFE AR']);
    expect((await http().get('/finance/bank/to-classify?year=2026').expect(200)).body.groups).toEqual([]);
    // Le budget du foyer ignore les opérations pro.
    const budget = (await http().get('/finance/budget?year=2026').expect(200)).body as { lastDay: string | null };
    expect(budget.lastDay).toBeNull();
  });

  it('mémorise le rattachement d’un fournisseur pour le compte pro seulement', async () => {
    await http()
      .post('/finance/bank/merchants/classify?account=PRO')
      .send({ merchant: 'HOSTINGER', category: 'Hébergement web', remember: true })
      .expect(200);
    expect(of(await proYear(), 'HOSTINGER').category).toBe('Hébergement web');
    const rules = (await http().get('/finance/bank/rules?account=PRO').expect(200)).body;
    expect(rules).toEqual([expect.objectContaining({ merchant: 'HOSTINGER', category: 'Hébergement web', count: 1 })]);
    expect((await http().get('/finance/bank/rules').expect(200)).body).toEqual([]);
    // Une nouvelle opération du fournisseur est rattachée à l'import.
    const next = 'Date,Name,Type,Amount\n08/01/2027,WWW.HOSTINGER.COM,CREDIT_CARD_PAYMENT,-22.46\n';
    await http().post('/finance/bank/import?account=PRO').send({ content: next }).expect(200);
    const jan = await http().get('/finance/bank/transactions?year=2027&month=1&account=PRO').expect(200);
    expect(jan.body.transactions).toEqual([expect.objectContaining({ merchant: 'HOSTINGER', category: 'Hébergement web' })]);
  });

  it('rend le rattachement de départ quand la règle est supprimée', async () => {
    await http()
      .post('/finance/bank/merchants/classify?account=PRO')
      .send({ merchant: 'URSSAF', category: 'Autre poste', remember: true })
      .expect(200);
    const rules = (await http().get('/finance/bank/rules?account=PRO').expect(200)).body as { id: number; merchant: string }[];
    await http().delete(`/finance/bank/rules/${rules.find((r) => r.merchant === 'URSSAF')!.id}`).expect(204);
    expect(of(await proYear(), 'URSSAF').category).toBe('Cotisations URSSAF');
  });

  it('reprend les opérations rattachées dans les charges au réel', async () => {
    type Charge = { label: string; amount: number; months: number[] | null };
    const charges = async () => {
      const body = (await http().get('/finance/parameters').expect(200)).body as {
        parameters: { key: string; years: { year: number; value: { items: Charge[] } }[] }[];
      };
      const items = body.parameters.find((p) => p.key === 'CHARGES')!.years.find((y) => y.year === 2026)!.value.items;
      return (label: string) => items.find((c) => c.label === label)!;
    };
    await http()
      .put('/finance/parameters/CHARGES/2026')
      .send({
        value: {
          items: [
            { label: 'Hébergement web', amount: 240, month: null, vat: true, actual: true },
            { label: 'Prévoyance', amount: 1200, month: null, actual: true },
            { label: 'Comptable', amount: 600, month: 12 },
          ],
        },
      })
      .expect(204);
    let of2026 = await charges();
    // Relevé à partir du 2 décembre : décembre prend l'opération (HT), les autres mois leur prévu.
    expect(of2026('Hébergement web').months).toEqual([...Array(11).fill(20), 18.72]);
    // Pas encore d'opération rattachée en décembre, couvert en partie : prévu gardé.
    expect(of2026('Prévoyance').months).toEqual(Array(12).fill(100));
    expect(of2026('Comptable')).toMatchObject({ amount: 600, month: 12 });

    // Rattacher une opération met la charge à jour.
    await http()
      .post('/finance/bank/merchants/classify?account=PRO')
      .send({ merchant: 'SWISSLIFE AR', category: 'Prévoyance', remember: true })
      .expect(200);
    of2026 = await charges();
    expect(of2026('Prévoyance')).toMatchObject({ amount: 1250, months: [...Array(11).fill(100), 150] });
  });

  it('marque une opération refusée pour elle seule, jamais par une règle', async () => {
    const pay = of(await proYear(), 'JEAN DUPONT');
    await http()
      .post('/finance/bank/merchants/classify?account=PRO')
      .send({ merchant: 'JEAN DUPONT', category: 'Refusé', remember: true })
      .expect(400);
    await http().patch(`/finance/bank/transactions/${pay.id}`).send({ category: 'Refusé', remember: false }).expect(200);
    expect(of(await proYear(), 'JEAN DUPONT')).toMatchObject({ category: 'Refusé', classifiedBy: 'MANUAL' });
    // Une règle posée ensuite sur le fournisseur ne la reprend pas.
    await http()
      .post('/finance/bank/merchants/classify?account=PRO')
      .send({ merchant: 'JEAN DUPONT', category: 'Rémunération', remember: true })
      .expect(200);
    expect(of(await proYear(), 'JEAN DUPONT').category).toBe('Refusé');
  });

  it('refuse un compte inconnu', async () => {
    await http().get('/finance/bank/rules?account=AUTRE').expect(400);
  });
});
