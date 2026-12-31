import { OUTSIDE, defaultCategory, defaultRules, maskMemo, merchantOf, parseOfx, purchaseDay } from './bank.js';
import { TO_CLASSIFY, categoryTotals, categoryYear, sumCategories } from './budget.js';
import { SAMPLE_OFX } from '../../test/bank-sample.js';


describe('relevé OFX', () => {
  it('lit les opérations, en SGML', () => {
    const ops = parseOfx(SAMPLE_OFX);
    expect(ops).toHaveLength(6);
    expect(ops[0]).toEqual({
      fitid: '20261202_-52.30_CARTE_1',
      posted: '2026-12-02',
      amount: -52.3,
      name: 'CARTE X1234 29/11',
      memo: 'CARTE X1234 29/11 CARREFOUR VILLIERS 12345678901 PAIEMENT',
    });
    // Virgule décimale acceptée.
    expect(ops[5].amount).toBe(12.5);
  });

  it('lit aussi le XML (OFX 2) et refuse un autre fichier', () => {
    const xml =
      '<?xml version="1.0"?><OFX><STMTTRN><DTPOSTED>20260105</DTPOSTED><TRNAMT>-4.20</TRNAMT><FITID>A1</FITID><NAME>BOULANGERIE &amp; CO</NAME></STMTTRN></OFX>';
    expect(parseOfx(xml)).toEqual([{ fitid: 'A1', posted: '2026-01-05', amount: -4.2, name: 'BOULANGERIE & CO', memo: '' }]);
    expect(() => parseOfx('date;montant\n2026-01-01;-3')).toThrow(/pas un relevé OFX/);
    expect(() => parseOfx('<OFX><STMTTRN><TRNAMT>-3</STMTTRN></OFX>')).toThrow(/n° 1 illisible/);
  });
});

describe('classement automatique affiché', () => {
  it('décrit les mots-clés sans leur syntaxe, dans l’ordre où ils s’appliquent', () => {
    const rules = defaultRules();
    const courses = rules.find((r) => r.category === 'Courses')!;
    expect(courses.match).toContain('CARREFOUR');
    expect(courses.match).toContain('SO.BIO');
    expect(courses.match).toContain('FROMAG…');
    expect(rules.find((r) => r.category === 'Énergie et eau')!.match).toContain('EAU(X)');
    expect(rules.at(-1)!.category).toBe(OUTSIDE);
    expect(defaultCategory('SO.BIO MELUN', -10)).toBe('Courses');
  });
});

describe('commerce d’une opération', () => {
  const merchants = parseOfx(SAMPLE_OFX).map((o) => merchantOf(o.name, o.memo));

  it('reconnaît carte, prélèvement et virements', () => {
    expect(merchants).toEqual([
      'CARREFOUR VILLIERS',
      'LIBRAIRIE DU COIN',
      'PRLV D.G.F.I.P. IMPOT PAS',
      'VIR ← SOCIETE EXEMPLE',
      'VIR → MME JEANNE MARTIN',
      'VIR ← CPAM',
    ]);
  });

  it('regroupe prêt, chèques et frais, et garde le libellé court ailleurs', () => {
    expect(merchantOf('ECHEANCE PRET N°82', 'ECHEANCE PRET N°8200 CAPITAL AMORTI : 1 080,71')).toBe('ECHEANCE PRET');
    expect(merchantOf('CHEQUE 3000772', 'CHEQUE 3000772')).toBe('CHEQUE');
    expect(merchantOf('COTISATION JAZZ', 'COTISATION JAZZ')).toBe('BANQUE');
    expect(merchantOf('FRAIS PAIEMENT HOR', 'FRAIS PAIEMENT HORS ZONE EURO CARTE X1234 30/11')).toBe('BANQUE');
    expect(merchantOf('Décathlon 0072', '')).toBe('DECATHLON');
  });

  it('date un achat par carte du jour de l’achat, année comprise', () => {
    expect(purchaseDay('2026-12-02', 'CARTE X1234 29/11 CARREFOUR')).toBe('2026-11-29');
    expect(purchaseDay('2027-01-03', 'CARTE X1234 30/12 CARREFOUR')).toBe('2026-12-30');
    expect(purchaseDay('2026-12-05', 'PRELEVEMENT EUROPEEN')).toBe('2026-12-05');
  });

  it('masque les numéros de compte et références', () => {
    expect(maskMemo('CPT 00012345678 REF: 1234567890 12 12')).toBe('CPT … REF: … 12 12');
  });
});

