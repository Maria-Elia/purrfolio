import { useCallback, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { useApprove, usePeople, useReassign, useRestore } from "../api/admin";
import type { PublicSettings, StaffCat } from "../api/client";
import { usePublicSettings } from "../api/queries";
import { waitsForApproval } from "../lib/catLines";
import styles from "../pages/my.module.css";
import { Arrow } from "./Arrow";
import { Fold } from "./Fold";
import { KeeperSelect } from "./KeeperSelect";
import { Loading } from "./Loading";
import { Sheet } from "./Sheet";
import { Skeleton } from "./Skeleton";

/** What only an admin can do next for this cat: approve it, or bring it back. */
export function AdminActions({ cat }: { cat: StaffCat }) {
  const { t } = useTranslation();
  const { data: settings } = usePublicSettings();
  const approve = useApprove(cat.id);
  if (!settings) return null;
  if (cat.archived_at) return <Restore cat={cat} settings={settings} />;
  if (!waitsForApproval(cat, settings)) return null;
  return (
    <div className={styles.action}>
      <button
        type="button"
        className="button"
        disabled={approve.isPending}
        onClick={() => approve.mutate(true)}
      >
        {t("forAdmins.approve")}
      </button>
      {approve.isError && <Failed />}
    </div>
  );
}

/** The folded part of a cat's page that only admins see. */
export function AdminSection({ cat }: { cat: StaffCat }) {
  const { t } = useTranslation();
  const { data: settings } = usePublicSettings();
  const [reassigning, setReassigning] = useState(false);
  const close = useCallback(() => setReassigning(false), []);
  const approve = useApprove(cat.id);
  const approved =
    settings?.publish_mode === "review" && cat.published_at !== null && !cat.archived_at;
  const rescuer = (
    <>
      <span>{t("forAdmins.rescuer")}</span>
      <span className={cat.rescuer_id ? styles.answer : styles.open}>
        {cat.rescuer_name ?? t(cat.rescuer_id ? "my.noName" : "forAdmins.nobody")}
      </span>
    </>
  );

  return (
    <Fold title={t("forAdmins.title")}>
      <ul className={styles.facts}>
        <li>
          {cat.archived_at ? (
            <div className={styles.fact}>{rescuer}</div>
          ) : (
            <button type="button" className={styles.fact} onClick={() => setReassigning(true)}>
              {rescuer}
              <Arrow />
            </button>
          )}
        </li>
        <li>
          <Link className={styles.fact} to={`/admin/cats/${cat.id}/history`}>
            <span>{t("history.title")}</span>
            <span className={styles.answer}>{t("forAdmins.seeHistory")}</span>
            <Arrow />
          </Link>
        </li>
      </ul>
      {approved && (
        <div className={styles.action}>
          <button
            type="button"
            className="button-quiet"
            disabled={approve.isPending}
            onClick={() => approve.mutate(false)}
          >
            {t("forAdmins.unapprove")}
          </button>
          {approve.isError && <Failed />}
        </div>
      )}
      <Sheet open={reassigning} title={t("forAdmins.reassign")} onClose={close}>
        <Reassign cat={cat} onClose={close} />
      </Sheet>
    </Fold>
  );
}

function Failed() {
  const { t } = useTranslation();
  return (
    <p className="error" role="alert">
      {t("my.failed")}
    </p>
  );
}

function Reassign({ cat, onClose }: { cat: StaffCat; onClose: () => void }) {
  const { t } = useTranslation();
  const people = usePeople();
  const reassign = useReassign(cat.id);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const to = String(new FormData(event.currentTarget).get("to"));
    reassign.mutate(to, { onSuccess: onClose });
  }

  if (!people.data) return <Loading query={people} outline={<Skeleton shape="lines" />} />;
  return (
    <form className="stack" onSubmit={submit}>
      <KeeperSelect people={people.data} now={cat.rescuer_id} />
      {reassign.isError && <Failed />}
      <button className="button" disabled={reassign.isPending}>
        {t("save")}
      </button>
    </form>
  );
}

const DAY = 24 * 60 * 60 * 1000;

function Restore({ cat, settings }: { cat: StaffCat; settings: PublicSettings }) {
  const { t } = useTranslation();
  const [asking, setAsking] = useState(false);
  const close = useCallback(() => setAsking(false), []);
  return (
    <div className={styles.action}>
      <button type="button" className="button" onClick={() => setAsking(true)}>
        {t("forAdmins.restore")}
      </button>
      <Sheet open={asking} title={t("forAdmins.restore")} onClose={close}>
        <RestoreForm cat={cat} graceDays={settings.archive_video_grace_days} onClose={close} />
      </Sheet>
    </div>
  );
}

function RestoreForm({
  cat,
  graceDays,
  onClose,
}: {
  cat: StaffCat;
  graceDays: number;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const restore = useRestore(cat.id);
  // When the sheet opened. Asking for the time on each render would not be pure.
  const [now] = useState(() => Date.now());
  const videosGone = now > new Date(cat.archived_at ?? now).getTime() + graceDays * DAY;
  return (
    <div className="stack">
      <p>{t("forAdmins.restoreText", { name: cat.name ?? t("my.thisCat") })}</p>
      {videosGone && <p>{t("forAdmins.videosGone")}</p>}
      {restore.isError && <Failed />}
      <button
        type="button"
        className="button"
        disabled={restore.isPending}
        onClick={() => restore.mutate(undefined, { onSuccess: onClose })}
      >
        {t("forAdmins.restore")}
      </button>
      <button type="button" className="button-quiet" onClick={onClose}>
        {t("cancel")}
      </button>
    </div>
  );
}
