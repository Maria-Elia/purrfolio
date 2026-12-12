import { useState, type FormEvent, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { statusOf, type Me, type StaffCat } from "../api/client";
import { addVaccination, useCreateCat, useMe, useRefreshCat } from "../api/queries";
import { BottomArea } from "../components/BottomBar";
import { FieldGrid, GROUPS, LanguageInput } from "../components/CatFields";
import styles from "../components/catForm.module.css";
import { DrawingChoices, drawingIn } from "../components/DrawingSheet";
import { FileInput } from "../components/FileInput";
import { FilePreview } from "../components/FilePreview";
import { Fold } from "../components/Fold";
import media from "../components/media.module.css";
import { Page } from "../components/Page";
import { catFrom, countAnswers, vaccinationsFrom, type NewVaccination } from "../lib/catFields";
import { useAddFiles } from "../uploads/useAddFiles";

/** What the gallery needs comes first. Everything else is folded away, and nothing is mandatory. */
export default function NewCatPage() {
  const { t } = useTranslation();
  const { data: me } = useMe();
  return (
    <div className={styles.withBar}>
      <Page title={t("my.new")} back>
        {me && <NewCat me={me} />}
      </Page>
    </div>
  );
}

function NewCat({ me }: { me: Me }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const create = useCreateCat();
  const refresh = useRefreshCat();
  const { addFiles } = useAddFiles(me.id);
  const [files, setFiles] = useState<File[]>([]);
  const [form, setForm] = useState<FormData | null>(null);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const vaccinations = vaccinationsFrom(form);
    const drawing = files.length === 0 ? drawingIn(form) : null;
    create.mutate(
      { ...catFrom(form), ...(drawing && { drawing }) },
      { onSuccess: (cat) => finish(cat, vaccinations) },
    );
  }

  /** The cat is there. What belongs to it follows, and its own page says what didn't work. */
  async function finish(cat: StaffCat, vaccinations: NewVaccination[]) {
    let vaccinationsLost = false;
    for (const vaccination of vaccinations) {
      await addVaccination(cat.id, vaccination).catch(() => (vaccinationsLost = true));
    }
    if (vaccinations.length > 0) refresh(cat.id);
    const refused = await addFiles(cat, files);
    const state = { refused, vaccinationsLost };
    void navigate(`/my/cats/${cat.id}`, { replace: true, state });
  }

  /** Nothing is mandatory, so "next" on a phone's keyboard would send a half-filled form. */
  function keepOpen(event: KeyboardEvent) {
    if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault();
  }

  /** The browser can't point at a field that is folded away. */
  function unfold(event: FormEvent) {
    const folded = (event.target as HTMLElement).closest("details");
    if (folded) folded.open = true;
  }

  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <form
      className={styles.form}
      onSubmit={submit}
      onKeyDown={keepOpen}
      onInvalidCapture={unfold}
      onChange={(event) => setForm(new FormData(event.currentTarget))}
    >
      <h1>{t("my.new")}</h1>
      <p className={styles.lead}>{t("my.newIntro")}</p>

      {files.length === 0 ? (
        <FileInput wide label={`${t("media.add")} *`} onFiles={setFiles} />
      ) : (
        <ul className={media.grid}>
          {files.map((file, index) => (
            <li key={`${file.name} ${file.lastModified} ${index}`}>
              <div className={media.tile}>
                <FilePreview file={file} name={file.name} />
              </div>
              <button
                type="button"
                className={media.action}
                aria-label={t("my.removeThis", { what: file.name })}
                onClick={() => setFiles(files.filter((other) => other !== file))}
              >
                {t("my.remove")}
              </button>
            </li>
          ))}
          <li>
            <FileInput
              label={t("media.add")}
              onFiles={(more) => setFiles((chosen) => [...chosen, ...more])}
            />
          </li>
        </ul>
      )}
      {files.length === 0 && (
        <Fold title={t("drawing.instead")}>
          <DrawingChoices current={null} />
        </Fold>
      )}
      <div className={styles.first}>
        <FieldGrid keys={["name", "sex", "birth_date", "description"]} />
      </div>

      <h2>{t("my.more")}</h2>
      <p className="soft">{t("my.moreText")}</p>
      {(["looks", "nature", "health", "travel", "adoption"] as const).map((group) => {
        const keys = GROUPS[group];
        const done = form ? countAnswers(form, keys) : 0;
        return (
          <Fold
            key={group}
            title={t(`section.${group}`)}
            note={t("my.answered", { done, all: keys.length })}
          >
            <FieldGrid keys={keys} />
            {group === "nature" && <LanguageInput />}
          </Fold>
        );
      })}

      <BottomArea>
        {create.isError ? (
          <p className="error" role="alert">
            {t(statusOf(create.error) === 422 ? "my.invalid" : "my.failed")}
          </p>
        ) : (
          <p>{t("my.newReminder")}</p>
        )}
        <button className="button" disabled={create.isPending || create.isSuccess}>
          {t(create.isPending || create.isSuccess ? "my.creating" : "my.create")}
        </button>
      </BottomArea>
    </form>
  );
}
