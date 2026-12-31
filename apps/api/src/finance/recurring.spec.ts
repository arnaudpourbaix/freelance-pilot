import { increaseOf, overlaps, recurringPayments, supplierOf, type Payment } from './recurring.js';

const LAST = '2026-12-15';
/** Paiements d'un commerce : « MM-JJ montant ». */
const pay = (merchant: string, ...ops: string[]): Payment[] =>
  ops.map((o) => {
    const [day, amount] = o.split(' ');
    return { merchant, date: `2026-${day}`, amount: Number(amount), category: 'Abonnements' };
  });
const find = (...groups: Payment[][]) => recurringPayments(groups.flat(), LAST);

describe('paiements récurrents', () => {
  it('regroupe les variantes d’un fournisseur', () => {
    expect(supplierOf('PRLV FREE (MOBILE)')).toEqual({ supplier: 'FREE MOBILE', family: 'Téléphone et internet' });
    expect(supplierOf('PRLV FREE TELECOM').supplier).toBe('FREE TELECOM');
    expect(supplierOf('NETFLIX.COM').supplier).toBe('NETFLIX');
    expect(supplierOf('PRLV ENGIE S.A.').supplier).toBe('ENGIE');
    expect(supplierOf('FREESTYLE SPORT').family).toBeNull();
  });

  it('sépare deux abonnements prélevés le même jour', () => {
    const r = find(pay('PRLV ASSUR', '10-05 15', '10-05 60', '11-05 60', '11-05 15', '12-07 60', '12-07 15'));
    expect(r.map((x) => x.payments.map((p) => p.amount))).toEqual([[60, 60, 60], [15, 15, 15]]);
  });

  it('sépare des lignes mobiles aux dates et montants proches', () => {
    const r = find(
      pay('LEBARA FRANCE LIMITED', '09-05 6.99', '10-07 7.99'),
      pay('LEBARA MOBILE', '10-10 6.99', '11-06 7.99', '11-10 6.99', '12-07 7.99', '12-11 6.99'),
    );
    expect(r.map((x) => [x.monthly, x.payments.length])).toEqual([[7.99, 3], [6.99, 4]]);
    expect(overlaps(r)).toEqual([{ label: 'Téléphone et internet', suppliers: ['LEBARA'], count: 2, monthly: 14.98 }]);
  });

  it('suit un abonnement par carte malgré un mois manquant, et voit sa hausse', () => {
    const [r] = find(pay('NETFLIX.COM', '07-04 8', '08-04 8', '10-04 8', '12-03 15'));
    expect(r).toMatchObject({ monthly: 15, active: true, increase: { from: 8, to: 15, since: '2026-12-03' } });
  });

  it('ignore les courses, les consultations, les virements et les retraits', () => {
    expect(
      find(
        pay('CARREFOUR', '09-12 155', '10-09 143', '11-07 201', '12-05 223'),
        pay('PAIN', ...['10', '11', '12'].flatMap((m) => ['01', '05', '08', '12'].map((d) => `${m}-${d} 2`))),
        pay('DR MARTIN', '07-27 30', '09-23 30', '11-18 30', '12-02 30'),
        pay('VIR → JEANNE', '10-01 30', '11-01 30', '12-01 30'),
        pay('CARTE RETRAI', '10-01 100', '11-01 100', '12-01 100'),
      ),
    ).toEqual([]);
  });

  it('distingue un abonnement arrêté', () => {
    const [r] = find(pay('PRLV SALLE', '07-05 30', '08-05 30', '09-05 30'));
    expect(r.active).toBe(false);
    expect(overlaps([r, r])).toEqual([]);
  });

  it('ne voit une hausse que face à un montant habituel', () => {
    const ops = (...a: number[]) => a.map((amount, i) => ({ date: `2026-0${i + 1}-05`, amount }));
    expect(increaseOf(ops(100, 100, 350, 350))).toEqual({ from: 100, to: 350, since: '2026-03-05' });
    expect(increaseOf(ops(14, 6, 11, 8, 12))).toBeNull();
    expect(increaseOf(ops(12, 12, 21, 12))).toBeNull();
    expect(increaseOf(ops(300, 300, 236))).toBeNull();
    expect(increaseOf(ops(10, 10, 10.3))).toBeNull();
  });
});
