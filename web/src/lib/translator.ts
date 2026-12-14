/** The service that translates cat texts, by name, for the hints to rescuers and the operator.
 * DeepL when the server names none, as before there was a choice. */
export function translatorName(translator: string | null | undefined): string {
  return translator === "microsoft" ? "Microsoft" : "DeepL";
}
