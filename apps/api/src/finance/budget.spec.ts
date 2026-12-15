import {
  actualDateError,
  cents,
  lineMonth,
  lineYear,
  mondaysOf,
  monthTotals,
  plannedOf,
  sameLine,
} from './budget.js';

const twelve = (x: number) => Array<number>(12).fill(x);
const none = new Map<string, number>();

describe('budget : semaines', () => {
  it('compte 4 ou 5 lundis selon le mois', () => {
    expect(mondaysOf(2026, 12)).toEqual(['2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28']);
    expect(mondaysOf(2026, 6)).toEqual([
      '2026-06-01',
      '2026-06-08',
      '2026-06-15',
      '2026-06-22',
      '2026-06-29',
    ]);
  });

  it('range une semaine à cheval dans le mois de son lundi', () => {
    // Lundi 30 mars 2026 : la semaine finit en avril, elle compte en mars.
    expect(mondaysOf(2026, 3).at(-1)).toBe('2026-03-30');
    expect(mondaysOf(2026, 4)[0]).toBe('2026-04-06');
    // Lundi 28 décembre 2026 : compte en décembre 2026, pas en janvier 2027.
    expect(mondaysOf(2026, 12).at(-1)).toBe('2026-12-28');
    expect(mondaysOf(2027, 1)[0]).toBe('2027-01-04');
  });

  it('prévoit le montant par semaine × nombre de lundis', () => {
    const line = { rhythm: 'WEEK' as const, amounts: twelve(150) };
    expect(plannedOf(line, 2026, 12)).toBe(600);
    expect(plannedOf(line, 2026, 6)).toBe(750);
    expect(plannedOf({ rhythm: 'MONTH', amounts: twelve(150) }, 2026, 6)).toBe(150);
  });

  it('totalise sur l’année le nombre de lundis × le montant', () => {
    const line = { rhythm: 'WEEK' as const, amounts: twelve(100) };
    const total = lineYear(line, none, 2026).reduce((s, m) => s + m.planned, 0);
    const mondays = Array.from({ length: 12 }, (_, i) => mondaysOf(2026, i + 1).length).reduce((a, b) => a + b);
    expect(mondays).toBe(52);
    expect(total).toBe(5_200);
    // 2024 commence un lundi et compte 53 lundis.
    expect(lineYear(line, none, 2024).reduce((s, m) => s + m.planned, 0)).toBe(5_300);
  });
});

describe('budget : réel et estimé', () => {
  it('distingue un réel à 0 d’un réel non saisi', () => {
    const line = { rhythm: 'MONTH' as const, amounts: twelve(200) };
    const blank = lineMonth(line, none, 2026, 3);
    expect(blank.actual).toBeNull();
    expect(blank.estimated).toBe(200);
    const zero = lineMonth(line, new Map([['2026-03-01', 0]]), 2026, 3);
    expect(zero.actual).toBe(0);
    expect(zero.estimated).toBe(0);
  });

  it('estime semaine par semaine : réel saisi, prévu ailleurs', () => {
    const line = { rhythm: 'WEEK' as const, amounts: twelve(150) };
    const actuals = new Map([
      ['2026-12-07', 180],
      ['2026-12-14', 0],
    ]);
    const m = lineMonth(line, actuals, 2026, 12);
    expect(m.planned).toBe(600);
    expect(m.actual).toBe(180);
    expect(m.estimated).toBe(180 + 0 + 150 + 150);
    expect(m.periods.map((p) => p.actual)).toEqual([180, 0, null, null]);
  });

  it('arrondit au centime et totalise les lignes', () => {
    expect(cents(10.005)).toBe(10.01);
    expect(cents(-3)).toBe(0);
    const a = lineYear({ rhythm: 'MONTH', amounts: twelve(10.1) }, new Map([['2026-01-01', 12.2]]), 2026);
    const b = lineYear({ rhythm: 'MONTH', amounts: twelve(0.2) }, none, 2026);
    const t = monthTotals([a, b]);
    expect(t[0]).toEqual({ month: 1, planned: 10.3, actual: 12.2, estimated: 12.4 });
    expect(t[1]).toEqual({ month: 2, planned: 10.3, actual: 0, estimated: 10.3 });
  });
});

describe('budget : dates des réels', () => {
  it('accepte le 1er du mois ou un lundi, dans l’année de la ligne', () => {
    expect(actualDateError('MONTH', 2026, '2026-05-01')).toBeNull();
    expect(actualDateError('WEEK', 2026, '2026-12-28')).toBeNull();
    expect(actualDateError('MONTH', 2026, '2026-05-02')).toMatch(/1er du mois/);
    expect(actualDateError('WEEK', 2026, '2026-12-29')).toMatch(/lundi/);
    expect(actualDateError('WEEK', 2026, '2027-01-04')).toMatch(/en 2026/);
    expect(actualDateError('MONTH', 2026, '2026-13-01')).toBe('Date invalide');
    expect(actualDateError('MONTH', 2026, '1er mai')).toMatch(/format/);
  });

  it('repère un doublon par libellé et catégorie', () => {
    expect(sameLine({ label: ' Loyer ', category: 'Logement' })).toBe(
      sameLine({ label: 'loyer', category: 'LOGEMENT' }),
    );
    expect(sameLine({ label: 'Loyer', category: 'Logement' })).not.toBe(
      sameLine({ label: 'Loyer', category: 'Divers' }),
    );
  });
});
