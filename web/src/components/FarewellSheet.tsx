import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import type { Me, StaffCat } from "../api/client";
import { useFarewell, usePublicSettings, type Farewell } from "../api/queries";
import { todayIso } from "../lib/birth";
import { cancelAll } from "../uploads/runner";
import styles from "./media.module.css";
import { Sheet } from "./Sheet";

interface Props {
  cat: StaffCat;
  me: Me;
  open: boolean;
  onClose: () => void;
}

/** The one place that takes a cat out of the app: first why, then the details. */
export function FarewellSheet(props: Props) {
  const { t } = useTranslation();
  return (
    <Sheet open={props.open} title={t("farewell.title")} onClose={props.onClose}>
      <FarewellForm {...props} />
    </Sheet>
  );
}

function FarewellForm({ cat, me, onClose }: Props) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data: settings } = usePublicSettings();
  const farewell = useFarewell(cat.id);
  const [why, setWhy] = useState<Farewell["what"] | null>(null);

  const name = cat.name ?? t("my.thisCat");
  // Rescuers delete only what nobody has seen yet. The API has the last word.
  const mayDelete = me.role !== "rescuer" || !cat.is_public;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const happened_on = String(form.get("date"));
    if (why === "adopted") {
      leave({ what: why, happened_on, details: String(form.get("details")).trim() || null });
    } else if (why === "deceased") leave({ what: why, happened_on });
    else if (why === "mistake") leave({ what: why });
  }

  function leave(answer: Farewell) {
    farewell.mutate(answer, {
      onSuccess: () => {
        void cancelAll(me.id, cat.id).catch(() => {}); // no storage, no files
        void navigate("/my/cats", { replace: true });
      },
    });
  }

  if (why === null) {
    return (
      <div className={styles.choices}>
        <button type="button" className="button-quiet" onClick={() => setWhy("adopted")}>
          {t("farewell.adopted", { name })}
        </button>
        <button type="button" className="button-quiet" onClick={() => setWhy("deceased")}>
          {t("farewell.deceased", { name })}
        </button>
        {mayDelete ? (
          <button type="button" className="button-quiet" onClick={() => setWhy("mistake")}>
            {t("farewell.mistake")}
          </button>
        ) : (
          <p className="soft">{t("farewell.notPublic")}</p>
        )}
      </div>
    );
  }

  const deletes = why === "mistake";
  return (
    <form className="stack" onSubmit={submit}>
      {/* The button that was tapped is gone, so the focus goes on here. */}
      <p ref={focus} tabIndex={-1}>
        {t(deletes ? "farewell.sureDelete" : "farewell.sureArchive", {
          name,
          count: settings?.archive_video_grace_days ?? 0,
        })}
      </p>
      {!deletes && (
        <label className="field">
          {t("farewell.when")}
          <input type="date" name="date" required max={todayIso()} defaultValue={todayIso()} />
        </label>
      )}
      {why === "adopted" && (
        <label className="field">
          {t("farewell.details")}
          <textarea name="details" maxLength={2000} />
        </label>
      )}
      {farewell.isError && (
        <p className="error" role="alert">
          {t("my.failed")}
        </p>
      )}
      <button className={deletes ? "button button-danger" : "button"} disabled={farewell.isPending}>
        {t(deletes ? "farewell.delete" : "farewell.archive")}
      </button>
      <button type="button" className="button-quiet" onClick={onClose}>
        {t("cancel")}
      </button>
    </form>
  );
}

const focus = (element: HTMLElement | null) => element?.focus();
