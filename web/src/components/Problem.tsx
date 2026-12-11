import { useTranslation } from "react-i18next";
import { statusOf } from "../api/client";
import { NotFound } from "../pages/NotFoundPage";

/** Something couldn't be loaded. */
export function Problem({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const { t } = useTranslation();
  const status = statusOf(error);
  // 422: the id in the address isn't one.
  if (status === 404 || status === 422) return <NotFound />;
  return (
    <div className="stack" role="alert">
      <h2>{t("problem.title")}</h2>
      <p>{t("problem.text")}</p>
      <button type="button" className="button" onClick={onRetry}>
        {t("problem.retry")}
      </button>
    </div>
  );
}
