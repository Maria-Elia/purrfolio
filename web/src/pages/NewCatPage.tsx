import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { useCreateCat } from "../api/queries";
import { Page } from "../components/Page";

/** Only the first words. Everything else follows on the cat's own page. */
export default function NewCatPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const create = useCreateCat();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");

  function submit(event: FormEvent) {
    event.preventDefault();
    create.mutate(
      {
        ...(name.trim() && { name: name.trim() }),
        ...(description.trim() && { description: description.trim() }),
      },
      { onSuccess: (cat) => void navigate(`/my/cats/${cat.id}`, { replace: true }) },
    );
  }

  return (
    <Page title={t("my.new")} back>
      <form className="stack" onSubmit={submit}>
        <h1>{t("my.new")}</h1>
        <p>{t("my.newIntro")}</p>
        <label className="field">
          {t("my.name")}
          <input maxLength={50} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">
          {t("my.sentence")}
          <textarea
            maxLength={2000}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
        {create.isError && (
          <p className="error" role="alert">
            {t("my.failed")}
          </p>
        )}
        <button className="button" disabled={create.isPending || create.isSuccess}>
          {t("my.next")}
        </button>
      </form>
    </Page>
  );
}
