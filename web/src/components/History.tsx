import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { useHistory, type HistoryFilter } from "../api/admin";
import type { AuditEntry } from "../api/client";
import { formatMoment } from "../lib/format";
import { historyLine, type Detail } from "../lib/history";
import { Arrow } from "./Arrow";
import styles from "./history.module.css";
import { Loading } from "./Loading";
import { Skeleton } from "./Skeleton";

/** Who changed what, newest first. `linked`: entries lead to what they are about. */
export function History({ filter = {}, linked }: { filter?: HistoryFilter; linked: boolean }) {
  const { t } = useTranslation();
  const history = useHistory(filter);
  const entries = history.data?.pages.flat();
  return (
    <>
      <Loading query={history} outline={<Skeleton shape="lines" />} />
      {entries?.length === 0 && <p>{t("history.none")}</p>}
      {entries && entries.length > 0 && (
        <ol className={styles.list}>
          {entries.map((entry) => (
            <li key={entry.id}>
              <Entry entry={entry} to={linked ? pageOf(entry) : null} />
            </li>
          ))}
        </ol>
      )}
      {history.isFetchNextPageError && (
        <p className="error" role="alert">
          {t("history.moreFailed")}
        </p>
      )}
      {history.hasNextPage && (
        <button
          type="button"
          className="button-quiet"
          disabled={history.isFetchingNextPage}
          onClick={() => void history.fetchNextPage()}
        >
          {t("history.more")}
        </button>
      )}
    </>
  );
}

function pageOf({ entity, entity_id, entity_exists }: AuditEntry): string | null {
  if (!entity_exists) return null;
  return entity === "cat" ? `/my/cats/${entity_id}` : `/admin/people/${entity_id}`;
}

function Entry({ entry, to }: { entry: AuditEntry; to: string | null }) {
  const { t } = useTranslation();
  const { text, details } = historyLine(t, entry);
  return (
    <>
      {to ? (
        <Link to={to} className={styles.text}>
          {text}
          <Arrow />
        </Link>
      ) : (
        <p className={styles.text}>{text}</p>
      )}
      {details.map((detail) =>
        detail.long ? (
          <LongText key={detail.label} detail={detail} />
        ) : (
          <p key={detail.label}>
            {detail.label}: {detail.now}
            {detail.before !== null && ` (${t("history.before")}: ${detail.before})`}
          </p>
        ),
      )}
      <time dateTime={entry.created_at}>{formatMoment(entry.created_at)}</time>
    </>
  );
}

/** Two lines of the new text. A tap shows all of it, and the old one. */
function LongText({ detail: { label, now, before } }: { detail: Detail }) {
  const { t } = useTranslation();
  return (
    <details className={styles.long}>
      <summary>
        <span>
          {label}: {now}
        </span>
        <Arrow />
      </summary>
      <p>{now}</p>
      {before !== null && (
        <p>
          {t("history.before")}: {before}
        </p>
      )}
    </details>
  );
}