describe('classement de départ', () => {
  it('classe les commerces connus, l’impôt et les revenus', () => {
    expect(defaultCategory('CARREFOUR VILLIERS', -52.3)).toBe('Courses');
    expect(defaultCategory('PRLV D.G.F.I.P. IMPOT PAS', -150)).toBe(OUTSIDE);
    expect(defaultCategory('VIR ← SOCIETE EXEMPLE', 2500)).toBe(OUTSIDE);
    // Remboursement de soins : réduit la santé, ce n'est pas un revenu.
    expect(defaultCategory('VIR ← CPAM', 12.5)).toBe('Santé');
    expect(defaultCategory('ECHEANCE PRET', -1300)).toBe('Logement');
  });

  it('laisse à classer ce qu’il ne connaît pas', () => {
    expect(defaultCategory('LIBRAIRIE DU COIN', -19.99)).toBeNull();
    expect(defaultCategory('VIR → MME JEANNE MARTIN', -30)).toBeNull();
  });
});

describe('réel du budget par catégorie', () => {
  const lines = [
    { category: 'Courses', months: Array.from({ length: 12 }, () => ({ planned: 600 })) },
    { category: 'Santé', months: Array.from({ length: 12 }, () => ({ planned: 50 })) },
  ];
  const tx = [
    { date: '2026-11-29', amount: -52.3, category: 'Courses' },
    { date: '2026-12-02', amount: -700, category: 'Courses' },
    { date: '2026-12-05', amount: -150, category: OUTSIDE },
    { date: '2026-12-10', amount: 2500, category: OUTSIDE },
    { date: '2026-12-12', amount: -30, category: null },
    { date: '2026-12-15', amount: 12.5, category: 'Santé' },
    { date: '2025-12-15', amount: -99, category: 'Courses' },
  ];

  it('compte les dépenses, réduit par un remboursement, sans le hors budget', () => {
    const c = categoryYear(lines, tx, 2026, '2026-12-15', OUTSIDE);
    const of = (name: string) => c.find((x) => x.category === name)!;
    expect(of('Courses').months[10]).toEqual({ month: 11, planned: 600, actual: 52.3, estimated: 52.3 });
    // Mois de la dernière opération : le plus grand du réel et du prévu.
    expect(of('Courses').months[11]).toMatchObject({ actual: 700, estimated: 700 });
    expect(of(TO_CLASSIFY).months[11]).toMatchObject({ planned: 0, actual: 30, estimated: 30 });
    expect(of('Santé').months[11]).toMatchObject({ actual: 0, estimated: 50 });
    expect(c.some((x) => x.category === OUTSIDE)).toBe(false);
    expect(categoryTotals(c)[11]).toEqual({ month: 12, planned: 650, actual: 730, estimated: 780 });
  });

  it('estime avec le prévu tant que rien n’est importé', () => {
    const c = categoryYear(lines, [], 2026, null, OUTSIDE);
    expect(categoryTotals(c)[0]).toEqual({ month: 1, planned: 650, actual: 0, estimated: 650 });
    // Mois à venir après la dernière opération : le prévu.
    const d = categoryYear(lines, tx, 2026, '2026-11-30', OUTSIDE);
    expect(d.find((x) => x.category === 'Courses')!.months[11].estimated).toBe(600);
  });

  it('sous-catégories : estime le mois en cours sur la catégorie parente, pas sur chacune', () => {
    const planned = (n: number) => Array.from({ length: 12 }, () => ({ planned: n }));
    const parentLines = [{ category: 'Transport', months: planned(400) }];
    const spent = [{ date: '2026-12-03', amount: -180, category: 'Carburant' }];
    const unitOf = (c: string) => (c === 'Carburant' ? 'Transport' : c);
    // Chacune à part : 400 prévus au parent + 180 réels en Carburant = 580, compté deux fois.
    const leaf = categoryYear(parentLines, spent, 2026, '2026-12-10', OUTSIDE);
    expect(categoryTotals(leaf)[11].estimated).toBe(580);
    // Ensemble : le plus grand de 400 et 180.
    const units = categoryYear(
      parentLines,
      spent.map((t) => ({ ...t, category: unitOf(t.category) })),
      2026,
      '2026-12-10',
      OUTSIDE,
    );
    expect(categoryTotals(units)[11]).toMatchObject({ planned: 400, actual: 180, estimated: 400 });
    // Additionnées sous le parent : une sous-catégorie estimée à part (marque différente) s'ajoute.
    const groups = sumCategories(
      [...units, { category: 'Travaux', months: categoryYear([{ category: 'Travaux', months: planned(100) }], [], 2026, null, OUTSIDE)[0].months }],
      (c) => (c === 'Travaux' ? 'Transport' : c),
    );
    expect(groups).toHaveLength(1);
    expect(groups[0].months[11]).toMatchObject({ planned: 500, actual: 180, estimated: 500 });
  });
});
