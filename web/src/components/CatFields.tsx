import { useState } from "react";
import { useTranslation } from "react-i18next";
import { usePublicSettings } from "../api/queries";
import { currentLanguage } from "../i18n";
import { todayIso } from "../lib/birth";
import { defaultOf, FIELDS, optionText, type Field, type FieldKey } from "../lib/catFields";
import styles from "./catForm.module.css";

const BASICS: FieldKey[] = ["name", "sex", "birth_date", "region", "color", "description"];
const NATURE: FieldKey[] = [
  "good_with_cats",
  "good_with_dogs",
  "good_with_kids",
  "indoor_only",
  "energy",
  "affection",
  "personality",
];
const HEALTH: FieldKey[] = [
  "neutered",
  "dewormed_at",
  "fiv",
  "felv",
  "vaccinations",
  "special_needs",
];
const TRAVEL: FieldKey[] = ["microchip", "eu_passport", "travel_ready_date"];
const ADOPTION: FieldKey[] = ["status", "keep_hidden"];

export const SECTIONS = {
  basics: BASICS,
  nature: NATURE,
  health: HEALTH,
  travel: TRAVEL,
  adoption: ADOPTION,
};

/** Only for the eye: a screen reader already says "required". */
function RequiredMark() {
  return <span aria-hidden="true"> *</span>;
}

/** Some of a new cat's questions, side by side where there is room. */
export function FieldGrid({ keys }: { keys: FieldKey[] }) {
  return (
    <div className={styles.grid}>
      {keys.map((key) => (
        <FieldInput key={key} field={FIELDS.find((field) => field.key === key)!} />
      ))}
    </div>
  );
}

function FieldInput({ field }: { field: Field }) {
  const { t } = useTranslation();
  const { data: settings } = usePublicSettings();
  const { key, kind, maxLength } = field;
  const label = t(`field.${key}`);
  const name = `${key}.value`;

  switch (kind) {
    case "text":
      return (
        <label className="field">
          {label}
          <input name={name} maxLength={maxLength} enterKeyHint="next" />
        </label>
      );
    case "longtext":
      return (
        <label className={`field ${styles.wide}`}>
          {label}
          <textarea name={name} maxLength={maxLength} />
        </label>
      );
    case "date":
      return (
        <label className="field">
          {label}
          <input type="date" name={name} max={field.future ? undefined : todayIso()} />
        </label>
      );
    case "region":
      return (
        <label className="field">
          {label}
          <select name={name}>
            <option value="">{t("option.unknown")}</option>
            {settings?.regions.map((region) => (
              <option key={region}>{region}</option>
            ))}
          </select>
        </label>
      );
    case "birth":
      return <BirthInput label={label} />;
    case "vaccinations":
      return <VaccinationInputs label={label} vaccines={settings?.vaccines ?? []} />;
    case "lab":
      return (
        <ChoiceInput
          field={field}
          options={field.options!}
          dateFor={["negative", "positive"]}
          dateLabel={t("my.testedOn")}
          max={todayIso()}
        />
      );
    case "status":
      return (
        <ChoiceInput
          field={field}
          options={["available", "available_from", "reserved"]}
          dateFor={["available_from"]}
          dateLabel={t("my.availableFrom")}
          dateRequired
        />
      );
    default:
      return <ChoiceInput field={field} options={field.options!} />;
  }
}

/** A list to choose from. It starts with the answer for "left alone". Some answers ask for a date. */
function ChoiceInput({
  field,
  options,
  dateFor = [],
  dateLabel,
  dateRequired,
  max,
}: {
  field: Field;
  options: readonly string[];
  dateFor?: string[];
  dateLabel?: string;
  dateRequired?: boolean;
  max?: string;
}) {
  const { t } = useTranslation();
  const initial = defaultOf(field);
  const [value, setValue] = useState(initial);
  return (
    <>
      <label className="field">
        {t(`field.${field.key}`)}
        <select
          name={`${field.key}.value`}
          value={value}
          onChange={(event) => setValue(event.target.value)}
        >
          {[initial, ...options.filter((option) => option !== initial)].map((option) => (
            <option key={option} value={option}>
              {option === "unknown" ? t("option.unknown") : optionText(t, field.key, option)}
            </option>
          ))}
        </select>
      </label>
      {dateFor.includes(value) && (
        <label className="field">
          <span>
            {dateLabel}
            {dateRequired && <RequiredMark />}
          </span>
          <input type="date" name={`${field.key}.date`} max={max} required={dateRequired} />
        </label>
      )}
    </>
  );
}

function BirthInput({ label }: { label: string }) {
  const { t } = useTranslation();
  const [how, setHow] = useState("");
  return (
    <>
      <label className="field">
        {label}
        <select name="birth_date.how" value={how} onChange={(event) => setHow(event.target.value)}>
          <option value="">{t("option.unknown")}</option>
          <option value="age">{t("birth.age")}</option>
          <option value="date">{t("birth.date")}</option>
        </select>
      </label>
      {how === "age" && (
        <div className={styles.pair}>
          <label className="field">
            {t("birth.count")}
            <input type="number" name="birth_date.count" inputMode="numeric" min={1} max={99} />
          </label>
          <label className="field">
            {t("birth.unit")}
            <select name="birth_date.unit" defaultValue="months">
              {(["weeks", "months", "years"] as const).map((unit) => (
                <option key={unit} value={unit}>
                  {t(`birth.${unit}`)}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      {how === "date" && (
        <div>
          <label className="field">
            {t("my.date")}
            <input type="date" name="birth_date.date" max={todayIso()} />
          </label>
          <label className="choice">
            <input type="checkbox" name="birth_date.estimated" />
            {t("birth.estimated")}
          </label>
        </div>
      )}
    </>
  );
}

/** As soon as one vaccination is chosen, there is room for another. */
function VaccinationInputs({ label, vaccines }: { label: string; vaccines: string[] }) {
  const { t } = useTranslation();
  const [chosen, setChosen] = useState<string[]>([]);
  return (
    <div className={`${styles.wide} ${styles.rows}`}>
      {[...chosen, ""].map((vaccine, index) => (
        <div key={index} className={styles.grid}>
          <label className="field">
            {index === 0 ? label : t("my.anotherVaccine")}
            <select
              name="vaccinations.vaccine"
              value={vaccine}
              onChange={(event) => {
                const all = [...chosen];
                all[index] = event.target.value;
                setChosen(all.filter((item) => item !== ""));
              }}
            >
              <option value="">{t(index === 0 ? "option.unknown" : "my.noOtherVaccine")}</option>
              {vaccines.map((option) => (
                <option key={option}>{option}</option>
              ))}
            </select>
          </label>
          {vaccine && (
            <label className="field">
              <span>
                {t("my.vaccinatedOn")}
                <RequiredMark />
              </span>
              <input type="date" name="vaccinations.date" max={todayIso()} required />
            </label>
          )}
        </div>
      ))}
    </div>
  );
}

/** Which language the cat's texts are in. */
export function LanguageInput() {
  const { t } = useTranslation();
  return (
    <label className="field">
      {t("my.textLanguage")}
      <select name="language" defaultValue={currentLanguage()}>
        <option value="de">Deutsch</option>
        <option value="en">English</option>
      </select>
    </label>
  );
}
