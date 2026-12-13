import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Me, Media, StaffCat } from "../api/client";
import { useDeleteMedia, useOrderMedia, usePublicSettings } from "../api/queries";
import { drawingOf, firstPhoto } from "../lib/format";
import { cancel, retry } from "../uploads/runner";
import { removeSent, useSent, type Sent } from "../uploads/sent";
import type { Upload } from "../uploads/store";
import { roomFor, useAddFiles, type Refused } from "../uploads/useAddFiles";
import { useProgress, useUploads } from "../uploads/useUploads";
import { DrawingSheet } from "./DrawingSheet";
import { FileInput, Plus } from "./FileInput";
import { FilePreview } from "./FilePreview";
import styles from "./media.module.css";
import { Sheet } from "./Sheet";

/** A cat's photos and videos, those on their way, and a place for new ones. */
export function MediaStrip({
  cat,
  me,
  editable,
  refusedBefore = [],
}: {
  cat: StaffCat;
  me: Me;
  editable: boolean;
  refusedBefore?: Refused[];
}) {
  const { t } = useTranslation();
  const { data: settings } = usePublicSettings();
  const allSent = useSent();
  const sent = allSent.filter((item) => item.catId === cat.id);
  const sentIds = new Set(sent.map((item) => item.id));
  const uploads = useUploads(me).filter(
    (upload) => upload.catId === cat.id && !sentIds.has(upload.id),
  );
  const { addFiles, busy, preparing } = useAddFiles(me.id);
  const uploadIds = new Set(uploads.map((upload) => upload.id));
  const [refused, setRefused] = useState(refusedBefore);
  const [openId, setOpenId] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);
  const closeMedia = useCallback(() => setOpenId(null), []);
  const closeDrawings = useCallback(() => setChoosing(false), []);

  // One that is still on its way shows up as an upload, on the phone that sends it. After
  // that, this phone keeps showing its own copy until the server's pictures are ready.
  const byRef = new Map(cat.media.map((item) => [item.upload_ref, item]));
  const unfinished = sent.filter((item) => !isFinished(byRef.get(item.ref)));
  const shownBySent = new Set(unfinished.map((item) => item.ref));
  const media = cat.media.filter(
    (item) => item.status !== "uploading" && !shownBySent.has(item.upload_ref ?? ""),
  );
  useForgetFinished(sent, byRef);
  const opened = media.find((item) => item.id === openId);
  const room = settings && roomFor(cat, uploads, settings);
  const full = room !== undefined && room.photo <= 0 && room.video <= 0;
  const drawing = drawingOf(cat);
  const offerDrawing = editable && !firstPhoto(cat);

  return (
    <div className={styles.strip}>
      <ul className={styles.grid}>
        {drawing && (
          <li>
            <Tap
              onTap={offerDrawing ? () => setChoosing(true) : undefined}
              label={t("drawing.change")}
            >
              <img className={styles.drawing} src={drawing} alt="" />
            </Tap>
          </li>
        )}
        {!drawing &&
          offerDrawing &&
          cat.media.length + uploads.length + preparing.length + sent.length === 0 && (
            <li>
              <button
                type="button"
                className={`${styles.tile} ${styles.add}`}
                onClick={() => setChoosing(true)}
              >
                <Plus />
                {t("drawing.pick")}
              </button>
            </li>
          )}
        {media.map((item, index) => (
          <li key={item.id}>
            <Tap
              onTap={editable ? () => setOpenId(item.id) : undefined}
              label={t(`media.${item.kind}`, { number: index + 1 })}
            >
              <MediaTile item={item} />
            </Tap>
          </li>
        ))}
        {editable &&
          unfinished.map((item) => (
            <li key={item.id}>
              <WaitingTile file={item.file} type={item.type} status={t("upload.almost")} />
            </li>
          ))}
        {editable &&
          uploads.map((upload) => (
            <li key={upload.id}>
              <UploadTile upload={upload} />
            </li>
          ))}
        {editable &&
          preparing
            .filter((item) => !item.id || !uploadIds.has(item.id))
            .map(({ file }, index) => (
              <li key={`preparing-${index}`}>
                <WaitingTile file={file} type={file.type} status={t("upload.preparing")} />
              </li>
            ))}
        {editable && !full && (
          <li>
            <FileInput
              label={t("media.add")}
              disabled={busy}
              onFiles={(files) => void addFiles(cat, files).then(setRefused)}
            />
          </li>
        )}
      </ul>
      {refused.length > 0 && (
        <div role="alert">
          {refused.map(({ file, why }, index) => (
            <p key={index} className="error">
              {file && `${file}: `}
              {t(`refused.${why}`, {
                seconds: settings?.max_video_seconds,
                mb: settings?.max_video_upload_mb,
                photos: settings?.max_photos_per_cat,
                videos: settings?.max_videos_per_cat,
              })}
            </p>
          ))}
        </div>
      )}
      {editable && full && (
        <p className="soft">
          {t("refused.many", {
            photos: settings?.max_photos_per_cat,
            videos: settings?.max_videos_per_cat,
          })}
        </p>
      )}
      <MediaSheet cat={cat} item={opened} onClose={closeMedia} />
      <DrawingSheet cat={cat} open={choosing} onClose={closeDrawings} />
    </div>
  );
}

