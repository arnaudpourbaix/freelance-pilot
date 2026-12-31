import { randomBytes } from 'node:crypto';
import { decrypt, encrypt, parseKey } from '../crypto.js';
import { messages } from './hiway.client.js';
import { toOperation, type HiwayTransaction } from './hiway.js';

const tx = (t: Partial<HiwayTransaction>): HiwayTransaction => ({
  id: 'a',
  date: '2026-12-10T07:00:00.000Z',
  label: 'Test',
  amount: '10',
  currency: 'EUR',
  side: 'DEBIT',
  status: 'BOOKED',
  category: null,
  ...t,
});

describe('opération Hiway', () => {
  it('signe le montant, date à Paris et masque les longs numéros', () => {
    const o = toOperation(
      tx({ date: '2026-12-31T23:30:00.000Z', amount: '665', label: 'UR 117000001584836983    DEC 2632', category: 'URSSAF_MANAGER_LIBERAL' }),
    );
    expect(o).toMatchObject({ date: '2027-01-01', amount: -665, merchant: 'URSSAF', target: 'Cotisations URSSAF', void: false });
    expect(o!.memo).not.toMatch(/\d{8,}/);
  });

  it.each([
    ['CREDIT', 'INVOICE', 'Encaissements clients', 'Virement reçu'],
    ['CREDIT', 'CLIENTS_EU', 'Encaissements clients', 'Virement reçu'],
    ['CREDIT', 'CAPITAL_DEPOSIT', 'Mouvement interne', 'Opération'],
    // Remboursement d'un achat : pas un encaissement client.
    ['CREDIT', 'SOFTWARE_SUBSCRIPTION', undefined, 'Opération'],
    ['CREDIT', null, undefined, 'Virement reçu'],
    ['DEBIT', 'MANAGERS_INCOME_N', 'Rémunération', 'Virement émis'],
    ['DEBIT', 'VAT_PAYMENT', 'TVA', 'Prélèvement'],
    ['DEBIT', 'CORPORATE_TAX', 'Impôt sur les sociétés', 'Prélèvement'],
    ['DEBIT', 'TRAVEL', undefined, 'Opération'],
  ] as const)('%s %s → %s', (side, category, target, label) => {
    const o = toOperation(tx({ side, category }))!;
    expect(o.target).toBe(target);
    expect(o.label).toBe(label);
  });

  it('distingue refusée, en attente et illisible', () => {
    expect(toOperation(tx({ status: 'REJECTED' }))).toMatchObject({ void: true });
    expect(toOperation(tx({ status: 'RELEASED' }))).toMatchObject({ void: true });
    expect(toOperation(tx({ status: 'PENDING' }))).toBeNull();
    expect(() => toOperation(tx({ amount: 'abc' }))).toThrow(/illisible/);
    expect(() => toOperation(tx({ currency: 'USD' }))).toThrow(/Devise/);
  });
});

describe('réponse MCP', () => {
  it('se lit en JSON ou en flux d’événements', () => {
    expect(messages('{"id":1,"result":2}', 'application/json')).toEqual([{ id: 1, result: 2 }]);
    expect(messages('event: message\ndata: {"id":1,"result":2}\n\n', 'text/event-stream')).toEqual([{ id: 1, result: 2 }]);
  });
});

describe('chiffrement des accès', () => {
  const key = randomBytes(32);

  it('se déchiffre avec la même clé et le même propriétaire seulement', () => {
    const secret = encrypt(key, 'jeton', 'HIWAY:1');
    expect(secret).not.toContain('jeton');
    expect(decrypt(key, secret, 'HIWAY:1')).toBe('jeton');
    expect(() => decrypt(key, secret, 'HIWAY:2')).toThrow();
    expect(() => decrypt(randomBytes(32), secret, 'HIWAY:1')).toThrow();
  });

  it('refuse une clé absente ou de mauvaise taille', () => {
    expect(parseKey(undefined)).toBeNull();
    expect(parseKey('abc')).toBeNull();
    expect(parseKey(key.toString('base64'))).toEqual(key);
  });
});
