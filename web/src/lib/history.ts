import type { TFunction } from "i18next";
import type { AuditEntry } from "../api/client";
import { FIELDS, optionText, type FieldKey } from "./catFields";
import { formatDate, vaccineName } from "./format";

export interface Detail {
  label: string;
  now: string;
  /** null: there was nothing, or it doesn't matter. */
  before: string | null;
  /** A text of several sentences. */
  long: boolean;
}

export interface Line {
  text: string;
  details: Detail[];
}

/** Everything the API writes down, as "entity.action". Media are told apart by their kind. */
export const SENTENCES = {
  "cat.create": "history.cat.create",
  "cat.update": "history.cat.update",
  "cat.delete": "history.cat.delete",
  "cat.adopt": "history.cat.adopt",
  "cat.deceased": "history.cat.deceased",
  "cat.restore": "history.cat.restore",
  "cat.publish": "history.cat.publish",
  "cat.unpublish": "history.cat.unpublish",
  "cat.reassign": "history.cat.reassign",
  "cat.add_vaccination": "history.cat.add_vaccination",
  "cat.remove_vaccination": "history.cat.remove_vaccination",
  "cat.add_media": "history.cat.add_photo",
  "cat.delete_media": "history.cat.delete_photo",
  "cat.reorder_media": "history.cat.reorder_media",
  "user.invite": "history.user.invite",
  "user.promote": "history.user.promote",
  "user.deactivate": "history.user.deactivate",
  "user.reactivate": "history.user.reactivate",
  "user.change_role": "history.user.change_role",
  "user.pin_expiry": "history.user.pin_expiry",
  "user.update_profile": "history.user.update_profile",
  "user.self_delete": "history.user.self_delete",
  "user.bootstrap_operator": "history.user.operator",
  "user.promote_operator": "history.user.operator",
  "user.demote_operator": "history.user.demote_operator",
  "setting.update": "history.setting.update",
} as const;

const LONG = new Set(["description", "personality", "special_needs", "adoption_details"]);
const DATES = {
  available_from: "my.availableFrom",
  fiv_tested_at: "history.field.fiv_tested_at",
  felv_tested_at: "history.field.felv_tested_at",
  adopted_at: "history.field.adopted_at",
  deceased_at: "history.field.deceased_at",
} as const;
const ROLES = ["operator", "admin", "rescuer", "adopter"] as const;
const SETTING_NAMES = [
  "max_photos_per_cat",
  "max_videos_per_cat",
  "max_video_seconds",
  "max_video_upload_mb",
  "adopter_retention_days",
  "archive_video_grace_days",
  "translation_enabled",
  "translation_monthly_char_cap",
  "publish_mode",
  "impressum_url",
  "privacy_url",
  "unanswered_thread_hours",
] as const;

type Pair = [old: unknown, value: unknown];
const isPair = (change: unknown): change is Pair => Array.isArray(change) && change.length === 2;
const isOneOf = <T extends string>(all: readonly T[], value: unknown): value is T =>
  (all as readonly unknown[]).includes(value);

/** What happened, in words. Never throws: an old or unknown entry must not break the page. */
export function historyLine(t: TFunction, entry: AuditEntry): Line {
  const { changes } = entry;
  const who = entry.actor_name ?? t("history.someone");
  const what = nameOf(t, entry);
  const details = detailsOf(t, entry);

  const action = `${entry.entity}.${entry.action}`;
  if (!(action in SENTENCES)) return { text: t("history.unknown", { who }), details: [] };
  const media = isPair(changes.media) ? (changes.media[0] ?? changes.media[1]) : null;
  const isVideo = (media as { kind?: unknown } | null)?.kind === "video";
  if (isVideo && action === "cat.add_media") {
    return { text: t("history.cat.add_video", { who, what }), details };
  }
  if (isVideo && action === "cat.delete_media") {
    return { text: t("history.cat.delete_video", { who, what }), details };
  }
  return { text: t(SENTENCES[action as keyof typeof SENTENCES], { who, what }), details };
}

function nameOf(t: TFunction, entry: AuditEntry): string {
  if (entry.entity === "user") return entry.entity_name ?? t("history.deletedPerson");
  if (entry.entity_name) return entry.entity_name;
  // A deleted cat is only known from the entry that says so.
  const name = isPair(entry.changes.name) ? (entry.changes.name[0] ?? entry.changes.name[1]) : null;
  if (typeof name === "string") return name;
  return t(entry.entity_exists ? "history.unnamedCat" : "history.deletedCat");
}

