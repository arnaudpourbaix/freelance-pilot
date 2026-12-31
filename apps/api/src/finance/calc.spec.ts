import {
  cafCeilings,
  cafMonthly,
  cafResources,
  cafTradeoff,
  cashFlow,
  closedMonths,
  cashMonth,
  corporateTax,
  compareStrategies,
  dividendTax,
  companyPerCeiling,
  finalValue,
  perLast,
  estimatePerCeiling,
  passOf,
  optimize,
  projectYear,
  taxBreaks,
  easter,
  frenchHolidays,
  incomeTax,
  maxRevenueUnder,
  remuneration,
} from './calc.js';
import { DEFAULT_PARAMETERS, expectedYear, invalidValue, type TaxValue } from './parameters.js';

const tax = DEFAULT_PARAMETERS.TAX!.value;
const charges = DEFAULT_PARAMETERS.CHARGES!.value.items.reduce((s, i) => s + i.amount, 0);

describe('jours fériés', () => {
  it('calcule Pâques', () => {
    expect(easter(2026).toISOString().slice(0, 10)).toBe('2026-04-05');
    expect(easter(2027).toISOString().slice(0, 10)).toBe('2027-03-28');
  });

  it('liste les 10 fériés chômés, fêtes mobiles comprises', () => {
    const h = frenchHolidays(2026);
    expect(h.size).toBe(10);
    expect(h.get('2026-04-06')).toBe('Lundi de Pâques');
    expect(h.get('2026-05-14')).toBe('Ascension');
  });

  it('compte le lundi de Pentecôte comme un jour ouvré (freelance)', () => {
    expect(frenchHolidays(2026).has('2026-05-25')).toBe(false);
  });
});

describe('simulateur Hiway 2026 (EURL IS, 500 € × 210 jours)', () => {
  const r = remuneration(105_000, charges, 0.46);

  it('reverse la marge en rémunération et cotisations', () => {
    expect(charges).toBe(13_703);
    expect(r.margin).toBe(91_297);
    expect(Math.round(r.net)).toBe(62_532);
    expect(Math.round(r.contributions)).toBe(28_765);
  });

  it("retrouve l'impôt avant décote du simulateur (5 parts, conjoint à 15 600 €)", () => {
    const t = incomeTax(tax, {
      couple: true,
      parts: 5,
      incomes: [r.net, 15_600],
      perDeduction: 0,
    });
    expect(Math.round(t.taxable)).toBe(70_319);
    expect(Math.round(t.afterCap)).toBe(1_412);
    // Le simulateur n'applique pas la décote : 1 470 − 45,25 % × 1 412.
    expect(Math.round(t.decote)).toBe(831);
    expect(t.tax).toBe(581);
  });
});

describe('impôt', () => {
  it('plafonne l’avantage du quotient familial', () => {
    const t = incomeTax(tax, {
      couple: true,
      parts: 5,
      incomes: [200_000],
      perDeduction: 0,
    });
    expect(t.afterCap).toBeGreaterThan(t.beforeCap);
    expect(t.decote).toBe(0);
  });

  it('déduit le PER du revenu imposable, pas des ressources CAF', () => {
    const base = { couple: true, parts: 2, incomes: [60_000] };
    const without = incomeTax(tax, { ...base, perDeduction: 0 });
    const withPer = incomeTax(tax, { ...base, perDeduction: 5_000 });
    expect(withPer.taxable).toBe(without.taxable - 5_000);
    expect(cafResources([60_000], tax.allowance)).toBe(54_000);
  });

  it("borne l'abattement de 10 %", () => {
    expect(cafResources([3_000], tax.allowance)).toBe(2_496);
    expect(cafResources([200_000], tax.allowance)).toBe(200_000 - 14_171);
  });
});

describe('plafond CAF', () => {
  const ceilings = { tier1: 70_074, tier2: 93_399, perExtraChild: 5_839, monthly: null };

  it('majore les plafonds par enfant au-delà du deuxième', () => {
    expect(cafCeilings(ceilings, 1)).toBeNull();
    expect(cafCeilings(ceilings, 4)).toEqual({ tier1: 81_752, tier2: 105_077 });
  });

  it('donne le CA maximal sous le plafond', () => {
    const o = {
      charges,
      socialRate: 0.46,
      partnerIncome: 15_600,
      allowance: tax.allowance,
    };
    const max = maxRevenueUnder(81_752, o);
    const { net } = remuneration(max, charges, 0.46);
    expect(cafResources([net, 15_600], tax.allowance)).toBeCloseTo(81_752, 2);
  });
});

describe('allocations familiales versées', () => {
  const c = { tier1: 80_000, tier2: 106_000 };
  it('suit les paliers', () => {
    expect(cafMonthly(400, 80_000, c)).toEqual({ tier: 0, monthly: 400, supplement: 0 });
    expect(cafMonthly(400, 90_000, c).monthly).toBe(200);
    expect(cafMonthly(400, 120_000, c).monthly).toBe(100);
  });
  it('lisse le passage d’un plafond par le complément dégressif', () => {
    // 1 200 € au-dessus : 400 − 100 = 300 € au lieu de 200 €.
    expect(cafMonthly(400, 81_200, c)).toEqual({ tier: 1, monthly: 300, supplement: 100 });
    // Au-delà du second plafond, le palier précédent est la moitié.
    expect(cafMonthly(400, 106_600, c)).toEqual({ tier: 2, monthly: 150, supplement: 50 });
  });
});

describe('paramètres annuels', () => {
  const at = (d: string) => new Date(`${d}T00:00:00Z`);

  it("attend le barème des revenus de l'année écoulée à partir de mi-février", () => {
    expect(expectedYear('TAX', at('2027-02-14'))).toBe(2025);
    expect(expectedYear('TAX', at('2027-02-15'))).toBe(2026);
  });

  it("attend les allocations familiales de l'année mi-janvier", () => {
    expect(expectedYear('CAF', at('2027-01-14'))).toBe(2026);
    expect(expectedYear('CAF', at('2027-01-15'))).toBe(2027);
  });

  it('valide la forme des valeurs', () => {
    expect(invalidValue('TAX', tax)).toBeNull();
    expect(invalidValue('SOCIAL', { rate: 3 })).not.toBeNull();
    expect(
      invalidValue('CAF', { tier1: 2, tier2: 1, perExtraChild: 0, monthly: null }),
    ).not.toBeNull();
    expect(invalidValue('CHARGES', { items: [{ label: '', amount: 3 }] })).not.toBeNull();
  });
});

describe('revenus 2025, entrepreneur individuel', () => {
  // Barème des revenus 2025.
  const t2025: TaxValue = {
    brackets: [
      { from: 0, rate: 0 },
      { from: 11_600, rate: 0.11 },
      { from: 29_579, rate: 0.3 },
      { from: 84_577, rate: 0.41 },
      { from: 181_917, rate: 0.45 },
    ],
    halfPartCap: 1_807,
    decote: { single: 897, couple: 1_483, rate: 0.4525 },
    allowance: { rate: 0.1, min: 509, max: 14_426 },
  };
  it('bénéfice sans abattement, PER, décote, réductions', () => {
    const r = incomeTax(t2025, {
      couple: true,
      parts: 5,
      incomes: [20_000],
      freeIncomes: [70_000],
      perDeduction: 10_000,
      reductions: 500,
    });
    expect(r.allowance).toBe(2_000);
    expect(r.taxable).toBe(78_000);
    expect(Math.round(r.afterCap)).toBe(2_200);
    expect(Math.floor(r.decote)).toBe(487);
    expect(r.beforeReductions).toBe(1_713);
    expect(r.tax).toBe(1_213);
  });
  it('compte le bénéfice tel quel dans les ressources CAF', () => {
    expect(cafResources([20_000], t2025.allowance, [70_000])).toBe(88_000);
  });
});

