import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import type { Me } from "../api/client";
import { useCreateCat, useMe } from "../api/queries";
import { DrawingChoices, drawingIn } from "../components/DrawingSheet";
import { FileInput } from "../components/FileInput";
import media from "../components/media.module.css";
import { Page } from "../components/Page";
import { useAddFiles } from "../uploads/useAddFiles";

/** Only the first words and a picture. Everything else follows on the cat's own page. */
export default function NewCatPage() {
  const { t } = useTranslation();
  const { data: me } = useMe();
  return (
    <Page title={t("my.new")} back>
      {me && <NewCat me={me} />}
    </Page>
  );
}

function NewCat({ me }: { me: Me }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const create = useCreateCat();
  const { addFiles } = useAddFiles(me.id);
  const [files, setFiles] = useState<File[]>([]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name")).trim();
    const description = String(form.get("description")).trim();
    const drawing = files.length === 0 ? drawingIn(form) : null;
    create.mutate(
      {
        ...(name && { name }),
        ...(description && { description }),
        ...(drawing && { drawing }),
      },
      {
        onSuccess: async (cat) => {
          const refused = await addFiles(cat, files);
          void navigate(`/my/cats/${cat.id}`, { replace: true, state: { refused } });
        },
      },
    );
  }

  return (
    <form className="stack" onSubmit={submit}>
      <h1>{t("my.new")}</h1>
      <p>{t("my.newIntro")}</p>
      <label className="field">
        {t("my.name")}
        <input name="name" maxLength={50} />
      </label>
      <label className="field">
        {t("my.sentence")}
        <textarea name="description" maxLength={2000} />
      </label>
      <div className={media.single}>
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
      {create.isError && (
        <p className="error" role="alert">
          {t("my.failed")}
        </p>
      )}
      <button className="button" disabled={create.isPending || create.isSuccess}>
        {t("my.next")}
      </button>
    </form>
  );
}
