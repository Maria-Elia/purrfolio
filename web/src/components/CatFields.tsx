import { useState } from "react";
import { useTranslation } from "react-i18next";
import { usePublicSettings } from "../api/queries";
import { currentLanguage } from "../i18n";
import { todayIso } from "../lib/birth";
import { vaccineName } from "../lib/format";
import { defaultOf, FIELDS, optionText, type Field, type FieldKey } from "../lib/catFields";
import styles from "./catForm.module.css";
import { useTranslationHint } from "./TranslationHint";

/** The questions that are folded away at first. */
export const GROUPS = {
  looks: ["color", "region"],
  nature: [
    "good_with_cats",
    "good_with_dogs",
    "good_with_kids",
    "indoor_only",
    "energy",
    "affection",
    "personality",
  ],
  health: ["neutered", "dewormed_at", "fiv", "felv", "vaccinations", "special_needs"],
  travel: ["microchip", "eu_passport", "travel_ready_date"],
  adoption: ["status", "keep_hidden"],
} satisfies Record<string, FieldKey[]>;

/** Without these, a cat isn't shown in the gallery. */
const FOR_GALLERY: FieldKey[] = ["name", "sex", "birth_date"];

/** A question and whether it needs an answer. */
function Question({ text, mandatory, field }: QuestionProps) {
  const { t } = useTranslation();
  if (field && FOR_GALLERY.includes(field)) return <span>{text} *</span>;
  return (
    <span>
      {text} <span className={styles.mark}>{t(mandatory ? "my.mandatory" : "my.optional")}</span>
    </span>
  );
}

interface QuestionProps {
  text: string;
  field?: FieldKey;
  mandatory?: boolean;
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
  const { describedBy, hint } = useTranslationHint();
  const { key, kind, maxLength } = field;
  const label = <Question text={t(`field.${key}`)} field={key} />;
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
        <div className={`${styles.wide} ${styles.text}`}>
          <label className="field">
            {label}
            <textarea
              name={name}
              rows={3}
              maxLength={maxLength}
              aria-describedby={field.hasLanguage ? describedBy : undefined}
            />
          </label>
          {field.hasLanguage && hint}
        </div>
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
      return <BirthInput />;
    case "vaccinations":
      return <VaccinationInputs vaccines={settings?.vaccines ?? []} />;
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
      if (key === "sex") return <SexInput />;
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
        <Question text={t(`field.${field.key}`)} field={field.key} />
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
          <Question text={dateLabel!} mandatory={dateRequired} />
          <input type="date" name={`${field.key}.date`} max={max} required={dateRequired} />
        </label>
      )}
    </>
  );
}

function SexInput() {
  const { t } = useTranslation();
  return (
    <fieldset className={styles.wide}>
      <legend>
        <Question text={t("field.sex")} field="sex" />
      </legend>
      <div className={styles.choices}>
        {(["female", "male", "unknown"] as const).map((option) => (
          <label key={option} className="choice">
            <input type="radio" name="sex.value" value={option} />
            {optionText(t, "sex", option)}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Mostly nobody knows the day, so it asks for the age first. */
function BirthInput() {
  const { t } = useTranslation();
  const [how, setHow] = useState<"age" | "date">("age");
  return (
    <div>
      <input type="hidden" name="birth_date.how" value={how} />
      {how === "age" ? (
        <div className={styles.pair}>
          <label className="field">
            <Question text={t("birth.howOld")} field="birth_date" />
            <input type="number" name="birth_date.count" inputMode="numeric" min={1} max={99} />
          </label>
          <label className="field">
            <span className="visually-hidden">{t("birth.unit")}</span>
            <select name="birth_date.unit" defaultValue="months">
              {(["weeks", "months", "years"] as const).map((unit) => (
                <option key={unit} value={unit}>
                  {t(`birth.${unit}`)}
                </option>
              ))}
            </select>
          </label>
        </div>
      ) : (
        <>
          <label className="field">
            <Question text={t("birth.born")} field="birth_date" />
            <input type="date" name="birth_date.date" max={todayIso()} />
          </label>
          <label className="choice">
            <input type="checkbox" name="birth_date.estimated" />
            {t("birth.estimated")}
          </label>
        </>
      )}
      <button
        type="button"
        className={styles.switch}
        onClick={() => setHow(how === "age" ? "date" : "age")}
      >
        {t(how === "age" ? "birth.date" : "birth.age")}
      </button>
    </div>
  );
}

/** As soon as one vaccination is chosen, there is room for another. */
function VaccinationInputs({ vaccines }: { vaccines: string[] }) {
  const { t } = useTranslation();
  const [chosen, setChosen] = useState<string[]>([]);
  return (
    <div className={`${styles.wide} ${styles.rows}`}>
      {[...chosen, ""].map((vaccine, index) => (
        <div key={index} className={styles.grid}>
          <label className="field">
            <Question text={t(index === 0 ? "field.vaccinations" : "my.anotherVaccine")} />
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
                <option key={option} value={option}>
                  {vaccineName(t, option)}
                </option>
              ))}
            </select>
          </label>
          {vaccine && (
            <label className="field">
              <Question text={t("my.vaccinatedOn")} mandatory />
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
      <Question text={t("my.textLanguage")} />
      <select name="language" defaultValue={currentLanguage()}>
        <option value="de">Deutsch</option>
        <option value="en">English</option>
      </select>
    </label>
  );
}