describe('dépasser le plafond CAF', () => {
  // Chiffres fictifs : couple, 5 parts, conjoint 20 000 €, allocations à taux plein 700 €.
  const o = {
    tax,
    couple: true,
    parts: 5,
    perDeduction: 0,
    reductions: 0,
    partnerIncome: 20_000,
    charges: 10_000,
    socialRate: 0.46,
    full: 700,
    ceilings: { tier1: 80_000, tier2: 106_000 },
  };
  const t = cafTradeoff(120_000, o)!;

  it('touche le taux plein au plafond, la moitié à la fin du complément dégressif', () => {
    expect(t.ceiling.allowances).toBe(8_400);
    expect(t.worst.allowances).toBeCloseTo(4_200, 0);
    expect(t.worst.revenue).toBeGreaterThan(t.ceiling.revenue);
  });

  it('fait perdre de l’argent au foyer dans la zone du complément dégressif', () => {
    expect(t.worst.net).toBeLessThan(t.ceiling.net);
  });

  it('redevient rentable au seuil, au-delà de la perte maximale', () => {
    expect(t.breakEven).toBeGreaterThan(t.worst.revenue);
    expect(cafTradeoff(t.breakEven!, o)!.current.net).toBeCloseTo(t.ceiling.net, 0);
    expect(cafTradeoff(t.breakEven! + 1_000, o)!.current.net).toBeGreaterThan(t.ceiling.net);
  });

  it('est sans objet si le conjoint dépasse seul le plafond', () => {
    expect(cafTradeoff(120_000, { ...o, partnerIncome: 100_000 })).toBeNull();
  });
});

