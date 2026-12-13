import type { TFunction } from "i18next";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { Thread } from "../api/client";
import { isStaff, useMe, useThreads } from "../api/queries";
import { Page } from "../components/Page";
import { Loading } from "../components/Loading";
import { Skeleton } from "../components/Skeleton";
import { drawingUrl, formatWhen, waitedFor } from "../lib/format";
import styles from "./threads.module.css";

// A wait this long shows in the danger colour: the admins get reminded about it.
const LONG_WAIT_MS = 2 * 24 * 60 * 60 * 1000;

export default function ThreadsPage() {
  const { t } = useTranslation();
  const threads = useThreads();
  const me = useMe();
  // Rescuers and admins get questions; adopters ask them.
  const answers = !!me.data && (isStaff(me.data) || me.data.role === "rescuer");
  // One clock for the whole list, so all rows agree on "today".
  const [now] = useState(() => new Date());
  const all = threads.data ?? [];
  // Who waits longest comes first. The server sends the newest first.
  const waiting = answers
    ? all
        .filter((thread) => thread.waiting_since)
        .sort((a, b) => (a.waiting_since ?? "").localeCompare(b.waiting_since ?? ""))
    : [];
  const rest = answers ? all.filter((thread) => !thread.waiting_since) : all;
  return (
    <Page title={t("threads.title")} back>
      <div className="stack">
        <h1>{t("threads.title")}</h1>
        <Loading query={threads} outline={<Skeleton shape="lines" />} />
        {threads.data?.length === 0 && (
          <>
            <p>{t(answers ? "threads.emptyForStaff" : "threads.empty")}</p>
            {!answers && (
              <Link className="button" to="/">
                {t("notFound.home")}
              </Link>
            )}
          </>
        )}
        {waiting.length > 0 ? (
          <>
            <Group title={t("threads.waitingGroup")} threads={waiting} staff={answers} now={now} />
            {rest.length > 0 && (
              <Group title={t("threads.answeredGroup")} threads={rest} staff={answers} now={now} />
            )}
          </>
        ) : (
          rest.length > 0 && <ThreadList threads={rest} staff={answers} now={now} />
        )}
      </div>
    </Page>
  );
}

interface ListProps {
  threads: Thread[];
  staff: boolean;
  now: Date;
}

function Group({ title, ...list }: ListProps & { title: string }) {
  return (
    <section className={styles.group}>
      <h2>{title}</h2>
      <ThreadList {...list} />
    </section>
  );
}

function ThreadList({ threads, staff, now }: ListProps) {
  return (
    <ul className={styles.list}>
      {threads.map((thread) => (
        <li key={thread.id}>
          <ThreadRow thread={thread} staff={staff} now={now} />
        </li>
      ))}
    </ul>
  );
}

function ThreadRow({ thread, staff, now }: { thread: Thread; staff: boolean; now: Date }) {
  const { t } = useTranslation();
  const picture = thread.cat_drawing ? drawingUrl(thread.cat_drawing) : thread.cat_thumb_url;
  const adopter = thread.adopter && (thread.adopter.name ?? thread.adopter.email);
  const long =
    !!thread.waiting_since &&
    now.getTime() - new Date(thread.waiting_since).getTime() > LONG_WAIT_MS;
  return (
    <Link
      to={`/threads/${thread.id}`}
      className={thread.unread ? `${styles.thread} ${styles.unread}` : styles.thread}
    >
      {picture ? (
        <img
          src={picture}
          alt=""
          width={56}
          height={56}
          loading="lazy"
          className={thread.cat_drawing ? styles.drawing : undefined}
        />
      ) : (
        <span className={styles.blank} />
      )}
      <span className={styles.body}>
        <span className={styles.head}>
          <strong>{thread.cat_name ?? t("threads.noName")}</strong>
          {adopter && <span className={styles.who}>{adopter}</span>}
          {thread.unread && <span className={styles.dot} aria-hidden="true" />}
          <time dateTime={thread.last_message_at}>
            {formatWhen(thread.last_message_at, t, now)}
          </time>
        </span>
        <span className={styles.preview}>{preview(thread, t)}</span>
        {staff && thread.waiting_since && (
          <span className={long ? styles.long : styles.waits}>
            {t("threads.waitsFor", { time: waitedFor(thread.waiting_since, t, now) })}
          </span>
        )}
        {thread.unread && <span className="visually-hidden">{t("threads.unread")}</span>}
      </span>
    </Link>
  );
}

/** "Du: Ja, …" or "Maria: Ja, …". The adopter's own words need no name: the row
 * already names them, or they are the one reading. */
function preview(thread: Thread, t: TFunction): string {
  const last = thread.last_message;
  if (!last) return t("threads.nothingYet");
  if (last.mine) return `${t("threads.you")}: ${last.body}`;
  if (last.author.role === "adopter") return last.body;
  return `${last.author.name ?? t("threads.deleted")}: ${last.body}`;
}
