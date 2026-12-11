import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { useThreads } from "../api/queries";
import { Page } from "../components/Page";
import { Problem } from "../components/Problem";
import { Skeleton } from "../components/Skeleton";
import { formatDate } from "../lib/format";
import styles from "./threads.module.css";

export default function ThreadsPage() {
  const { t } = useTranslation();
  const threads = useThreads();
  return (
    <Page title={t("threads.title")} back>
      <div className="stack">
        <h1>{t("threads.title")}</h1>
        {threads.isPending && <Skeleton shape="lines" />}
        {threads.isError && (
          <Problem error={threads.error} onRetry={() => void threads.refetch()} />
        )}
        {threads.data?.length === 0 && (
          <>
            <p>{t("threads.empty")}</p>
            <Link className="button" to="/">
              {t("notFound.home")}
            </Link>
          </>
        )}
        <ul className={styles.list}>
          {threads.data?.map((thread) => (
            <li key={thread.id}>
              <Link to={`/threads/${thread.id}`}>
                <strong>{thread.cat_name ?? t("threads.noName")}</strong>
                <span>
                  {[
                    thread.adopter && (thread.adopter.name ?? thread.adopter.email),
                    t(thread.waiting_since ? "threads.waiting" : "threads.answered"),
                    formatDate(thread.last_message_at),
                  ]
                    .filter(Boolean)
                    .join(", ")}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </Page>
  );
}