describe('optimisation', () => {
  const none = {
    perSelf: 0,
    perPartner: 0,
    perCompany: 0,
    retainedProfit: 0,
    otherReductions: 0,
    donations: 0,
    donationsAid: 0,
    college: 0,
    highSchool: 0,
    higherEducation: 0,
    homeHelp: 0,
    childcare: 0,
    childcareKids: 0,
  };
  // Chiffres fictifs : EURL, couple, 5 parts, 4 enfants.
  const p = {
    revenue: 130_000,
    charges: 10_000,
    socialRate: 0.46,
    tax,
    couple: true,
    parts: 5,
    partnerIncome: 20_000,
    selfEmployed: null,
    children: 4,
    caf: { full: 700, ceilings: { tier1: 80_000, tier2: 106_000 } },
    perCeiling: 10_000,
  };

  it('calcule l’IS à 15 % puis 25 %', () => {
    expect(corporateTax(10_000)).toBe(1_500);
    expect(corporateTax(52_500)).toBe(6_375 + 2_500);
    expect(corporateTax(-5)).toBe(0);
  });

  it('plafonne les dons, forfaitise la scolarité et rembourse les crédits', () => {
    const b = taxBreaks(
      { ...none, donations: 1_000, donationsAid: 1_500, college: 2, highSchool: 1, homeHelp: 20_000 },
      50_000,
      4,
    );
    expect(b.donations).toBe(750 + 0.66 * 1_500);
    expect(b.schooling).toBe(2 * 61 + 153);
    expect(b.homeHelp).toBe(7_500);
    expect(b.credits).toBe(7_500);
    expect(projectYear(p, { ...none, homeHelp: 30_000 }).incomeTax).toBeLessThan(
      projectYear(p, none).incomeTax - 7_000,
    );
  });

  it('ne déduit le PER que dans la limite du plafond, sans effet sur la CAF', () => {
    const a = projectYear(p, none);
    const b = projectYear(p, { ...none, perSelf: 15_000 });
    expect(b.perDeduction).toBe(10_000);
    expect(b.perOverCeiling).toBe(5_000);
    expect(b.taxable).toBe(a.taxable - 10_000);
    expect(b.cafResources).toBe(a.cafResources);
  });

  it('laisse du bénéfice dans l’EURL : IS au lieu de cotisations, ressources CAF en baisse', () => {
    const a = projectYear(p, none);
    const b = projectYear(p, { ...none, retainedProfit: 20_000 });
    expect(b.corporateTax).toBe(3_000);
    expect(b.treasury).toBe(17_000);
    expect(b.remuneration).toBeCloseTo(a.remuneration - 20_000 / 1.46, 2);
    expect(b.cafResources).toBeLessThan(a.cafResources);
    expect(b.allowances!).toBeGreaterThan(a.allowances!);
  });

  it('propose le PER au plafond et la CAF sous le plafond', () => {
    // Sans PER, il faudrait laisser du bénéfice dans l'EURL pour passer sous le plafond.
    expect(projectYear(p, none).cafResources).toBeGreaterThan(80_000);
    const o = optimize(p, none, { per: true, caf: true, reserveMonths: 0 });
    expect(o.levers.perSelf).toBe(10_000);
    expect(o.levers.perCompany).toBeGreaterThan(0);
    // Le PER pro baisse assez les ressources : rien à laisser, pas d'IS.
    expect(o.projection.cafResources).toBeLessThanOrEqual(80_000);
    expect(o.levers.retainedProfit).toBe(0);
    expect(o.steps.map((x) => x.key)).toEqual(['PER', 'CAF_OK']);
    // Un bénéfice déjà laissé au-delà du nécessaire est ramené au juste nécessaire.
    const kept = optimize(p, { ...none, retainedProfit: 9_000 }, { per: true, caf: true, reserveMonths: 0 });
    expect(kept.levers.retainedProfit).toBe(0);
    // Sans l'objectif PER : juste ce qu'il faut pour passer sous le plafond.
    const caf = optimize(p, none, { per: false, caf: true, reserveMonths: 0 });
    expect(caf.steps.map((x) => x.key)).toEqual(['CAF']);
    expect(caf.projection.cafResources).toBeLessThanOrEqual(80_000);
    expect(projectYear(p, { ...none, retainedProfit: caf.levers.retainedProfit - 2 }).cafResources).toBeGreaterThan(
      80_000,
    );
  });

  it('explique les objectifs sans effet', () => {
    // Sans plafond d'avis : seul le PER pro (plafond du 154 bis) est complété.
    const o = optimize({ ...p, perCeiling: null, caf: null }, none, { per: true, caf: true, reserveMonths: 0 });
    expect(o.steps.map((x) => x.key)).toEqual(['PER', 'PER_NO_CEILING', 'CAF_UNKNOWN']);
    expect(o.levers).toEqual({ ...none, perCompany: o.levers.perCompany });
    // En entreprise individuelle, rien à compléter sans plafond.
    const ei = optimize({ ...p, selfEmployed: 60_000, perCeiling: null, caf: null }, none, {
      per: true,
      caf: false,
      reserveMonths: 0,
    });
    expect(ei.steps.map((x) => x.key)).toEqual(['PER_NO_CEILING']);
    expect(ei.levers).toEqual(none);
  });

  it('verse juste le revenu nécessaire et laisse le reste dans l’EURL', () => {
    const free = projectYear(p, none).monthly;
    const o = optimize(p, none, { per: false, caf: false, reserveMonths: 0, needMonthly: 4_000 });
    expect(free).toBeGreaterThan(4_000);
    expect(o.steps[0].key).toBe('NEED');
    expect(o.projection.monthly).toBeGreaterThanOrEqual(4_000);
    expect(o.projection.monthly).toBeLessThan(4_001);
    expect(o.projection.treasury).toBeGreaterThan(0);
  });

  it('signale un revenu nécessaire hors d’atteinte et les objectifs qu’il limite', () => {
    const o = optimize(p, none, { per: false, caf: true, reserveMonths: 0, needMonthly: 50_000 });
    expect(o.steps.map((x) => x.key)).toEqual(['CAF', 'NEED_SHORT', 'NEED_LIMITS']);
    expect(o.levers.retainedProfit).toBe(0);
  });

  it('compte les allocations perçues dans le disponible', () => {
    expect(projectYear({ ...p, received: 1_200 }, none).monthly).toBeCloseTo(
      projectYear(p, none).monthly + 100,
      6,
    );
  });

  it('compare les stratégies sur leur valeur finale et trouve le meilleur dosage', () => {
    const c = compareStrategies(p, none, { per: false, caf: true, reserveMonths: 0, needMonthly: 0 });
    expect(c.strategies.map((x) => x.key)).toEqual(['ALL_PAID', 'CAF', 'BEST']);
    expect(c.strategies[0].levers.retainedProfit).toBe(0);
    const best = c.strategies.find((x) => x.key === 'BEST')!;
    for (const x of c.strategies) expect(best.value.total).toBeGreaterThanOrEqual(x.value.total - 1);
    // Trésorerie reprise plus tard : cotisations puis impôt au taux de la reprise.
    expect(best.value.treasury).toBeCloseTo((best.projection.treasury / 1.46) * 0.89, 6);
    // Le plan du foyer (tout versé ici) est jugé comme les stratégies.
    expect(c.planned.value.total).toBeCloseTo(c.strategies[0].value.total, 6);
    expect(c.planned.levers).toEqual(none);
  });

  it('donne le revenu net et l’épargne mensuels, la réserve venant de l’épargne ou de l’EURL', () => {
    const c = compareStrategies(p, none, { per: false, caf: false, reserveMonths: 6, needMonthly: 4_000 });
    // Conjoint 20 000 € par an : il manque 4 000 − 1 666,67 € par mois, sur 6 mois.
    expect(c.reserveGap).toBeCloseTo(4_000 - 20_000 / 12, 6);
    expect(c.reserveTarget).toBeCloseTo(c.reserveGap * 6, 6);
    const all = c.strategies[0];
    expect(all.income).toBe(4_000);
    expect(all.savings).toBeCloseTo(all.projection.available / 12 - 4_000, 6);
    // Tout versé : la réserve n'est que l'épargne de l'année.
    expect(all.reserve).toBeCloseTo(all.savings * 12, 6);
    const best = c.strategies.find((x) => x.key === 'BEST')!;
    expect(best.enough && best.reserveOk).toBe(true);
    expect(best.reserve).toBeGreaterThanOrEqual(c.reserveTarget - 1);
    expect(best.reserveMonths).toBeCloseTo(best.reserve / c.reserveGap, 6);
    expect(best.projection.available).toBeGreaterThanOrEqual(48_000 - 1);
  });

  it('dose aussi les versements PER, dans le plafond, quand l’objectif PER est coché', () => {
    const goals = { per: true, caf: false, reserveMonths: 0, needMonthly: 4_000, retirementRate: 0 };
    const c = compareStrategies(p, none, goals);
    const best = c.strategies.find((x) => x.key === 'BEST')!;
    const per = best.levers.perSelf + best.levers.perPartner;
    // Sortie du PER sans impôt : verser le plus possible, dans le plafond et le nécessaire.
    expect(per).toBeGreaterThan(0);
    expect(per).toBeLessThanOrEqual(10_000);
    expect(best.enough).toBe(true);
    expect(best.perSaving).toBeGreaterThan(0);
    for (const x of c.strategies) expect(best.value.total).toBeGreaterThanOrEqual(x.value.total - 1);
    // Sans l'objectif, les versements du foyer restent tels quels.
    const off = compareStrategies(p, none, { ...goals, per: false });
    const b2 = off.strategies.find((x) => x.key === 'BEST')!;
    expect(b2.levers.perSelf + b2.levers.perPartner).toBe(0);
    expect(b2.perSaving).toBe(0);
  });

  it('trouve un partage tenable aussi en dosant le PER, même quand il est étroit', () => {
    // Pour chaque niveau de revenu nécessaire et de réserve tenable avec les versements du
    // foyer (aucun PER), le dosage du PER, qui peut descendre à 0, doit en trouver un aussi.
    for (const needMonthly of [3_000, 4_000, 5_000, 6_000, 7_000])
      for (let months = 1; months <= 24; months++) {
        const goals = { caf: false, reserveMonths: months, needMonthly };
        const fixed = compareStrategies(p, none, { ...goals, per: false });
        if (fixed.best === null) break;
        const dosed = compareStrategies(p, none, { ...goals, per: true });
        expect({ needMonthly, months, best: dosed.best }).toEqual({ needMonthly, months, best: 'BEST' });
      }
  });

  it('estime le plafond PER : report de N − 1 et 10 % des revenus, bornés par le PASS', () => {
    const e = estimatePerCeiling({ previousCeiling: 12_000, previousPer: 2_000, incomes: [60_000, 10_000], pass: 48_000 });
    // Report 10 000 ; toi 6 000 ; conjoint 1 000 relevé au minimum de 4 800.
    expect(e).toEqual({ carry: 10_000, fresh: 10_800, total: 20_800, carryKnown: true });
    const big = estimatePerCeiling({ previousCeiling: null, previousPer: 0, incomes: [500_000], pass: 48_000 });
    expect(big).toEqual({ carry: 0, fresh: 38_400, total: 38_400, carryKnown: false });
    expect(passOf(2026)).toBe(48_060);
    expect(passOf(2030)).toBe(48_060);
  });

  it('retire le coût du blocage à la valeur du PER et donne l’économie des derniers euros', () => {
    const levers = { ...none, perSelf: 5_000 };
    const r = projectYear(p, levers);
    const r0 = projectYear(p, none);
    const v = finalValue(r, 0.46, { payout: 0.11, retirement: 0.11, lock: 0.2 });
    expect(v.per).toBeCloseTo(5_000 * 0.89 * 0.8, 6);
    const last = perLast(p, levers);
    expect(last.perLastAmount).toBe(1_000);
    const saved = projectYear(p, { ...levers, perSelf: 4_000 }).incomeTax - r.incomeTax;
    expect(last.perLastRate).toBeCloseTo(saved / 1_000, 9);
    const next = perLast(p, none);
    expect(next.perLastRate).toBeNull();
    expect(next.perNextAmount).toBe(1_000);
    expect(next.perNextRate).toBeCloseTo(
      // EURL : les premiers euros iraient sur le PER pro.
      (r0.incomeTax - projectYear(p, { ...none, perCompany: 1_000 }).incomeTax) / 1_000,
      9,
    );
    // Un blocage coûteux fait verser moins sur le PER.
    const goals = { per: true, caf: false, reserveMonths: 0, needMonthly: 4_000 };
    const per = (lockRate: number) => {
      const c = compareStrategies(p, none, { ...goals, lockRate });
      const b = c.strategies.find((x) => x.key === 'BEST')!;
      return b.levers.perCompany + b.levers.perSelf + b.levers.perPartner;
    };
    expect(per(0.5)).toBeLessThanOrEqual(per(0));
  });

  it('garde une marge de sécurité sous le plafond CAF', () => {
    const goals = { per: false, caf: true, reserveMonths: 0, needMonthly: 0 };
    const caf = (cafMargin: number) =>
      compareStrategies(p, none, { ...goals, cafMargin }).strategies.find((x) => x.key === 'CAF')!;
    expect(caf(0).projection.cafResources).toBeGreaterThan(80_000 - 2);
    const safe = caf(2_000);
    expect(safe.projection.cafResources).toBeLessThanOrEqual(78_000);
    expect(safe.projection.cafResources).toBeGreaterThan(78_000 - 2);
    // Les allocations affichées restent celles des vrais plafonds (taux plein).
    expect(safe.projection.allowances).toBe(700 * 12);
    const best = compareStrategies(p, none, { ...goals, cafMargin: 2_000 }).strategies.find(
      (x) => x.key === 'BEST',
    )!;
    expect(best.projection.cafResources <= 78_000 || best.projection.cafResources > 80_000).toBe(true);
  });

  it('calcule le plafond PER du gérant (154 bis)', () => {
    expect(companyPerCeiling(80_000, 48_000)).toBeCloseTo(8_000 + 0.15 * 32_000, 6);
    expect(companyPerCeiling(10_000, 48_000)).toBe(4_800);
    expect(companyPerCeiling(1_000_000, 48_000)).toBeCloseTo(0.1 * 384_000 + 0.15 * 336_000, 6);
  });

  it('prend le PER payé par l’EURL sur la rémunération : impôt et ressources CAF baissent', () => {
    const company = { ...p, pass: 48_000 };
    const levers = { ...none, perCompany: 5_000 };
    const base = projectYear(company, none);
    const r = projectYear(company, levers);
    // Même coût pour l'EURL : la rémunération versée baisse du PER, les cotisations non.
    expect(r.remuneration).toBeCloseTo(base.remuneration - 5_000, 6);
    expect(r.contributions).toBeCloseTo(base.contributions, 6);
    expect(r.companyPer).toBe(5_000);
    expect(r.companyPerCeiling).toBeGreaterThan(5_000);
    // Le PER ne sort pas du foyer : le disponible baisse de la rémunération en moins,
    // moins l'impôt économisé.
    expect(r.available).toBeCloseTo(base.available - 5_000 + (base.incomeTax - r.incomeTax), 6);
    // Ressources CAF : 90 % du PER en moins (abattement de 10 %).
    expect(base.cafResources - r.cafResources).toBeCloseTo(4_500, 0);
    // PER personnel : les ressources CAF ne bougent pas.
    expect(projectYear(p, { ...none, perSelf: 5_000 }).cafResources).toBeCloseTo(base.cafResources, 6);
    // Les deux ensemble : chacun selon sa règle.
    const both = projectYear(company, { ...none, perCompany: 5_000, perSelf: 3_000 });
    expect(both.per).toBe(8_000);
    expect(both.cafResources).toBeCloseTo(r.cafResources, 6);
    expect(both.perDeduction).toBe(3_000);
    // Au-delà du plafond du 154 bis, l'excédent reste imposable.
    const over = projectYear(company, { ...none, perCompany: r.companyPerCeiling! + 1_000 });
    expect(over.perOverCeiling).toBeCloseTo(1_000, 6);
  });

  it('dose le PER payé par l’EURL jusqu’au plafond du 154 bis', () => {
    const company = { ...p, perCeiling: null, pass: 48_000 };
    const o = optimize(company, none, { per: true, caf: false, reserveMonths: 0 });
    expect(o.steps[0].key).toBe('PER');
    expect(o.levers.perCompany).toBe(Math.floor(projectYear(company, none).companyPerCeiling!));
    expect(o.levers.perSelf).toBe(0);
    const c = compareStrategies(company, none, { per: true, caf: false, reserveMonths: 0, lockRate: 0 });
    const best = c.strategies.find((x) => x.key === 'BEST')!;
    expect(best.levers.perCompany).toBeGreaterThan(0);
    // Avec le plafond de l'avis : le PER pro d'abord, puis le PER personnel.
    const both = optimize({ ...company, perCeiling: 4_000 }, none, { per: true, caf: false, reserveMonths: 0 });
    expect(both.levers.perCompany).toBe(o.levers.perCompany);
    expect(both.levers.perSelf).toBe(4_000);
  });

  it('signale une réserve sans revenu nécessaire, ou hors d’atteinte', () => {
    const a = compareStrategies(p, none, { per: false, caf: false, reserveMonths: 3, needMonthly: 0 });
    expect(a.notes.map((x) => x.key)).toContain('RESERVE_NO_NEED');
    const b = compareStrategies(p, none, { per: false, caf: false, reserveMonths: 24, needMonthly: 6_000 });
    expect(b.notes.map((x) => x.key)).toContain('RESERVE_IMPOSSIBLE');
    expect(b.best).toBeNull();
  });
});

