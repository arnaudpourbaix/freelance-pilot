import { cashMonthOf, guessWorkMonth, isOverdue, monthState, settledDays, withInvoices, type Invoice } from './invoices.js';

const TODAY = '2026-12-31';
const NONE = new Map<number, string>();
const inv = (id: number, issuedOn: string, dueOn: string, ht: number, extra: Partial<Invoice> = {}): Invoice => ({
  id,
  number: `F${id}`,
  clientName: 'Client',
  status: 'PAID',
  issuedOn,
  dueOn,
  total: ht * 1.2,
  vat: ht * 0.2,
  paid: ht * 1.2,
  work: guessWorkMonth(issuedOn),
  ...extra,
});

describe('mois travaillé d’une facture', () => {
  it.each([
    ['2026-12-08', 2026, 11],
    ['2027-01-04', 2026, 12],
    ['2026-11-30', 2026, 11],
  ])('%s → %i-%i', (day, year, month) => expect(guessWorkMonth(day)).toEqual({ year, month }));
});

describe('encaissement d’une facture', () => {
  it('se retrouve sur le compte pro, dans l’ordre des factures de même montant', () => {
    const invoices = [inv(2, '2026-11-06', '2026-12-06', 11_000), inv(1, '2026-10-07', '2026-11-06', 11_000)];
    const receipts = [
      { date: '2026-12-11', amount: 13_200 },
      { date: '2026-11-12', amount: 13_200 },
      { date: '2026-09-01', amount: 13_200 },
    ];
    expect(Object.fromEntries(settledDays(invoices, receipts))).toEqual({ 1: '2026-11-12', 2: '2026-12-11' });
  });

  it('prend le réel, sinon l’échéance, repoussée à aujourd’hui si elle est dépassée', () => {
    const unpaid = { paid: 0, status: 'SENT' };
    expect(cashMonthOf(inv(1, '2026-10-07', '2026-11-06', 100), new Map([[1, '2026-12-02']]), TODAY)).toEqual({ year: 2026, month: 12 });
    expect(cashMonthOf(inv(1, '2026-10-07', '2026-11-06', 100), NONE, TODAY)).toEqual({ year: 2026, month: 11 });
    expect(cashMonthOf(inv(1, '2026-12-08', '2027-01-07', 100, unpaid), NONE, TODAY)).toEqual({ year: 2027, month: 1 });
    expect(cashMonthOf(inv(1, '2026-10-07', '2026-11-06', 100, unpaid), NONE, TODAY)).toEqual({ year: 2026, month: 12 });
    // Payée avant son échéance.
    expect(cashMonthOf(inv(1, '2026-12-08', '2027-01-07', 100), NONE, TODAY)).toEqual({ year: 2026, month: 12 });
  });

  it('est en retard après l’échéance, sauf vue sur le compte', () => {
    const i = inv(1, '2026-10-07', '2026-11-06', 100, { paid: 0 });
    expect(isOverdue(i, NONE, TODAY)).toBe(true);
    expect(isOverdue(i, NONE, '2026-11-06')).toBe(false);
    expect(isOverdue(i, new Map([[1, '2026-11-20']]), TODAY)).toBe(false);
  });
});

describe('factures dans la trésorerie', () => {
  const plan = (month: number, amount: number) => ({ year: 2026, month, amount, paymentDays: 30 });

  it('ne change rien sans facture', () => {
    const planned = [plan(10, 11_000), plan(11, 10_000)];
    expect(withInvoices(planned, [], NONE, TODAY)).toEqual(planned);
  });

  it('remplace l’estimation des mois facturés seulement', () => {
    const out = withInvoices([plan(10, 10_500), plan(11, 10_000)], [inv(1, '2026-11-06', '2026-12-06', 11_000)], NONE, TODAY);
    expect(out).toEqual([
      plan(11, 10_000),
      { year: 2026, month: 10, amount: 11_000, paymentDays: 0, cash: { year: 2026, month: 12 } },
    ]);
  });

  it('garde le reste d’un mois à deux missions, une seule étant facturée', () => {
    const out = withInvoices([plan(10, 6_000), plan(10, 4_000)], [inv(1, '2026-11-06', '2026-12-06', 6_000)], NONE, TODAY);
    expect(out.map((o) => o.amount)).toEqual([4_000, 6_000]);
  });
});

describe('état d’un mois travaillé', () => {
  const nov = { year: 2026, month: 11 };
  const state = (expected: number, invoices: Invoice[], today = TODAY) => monthState(nov, expected, invoices, NONE, today);

  it('suit la facture', () => {
    expect(state(10_000, [inv(1, '2026-12-08', '2027-01-07', 10_000)])).toBe('PAID');
    expect(state(10_000, [inv(1, '2026-12-08', '2027-01-07', 10_000, { paid: 0 })])).toBe('WAITING');
    expect(state(10_500, [inv(1, '2026-12-08', '2027-01-07', 10_000)])).toBe('GAP');
    expect(state(10_000, [inv(1, '2026-12-08', '2026-12-20', 10_000, { paid: 0 })])).toBe('OVERDUE');
    // Avoir déduit.
    expect(state(9_000, [inv(1, '2026-12-08', '2027-01-07', 10_000), inv(2, '2026-12-09', '2026-12-09', -1_000)])).toBe('PAID');
  });

  it('laisse jusqu’au 10 du mois suivant pour facturer', () => {
    expect(state(10_000, [], '2026-12-10')).toBe('LATER');
    expect(state(10_000, [], '2026-12-11')).toBe('MISSING');
    expect(state(0, [])).toBeNull();
    expect(monthState({ year: 2026, month: 12 }, 1_000, [], NONE, '2027-01-10')).toBe('LATER');
  });
});