/** Whether the server has finished with a media item: its own pictures, or no luck. */
function isFinished(item: Media | undefined): boolean {
  return item?.status === "ready" || item?.status === "failed";
}

/** Lets go of the phone's copies once the server's pictures are there, or the media is gone. */
function useForgetFinished(sent: readonly Sent[], byRef: Map<string | null | undefined, Media>) {
  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    for (const item of sent) {
      const media = byRef.get(item.ref);
      if (isFinished(media)) removeSent(item.id);
      // Not among the cat's media (deleted, or the cat was loaded before it existed): give
      // the page a minute to load it again.
      else if (!media)
        timers.push(setTimeout(() => removeSent(item.id), 60_000 - (Date.now() - item.sentAt)));
    }
    return () => timers.forEach(clearTimeout);
  }, [sent, byRef]);
}

/** The phone's own copy of a file, while it waits for something other than the upload. */
function WaitingTile({ file, type, status }: { file: Blob; type: string; status: string }) {
  return (
    <>
      <div className={styles.tile}>
        <FilePreview file={file} type={type} className={styles.pending} />
      </div>
      <p className="soft">{status}</p>
    </>
  );
}

/** A button if there is something to do, otherwise just the picture. */
function Tap({
  onTap,
  label,
  children,
}: {
  onTap?: () => void;
  label: string;
  children: React.ReactNode;
}) {
  if (!onTap) return <div className={styles.tile}>{children}</div>;
  return (
    <button type="button" className={styles.tile} aria-label={label} onClick={onTap}>
      {children}
    </button>
  );
}

function MediaTile({ item }: { item: Media }) {
  const { t } = useTranslation();
  if (item.thumb_url) {
    return (
      <>
        <img src={item.thumb_url} alt="" />
        {item.kind === "video" && <span className={styles.note}>{t("media.isVideo")}</span>}
      </>
    );
  }
  return (
    <span className={styles.words}>
      {t(item.status === "failed" ? "media.broken" : "media.processing")}
    </span>
  );
}

function UploadTile({ upload }: { upload: Upload }) {
  const { t } = useTranslation();
  const percent = useProgress(upload.id);
  // The queue hands out a new copy of the file with every change. The first one will do.
  const [file] = useState(upload.file);
  const failed = upload.state === "failed";
  const status = failed
    ? t(`upload.error.${upload.error ?? "unknown"}`)
    : percent !== null
      ? t("upload.percent", { percent })
      : t(navigator.onLine ? "upload.waiting" : "upload.offline");

  return (
    <>
      <div className={styles.tile}>
        <FilePreview file={file} type={upload.type} className={styles.pending} />
      </div>
      <p className={failed ? "error" : "soft"}>{status}</p>
      {failed && (
        <button type="button" className={styles.action} onClick={() => void retry(upload.id)}>
          {t("upload.retry")}
        </button>
      )}
      <button type="button" className={styles.action} onClick={() => void cancel(upload.id)}>
        {t(failed ? "my.remove" : "cancel")}
      </button>
    </>
  );
}

function MediaSheet({
  cat,
  item,
  onClose,
}: {
  cat: StaffCat;
  item: Media | undefined;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Sheet
      open={item !== undefined}
      title={item ? t(`media.one.${item.kind}`) : ""}
      onClose={onClose}
    >
      {item && <MediaForm key={item.id} cat={cat} item={item} onClose={onClose} />}
    </Sheet>
  );
}

function MediaForm({ cat, item, onClose }: { cat: StaffCat; item: Media; onClose: () => void }) {
  const { t } = useTranslation();
  const [sure, setSure] = useState(false);
  const remove = useDeleteMedia(cat.id);
  const order = useOrderMedia(cat.id);
  const done = { onSuccess: onClose };
  const isCover = firstPhoto(cat)?.id === item.id;

  function makeCover() {
    const others = cat.media.map((m) => m.id).filter((id) => id !== item.id);
    order.mutate([item.id, ...others], done);
  }

  return (
    <div className="stack">
      {item.video_url ? (
        <video className={styles.large} src={item.video_url} controls muted playsInline />
      ) : (
        item.full_url && <img className={styles.large} src={item.full_url} alt="" />
      )}
      {isCover && <p>{t("media.isCover")}</p>}
      {(remove.isError || order.isError) && (
        <p className="error" role="alert">
          {t("my.failed")}
        </p>
      )}
      {sure ? (
        <>
          <p>{t(`media.sure.${item.kind}`)}</p>
          <button
            type="button"
            className="button button-danger"
            disabled={remove.isPending}
            onClick={() => remove.mutate(item.id, done)}
          >
            {t("media.deleteNow")}
          </button>
          <button type="button" className="button-quiet" onClick={() => setSure(false)}>
            {t("cancel")}
          </button>
        </>
      ) : (
        <>
          {item.kind === "photo" && item.thumb_url && !isCover && (
            <button type="button" className="button" disabled={order.isPending} onClick={makeCover}>
              {t("media.makeCover")}
            </button>
          )}
          <button type="button" className="button-quiet" onClick={() => setSure(true)}>
            {t("media.delete")}
          </button>
        </>
      )}
    </div>
  );
}
