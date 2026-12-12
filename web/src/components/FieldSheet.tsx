import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { statusOf, type StaffCat } from "../api/client";
import {
  useAddVaccination,
  usePublicSettings,
  useRemoveVaccination,
  useSaveCat,
} from "../api/queries";
import { currentLanguage } from "../i18n";
import { todayIso } from "../lib/birth";
import { changesOf, optionOf, optionText, type Field } from "../lib/catFields";
import { formatDate, vaccineName } from "../lib/format";
import { Sheet } from "./Sheet";
import { useTranslationHint } from "./TranslationHint";

interface Props {
  cat: StaffCat;
  field: Field | null;
  onClose: () => void;
}

/** One question about a cat. The answer is saved at once. */
export function FieldSheet({ cat, field, onClose }: Props) {
  const { t } = useTranslation();
  const title = field ? t(`question.${field.key}`, { name: cat.name ?? t("my.thisCat") }) : "";
  return (
    <Sheet open={field !== null} title={title} onClose={onClose}>
      {field?.kind === "vaccinations" && <Vaccinations cat={cat} onClose={onClose} />}
      {field && field.kind !== "vaccinations" && (
        <Question cat={cat} field={field} label={title} onClose={onClose} />
      )}
    </Sheet>
  );
}

function SaveError({ error }: { error: Error | null }) {
  const { t } = useTranslation();
  if (!error) return null;
  return (
    <p className="error" role="alert">
      {t(statusOf(error) === 422 ? "my.invalid" : "my.failed")}
    </p>
  );
}

function Question({ cat, field, label, onClose }: Props & { field: Field; label: string }) {
  const { t } = useTranslation();
  const save = useSaveCat(cat.id);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    save.mutate(changesOf(field, new FormData(event.currentTarget)), { onSuccess: onClose });
  }

  return (
    <form className="stack" onSubmit={submit}>
      <Inputs cat={cat} field={field} label={label} />
      <SaveError error={save.error} />
      <button className="button" disabled={save.isPending}>
        {t("save")}
      </button>
    </form>
  );
}

function Inputs({ cat, field, label }: { cat: StaffCat; field: Field; label: string }) {
  const { t } = useTranslation();
  const { data: settings } = usePublicSettings();
  const { describedBy, hint } = useTranslationHint();
  const { key } = field;
  const value = cat[key];
  const current = typeof value === "string" ? value : "";

  switch (field.kind) {
    case "text":
      return (
        <div className="field">
          <input
            name="value"
            aria-label={label}
            maxLength={field.maxLength}
            defaultValue={current}
          />
        </div>
      );
    case "longtext":
      return (
        <>
          <div className="field">
            <textarea
              name="value"
              aria-label={label}
              aria-describedby={field.hasLanguage ? describedBy : undefined}
              maxLength={field.maxLength}
              defaultValue={current}
            />
          </div>
          {field.hasLanguage && hint}
          {field.hasLanguage && <TextLanguage cat={cat} field={field} />}
        </>
      );
    case "date":
      return (
        <DateInput
          label={t("my.date")}
          value={current}
          max={field.future ? undefined : todayIso()}
        />
      );
    case "birth":
      return <Birth cat={cat} />;
    case "region":
      return (
        <Choices
          label={label}
          value={current}
          options={[
            ...(settings?.regions ?? []).map((region) => [region, region] as const),
            ["", t("option.unknown")],
          ]}
        />
      );
    case "status":
      return (
        <ChoiceAndDate
          label={label}
          value={cat.status}
          options={["available", "available_from", "reserved"].map((o) => [o, t(`option.${o}`)])}
          date={cat.available_from}
          dateFor={["available_from"]}
          required
        />
      );
    case "lab":
      return (
        <ChoiceAndDate
          label={label}
          value={optionOf(cat, key)}
          options={field.options!.map((o) => [o, t(`option.${o}`)])}
          date={key === "fiv" ? cat.fiv_tested_at : cat.felv_tested_at}
          dateFor={["negative", "positive"]}
          max={todayIso()}
        />
      );
    default:
      return (
        <Choices
          label={label}
          value={optionOf(cat, key)}
          options={field.options!.map((o) => [o, optionText(t, key, o)])}
        />
      );
  }
}

function Choices({
  label,
  value,
  options,
  onPick,
}: {
  label: string;
  value: string;
  options: readonly (readonly [string, string])[];
  onPick?: (value: string) => void;
}) {
  return (
    <fieldset>
      <legend className="visually-hidden">{label}</legend>
      {options.map(([option, text]) => (
        <label key={option} className="choice">
          <input
            type="radio"
            name="value"
            required
            value={option}
            defaultChecked={option === value}
            onChange={() => onPick?.(option)}
          />
          {text}
        </label>
      ))}
    </fieldset>
  );
}

