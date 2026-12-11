import { useState, type FormEvent, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { statusOf, type Me, type StaffCat } from "../api/client";
import { addVaccination, useCreateCat, useMe, useRefreshCat } from "../api/queries";
import { BottomArea } from "../components/BottomBar";
import { FieldGrid, LanguageInput, SECTIONS } from "../components/CatFields";
import styles from "../components/catForm.module.css";
import { DrawingChoices, drawingIn } from "../components/DrawingSheet";
import { FileInput } from "../components/FileInput";
import { Page } from "../components/Page";
import { catFrom, vaccinationsFrom, type NewVaccination } from "../lib/catFields";
import { useAddFiles } from "../uploads/useAddFiles";

/** Every question about a cat on one page. None of them has to be answered. */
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

  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <form className={styles.form} onSubmit={submit} onKeyDown={keepOpen}>
      <h1>{t("my.new")}</h1>
      <p className={styles.lead}>{t("my.newIntro")}</p>
      <p>{t("my.newPublic")}</p>

      <section>
        <h2>{t("section.basics")}</h2>
        <FieldGrid keys={SECTIONS.basics} />
        <LanguageInput />
      </section>

      <section>
        <h2>{t("section.picture")} *</h2>
        <div className={styles.picture}>
          <FileInput
            label={files.length > 0 ? t("media.chosen", { count: files.length }) : t("media.add")}
            onFiles={setFiles}
          />
        </div>
        {files.length === 0 && (
          <>
            <p>{t("drawing.instead")}</p>
            <DrawingChoices current={null} />
          </>
        )}
      </section>

      {(["nature", "health", "travel", "adoption"] as const).map((section) => (
        <section key={section}>
          <h2>{t(`section.${section}`)}</h2>
          <FieldGrid keys={SECTIONS[section]} />
        </section>
      ))}

      <BottomArea>
        {create.isError ? (
          <p className="error" role="alert">
            {t(statusOf(create.error) === 422 ? "my.invalid" : "my.failed")}
          </p>
        ) : (
          <p>{t("my.newReminder")}</p>
        )}
        <button className="button" disabled={create.isPending || create.isSuccess}>
          {t("my.create")}
        </button>
      </BottomArea>
    </form>
  );
}
