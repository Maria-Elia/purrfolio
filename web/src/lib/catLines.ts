import type { TFunction } from "i18next";
import type { PublicSettings, StaffCat } from "../api/client";
import { currentLanguage } from "../i18n";
import { firstPhoto, formatDate } from "./format";

/** How many facts the API counts (TRACKED_FIELDS in cats/rules.py). */
export const FACTS = 21;

const REQUIRED = ["name", "sex", "birth_date", "photo"] as const;

/** What keeps the cat from being public. A drawing is as good as a photo here. */
export function blockers(cat: StaffCat): (typeof REQUIRED)[number][] {
  return REQUIRED.filter((key) =>
    key === "photo" ? !firstPhoto(cat) && !cat.drawing : cat[key] === null,
  );
}

/** Review mode: complete, but no admin has looked at it yet. */
export function waitsForApproval(cat: StaffCat, settings: PublicSettings): boolean {
  return (
    settings.publish_mode === "review" &&
    blockers(cat).length === 0 &&
    !cat.keep_hidden &&
    cat.archived_at === null &&
    cat.published_at === null
  );
}

/** "Öffentlich, reserviert" */
export function statusText(t: TFunction, cat: StaffCat): string {
  if (cat.status === "adopted" || cat.status === "deceased") {
    const day = cat.status === "adopted" ? cat.adopted_at : cat.deceased_at;
    return t(`my.${cat.status}`, { date: day ? formatDate(day) : "" });
  }
  if (cat.keep_hidden) return t("my.hidden");
  if (!cat.is_public) return t("my.draft");
  return `${t("my.public")}, ${t(`filter.${cat.status}`)}`;
}

/** One or two lines about where the cat stands. */
export function catLines(t: TFunction, cat: StaffCat): string[] {
  const status = statusText(t, cat);
  if (cat.archived_at) return [status];
  const missing = blockers(cat);
  if (missing.length > 0) {
    const list = new Intl.ListFormat(currentLanguage()).format(
      missing.map((key) => t(`my.blocker.${key}`)),
    );
    return [status, t("my.blocked", { list })];
  }
  if (!cat.is_public && !cat.keep_hidden) return [status, t("my.waiting")];
  return [status, t("my.progress", { done: FACTS - cat.missing.length, all: FACTS })];
}
