import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { usePublicSettings } from "../api/queries";
import { COMPANIONS, SEXES, STATUSES, type Filters } from "../lib/filters";
import { Sheet } from "./Sheet";

const COMPANION_TEXT = {
  good_with_cats: "filter.cats",
  good_with_dogs: "filter.dogs",
  good_with_kids: "filter.kids",
} as const;

interface Props {
  open: boolean;
  filters: Filters;
  onApply: (filters: Filters) => void;
  onClose: () => void;
}

export function FilterSheet(props: Props) {
  const { t } = useTranslation();
  return (
    <Sheet open={props.open} title={t("filter.title")} onClose={props.onClose}>
      <FilterForm {...props} />
    </Sheet>
  );
}

function FilterForm({ filters, onApply }: Props) {
  const { t } = useTranslation();
  const { data: settings } = usePublicSettings();
  const [draft, setDraft] = useState(filters);

  function submit(event: FormEvent) {
    event.preventDefault();
    onApply(draft);
  }

  return (
    <form className="stack" onSubmit={submit}>
      <label className="field">
        {t("filter.sex")}
        <select
          value={draft.sex ?? ""}
          onChange={(e) => setDraft({ ...draft, sex: (e.target.value || null) as Filters["sex"] })}
        >
          <option value="">{t("filter.any")}</option>
          {SEXES.map((sex) => (
            <option key={sex} value={sex}>
              {t(`filter.${sex}`)}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        {t("filter.region")}
        <select
          value={draft.region ?? ""}
          onChange={(e) => setDraft({ ...draft, region: e.target.value || null })}
        >
          <option value="">{t("filter.any")}</option>
          {settings?.regions.map((region) => (
            <option key={region}>{region}</option>
          ))}
        </select>
      </label>
      <label className="field">
        {t("filter.status")}
        <select
          value={draft.status ?? ""}
          onChange={(e) =>
            setDraft({ ...draft, status: (e.target.value || null) as Filters["status"] })
          }
        >
          <option value="">{t("filter.any")}</option>
          {STATUSES.map((status) => (
            <option key={status} value={status}>
              {t(`filter.when.${status}`)}
            </option>
          ))}
        </select>
      </label>
      <fieldset>
        <legend>{t("filter.goodWith")}</legend>
        {COMPANIONS.map((key) => (
          <label key={key} className="choice">
            <input
              type="checkbox"
              checked={draft[key] ?? false}
              onChange={(e) => setDraft({ ...draft, [key]: e.target.checked })}
            />
            {t(COMPANION_TEXT[key])}
          </label>
        ))}
      </fieldset>
      <button className="button">{t("filter.apply")}</button>
    </form>
  );
}
