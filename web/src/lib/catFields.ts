import type { TFunction } from "i18next";
import type { CatWrite, StaffCat } from "../api/client";
import { birthFromAge, type AgeUnit } from "./birth";
import { ageText, formatDate, vaccineName } from "./format";

export type FieldKey =
  | "name"
  | "sex"
  | "birth_date"
  | "description"
  | "color"
  | "region"
  | "neutered"
  | "good_with_cats"
  | "good_with_dogs"
  | "good_with_kids"
  | "indoor_only"
  | "energy"
  | "affection"
  | "personality"
  | "vaccinations"
  | "fiv"
  | "felv"
  | "dewormed_at"
  | "microchip"
  | "eu_passport"
  | "status"
  | "special_needs"
  | "travel_ready_date"
  | "keep_hidden";

export type Kind =
  "text" | "longtext" | "choice" | "lab" | "date" | "birth" | "region" | "status" | "vaccinations";

export interface Field {
  key: FieldKey;
  kind: Kind;
  /** As in the API (cats/schemas.py). */
  maxLength?: number;
  /** For "choice" and "lab". "unknown" stands for "I don't know yet". */
  options?: readonly string[];
  /** The text can be in German or English. */
  hasLanguage?: boolean;
  /** For "date": may lie in the future. */
  future?: boolean;
  /** Doesn't count toward completeness: empty is fine. */
  extra?: boolean;
}

const YES_NO = ["yes", "no", "unknown"];
const SCALE = ["1", "2", "3", "4", "5", "unknown"];
const LAB = ["negative", "positive", "not_tested"];

/** Every fact about a cat, in the order the app asks for them. */
export const FIELDS: readonly Field[] = [
  { key: "name", kind: "text", maxLength: 50 },
  { key: "sex", kind: "choice", options: ["female", "male", "unknown"] },
  { key: "birth_date", kind: "birth" },
  { key: "description", kind: "longtext", maxLength: 2000, hasLanguage: true },
  { key: "color", kind: "text", maxLength: 100 },
  { key: "region", kind: "region" },
  { key: "neutered", kind: "choice", options: ["yes", "no", "planned", "unknown"] },
  { key: "good_with_cats", kind: "choice", options: YES_NO },
  { key: "good_with_dogs", kind: "choice", options: YES_NO },
  { key: "good_with_kids", kind: "choice", options: YES_NO },
  { key: "indoor_only", kind: "choice", options: YES_NO },
  { key: "energy", kind: "choice", options: SCALE },
  { key: "affection", kind: "choice", options: SCALE },
  { key: "personality", kind: "longtext", maxLength: 2000, hasLanguage: true },
  { key: "vaccinations", kind: "vaccinations" },
  { key: "fiv", kind: "lab", options: LAB },
  { key: "felv", kind: "lab", options: LAB },
  { key: "dewormed_at", kind: "date" },
  { key: "microchip", kind: "choice", options: YES_NO },
  { key: "eu_passport", kind: "choice", options: YES_NO },
  { key: "status", kind: "status", extra: true },
  { key: "special_needs", kind: "longtext", maxLength: 1000, extra: true },
  { key: "travel_ready_date", kind: "date", future: true, extra: true },
  { key: "keep_hidden", kind: "choice", options: ["no", "yes"], extra: true },
];

/** The cat's answer as one of the field's options. */
export function optionOf(cat: StaffCat, key: FieldKey): string {
  const value = cat[key];
  if (value === null) return "unknown";
  if (typeof value === "boolean") return value ? "yes" : "no";
  return String(value);
}

export function optionText(t: TFunction, key: FieldKey, option: string): string {
  if (key === "keep_hidden") return t(option === "yes" ? "my.hide" : "my.show");
  if (option === "unknown") return t(key === "sex" ? "option.sexUnknown" : "option.unknown");
  if (key === "energy" || key === "affection") return t(`${key}.${option}`);
  return t(`option.${option}`);
}

