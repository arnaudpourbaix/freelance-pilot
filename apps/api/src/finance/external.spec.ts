import { matchOperations } from './external.js';

const op = (date: string, amount: number, memo: string, extra = {}) => ({ date, amount, memo, merchant: memo.split(' ')[0], ...extra });
const row = (id: number, date: string, amount: number, memo: string, category: string | null = null) => ({
  ...op(date, amount, memo),
  id,
  category,
});
const match = (...args: Parameters<typeof matchOperations>) => Object.fromEntries(matchOperations(...args));

describe('rapprochement avec les opérations déjà importées', () => {
  it('relie le même libellé, même à quelques jours près', () => {
    expect(match([op('2026-12-04', -23.99, 'Free  HautDebit')], [row(1, '2026-12-05', -23.99, 'FREE HAUTDEBIT')])).toEqual({ 0: 1 });
    expect(match([op('2026-12-04', -23.99, 'Free')], [row(1, '2026-11-04', -23.99, 'Free')])).toEqual({});
    expect(match([op('2026-12-04', -23.99, 'Free')], [row(1, '2026-12-04', 23.99, 'Free')])).toEqual({});
  });

  it('relie une pour une les opérations identiques, au plus près', () => {
    const ops = [op('2026-12-10', -20, 'UBER TRIP'), op('2026-12-12', -20, 'UBER TRIP'), op('2026-12-12', -20, 'UBER TRIP')];
    expect(match(ops, [row(1, '2026-12-12', -20, 'UBER TRIP'), row(2, '2026-12-10', -20, 'UBER TRIP')])).toEqual({ 0: 2, 1: 1 });
  });

  it('relie un libellé différent seulement sans ambiguïté', () => {
    const one = op('2026-06-17', 1000, 'Capital');
    expect(match([one], [row(1, '2026-06-17', 1000, 'Transfer from X')])).toEqual({ 0: 1 });
    expect(match([one], [row(1, '2026-06-17', 1000, 'A'), row(2, '2026-06-17', 1000, 'B')])).toEqual({});
    expect(match([one, op('2026-06-17', 1000, 'Autre')], [row(1, '2026-06-17', 1000, 'A')])).toEqual({});
  });

  it('laisse les opérations refusées après les autres', () => {
    const ops = [op('2026-12-27', -1974, 'Paul Martin', { void: true }), op('2026-12-27', -1974, 'Paul Martin')];
    expect(match(ops, [row(1, '2026-12-27', -1974, 'Paul Martin')])).toEqual({ 1: 1 });
    // Déjà marquée à la main : c'est elle, la refusée.
    expect(
      match(ops, [row(1, '2026-12-27', -1974, 'Paul Martin', 'Refusé'), row(2, '2026-12-27', -1974, 'Paul Martin')]),
    ).toEqual({ 0: 1, 1: 2 });
    // Autorisation de carte annulée : le même fournisseur ne suffit pas.
    expect(match([op('2026-12-08', -20, 'UBER PENDING', { void: true })], [row(1, '2026-12-10', -20, 'UBER TRIP')])).toEqual({});
  });
});
