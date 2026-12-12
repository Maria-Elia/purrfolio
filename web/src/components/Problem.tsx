import { useTranslation } from "react-i18next";
import { statusOf } from "../api/client";
import { NotFound } from "../pages/NotFoundPage";

/** Something couldn't be loaded. `busy`: it is being tried again. `again`: that failed too. */
export function Problem({
  error,
  busy = false,
  again = false,
  onRetry,
}: {
  error: unknown;
  busy?: boolean;
  again?: boolean;
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  const status = statusOf(error);
  // 422: the id in the address isn't one.
  if (status === 404 || status === 422) return <NotFound />;
  return (
    <div className="stack">
      <div className="stack" role="alert">
        <h2>{t("problem.title")}</h2>
        <p>{t(again && !busy ? "problem.again" : "problem.text")}</p>
      </div>
      {/* Not disabled while busy: that would take the focus away. */}
      <button
        type="button"
        className={busy ? "button button-busy" : "button"}
        aria-disabled={busy}
        onClick={busy ? undefined : onRetry}
      >
        {t(busy ? "problem.trying" : "problem.retry")}
      </button>
    </div>
  );
}
