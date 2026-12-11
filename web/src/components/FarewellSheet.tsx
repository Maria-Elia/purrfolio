import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import type { Me, StaffCat } from "../api/client";
import { useFarewell, usePublicSettings, type Farewell } from "../api/queries";
import { todayIso } from "../lib/birth";
import { cancelAll } from "../uploads/runner";
import { Sheet } from "./Sheet";

interface Props {
  cat: StaffCat;
  me: Me;
  open: boolean;
  onClose: () => void;
}

/** "What happened?": the one place that takes a cat out of the app. */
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
  const [what, setWhat] = useState<Farewell["what"] | null>(null);
  const [answer, setAnswer] = useState<Farewell | null>(null);

  const name = cat.name ?? t("my.thisCat");
  // Rescuers delete only what nobody has seen yet. The API has the last word.
  const mayDelete = me.role !== "rescuer" || !cat.is_public;
  const options = (["adopted", "deceased", "mistake"] as const).filter(
    (option) => option !== "mistake" || mayDelete,
  );

  function check(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const happened_on = String(form.get("date"));
    if (what === "adopted") {
      setAnswer({ what, happened_on, details: String(form.get("details")).trim() || null });
    } else if (what === "deceased") setAnswer({ what, happened_on });
    else if (what === "mistake") setAnswer({ what });
  }

  function confirm(answer: Farewell) {
    farewell.mutate(answer, {
      onSuccess: () => {
        void cancelAll(me.id, cat.id).catch(() => {}); // no storage, no files
        void navigate("/my/cats", { replace: true });
      },
    });
  }

  if (answer) {
    return (
      <div className="stack">
        <p>
          {t(answer.what === "mistake" ? "farewell.sureDelete" : "farewell.sureArchive", {
            name,
            count: settings?.archive_video_grace_days ?? 0,
          })}
        </p>
        {farewell.isError && (
          <p className="error" role="alert">
            {t("my.failed")}
          </p>
        )}
        <button
          type="button"
          className={answer.what === "mistake" ? "button button-danger" : "button"}
          disabled={farewell.isPending}
          onClick={() => confirm(answer)}
        >
          {t(answer.what === "mistake" ? "farewell.delete" : "farewell.archive")}
        </button>
        <button type="button" className="button-quiet" onClick={onClose}>
          {t("cancel")}
        </button>
      </div>
    );
  }

  return (
    <form className="stack" onSubmit={check}>
      <fieldset>
        <legend className="visually-hidden">{t("farewell.title")}</legend>
        {options.map((option) => (
          <label key={option} className="choice">
            <input
              type="radio"
              name="what"
              required
              value={option}
              checked={what === option}
              onChange={() => setWhat(option)}
            />
            {t(`farewell.${option}`, { name })}
          </label>
        ))}
      </fieldset>
      {(what === "adopted" || what === "deceased") && (
        <label className="field">
          {t("farewell.when")}
          <input type="date" name="date" required max={todayIso()} defaultValue={todayIso()} />
        </label>
      )}
      {what === "adopted" && (
        <label className="field">
          {t("farewell.details")}
          <textarea name="details" maxLength={2000} />
        </label>
      )}
      <button className="button">{t("my.next")}</button>
    </form>
  );
}
