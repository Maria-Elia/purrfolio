import type { TFunction } from "i18next";

export interface SettingField {
  key:
    | "publish_mode"
    | "impressum_url"
    | "privacy_url"
    | "adoption_text_de"
    | "adoption_text_en"
    | "unanswered_thread_hours"
    | "max_photos_per_cat"
    | "max_videos_per_cat"
    | "max_video_seconds"
    | "max_video_upload_mb"
    | "adopter_retention_days"
    | "archive_video_grace_days"
    | "translation_enabled"
    | "translation_monthly_char_cap";
  kind: "number" | "url" | "publish" | "switch" | "text";
  unit?: "days" | "hours" | "seconds" | "mb" | "chars";
  min?: number;
  max?: number;
  /** Fewer days delete things that exist already. */
  deletes?: boolean;
}

/** What can be changed in the app. Limits as in the API (settings_store.py). */
export const SETTINGS: Record<"org" | "operator", readonly SettingField[]> = {
  org: [
    { key: "publish_mode", kind: "publish" },
    { key: "adoption_text_de", kind: "text" },
    { key: "adoption_text_en", kind: "text" },
    { key: "impressum_url", kind: "url" },
    { key: "privacy_url", kind: "url" },
    { key: "unanswered_thread_hours", kind: "number", unit: "hours", min: 1, max: 720 },
  ],
  operator: [
    { key: "max_photos_per_cat", kind: "number", min: 1, max: 50 },
    { key: "max_videos_per_cat", kind: "number", min: 0, max: 10 },
    { key: "max_video_seconds", kind: "number", unit: "seconds", min: 5, max: 120 },
    { key: "max_video_upload_mb", kind: "number", unit: "mb", min: 10, max: 2000 },
    {
      key: "adopter_retention_days",
      kind: "number",
      unit: "days",
      min: 7,
      max: 730,
      deletes: true,
    },
    {
      key: "archive_video_grace_days",
      kind: "number",
      unit: "days",
      min: 0,
      max: 365,
      deletes: true,
    },
    { key: "translation_enabled", kind: "switch" },
    {
      key: "translation_monthly_char_cap",
      kind: "number",
      unit: "chars",
      min: 0,
      max: 10_000_000,
    },
  ],
};

/** "90 Tage" */
export function settingValue(t: TFunction, field: SettingField, value: unknown): string {
  if (value === null || value === undefined) return t("history.empty");
  if (field.kind === "publish") return t(value === "review" ? "setting.review" : "setting.auto");
  if (field.kind === "switch") return t(value === true ? "setting.on" : "setting.off");
  if (field.unit) return t(`unit.${field.unit}`, { count: Number(value) });
  // A long text: the start is enough to recognise it.
  if (field.kind === "text") {
    const text = String(value).replace(/\s+/g, " ");
    return text.length > 40 ? `${text.slice(0, 40).trimEnd()}…` : text;
  }
  return String(value);
}
