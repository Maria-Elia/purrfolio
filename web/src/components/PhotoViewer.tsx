import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import styles from "./PhotoViewer.module.css";

export type ViewerPhoto = { src: string; alt: string };

/** The photos of a cat, whole and as large as the screen allows, starting at `start`.
 * Swipe or the arrows (keys too) move between them. The X, Escape, a tap beside the photo
 * and the phone's back gesture close it: opening adds a history entry, so going back
 * closes the viewer instead of leaving the cat. */
export function PhotoViewer({
  photos,
  start,
  label,
  onClose,
}: {
  photos: ViewerPhoto[];
  start: number;
  label: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const strip = useRef<HTMLUListElement>(null);
  const [index, setIndex] = useState(start);
  const several = photos.length > 1;

  // Back closes the viewer. Every other way of closing goes back too, so the extra
  // history entry never stays behind.
  // `onClose` should keep its identity (useCallback), or each change adds a listener anew.
  useEffect(() => {
    // Not twice: React mounts twice in development.
    if (!window.history.state?.photoViewer) {
      window.history.pushState({ ...window.history.state, photoViewer: true }, "");
    }
    window.addEventListener("popstate", onClose);
    return () => window.removeEventListener("popstate", onClose);
  }, [onClose]);
  const close = useCallback(() => window.history.back(), []);

  useLayoutEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    const list = strip.current;
    // At once: the strip glides only when moving between photos.
    list?.scrollTo({ left: start * list.clientWidth, behavior: "instant" });
  }, [start]);

  const go = useCallback(
    (to: number) => {
      const list = strip.current;
      if (!list || to < 0 || to >= photos.length) return;
      // Smooth unless reduced motion is asked for (the strip's scroll-behavior).
      list.scrollTo({ left: to * list.clientWidth });
    },
    [photos.length],
  );

  function onKey(event: React.KeyboardEvent) {
    if (event.key === "ArrowLeft") go(index - 1);
    else if (event.key === "ArrowRight") go(index + 1);
    else return;
    event.preventDefault();
  }

  function onScroll() {
    const list = strip.current;
    if (list && list.clientWidth) setIndex(Math.round(list.scrollLeft / list.clientWidth));
  }

  return (
    <dialog
      ref={dialog}
      className={styles.viewer}
      aria-label={label}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onKeyDown={onKey}
    >
      <ul ref={strip} className={styles.strip} onScroll={onScroll}>
        {photos.map((photo, number) => (
          // A tap on the dark space beside a photo closes; a tap on the photo does not.
          <li
            key={photo.src}
            onClick={(event) => event.target === event.currentTarget && close()}
            aria-hidden={number !== index}
          >
            <img src={photo.src} alt={photo.alt} draggable={false} />
          </li>
        ))}
      </ul>
      {several && (
        <p className={styles.count} aria-live="polite">
          {t("viewer.count", { number: index + 1, total: photos.length })}
        </p>
      )}
      {several && (
        <>
          <button
            type="button"
            className={`${styles.nav} ${styles.previous}`}
            aria-label={t("viewer.previous")}
            disabled={index === 0}
            onClick={() => go(index - 1)}
          >
            <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
              <path d="M15 5l-7 7 7 7" />
            </svg>
          </button>
          <button
            type="button"
            className={`${styles.nav} ${styles.next}`}
            aria-label={t("viewer.next")}
            disabled={index === photos.length - 1}
            onClick={() => go(index + 1)}
          >
            <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
              <path d="M9 5l7 7-7 7" />
            </svg>
          </button>
        </>
      )}
      <button type="button" className={styles.close} aria-label={t("close")} onClick={close}>
        <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
          <path d="M6 6L18 18M18 6L6 18" />
        </svg>
      </button>
    </dialog>
  );
}