/** What is known, in words. null: nothing yet. */
export function answerText(t: TFunction, cat: StaffCat, key: FieldKey): string | null {
  switch (key) {
    case "name":
    case "description":
    case "color":
    case "region":
    case "personality":
    case "special_needs":
      return cat[key];
    case "dewormed_at":
    case "travel_ready_date":
      return cat[key] && formatDate(cat[key]);
    case "birth_date":
      // The form asks for the age, so the list answers with the age too.
      if (!cat.birth_date) return null;
      return cat.birth_date_precision === "month"
        ? ageText(t, cat)
        : `${ageText(t, cat)} (${formatDate(cat.birth_date)})`;
    case "vaccinations":
      return (
        cat.vaccinations
          .map((v) => `${vaccineName(t, v.vaccine)} (${formatDate(v.given_on)})`)
          .join(", ") || null
      );
    case "fiv":
    case "felv": {
      if (cat[key] === "not_tested") return null;
      const result = t(`option.${cat[key]}`);
      const day = key === "fiv" ? cat.fiv_tested_at : cat.felv_tested_at;
      return day ? t("facts.testedOn", { result, date: formatDate(day) }) : result;
    }
    case "status":
      return cat.status === "available_from" && cat.available_from
        ? t("my.from", { date: formatDate(cat.available_from) })
        : t(`option.${cat.status}`);
    default: {
      const option = optionOf(cat, key);
      return option === "unknown" ? null : optionText(t, key, option);
    }
  }
}

const text = (form: FormData, name: string) => {
  const value = form.get(name);
  return typeof value === "string" && value.trim() ? value.trim() : null;
};

/** What a question's form changes about the cat. */
export function changesOf(field: Field, form: FormData): CatWrite {
  const { key, kind } = field;
  const value = text(form, "value");
  switch (kind) {
    case "longtext":
      if (!field.hasLanguage) return { [key]: value };
      return { [key]: value, [`${key}_lang`]: value && text(form, "language") };
    case "lab":
      return {
        [key]: value,
        [`${key}_tested_at`]: value === "not_tested" ? null : text(form, "date"),
      };
    case "status":
      return {
        status: value as CatWrite["status"],
        available_from: value === "available_from" ? text(form, "date") : null,
      };
    case "birth":
      if (text(form, "how") === "age") {
        return birthFromAge(Number(text(form, "count")), text(form, "unit") as AgeUnit);
      }
      return {
        birth_date: text(form, "date"),
        birth_date_precision: form.has("estimated") ? "month" : "day",
      };
    case "choice":
      if (key === "microchip" || key === "eu_passport") {
        return { [key]: value === "unknown" ? null : value === "yes" };
      }
      if (key === "keep_hidden") return { keep_hidden: value === "yes" };
      if (key === "energy" || key === "affection") {
        return { [key]: value === "unknown" ? null : Number(value) };
      }
      return { [key]: value };
    default:
      return { [key]: value };
  }
}

/** What a question left alone says, and the API's own default. */
export function defaultOf({ key, kind }: Field): string {
  if (kind === "lab") return "not_tested";
  if (kind === "status") return "available";
  return key === "keep_hidden" ? "no" : "unknown";
}

function isAnswered(field: Field, form: FormData): boolean {
  if (field.kind === "birth")
    return text(form, form.get("how") === "age" ? "count" : "date") !== null;
  const value = text(form, "value");
  // Starts without an answer, and "can't tell yet" is one.
  if (field.key === "sex") return value !== null;
  return value !== null && value !== defaultOf(field);
}

/** One question's part of a form with all questions. */
function partOf(form: FormData, key: FieldKey): FormData {
  const own = new FormData();
  for (const [name, value] of form) {
    if (name.startsWith(`${key}.`)) own.set(name.slice(key.length + 1), value);
  }
  return own;
}

/** How many of these questions have an answer. */
export function countAnswers(form: FormData, keys: readonly FieldKey[]): number {
  return keys.filter((key) => {
    if (key === "vaccinations") return vaccinationsFrom(form).length > 0;
    const field = FIELDS.find((item) => item.key === key)!;
    return isAnswered(field, partOf(form, key));
  }).length;
}

/** A new cat from one form with all questions, where a name is "sex.value" instead of "value".
 * Leaves out what nobody answered. */
export function catFrom(form: FormData): CatWrite {
  const cat: CatWrite = {};
  for (const field of FIELDS) {
    const own = partOf(form, field.key);
    if (field.hasLanguage) own.set("language", form.get("language") ?? "");
    if (field.kind !== "vaccinations" && isAnswered(field, own)) {
      Object.assign(cat, changesOf(field, own));
    }
  }
  return cat;
}

export interface NewVaccination {
  vaccine: string;
  given_on: string;
}

export function vaccinationsFrom(form: FormData): NewVaccination[] {
  return form
    .getAll("vaccinations.vaccine")
    .filter((vaccine) => vaccine !== "")
    .map((vaccine, index) => ({
      vaccine: String(vaccine),
      // Only a chosen vaccine has a date next to it.
      given_on: String(form.getAll("vaccinations.date")[index]),
    }));
}