describe('assurance vie payée par l’EURL', () => {
  // 2027 : 138 000 € de CA, 9 095 € de charges (assurance vie retirée), 260 € laissés,
  // PER pro 8 771 €, assurance vie 1 200 €.
  const r = remuneration(138_000, 9_095, 0.46, 260, 8_771, 1_200);

  it('la compte en rémunération : cotisations dessus, imposable', () => {
    expect(Math.round(r.contributions)).toBe(40_532);
    expect(Math.round(r.net)).toBe(79_342);
    expect(r.companyLifeInsurance).toBe(1_200);
  });

  it('la verse à l’assureur, pas sur ton compte', () => {
    expect(Math.round(r.paid)).toBe(78_142);
    // En charge, la rémunération versée serait de 78 520 € : 378 € de cotisations en plus.
    const charged = remuneration(138_000, 10_295, 0.46, 260, 8_771);
    expect(Math.round(charged.paid)).toBe(78_520);
  });

  it('sort du compte de l’EURL chaque mois, à part de la rémunération', () => {
    const c = cashFlow({
      year: 2027,
      openingCash: 0,
      invoices: [],
      charges: [],
      pay: 0,
      companyPer: 0,
      companyLifeInsurance: 1_200,
      contributions: 0,
      corporateTax: 0,
      corporateTaxPrevious: 0,
      corporateTaxBeforePrevious: 0,
    });
    expect(c.months.every((m) => m.companyLifeInsurance === 100)).toBe(true);
    expect(c.closing).toBe(-1_200);
  });
});

