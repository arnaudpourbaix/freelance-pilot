/** Texte sans accents, casse ni espaces autour, pour comparer une recherche. */
export const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();

/** Un des textes contient-il la recherche, sans tenir compte des accents ni de la casse ? */
export const searchIn = (query: string, texts: (string | null | undefined)[]) => {
  const q = fold(query);
  return texts.some((t) => t != null && fold(t).includes(q));
};
