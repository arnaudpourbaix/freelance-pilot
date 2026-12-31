import { importDue, overruns } from './alerts.js';

const category = (name: string, planned: number, actual: number) => ({
  category: name,
  months: Array.from({ length: 12 }, (_, i) => ({
    month: i + 1,
    planned: i === 11 ? planned : 0,
    actual: i === 11 ? actual : 0,
    estimated: 0,
  })),
});

describe('alertes du budget et des relevés', () => {
  it('signale les catégories au-dessus de leur budget, la plus dépassée d’abord', () => {
    const all = [
      category('Courses', 600, 650.5),
      category('Transport', 100, 250),
      category('Santé', 50, 50.99),
      category('Loisirs', 100, 100),
      category('À classer', 0, 300),
    ];
    expect(overruns(all, 12)).toEqual([
      { category: 'Transport', planned: 100, actual: 250, over: 150 },
      { category: 'Courses', planned: 600, actual: 650.5, over: 50.5 },
    ]);
    expect(overruns(all, 11)).toEqual([]);
  });

  it('réclame un relevé après plus de 30 jours, jamais pour un compte jamais importé', () => {
    const day = new Date('2027-01-31T00:00:00Z');
    expect(importDue(new Date('2027-01-01T00:00:00Z'), day)).toBe(false);
    expect(importDue(new Date('2026-12-31T00:00:00Z'), day)).toBe(true);
    expect(importDue(null, day)).toBe(false);
  });
});