describe('trésorerie mois par mois', () => {
  const base = {
    year: 2027,
    openingCash: 10_000,
    invoices: [],
    charges: [],
    pay: 0,
    companyPer: 0,
    contributions: 0,
    corporateTax: 0,
    corporateTaxPrevious: 0,
    corporateTaxBeforePrevious: 0,
  };

  it('encaisse à 30 jours le travail du mois M en M + 2, chaque mois', () => {
    const c = cashFlow({
      ...base,
      invoices: [
        // Octobre 2026 : facture le 1er novembre, payée en décembre (avant l'année).
        { year: 2026, month: 10, amount: 500, paymentDays: 30 },
        // Novembre et décembre 2026 : payés en janvier et février.
        { year: 2026, month: 11, amount: 1_000, paymentDays: 30 },
        { year: 2026, month: 12, amount: 2_000, paymentDays: 30 },
        // Janvier et février (mois court) : mars et avril, pas tous deux en mars.
        { year: 2027, month: 1, amount: 4_000, paymentDays: 30 },
        { year: 2027, month: 2, amount: 4_000, paymentDays: 30 },
        // Novembre et décembre : payés l'année suivante, restent à encaisser.
        { year: 2027, month: 11, amount: 8_000, paymentDays: 30 },
        { year: 2027, month: 12, amount: 8_000, paymentDays: 30 },
      ],
    });
    expect(c.months.slice(0, 4).map((m) => m.receipts)).toEqual([1_000, 2_000, 4_000, 4_000]);
    // Chaque encaissement garde le mois du travail payé.
    expect(c.months[1].receiptsFrom).toEqual([{ year: 2026, month: 12, amount: 2_000 }]);
    expect(c.months[3].receiptsFrom).toEqual([{ year: 2027, month: 2, amount: 4_000 }]);
    expect(c.receivables).toBe(16_000);
    expect(c.closing).toBe(21_000);
  });

  it('compte le délai en mois de 30 jours', () => {
    expect(cashMonth(2027, 1, 0)).toEqual({ year: 2027, month: 2 });
    expect(cashMonth(2027, 1, 45)).toEqual({ year: 2027, month: 3 });
    expect(cashMonth(2027, 1, 60)).toEqual({ year: 2027, month: 4 });
    expect(cashMonth(2027, 12, 30)).toEqual({ year: 2028, month: 2 });
  });

  it('paie une charge datée en une fois, les autres par douzièmes', () => {
    const c = cashFlow({
      ...base,
      charges: [
        { amount: 1_200 },
        { amount: 600, month: 12 },
      ],
    });
    expect(c.months[0].charges).toBe(100);
    expect(c.months[11].charges).toBe(700);
    expect(c.closing).toBe(10_000 - 1_800);
  });

  it('verse des acomptes d’IS sur l’exercice précédent au-delà de 3 000 €, et son solde en mai', () => {
    const c = cashFlow({ ...base, corporateTax: 6_000, corporateTaxPrevious: 4_000, corporateTaxBeforePrevious: 2_000 });
    expect([3, 6, 9, 12].map((m) => c.months[m - 1].corporateTax)).toEqual([1_000, 1_000, 1_000, 1_000]);
    // Pas d'acompte pendant N − 1 (IS de N − 2 sous le seuil) : tout l'IS de N − 1 en mai.
    expect(c.months[4].corporateTax).toBe(4_000);
    expect(c.corporateTaxDue).toBe(2_000);
  });

  it('sans acompte sous le seuil : l’IS de l’exercice est payé en mai suivant', () => {
    const c = cashFlow({ ...base, corporateTax: 2_500, corporateTaxPrevious: 2_000 });
    expect(c.months.filter((m) => m.corporateTax).map((m) => m.month)).toEqual([5]);
    expect(c.corporateTaxDue).toBe(2_500);
  });

  it('reporte la rémunération sous le seuil puis la rattrape, sans changer le total', () => {
    const invoices = [
      { year: 2026, month: 11, amount: 0, paymentDays: 30 },
      { year: 2027, month: 1, amount: 12_000, paymentDays: 30 },
      { year: 2027, month: 2, amount: 12_000, paymentDays: 30 },
    ];
    // 2 000 € de rémunération par mois ; rien n'arrive avant mars, 12 000 € en mars et en avril.
    const c = cashFlow({ ...base, openingCash: 3_000, pay: 24_000, invoices, floor: 500 });
    // Février : 500 € versés (1 500 € reportés), rattrapés en mars avec la paie du mois.
    expect(c.months.slice(0, 5).map((m) => Math.round(m.pay))).toEqual([2_000, 500, 3_500, 2_000, 2_000]);
    expect(Math.min(...c.months.map((m) => m.balance))).toBeGreaterThanOrEqual(500 - 1e-9);
    expect(c.months.reduce((s, m) => s + m.pay, 0)).toBeCloseTo(24_000, 6);
    expect(c.payDeferred).toBe(0);
    // Rien n'arrive de l'année : tout reste dû au 31 décembre.
    const dry = cashFlow({ ...base, openingCash: 0, pay: 24_000, floor: 0 });
    expect(dry.months.every((m) => m.pay === 0)).toBe(true);
    expect(dry.payDeferred).toBe(24_000);
    // Sans seuil : rémunération lissée, rien de reporté.
    const smooth = cashFlow({ ...base, openingCash: 3_000, pay: 24_000, invoices });
    expect(smooth.months.every((m) => m.pay === 2_000)).toBe(true);
    expect(smooth.payDeferred).toBe(0);
  });

  it('puise dans la réserve pour verser le minimum, sans passer sous zéro, puis la reconstitue', () => {
    const invoices = [
      { year: 2027, month: 1, amount: 2_250, paymentDays: 30 },
      { year: 2027, month: 2, amount: 30_000, paymentDays: 30 },
    ];
    // Réserve de 3 000 € ; 2 000 € par mois ; janvier et février sans encaissement.
    const o = { ...base, openingCash: 5_000, pay: 24_000, invoices, floor: 3_000 };
    const strict = cashFlow(o);
    expect(strict.months.slice(0, 2).map((m) => Math.round(m.pay))).toEqual([2_000, 0]);
    const eased = cashFlow({ ...o, minPay: 1_500 });
    // Février sans encaissement est anticipé : janvier ne verse que le minimum, pour que
    // février le verse aussi ; la réserve n'est entamée que de 1 000 € (3 000 → 2 000 €).
    expect(eased.months.slice(0, 2).map((m) => Math.round(m.pay))).toEqual([1_500, 1_500]);
    expect(eased.months[1].balance).toBe(2_000);
    // Mars : 2 250 € encaissés, la réserve se reconstitue avant tout rattrapage.
    expect(Math.round(eased.months[2].pay)).toBe(1_500);
    expect(eased.months[2].balance).toBe(2_750);
    // Jamais sous zéro, même si le minimum n'est pas atteignable.
    const dry = cashFlow({ ...o, openingCash: 1_000, invoices: [], minPay: 1_500 });
    expect(dry.months[0].pay).toBe(1_000);
    expect(Math.min(...dry.months.map((m) => m.balance))).toBe(0);
  });

  it('anticipe un creux à venir au plus tard, pour garder la réserve', () => {
    // 4 000 € encaissés par mois, sauf septembre et octobre ; 3 900 € de rémunération par mois.
    const invoices = Array.from({ length: 12 }, (_, k) => ({
      year: k < 2 ? 2026 : 2027,
      month: k < 2 ? 11 + k : k - 1,
      amount: k === 8 || k === 9 ? 0 : 4_000,
      paymentDays: 30,
    }));
    const c = cashFlow({ ...base, openingCash: 3_000, pay: 46_800, invoices, floor: 3_000, minPay: 2_000 });
    // Septembre et octobre versent le minimum sans entamer la réserve.
    expect(Math.min(...c.months.map((m) => m.balance))).toBeGreaterThanOrEqual(3_000 - 1e-9);
    expect(c.months.slice(8, 10).map((m) => m.pay)).toEqual([2_000, 2_000]);
    // La baisse tombe le plus tard possible : versé jusqu'en juin, réduit en juillet et août.
    expect(c.months.slice(0, 6).every((m) => m.pay === 3_900)).toBe(true);
    expect(c.months.slice(6, 8).reduce((t, m) => t + m.pay, 0)).toBe(4_600);
  });

  it('verse d’abord le reste de la rémunération N − 1, sur les factures de fin N − 1', () => {
    const invoices = [
      // Novembre et décembre 2026 : encaissés en janvier et février 2027.
      { year: 2026, month: 11, amount: 6_000, paymentDays: 30 },
      { year: 2026, month: 12, amount: 6_000, paymentDays: 30 },
    ];
    const o = { ...base, openingCash: 0, pay: 24_000, invoices, floor: 0, previousPay: 8_000 };
    const c = cashFlow(o);
    // Plus rien n'arrive ensuite : l'argent est gardé pour les mois suivants, 2 000 € par mois,
    // imputés d'abord sur 2026.
    expect(c.months.slice(0, 7).map((m) => m.pay)).toEqual([2_000, 2_000, 2_000, 2_000, 2_000, 2_000, 0]);
    expect(c.months.slice(0, 5).map((m) => m.previousPay)).toEqual([2_000, 2_000, 2_000, 2_000, 0]);
    expect(c.previousPayLeft).toBe(0);
    // 2027 : 4 000 € versés sur 24 000 €, le reste attend les factures suivantes.
    expect(c.payDeferred).toBe(20_000);
    // Sans encaissement, le reste de 2026 est toujours dû au 31 décembre.
    const dry = cashFlow({ ...o, invoices: [] });
    expect(dry.previousPayLeft).toBe(8_000);
    expect(dry.payDeferred).toBe(24_000);
  });

  it('ne compte rien avant l’ouverture du compte, et y encaisse ce qui était dû', () => {
    const c = cashFlow({
      ...base,
      openingCash: 1_000,
      pay: 14_000,
      contributions: 7_000,
      charges: [{ amount: 700 }, { amount: 300, month: 2 }],
      invoices: [
        // Payé en mai, avant l'ouverture : encaissé en juin.
        { year: 2027, month: 3, amount: 5_000, paymentDays: 30 },
        { year: 2027, month: 6, amount: 9_000, paymentDays: 30 },
      ],
      startMonth: 6,
    });
    expect(c.months.slice(0, 5).every((m) => !m.active && m.pay === 0 && m.charges === 0)).toBe(true);
    expect(c.months.slice(0, 5).every((m) => m.balance === 1_000)).toBe(true);
    // Sept mois ouverts : 2 000 € de rémunération, 1 000 € de cotisations, 100 € de charges.
    expect(c.months[5]).toMatchObject({ active: true, pay: 2_000, contributions: 1_000 });
    // La charge de février tombe à l'ouverture.
    expect(c.months[5].charges).toBe(400);
    expect(c.months[5].receipts).toBe(5_000);
    expect(c.months[7].receipts).toBe(9_000);
    expect(c.lowest.month).toBeGreaterThanOrEqual(6);
  });

  it('prend les prélèvements URSSAF saisis, sinon lisse et ajoute la régularisation', () => {
    const debits = [0, 0, 0, 0, 0, 0, 0, 0, 0, 663, 783, 665];
    const real = cashFlow({ ...base, contributions: 12_000, contributionDebits: debits, contributionsCatchUp: 4_000 });
    expect(real.months.map((m) => m.contributions)).toEqual(debits);
    // Sans prélèvements saisis : 1 000 € par mois, plus 1 500 € de juillet à septembre.
    const smooth = cashFlow({ ...base, contributions: 12_000, contributionsCatchUp: 4_500 });
    expect(smooth.months.map((m) => m.contributions)).toEqual([
      ...Array(6).fill(1_000),
      ...Array(3).fill(2_500),
      ...Array(3).fill(1_000),
    ]);
    // Compte ouvert en octobre : ce qui était prélevé avant l'est à l'ouverture.
    const late = cashFlow({ ...base, startMonth: 10, contributionDebits: [0, 0, 0, 0, 0, 0, 0, 0, 300, 663, 783, 665] });
    expect(late.months.slice(8).map((m) => m.contributions)).toEqual([0, 963, 783, 665]);
  });

  it('prend le montant de chaque mois d’une charge qui varie', () => {
    const months = [100, 120, 90, 100, 100, 100, 100, 100, 100, 100, 100, 500];
    const c = cashFlow({ ...base, charges: [{ amount: 1_610, months }] });
    expect(c.months.map((m) => m.charges)).toEqual(months);
  });

  it('prend la rémunération réellement versée, et calcule les autres mois', () => {
    const invoices = [{ year: 2026, month: 12, amount: 30_000, paymentDays: 30 }];
    // 2 000 € par mois dus ; janvier : 500 € versés, février : rien saisi.
    const payments = [500, null, null, null, null, null, null, null, null, null, null, null];
    const c = cashFlow({ ...base, openingCash: 0, pay: 24_000, invoices, floor: 0, payments });
    expect(c.months[0]).toMatchObject({ pay: 500, payEntered: true });
    // Le reste de l'année (23 500 €) est réparti sur les 11 autres mois.
    expect(c.months[1]).toMatchObject({ pay: 23_500 / 11, payEntered: false });
    expect(c.base.pay).toBe(23_500 / 11);
    expect(c.payDeferred).toBeCloseTo(0, 6);
    // Versé en trop : les autres mois se partagent le reste, jamais de rémunération négative.
    const over = cashFlow({ ...base, pay: 12_000, floor: 0, payments: [3_000, ...Array(11).fill(null)] });
    expect(over.months.slice(0, 3).map((m) => m.pay)).toEqual([3_000, 9_000 / 11, 9_000 / 11]);
    const beyond = cashFlow({ ...base, pay: 12_000, floor: 0, payments: [13_000, ...Array(11).fill(null)] });
    expect(beyond.months.slice(1).every((m) => m.pay === 0)).toBe(true);
    expect(beyond.payDeferred).toBe(-1_000);
  });

  it('garde les mois écoulés figés et répartit le reste de l’année sur les autres', () => {
    // Plan de départ : 60 000 € de rémunération, 6 000 € de PER pro, 24 000 € de cotisations.
    const plan = { ...base, openingCash: 100_000, floor: 0, pay: 60_000, companyPer: 6_000, contributions: 24_000 };
    const before = cashFlow(plan);
    const frozen = {
      month: 2,
      pay: before.months.slice(0, 2).map((m) => m.pay),
      companyPer: before.months.slice(0, 2).map((m) => m.companyPer),
      contributions: before.months.slice(0, 2).map((m) => m.contributions),
      perPersonal: [0, 0],
    };
    // Réoptimisation en mars : 12 000 € de plus laissés dans l'EURL, PER pro porté à 9 000 €.
    const after = cashFlow({ ...plan, pay: 48_000, companyPer: 9_000, contributions: 19_200, frozen });
    // Janvier et février ne bougent pas.
    expect(after.months.slice(0, 2).map((m) => [m.pay, m.companyPer, m.contributions])).toEqual([
      [5_000, 500, 2_000],
      [5_000, 500, 2_000],
    ]);
    expect(after.months.slice(0, 2).map((m) => m.balance)).toEqual(before.months.slice(0, 2).map((m) => m.balance));
    expect(after.months[0].frozen).toBe(true);
    expect(after.months[2].frozen).toBe(false);
    // Mars à décembre : le total moins ce qui est passé, sur 10 mois.
    expect(after.base).toEqual({ pay: 3_800, companyPer: 800, contributions: 1_520 });
    expect(after.months[2]).toMatchObject({ pay: 3_800, companyPer: 800, contributions: 1_520 });
    expect(after.months.reduce((t, m) => t + m.pay, 0)).toBeCloseTo(48_000, 6);
    expect(after.months.reduce((t, m) => t + m.companyPer, 0)).toBeCloseTo(9_000, 6);
    // Un versement réel saisi l'emporte sur le mois figé.
    const paid = cashFlow({ ...plan, pay: 48_000, frozen, payments: [4_000, ...Array(11).fill(null)] });
    expect(paid.months[0]).toMatchObject({ pay: 4_000, payEntered: true });
    expect(paid.base.pay).toBe(3_900);
    // Le PER pro saisi aussi.
    const per = cashFlow({ ...plan, companyPerPayments: [0, 0, ...Array(10).fill(null)] });
    expect(per.months.slice(0, 3).map((m) => m.companyPer)).toEqual([0, 0, 600]);
    expect(per.months[0].companyPerEntered).toBe(true);
    // L'assurance vie payée par l'EURL aussi : 400 € commencés en septembre, 100 € par mois.
    const life = cashFlow({
      ...plan,
      startMonth: 6,
      companyLifeInsurance: 400,
      companyLifeInsurancePayments: [...Array(5).fill(null), 0, 0, 0, ...Array(4).fill(null)],
    });
    expect(life.months.map((m) => m.companyLifeInsurance)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 100, 100, 100, 100]);
    expect(life.months[6].companyLifeInsuranceEntered).toBe(true);
    // Sans versement saisi : réparti sur les mois où le compte est ouvert.
    const spreadLife = cashFlow({ ...plan, startMonth: 6, companyLifeInsurance: 400 });
    expect(spreadLife.months[11].companyLifeInsurance).toBeCloseTo(400 / 7, 6);
  });

  it('compte les mois clos d’une année', () => {
    const now = new Date(Date.UTC(2027, 2, 15));
    expect(closedMonths(2027, now)).toBe(2);
    expect(closedMonths(2026, now)).toBe(12);
    expect(closedMonths(2028, now)).toBe(0);
  });

  it('garde de quoi payer les mois suivants avant de rattraper (régularisation URSSAF)', () => {
    // 8 000 € encaissés en janvier, puis 1 000 € par mois ; 1 000 € de rémunération par mois.
    const invoices = [
      { year: 2026, month: 11, amount: 8_000, paymentDays: 30 },
      ...Array.from({ length: 11 }, (_, k) => ({
        year: k === 0 ? 2026 : 2027,
        month: k === 0 ? 12 : k,
        amount: 1_000,
        paymentDays: 30,
      })),
    ];
    const c = cashFlow({
      ...base,
      openingCash: 0,
      pay: 12_000,
      invoices,
      floor: 0,
      previousPay: 5_000,
      contributionsCatchUp: 3_000,
    });
    // Janvier : le mois et 4 000 € de rattrapage ; 3 000 € gardés pour juillet à septembre.
    expect(c.months[0].pay).toBe(5_000);
    expect(c.months.map((m) => m.pay).slice(1)).toEqual(Array(11).fill(1_000));
    expect(c.payDeferred).toBe(1_000);
  });

  it('ne verse rien avant l’ouverture du compte, même un rattrapage', () => {
    // Tous les mois ouverts saisis, sous le total de l'année : le reste est à rattraper.
    const payments = [null, null, null, null, null, 0, 0, 1_000, 1_000, 1_000, 1_000, 1_000];
    // Travail de juin encaissé en août : les mois suivants sont couverts, l'apport paraît libre.
    const invoices = [{ year: 2027, month: 6, amount: 10_000, paymentDays: 30 }];
    const c = cashFlow({ ...base, openingCash: 500, pay: 12_000, floor: 0, startMonth: 6, payments, invoices });
    expect(c.months.slice(0, 5).map((m) => m.pay)).toEqual([0, 0, 0, 0, 0]);
    expect(c.payDeferred).toBe(7_000);
    expect(c.closing).toBe(5_500);
  });

  it('trouve le mois où le compte est au plus bas', () => {
    const c = cashFlow({
      ...base,
      openingCash: 3_000,
      pay: 12_000,
      invoices: [{ year: 2027, month: 2, amount: 10_000, paymentDays: 30 }],
    });
    // 1 000 € versés par mois ; le travail de février est encaissé en avril.
    expect(c.lowest).toEqual({ month: 3, balance: 0 });
    expect(c.months[3].balance).toBe(9_000);
  });
});

