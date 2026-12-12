import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router";
import { statusOf, type ThreadDetail } from "../api/client";
import { useMe, useReply, useThread } from "../api/queries";
import { Page } from "../components/Page";
import { Loading } from "../components/Loading";
import { Skeleton } from "../components/Skeleton";
import { formatDate } from "../lib/format";
import styles from "./threads.module.css";

type Message = ThreadDetail["messages"][number];

export default function ThreadPage() {
  const { id = "" } = useParams();
  const thread = useThread(id);
  return (
    <Page title={thread.data?.cat_name ?? undefined} back>
      <Loading query={thread} outline={<Skeleton shape="lines" />} />
      {thread.data && <Conversation thread={thread.data} />}
    </Page>
  );
}

function Conversation({ thread }: { thread: ThreadDetail }) {
  const { t } = useTranslation();
  const me = useMe();
  // The adopter asked and nobody answered yet: say what happens now.
  const asked = me.data?.role === "adopter" && !!thread.waiting_since;
  return (
    <div className="stack">
      <h1 className={styles.name}>{thread.cat_name ?? t("threads.noName")}</h1>
      {thread.adopter && (
        <p>
          {thread.adopter.name}{" "}
          <a className="link" href={`mailto:${thread.adopter.email}`}>
            {thread.adopter.email}
          </a>
        </p>
      )}
      <Link className="link" to={`/cats/${thread.cat_id}`}>
        {t("threads.toCat")}
      </Link>
      <ol className={styles.messages}>
        {thread.messages.map((message) => (
          <li key={message.id} className={message.mine ? styles.mine : undefined}>
            <strong>
              <Author message={message} />
            </strong>
            <span className="soft">, {formatDate(message.created_at)}</span>
            <p>{message.body}</p>
          </li>
        ))}
      </ol>
      {asked && (
        <p className={styles.arrived}>
          {t("threads.arrived", { name: thread.cat_name, email: me.data?.email })}
        </p>
      )}
      <ReplyForm threadId={thread.id} />
    </div>
  );
}

function Author({ message }: { message: Message }) {
  const { t } = useTranslation();
  const { name, role } = message.author;
  if (message.mine) return t("threads.me");
  if (role === null) return t("threads.deleted");
  return [name, t(`threads.${role}`)].filter(Boolean).join(", ");
}

function ReplyForm({ threadId }: { threadId: string }) {
  const { t } = useTranslation();
  const [body, setBody] = useState("");
  const reply = useReply(threadId);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (body.trim()) reply.mutate(body, { onSuccess: () => setBody("") });
  }

  return (
    <form className="stack" onSubmit={submit}>
      <label className="field">
        {t("threads.reply")}
        <textarea
          required
          maxLength={1000}
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
      </label>
      {reply.isError && (
        <p className="error" role="alert">
          {t(statusOf(reply.error) === 429 ? "ask.tooMany" : "threads.failed")}
        </p>
      )}
      <button className="button" disabled={reply.isPending}>
        {t("threads.send")}
      </button>
    </form>
  );
}
