import { conditionFor, matches, type Condition } from './conditions.js';

const rule = (o: Partial<Condition>): Condition => ({
  text: 'Boulangerie',
  minAmount: null,
  maxAmount: null,
  days: null,
  category: 'Courses',
  ...o,
});
// 2026-12-04 : vendredi ; 2026-12-05 : samedi ; 2026-12-06 : dimanche ; 2026-12-07 : lundi.
const op = (amount: number, day = '2026-12-04', merchant = 'BOULANGERIE DU PONT') => ({
  merchant,
  amount,
  date: new Date(`${day}T00:00:00Z`),
});

describe('règles avec conditions', () => {
  it('borne le montant : minimum compris, maximum non compris', () => {
    const c = rule({ minAmount: 3, maxAmount: 10 });
    expect([-2.99, -3, -9.99, -10].map((a) => matches(c, op(a)))).toEqual([false, true, true, false]);
  });

  it('distingue la semaine du week-end', () => {
    const days = ['2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07'];
    expect(days.map((d) => matches(rule({ days: 'WEEKDAY' }), op(-5, d)))).toEqual([true, false, false, true]);
    expect(days.map((d) => matches(rule({ days: 'WEEKEND' }), op(-5, d)))).toEqual([false, true, true, false]);
  });

  it('cherche un début de mot, sans tenir compte des accents ni de la casse', () => {
    const at = (text: string, merchant: string) => matches(rule({ text }), op(-5, '2026-12-04', merchant));
    expect(at('pâtiss', 'LA PATISSERIE')).toBe(true);
    expect(at('pain', 'COPAIN COPINE')).toBe(false);
    expect(at('boulangerie', 'CARREFOUR')).toBe(false);
  });

  it('ignore les rentrées et les remboursements', () => {
    expect(matches(rule({ maxAmount: 3 }), op(2))).toBe(false);
  });

  it('applique la première règle remplie', () => {
    const rules = [rule({ maxAmount: 3 }), rule({ days: 'WEEKDAY', category: 'Repas au travail' })];
    const category = (o: ReturnType<typeof op>) => conditionFor(rules, o)?.category ?? null;
    expect(category(op(-1.2))).toBe('Courses');
    expect(category(op(-8.5))).toBe('Repas au travail');
    expect(category(op(-8.5, '2026-12-05'))).toBeNull();
  });
});