describe('dividendes', () => {
  const eurl = { legalForm: 'EURL' as const, capital: 100, currentAccount: 0, progressive: false, socialRate: 0.46, year: 2026 };

  it('EURL : cotisations TNS au-delà de 10 % du capital et du compte courant, payées par la société', () => {
    const d = dividendTax({ ...eurl, gross: 10_000 });
    expect(d.threshold).toBe(10);
    expect(d.excess).toBe(9_990);
    expect(d.contributions).toBeCloseTo(9_990 * 0.46, 6);
    // Prélèvements sociaux sur les 10 premiers euros seulement ; acompte de 12,8 % sur tout.
    expect(d.socialLevies).toBeCloseTo(10 * 0.186, 6);
    expect(d.withheld).toBe(1_280);
    expect(d.flatTax).toBe(1_280);
    expect(d.received).toBeCloseTo(10_000 - 1.86 - 1_280, 6);
  });

  it('EURL : un compte courant relève le seuil', () => {
    const d = dividendTax({ ...eurl, gross: 10_000, currentAccount: 50_000 });
    expect(d.threshold).toBe(5_010);
    expect(d.excess).toBe(4_990);
  });

  it('SASU : jamais de cotisations, prélèvements sociaux sur tout (17,2 % avant 2026)', () => {
    const d = dividendTax({ ...eurl, legalForm: 'SASU', gross: 10_000 });
    expect(d.threshold).toBeNull();
    expect(d.contributions).toBe(0);
    expect(d.socialLevies).toBeCloseTo(1_860, 6);
    expect(d.cafResources).toBe(10_000);
    expect(dividendTax({ ...eurl, legalForm: 'SASU', gross: 10_000, year: 2025 }).socialLevies).toBeCloseTo(1_720, 6);
  });

  it('au barème : abattement de 40 %, CSG déductible, acompte retenu quand même', () => {
    const d = dividendTax({ ...eurl, legalForm: 'SASU', gross: 10_000, progressive: true });
    expect(d.flatTax).toBe(0);
    expect(d.taxable).toBe(6_000);
    expect(d.deductible).toBeCloseTo(680, 6);
    expect(d.withheld).toBe(1_280);
    expect(d.cafResources).toBe(6_000);
  });

  // Chiffres fictifs : SASU, couple, 2 parts, 2 enfants.
  const none = {
    perSelf: 0, perPartner: 0, perCompany: 5_000, retainedProfit: 0, otherReductions: 0, donations: 0,
    donationsAid: 0, college: 0, highSchool: 0, higherEducation: 0, homeHelp: 0, childcare: 0, childcareKids: 0,
  };
  const p = {
    revenue: 100_000, charges: 10_000, socialRate: 0.8, tax, couple: true, parts: 3, partnerIncome: 20_000,
    selfEmployed: null, children: 2, caf: { full: 150, ceilings: { tier1: 80_000, tier2: 106_000 } },
    perCeiling: 10_000, companyPerAllowed: false,
  };

  it('ajoute au foyer le dividende net, son impôt forfaitaire et ses ressources CAF', () => {
    const d = dividendTax({ ...eurl, legalForm: 'SASU', gross: 20_000 });
    const a = projectYear(p, none);
    const b = projectYear({ ...p, dividends: d }, none);
    expect(b.dividends).toBeCloseTo(20_000 - 3_720, 6);
    expect(b.incomeTax).toBe(a.incomeTax + 2_560);
    expect(b.taxable).toBe(a.taxable);
    expect(b.cafResources).toBeCloseTo(a.cafResources + 20_000, 6);
    expect(b.available).toBeCloseTo(a.available + 20_000 - 3_720 - 2_560, 6);
  });

  it('au barème, les fait entrer dans le revenu imposable', () => {
    const d = dividendTax({ ...eurl, legalForm: 'SASU', gross: 20_000, progressive: true });
    const a = projectYear(p, none);
    const b = projectYear({ ...p, dividends: d }, none);
    expect(b.taxable).toBeCloseTo(a.taxable + 12_000 - 1_360, 6);
  });

  it('compte le net à payer du conjoint dans le disponible, le net imposable dans l’impôt', () => {
    const a = projectYear(p, none);
    const b = projectYear({ ...p, partnerNet: 19_300 }, none);
    expect(b.incomeTax).toBe(a.incomeTax);
    expect(b.cafResources).toBe(a.cafResources);
    expect(b.available).toBeCloseTo(a.available - 700, 6);
  });

  it('SASU : pas de PER pro déduit de la rémunération (154 bis réservé au TNS)', () => {
    const r = projectYear(p, none);
    expect(r.companyPer).toBe(0);
    expect(r.companyPerCeiling).toBeNull();
  });

  it('sortent du compte de la société le mois du versement', () => {
    const c = cashFlow({
      year: 2027, openingCash: 30_000, invoices: [], charges: [], pay: 0, companyPer: 0, contributions: 0,
      corporateTax: 0, corporateTaxPrevious: 0, corporateTaxBeforePrevious: 0,
      dividends: [null, null, null, null, null, null, 20_000, null, null, null, null, null],
    });
    expect(c.months[6].dividends).toBe(20_000);
    expect(c.months[6].balance).toBe(10_000);
    expect(c.closing).toBe(10_000);
  });
});