function ChoiceAndDate({
  date,
  dateFor,
  max,
  required,
  ...choices
}: {
  label: string;
  value: string;
  options: readonly (readonly [string, string])[];
  date: string | null;
  dateFor: string[];
  max?: string;
  required?: boolean;
}) {
  const { t } = useTranslation();
  const [picked, setPicked] = useState(choices.value);
  return (
    <>
      <Choices {...choices} onPick={setPicked} />
      {dateFor.includes(picked) && (
        <DateInput label={t("my.date")} value={date ?? ""} max={max} required={required} />
      )}
    </>
  );
}

function DateInput({
  label,
  value,
  max,
  required,
}: {
  label: string;
  value: string;
  max?: string;
  required?: boolean;
}) {
  return (
    <label className="field">
      {label}
      <input type="date" name="date" defaultValue={value} max={max} required={required} />
    </label>
  );
}

function TextLanguage({ cat, field }: { cat: StaffCat; field: Field }) {
  const { t } = useTranslation();
  const known = field.key === "personality" ? cat.personality_lang : cat.description_lang;
  return (
    <label className="field">
      {t("my.textLanguage")}
      <select name="language" defaultValue={known ?? currentLanguage()}>
        <option value="de">Deutsch</option>
        <option value="en">English</option>
      </select>
    </label>
  );
}

function Birth({ cat }: { cat: StaffCat }) {
  const { t } = useTranslation();
  const [how, setHow] = useState(cat.birth_date ? "date" : "age");
  return (
    <>
      <fieldset>
        <legend className="visually-hidden">{t("field.birth_date")}</legend>
        {(["age", "date"] as const).map((option) => (
          <label key={option} className="choice">
            <input
              type="radio"
              name="how"
              value={option}
              checked={how === option}
              onChange={() => setHow(option)}
            />
            {t(`birth.${option}`)}
          </label>
        ))}
      </fieldset>
      {how === "age" ? (
        <>
          <label className="field">
            {t("birth.count")}
            <input type="number" name="count" inputMode="numeric" min={1} max={99} required />
          </label>
          <label className="field">
            {t("birth.unit")}
            <select name="unit" defaultValue="months">
              {(["weeks", "months", "years"] as const).map((unit) => (
                <option key={unit} value={unit}>
                  {t(`birth.${unit}`)}
                </option>
              ))}
            </select>
          </label>
        </>
      ) : (
        <>
          <DateInput label={t("my.date")} value={cat.birth_date ?? ""} max={todayIso()} required />
          <label className="choice">
            <input
              type="checkbox"
              name="estimated"
              defaultChecked={cat.birth_date_precision !== "day"}
            />
            {t("birth.estimated")}
          </label>
        </>
      )}
    </>
  );
}

function Vaccinations({ cat, onClose }: { cat: StaffCat; onClose: () => void }) {
  const { t } = useTranslation();
  const { data: settings } = usePublicSettings();
  const add = useAddVaccination(cat.id);
  const remove = useRemoveVaccination(cat.id);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    add.mutate(
      { vaccine: String(data.get("vaccine")), given_on: String(data.get("date")) },
      { onSuccess: () => form.reset() },
    );
  }

  return (
    <div className="stack">
      {cat.vaccinations.map((v) => {
        const text = `${vaccineName(t, v.vaccine)} (${formatDate(v.given_on)})`;
        return (
          <div key={v.id} className="stack">
            <p>{text}</p>
            <button
              type="button"
              className="button-quiet"
              aria-label={t("my.removeThis", { what: text })}
              disabled={remove.isPending}
              onClick={() => remove.mutate(v.id)}
            >
              {t("my.remove")}
            </button>
          </div>
        );
      })}
      <form className="stack" onSubmit={submit}>
        <label className="field">
          {t("my.vaccine")}
          <select name="vaccine">
            {settings?.vaccines.map((vaccine) => (
              <option key={vaccine} value={vaccine}>
                {vaccineName(t, vaccine)}
              </option>
            ))}
          </select>
        </label>
        <DateInput label={t("my.date")} value="" max={todayIso()} required />
        <SaveError error={add.error ?? remove.error} />
        <button className="button" disabled={add.isPending}>
          {t("my.add")}
        </button>
      </form>
      <button type="button" className="button-quiet" onClick={onClose}>
        {t("my.done")}
      </button>
    </div>
  );
}
