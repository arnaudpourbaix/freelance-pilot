import { PRO_TARGETS, defaultProTarget, parseSwanCsv, swanMerchant, swanType, withActualMonths } from './pro.js';

const SAMPLE = `Date,Name,Type,Amount
03/07/2026,LA PETITE BOUTIQUE,CREDIT_CARD_PAYMENT,-10.00
24/08/2026,DUPONT-PROD 06,TRANSFER_IN,13200.00
24/08/2026,Jean Dupont,TRANSFER_OUT,-4000.00
31/10/2026,WWW.HOSTINGER.COM,CREDIT_CARD_PAYMENT,-22.46
31/10/2026,WWW.HOSTINGER.COM,CREDIT_CARD_PAYMENT,-22.46
"05/11/2026","Abonnement, mobile",DIRECT_DEBIT,"-14,76"
`;

describe('export CSV Swan', () => {
  it('lit les opérations', () => {
    const ops = parseSwanCsv(SAMPLE);
    expect(ops).toHaveLength(6);
    expect(ops[0]).toMatchObject({ posted: '2026-07-03', amount: -10, name: 'LA PETITE BOUTIQUE', type: 'CREDIT_CARD_PAYMENT' });
    // Guillemets, virgule dans le libellé, virgule décimale.
    expect(ops[5]).toMatchObject({ posted: '2026-11-05', amount: -14.76, name: 'Abonnement, mobile' });
  });

  it('donne une empreinte stable, distincte pour deux opérations identiques du même jour', () => {
    const a = parseSwanCsv(SAMPLE);
    const b = parseSwanCsv(SAMPLE.replace('03/07/2026,LA PETITE BOUTIQUE,CREDIT_CARD_PAYMENT,-10.00\n', ''));
    expect(a[3].fitid).not.toBe(a[4].fitid);
    // Un export plus court garde les mêmes empreintes : un réimport ne duplique rien.
    expect(b.map((o) => o.fitid)).toEqual(a.slice(1).map((o) => o.fitid));
  });

  it('refuse un autre fichier et une ligne illisible', () => {
    expect(() => parseSwanCsv('<OFX></OFX>')).toThrow(/pas un export CSV Swan/);
    expect(() => parseSwanCsv('Date,Name,Type,Amount\n31/02/2026,X,CARD,-3')).toThrow(/n° 1 illisible/);
    expect(() => parseSwanCsv('Date,Name,Type,Amount\n01/02/2026,X,CARD,abc')).toThrow(/n° 1 illisible/);
  });
});

describe('fournisseur d’une opération Swan', () => {
  it.each([
    ['UR 117000001584836983    OCT 26326419550420051026', 'URSSAF'],
    ['TVA1-092026-3310CA3', 'TVA'],
    ['IS1-032026-2571', 'IMPOT SOCIETES'],
    ['01D220079380     09/26 00UA5JAARWFP PRLV ABEILLE VIE', 'ABEILLE VIE'],
    ['PRE-SwissLife AR-A11', 'SWISSLIFE AR'],
    ['PRE-SwissLife PS-202', 'SWISSLIFE PS'],
    ['Free HautDebit 1502255838', 'FREE HAUTDEBIT'],
    ['Votre abonnement mobile: 06XXXXX768 (facture: 3414006229)', 'VOTRE ABONNEMENT MOBILE'],
    ['HIWAY COMPTA - JEAN DUPONT SERVICES (F202611303399)', 'HIWAY COMPTA'],
    ['2CO.COM!BITDEFENDER', 'BITDEFENDER'],
    ['ANTHROPIC* CLAUDE SUB', 'ANTHROPIC'],
    ['UBER   *TRIP', 'UBER'],
    ['UBER *TRIP HELP.UBER.C', 'UBER'],
    ['WWW.HOSTINGER.COM', 'HOSTINGER'],
    ['DOYOUBUZZ* ORDER 38842', 'DOYOUBUZZ'],
    ['Transfer from DUPONT JEAN MARIE', 'DUPONT JEAN MARIE'],
    ['I0000985236919-CONTRAT0000011510329104', 'I CONTRAT'],
  ])('%s → %s', (name, merchant) => expect(swanMerchant(name)).toBe(merchant));
});