describe('société à l’IR', () => {
  const none = {
    perSelf: 0, perPartner: 0, perCompany: 0, retainedProfit: 0, otherReductions: 0, donations: 0,
    donationsAid: 0, college: 0, highSchool: 0, higherEducation: 0, homeHelp: 0, childcare: 0, childcareKids: 0,
  };
  const p = {
    revenue: 100_000, charges: 10_000, socialRate: 0.46, tax, couple: true, parts: 3, partnerIncome: 20_000,
    selfEmployed: null, children: 2, caf: { full: 150, ceilings: { tier1: 80_000, tier2: 106_000 } },
    perCeiling: 10_000, levyRate: 0.186,
  };

  it('EURL à l’IR : tout le bénéfice imposé sans abattement, rien laissé, pas d’IS', () => {
    const is = projectYear(p, none);
    const r = projectYear({ ...p, ir: true }, { ...none, retainedProfit: 20_000 });
    expect(r.retained).toBe(0);
    expect(r.corporateTax).toBe(0);
    expect(r.remuneration).toBeCloseTo(90_000 / 1.46, 6);
    // Le bénéfice perd l'abattement de 10 % : revenu imposable et ressources CAF plus hauts.
    expect(r.taxable).toBeCloseTo(is.taxable + is.remuneration * 0.1, 0);
    expect(r.cafResources).toBeGreaterThan(is.cafResources);
  });

  it('SASU à l’IR : le bénéfice laissé est imposé chez toi, avec les prélèvements sociaux', () => {
    const sasu = { ...p, socialRate: 0.8, companyPerAllowed: false, ir: true };
    const a = projectYear(sasu, none);
    const b = projectYear(sasu, { ...none, retainedProfit: 18_000 });
    expect(b.corporateTax).toBe(0);
    expect(b.treasury).toBe(18_000);
    expect(b.treasuryTaxed).toBe(true);
    expect(b.quotaLevies).toBeCloseTo(18_000 * 0.186, 6);
    expect(b.taxable).toBeCloseTo(a.taxable - (a.remuneration - b.remuneration) * 0.9 + 18_000, 0);
    expect(b.cafResources).toBeCloseTo(a.cafResources - (a.remuneration - b.remuneration) * 0.9 + 18_000, 0);
    // Déjà imposée, la trésorerie compte pour elle-même dans la valeur finale.
    expect(finalValue(b, 0.8, { payout: 0.11, retirement: 0.11 }).treasury).toBe(18_000);
  });

  it('pas de dividendes à l’IR : le bénéfice est déjà imposé', () => {
    const d = dividendTax({ gross: 10_000, legalForm: 'SASU', capital: 0, currentAccount: 0, progressive: false, socialRate: 0.8, year: 2026 });
    const r = projectYear({ ...p, companyPerAllowed: false, ir: true, dividends: d }, none);
    expect(r.dividends).toBe(0);
  });

  it('EURL à l’IR : le plafond CAF se calcule sur le bénéfice sans abattement', () => {
    const o = { charges: 10_000, socialRate: 0.46, partnerIncome: 20_000, allowance: tax.allowance };
    expect(maxRevenueUnder(80_000, { ...o, ownFree: true })).toBeLessThan(maxRevenueUnder(80_000, o));
  });
});