function detailsOf(t: TFunction, entry: AuditEntry): Detail[] {
  // Everything about a new cat is on its page. What changed since then is in later entries.
  if (entry.entity === "cat" && entry.action === "create") return [];
  return Object.entries(entry.changes).flatMap(([key, change]) => {
    if (!isPair(change)) return [];
    const [old, value] = change;
    const label = labelOf(t, entry, key);
    if (label === null) return [];
    const now = valueText(t, entry, key, value, 1);
    const before = isEmpty(old) ? null : valueText(t, entry, key, old, 0);
    return [{ label, now, before, long: LONG.has(key) }];
  });
}

const fieldOf = (key: string) => FIELDS.find((field) => field.key === key);

/** null: not worth showing, like the language of a text. */
function labelOf(t: TFunction, { entity, action }: AuditEntry, key: string): string | null {
  if (entity === "setting") {
    return isOneOf(SETTING_NAMES, key) ? t(`setting.${key}`) : null;
  }
  if (entity === "user") {
    if (key === "role" && action !== "self_delete") return t("person.roleLabel");
    return key === "expiry_pinned_at" ? t("person.deletesLabel") : null;
  }
  if (key === "rescuer_id") return t("forAdmins.rescuer");
  if (key === "vaccination") return t("my.vaccine");
  if (key === "drawing") return t("history.field.drawing");
  if (key === "adoption_details") return t("history.field.adoption_details");
  if (key in DATES) return t(DATES[key as keyof typeof DATES]);
  // "adopted" and the like are in the sentence already.
  if (action !== "update" || !fieldOf(key)) return null;
  // The history shows the stored date, so "Alter" would not fit here.
  if (key === "birth_date") return t("history.field.birth_date");
  return t(`field.${key as FieldKey}`);
}

function isEmpty(value: unknown): boolean {
  return value === null || value === "" || value === "unknown" || value === "not_tested";
}

function valueText(
  t: TFunction,
  entry: AuditEntry,
  key: string,
  value: unknown,
  side: 0 | 1,
): string {
  if (entry.entity === "setting") return settingText(t, key, value);
  if (key === "rescuer_id") return value === null ? t("history.deletedPerson") : String(value);
  if (key === "role" && isOneOf(ROLES, value)) return t(`person.role.${value}`);
  if (key === "expiry_pinned_at") {
    return typeof value === "string" ? formatDate(value.slice(0, 10)) : t("history.automatic");
  }
  if (value === null && (key in DATES || LONG.has(key))) return t("history.empty");
  if (key in DATES) return formatDate(String(value));
  if (key === "vaccination") return vaccinationText(t, value);

  const field = fieldOf(key);
  if (field?.kind === "choice" || field?.kind === "lab" || field?.kind === "status") {
    const option =
      value === null ? "unknown" : value === true ? "yes" : value === false ? "no" : String(value);
    return optionText(t, field.key, option);
  }
  if (value === null) return t("history.empty");
  if (key === "drawing") return t(`drawing.${value as "tabby"}`);
  if (field?.kind === "birth") return birthText(entry, String(value), side);
  if (field?.kind === "date") return formatDate(String(value));
  return String(value);
}

/** Estimated birth dates are saved as the first of the month. */
function birthText({ changes }: AuditEntry, value: string, side: 0 | 1): string {
  const precision = isPair(changes.birth_date_precision)
    ? changes.birth_date_precision[side]
    : value.endsWith("-01")
      ? "month"
      : "day";
  return formatDate(value, precision === "month" ? "month" : "day");
}

/** "Rabies 2026-10-01" */
function vaccinationText(t: TFunction, value: unknown): string {
  if (typeof value !== "string") return t("history.removed");
  const [, vaccine, day] = /^(.*) (\d{4}-\d{2}-\d{2})$/.exec(value) ?? [];
  return vaccine && day ? `${vaccineName(t, vaccine)} (${formatDate(day)})` : value;
}

function settingText(t: TFunction, key: string, value: unknown): string {
  if (value === null) return t("history.empty");
  if (key === "publish_mode") return t(value === "review" ? "setting.review" : "setting.auto");
  if (typeof value === "boolean") return t(value ? "option.yes" : "option.no");
  return String(value);
}
