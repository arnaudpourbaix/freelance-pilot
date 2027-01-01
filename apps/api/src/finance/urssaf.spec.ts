import { estimateRate, rateAlertKey, rateOff, shiftDate } from './urssaf.js';

/**
 * Garde-fou des mises à jour du modèle de l'URSSAF (demandes de Dependabot) : règle renommée,
 * calcul cassé ou taux aberrant.
 */
const rateOf = async (pay: number, year = 2026, created: string | null = null, acre = false) => {
  // Versement de la société pour cette rémunération, cherché par dichotomie.
  let [lo, hi] = [pay, pay * 3];
  for (let i = 0; i < 25; i++) {
    const mid = (lo + hi) / 2;
    const e = await estimateRate({ year, paid: mid, created, acre });
    if (!e || e.pay < pay) lo = mid;
    else hi = mid;
  }
  return (await estimateRate({ year, paid: hi, created, acre }))!;
};

describe('estimateRate', () => {
  it.each([
    [25_000, null, 0.435],
    [40_000, null, 0.463],
    [60_000, null, 0.455],
    [25_000, '2026-07-01', 0.465],
    [40_000, '2026-07-01', 0.43],
  ])('retrouve le simulateur de l’URSSAF en 2026 : %i €, création %s', async (pay, created, rate) => {
    const e = await rateOf(pay, 2026, created);
    expect(e.scaleYear).toBe(2026);
    expect(Math.abs(e.rate - rate)).toBeLessThan(0.01);
  });

  it('partage le versement entre rémunération et cotisations', async () => {
    const e = (await estimateRate({ year: 2026, paid: 58_000, created: null, acre: false }))!;
    expect(e.pay + e.contributions).toBeCloseTo(58_000, 0);
  });

  it('donne un taux plausible pour l’année en cours et la suivante', async () => {
    const now = new Date().getUTCFullYear();
    for (const year of [now, now + 1])
      for (const pay of [30_000, 60_000, 90_000]) {
        const e = await rateOf(pay, year);
        expect(e.rate).toBeGreaterThan(0.35);
        expect(e.rate).toBeLessThan(0.55);
        expect(e.scaleYear).toBeGreaterThanOrEqual(2026);
        expect(e.scaleYear).toBeLessThanOrEqual(year);
      }
  });

  it('ne compte l’année de création qu’une fois, même sans les barèmes de la suivante', async () => {
    const paid = 55_000;
    const full = (await estimateRate({ year: 2027, paid, created: null, acre: false }))!;
    const second = (await estimateRate({ year: 2027, paid, created: '2026-07-01', acre: false }))!;
    const first = (await estimateRate({ year: 2026, paid, created: '2026-07-01', acre: false }))!;
    expect(second.rate).toBe(full.rate);
    expect(first.rate).not.toBe(full.rate);
  });

  it('baisse les cotisations avec l’ACRE', async () => {
    const o = { year: 2026, paid: 22_000, created: '2026-07-01' };
    const without = (await estimateRate({ ...o, acre: false }))!;
    const acre = (await estimateRate({ ...o, acre: true }))!;
    expect(acre.rate).toBeLessThan(without.rate);
  });

  it('ne donne rien sans versement, avant 2022 ou sous les cotisations minimales', async () => {
    const o = { created: null, acre: false };
    expect(await estimateRate({ ...o, year: 2026, paid: 0 })).toBeNull();
    expect(await estimateRate({ ...o, year: 2021, paid: 50_000 })).toBeNull();
    expect(await estimateRate({ ...o, year: 2026, paid: 1_000 })).toBeNull();
  });
});

describe('shiftDate', () => {
  it('recule la date, 29 février compris', () => {
    expect(shiftDate('2026-07-01', 0)).toBe('01/07/2026');
    expect(shiftDate('2026-07-01', 1)).toBe('01/07/2025');
    expect(shiftDate('2028-02-29', 1)).toBe('28/02/2027');
  });
});

describe('alerte d’écart', () => {
  it('part d’un demi-point', () => {
    expect(rateOff(0.46, 0.4551)).toBe(false);
    expect(rateOff(0.46, 0.455)).toBe(true);
    expect(rateOff(0.46, 0.465)).toBe(true);
  });

  it('garde sa clé tant que l’estimation bouge de moins d’un demi-point', () => {
    const first = rateAlertKey('R:1:2027', 0.46, 0.45, []);
    expect(first).toBe('R:1:2027:4600:4500');
    expect(rateAlertKey('R:1:2027', 0.46, 0.4549, [first])).toBe(first);
    expect(rateAlertKey('R:1:2027', 0.46, 0.445, [first])).toBe('R:1:2027:4600:4450');
    // Taux changé : autre écart, autre alerte.
    expect(rateAlertKey('R:1:2027', 0.47, 0.45, [first])).toBe('R:1:2027:4700:4500');
  });
});
