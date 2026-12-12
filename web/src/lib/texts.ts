import type { Cat } from "../api/client";

export type TextField = "description" | "personality";

export interface ShownText {
  text: string;
  lang: string | undefined;
  /** It's the automatic translation, not what the rescuer wrote. */
  translated: boolean;
}

/** A cat's own text in the reader's language: the translation when the text is in the
 * other language and one exists, unless the reader asked for the original. */
export function shownText(
  cat: Cat,
  field: TextField,
  language: string,
  original = false,
): ShownText | null {
  const text = cat[field];
  if (!text) return null;
  const lang = cat[`${field}_lang`] ?? undefined;
  const translation = cat[`${field}_translation`];
  if (!original && translation && lang && lang !== language) {
    return { text: translation, lang: language, translated: true };
  }
  return { text, lang, translated: false };
}

/** Whether any text of the cat would be shown translated. */
export function hasTranslation(cat: Cat, language: string): boolean {
  return (["description", "personality"] as const).some(
    (field) => shownText(cat, field, language)?.translated,
  );
}
