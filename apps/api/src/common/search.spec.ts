import { searchIn } from './search.js';

describe('recherche', () => {
  it('ignore les accents et la casse, dans les deux sens', () => {
    expect(searchIn('develop', ['Développeur'])).toBe(true);
    expect(searchIn('ÉPARGNE', [null, 'epargne'])).toBe(true);
    expect(searchIn('java', ['Développeur', undefined])).toBe(false);
  });
});
