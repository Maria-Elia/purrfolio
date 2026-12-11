import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import type { Drawing, StaffCat } from "../api/client";
import { useSaveCat } from "../api/queries";
import { DRAWINGS, drawingUrl } from "../lib/format";
import styles from "./media.module.css";
import { Sheet } from "./Sheet";

/** Nine drawn cats to choose from. The answer is the form's "drawing". */
export function DrawingChoices({ current }: { current: Drawing | null }) {
  const { t } = useTranslation();
  return (
    <fieldset>
      <legend className="visually-hidden">{t("drawing.title")}</legend>
      <div className={styles.drawings}>
        {DRAWINGS.map((drawing) => (
          <label key={drawing}>
            <input
              className="visually-hidden"
              type="radio"
              name="drawing"
              value={drawing}
              defaultChecked={drawing === current}
            />
            <img src={drawingUrl(drawing)} alt="" />
            {t(`drawing.${drawing}`)}
          </label>
        ))}
      </div>
      <label className="choice">
        <input type="radio" name="drawing" value="" defaultChecked={current === null} />
        {t("drawing.none")}
      </label>
    </fieldset>
  );
}

export function drawingIn(form: FormData): Drawing | null {
  return DRAWINGS.find((drawing) => drawing === form.get("drawing")) ?? null;
}

export function DrawingSheet({
  cat,
  open,
  onClose,
}: {
  cat: StaffCat;
  open: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Sheet open={open} title={t("drawing.title")} onClose={onClose}>
      <DrawingForm cat={cat} onClose={onClose} />
    </Sheet>
  );
}

function DrawingForm({ cat, onClose }: { cat: StaffCat; onClose: () => void }) {
  const { t } = useTranslation();
  const save = useSaveCat(cat.id);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    save.mutate({ drawing: drawingIn(new FormData(event.currentTarget)) }, { onSuccess: onClose });
  }

  return (
    <form className="stack" onSubmit={submit}>
      <p>{t("drawing.text", { name: cat.name ?? t("my.thisCat") })}</p>
      <DrawingChoices current={cat.drawing} />
      {save.isError && (
        <p className="error" role="alert">
          {t("my.failed")}
        </p>
      )}
      <button className="button" disabled={save.isPending}>
        {t("drawing.take")}
      </button>
    </form>
  );
}
