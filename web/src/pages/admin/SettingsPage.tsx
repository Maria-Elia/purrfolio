import { useCallback, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { useSaveSetting, useSettings } from "../../api/admin";
import { usePublicSettings } from "../../api/queries";
import { statusOf } from "../../api/client";
import { Arrow } from "../../components/Arrow";
import { Loading } from "../../components/Loading";
import { Page } from "../../components/Page";
import { Sheet } from "../../components/Sheet";
import { Skeleton } from "../../components/Skeleton";
import { SETTINGS, settingValue, type SettingField } from "../../lib/settings";
import { translatorName } from "../../lib/translator";
import my from "../my.module.css";
import styles from "./admin.module.css";

export function SettingsPage() {
  const { t } = useTranslation();
  const settings = useSettings();
  const [changing, setChanging] = useState<SettingField | null>(null);
  const close = useCallback(() => setChanging(null), []);
  const find = (field: SettingField) => settings.data?.find(({ key }) => key === field.key);

  return (
    <Page title={t("adminSettings.title")} back>
      <h1>{t("adminSettings.title")}</h1>
      <Loading query={settings} outline={<Skeleton shape="lines" />} />
      {settings.data &&
        (["org", "operator"] as const).map((scope) => (
          <section key={scope} className={styles.group} aria-labelledby={scope}>
            <h2 id={scope}>{t(`adminSettings.${scope}`)}</h2>
            <ul className={my.facts}>
              {SETTINGS[scope].map((field) => {
                const setting = find(field);
                if (!setting) return null;
                const content = (
                  <>
                    <span>{t(`setting.${field.key}`)}</span>
                    <span className={setting.value === null ? my.open : my.answer}>
                      {settingValue(t, field, setting.value)}
                    </span>
                  </>
                );
                return (
                  <li key={field.key}>
                    {setting.editable ? (
                      <button type="button" className={my.fact} onClick={() => setChanging(field)}>
                        {content}
                        <Arrow />
                      </button>
                    ) : (
                      <div className={my.fact}>{content}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      <Sheet
        open={changing !== null}
        title={changing ? t(`setting.${changing.key}`) : ""}
        onClose={close}
      >
        {changing && (
          <SettingForm field={changing} current={find(changing)?.value} onClose={close} />
        )}
      </Sheet>
    </Page>
  );
}

function SettingForm({
  field,
  current,
  onClose,
}: {
  field: SettingField;
  current: unknown;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const translator = usePublicSettings().data?.translator;
  const save = useSaveSetting(field.key);
  const [value, setValue] = useState(current == null ? "" : String(current));
  const label = t(`setting.${field.key}`);
  const shorter = field.deletes && value !== "" && Number(value) < Number(current);

  function submit(event: FormEvent) {
    event.preventDefault();
    const answer =
      field.kind === "number"
        ? Number(value)
        : field.kind === "switch"
          ? value === "true"
          : value.trim() || null;
    save.mutate(answer, { onSuccess: onClose });
  }

  return (
    <form className="stack" onSubmit={submit}>
      <p>{t(`settingHelp.${field.key}`, { service: translatorName(translator) })}</p>
      {field.kind === "publish" && (
        <fieldset>
          <legend className="visually-hidden">{label}</legend>
          {(["auto", "review"] as const).map((mode) => (
            <label key={mode} className="choice">
              <input
                type="radio"
                name="value"
                checked={value === mode}
                onChange={() => setValue(mode)}
              />
              {t(`setting.${mode}`)}
            </label>
          ))}
        </fieldset>
      )}
      {field.kind === "switch" && (
        <fieldset>
          <legend className="visually-hidden">{label}</legend>
          {(["true", "false"] as const).map((choice) => (
            <label key={choice} className="choice">
              <input
                type="radio"
                name="value"
                checked={value === choice}
                onChange={() => setValue(choice)}
              />
              {t(choice === "true" ? "setting.on" : "setting.off")}
            </label>
          ))}
        </fieldset>
      )}
      {field.kind === "url" && (
        <label className="field">
          {t("adminSettings.url")}
          <input
            type="url"
            placeholder="https://"
            value={value}
            onChange={(event) => setValue(event.target.value)}
          />
        </label>
      )}
      {field.kind === "text" && (
        <label className="field">
          {t("adminSettings.text")}
          <textarea
            rows={12}
            maxLength={4000}
            value={value}
            onChange={(event) => setValue(event.target.value)}
          />
        </label>
      )}
      {field.kind === "number" && (
        <label className="field">
          {field.unit ? t(`adminSettings.in.${field.unit}`) : t("adminSettings.count")}
          <input
            type="number"
            inputMode="numeric"
            required
            min={field.min}
            max={field.max}
            value={value}
            onChange={(event) => setValue(event.target.value)}
          />
        </label>
      )}
      {/* Always there, so that screen readers notice when the text appears. */}
      <p role="status">
        {field.kind === "publish" &&
          value !== current &&
          t(value === "review" ? "adminSettings.toReview" : "adminSettings.toAuto")}
        {shorter && t("adminSettings.shorter")}
        {field.kind === "switch" &&
          value !== String(current) &&
          t(value === "true" ? "adminSettings.toTranslate" : "adminSettings.noTranslation")}
      </p>
      {save.isError && (
        <p className="error" role="alert">
          {t(statusOf(save.error) === 422 ? "adminSettings.invalid" : "my.failed")}
        </p>
      )}
      <button className="button" disabled={save.isPending}>
        {t("save")}
      </button>
    </form>
  );
}
