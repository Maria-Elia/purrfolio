/** "Müller" and "Elenī" are found by "muller" and "eleni". */
function plain(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

/** Whether each word of the search is in one of the texts. */
export function matches(search: string, ...texts: (string | null)[]): boolean {
  const all = plain(texts.filter((text) => text !== null).join(" "));
  return plain(search)
    .split(/\s+/)
    .every((word) => all.includes(word));
}
