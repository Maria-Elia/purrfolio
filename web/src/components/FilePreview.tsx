import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import styles from "./media.module.css";

/**
 * Shows a file straight from the phone, before or while it is uploaded. Nothing leaves the phone
 * for this, and nothing in the file can run: <img> and <video> only ever draw it.
 */
export function FilePreview({
  file,
  type = file.type,
  name,
  className,
}: {
  file: Blob;
  type?: string;
  name?: string;
  className?: string;
}) {
  const { t } = useTranslation();
  const [broken, setBroken] = useState(false);
  const isVideo = type.startsWith("video/");
  const show = useCallback(
    (element: HTMLImageElement | HTMLVideoElement | null) => {
      if (!element) return;
      const url = URL.createObjectURL(file);
      // Phones show a video's first picture only when told where to look.
      element.src = isVideo ? `${url}#t=0.1` : url;
      return () => URL.revokeObjectURL(url);
    },
    [file, isVideo],
  );

  // Not every browser can draw every format. The server can.
  if (broken) {
    return (
      <span className={styles.words}>{name ?? t(`media.one.${isVideo ? "video" : "photo"}`)}</span>
    );
  }
  if (!isVideo) {
    return <img ref={show} alt="" className={className} onError={() => setBroken(true)} />;
  }
  return (
    <>
      <video
        ref={show}
        className={className}
        aria-hidden="true"
        tabIndex={-1}
        preload="metadata"
        muted
        playsInline
        onError={() => setBroken(true)}
      />
      <span className={styles.note}>{t("media.isVideo")}</span>
    </>
  );
}
