import type { TFunction } from "i18next";
import type { Cat, Drawing } from "../api/client";
import { currentLanguage } from "../i18n";

/** "2026-03-01" as a local date. `new Date("2026-03-01")` would be UTC and can shift a day. */
function localDate(iso: string): Date {
  const [year = 0, month = 1, day = 1] = iso.split("-").map(Number);
  return new Date(year, month - 1, day);
}

/** A day ("2027-03-07") or a moment ("2027-03-07T10:00:00Z") as readable date. */
export function formatDate(iso: string, precision: "day" | "month" = "day"): string {
  const date = iso.includes("T") ? new Date(iso) : localDate(iso);
  const locale = currentLanguage() === "de" ? "de-DE" : "en-GB";
  const options: Intl.DateTimeFormatOptions =
    precision === "month" ? { month: "long", year: "numeric" } : { dateStyle: "long" };
  return new Intl.DateTimeFormat(locale, options).format(date);
}

/** "11. Dezember 2026 um 14:05" */
export function formatMoment(iso: string): string {
  const locale = currentLanguage() === "de" ? "de-DE" : "en-GB";
  return new Intl.DateTimeFormat(locale, { dateStyle: "long", timeStyle: "short" }).format(
    new Date(iso),
  );
}

function locale(): string {
  return currentLanguage() === "de" ? "de-DE" : "en-GB";
}

function dayStart(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** When a message came, as short as a list needs: "14:05" today, then "gestern",
 * the weekday for the last week, "3. Dez." this year, "3.12.25" before. */
export function formatWhen(iso: string, t: TFunction, now = new Date()): string {
  const date = new Date(iso);
  const days = Math.round((dayStart(now) - dayStart(date)) / 86_400_000);
  if (days <= 0) {
    return new Intl.DateTimeFormat(locale(), { timeStyle: "short" }).format(date);
  }
  if (days === 1) return t("when.yesterday");
  if (days < 7) return new Intl.DateTimeFormat(locale(), { weekday: "long" }).format(date);
  const options: Intl.DateTimeFormatOptions =
    date.getFullYear() === now.getFullYear()
      ? { day: "numeric", month: "short" }
      : { day: "numeric", month: "numeric", year: "2-digit" };
  return new Intl.DateTimeFormat(locale(), options).format(date);
}

/** How long someone has waited: "seit 20 Minuten", "seit 5 Stunden", "seit 3 Tagen". */
export function waitedFor(iso: string, t: TFunction, now = new Date()): string {
  const minutes = Math.max(1, Math.floor((now.getTime() - new Date(iso).getTime()) / 60_000));
  if (minutes < 60) return t("when.minutes", { count: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return t("when.hours", { count: hours });
  return t("when.days", { count: Math.floor(hours / 24) });
}

interface Age {
  unit: "newborn" | "weeks" | "months" | "years";
  count: number;
}

export function ageOf(born: string, precision: "month" | "day" | null, today = new Date()): Age {
  const birth = localDate(born);
  let months =
    (today.getFullYear() - birth.getFullYear()) * 12 + today.getMonth() - birth.getMonth();
  if (precision === "day" && today.getDate() < birth.getDate()) months -= 1;
  if (months >= 24) return { unit: "years", count: Math.floor(months / 12) };
  if (months >= 1) return { unit: "months", count: months };
  const weeks = Math.floor((today.getTime() - birth.getTime()) / (7 * 24 * 60 * 60 * 1000));
  if (precision === "day" && weeks >= 1) return { unit: "weeks", count: weeks };
  return { unit: "newborn", count: 0 };
}

export function ageText(t: TFunction, cat: Cat): string | null {
  if (!cat.birth_date) return null;
  const { unit, count } = ageOf(cat.birth_date, cat.birth_date_precision);
  return t(`age.${unit}`, { count });
}

/** The org's text on how an adoption works, in the visitor's language if there is one. */
export function adoptionText(
  settings: { adoption_text_de: string | null; adoption_text_en: string | null },
  language: string,
): string | null {
  const own = language === "en" ? settings.adoption_text_en : settings.adoption_text_de;
  return own ?? settings.adoption_text_de ?? settings.adoption_text_en;
}

/** The usual vaccine names (VACCINES) in the reader's language. Others stay as written. */
export function vaccineName(t: TFunction, name: string): string {
  // Looked up by hand: a name from VACCINES may contain dots, which i18next reads as nesting.
  const names = t("vaccineName", { returnObjects: true }) as Record<string, string>;
  return names[name] ?? name;
}

export function firstPhoto(cat: Cat) {
  return cat.media.find((m) => m.kind === "photo" && m.thumb_url);
}

export const DRAWINGS = [
  "black",
  "black_white",
  "white",
  "grey",
  "tabby",
  "ginger",
  "ginger_white",
  "calico",
  "tortoiseshell",
] as const satisfies readonly Drawing[];

export function drawingUrl(drawing: Drawing): string {
  return `/drawings/${drawing}.svg`;
}

/** The drawn cat the rescuer chose, for as long as there is no photo. */
export function drawingOf(cat: Cat): string | undefined {
  return cat.drawing && !firstPhoto(cat) ? drawingUrl(cat.drawing) : undefined;
}