describe('poste prévu de départ', () => {
  const target = (name: string, type: string, amount: number) =>
    defaultProTarget({ merchant: swanMerchant(name), name, type, amount }, 'Jean Dupont');

  it('reconnaît cotisations, TVA et IS', () => {
    expect(target('UR 1170000 OCT 2632', 'DIRECT_DEBIT', -663)).toBe(PRO_TARGETS.CONTRIBUTIONS);
    expect(target('TVA1-092026-3310CA3', 'DIRECT_DEBIT', -2145)).toBe(PRO_TARGETS.VAT);
    expect(target('IS1-032026-2571', 'DIRECT_DEBIT', -800)).toBe(PRO_TARGETS.CORPORATE_TAX);
  });

  it('virement au gérant : rémunération ; à quelqu’un d’autre : sans correspondance', () => {
    expect(target('Jean Dupont', 'TRANSFER_OUT', -4000)).toBe(PRO_TARGETS.PAY);
    expect(target('DUPONT JEAN', 'TRANSFER_OUT', -4000)).toBe(PRO_TARGETS.PAY);
    expect(target('Paul Martin', 'TRANSFER_OUT', -2040)).toBeNull();
    expect(target('WWW.HOSTINGER.COM', 'CREDIT_CARD_PAYMENT', -22.46)).toBeNull();
  });

  it('rentrée : encaissement, sauf capital et apport du gérant', () => {
    expect(target('DUPONT-PROD 06', 'TRANSFER_IN', 13200)).toBe(PRO_TARGETS.RECEIPTS);
    // Référence de facture au nom du gérant : toujours une facture.
    expect(target('JEAN DUPONT-PROD 07', 'TRANSFER_IN', 9600)).toBe(PRO_TARGETS.RECEIPTS);
    expect(target('J DUPONT- Restitution Capital Social - Me Notaire', 'TRANSFER_IN', 100)).toBe(PRO_TARGETS.INTERNAL);
    expect(target('Transfer from DUPONT JEAN MARIE', 'TRANSFER_IN', 430)).toBe(PRO_TARGETS.INTERNAL);
  });

  it('retrouve le type Swan de son libellé court', () => {
    expect(swanType('Virement émis')).toBe('TRANSFER_OUT');
    expect(swanType('Autre')).toBe('');
  });
});

describe('withActualMonths', () => {
  const none = () => Array(12).fill(null) as (number | null)[];
  // Relevé du 17 juin au 5 janvier de l'année suivante : juin couvert en partie, juillet à décembre en entier.
  const cover = { first: '2026-06-17', last: '2027-01-05' };
  const monthly = { label: 'Électricité', amount: 600, month: null, months: null, actual: true };

  it('replaces the months the statement covers with what was paid', () => {
    const paid = none();
    paid[6] = 48.5; // juillet
    paid[7] = 61; // août
    const c = withActualMonths(monthly, null, 2026, paid, cover);
    expect(c.months!.slice(0, 6)).toEqual([50, 50, 50, 50, 50, 50]);
    expect(c.months![6]).toBe(48.5);
    expect(c.months![7]).toBe(61);
    // Mois couverts en entier sans opération : rien n'a été payé.
    expect(c.months!.slice(8)).toEqual([0, 0, 0, 0]);
    expect(c.amount).toBe(409.5);
  });

  it('keeps the plan of a partly covered month without operations', () => {
    const c = withActualMonths(monthly, null, 2026, none(), { first: '2026-06-17', last: '2026-09-20' });
    expect(c.months![5]).toBe(50); // juin, couvert en partie
    expect(c.months![6]).toBe(0);
    expect(c.months![8]).toBe(50); // septembre, couvert en partie
    const paid = none();
    paid[8] = 30;
    expect(withActualMonths(monthly, null, 2026, paid, { first: '2026-06-17', last: '2026-09-20' }).months![8]).toBe(30);
  });

  it('enters a VAT charge net of VAT', () => {
    const paid = none();
    paid[11] = 720;
    const c = withActualMonths({ ...monthly, month: 12, amount: 600, vat: true }, null, 2026, paid, cover);
    expect(c.months![11]).toBe(600);
    expect(c.amount).toBe(600);
  });

  it('leaves a charge alone when it is not actual or without a statement', () => {
    const paid = none();
    paid[6] = 10;
    const planned = { ...monthly, actual: false };
    expect(withActualMonths(planned, null, 2026, paid, cover)).toBe(planned);
    expect(withActualMonths(monthly, null, 2026, paid, null)).toBe(monthly);
  });

  it('counts refunds and never goes below zero', () => {
    const paid = none();
    paid[6] = -20;
    expect(withActualMonths(monthly, null, 2026, paid, cover).months![6]).toBe(0);
  });
});
