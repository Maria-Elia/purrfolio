import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { Cat } from "../api/client";
import { traits } from "../lib/facts";
import { ageText, drawingOf, firstPhoto } from "../lib/format";
import { shownText } from "../lib/texts";
import styles from "../pages/gallery.module.css";

/** `lead`: the first cat, large and with its story. */
export function CatCard({ cat, lead = false }: { cat: Cat; lead?: boolean }) {
  const { t, i18n } = useTranslation();
  // The cat's page says that it's translated and offers the original.
  const story = lead ? shownText(cat, "description", i18n.language) : null;
  const photo = firstPhoto(cat);
  const drawing = drawingOf(cat);
  const line = [
    ageText(t, cat),
    cat.region,
    cat.status === "reserved" ? t("filter.reserved") : null,
    cat.status === "available_from" ? t("filter.available_from") : null,
  ]
    .filter(Boolean)
    .join(", ");
  const about = traits(t, cat).slice(0, 3).join(", ");
  return (
    <Link to={`/cats/${cat.id}`} className={lead ? `${styles.cat} ${styles.lead}` : styles.cat}>
      {/* The name follows as text, so the photo needs no description. */}
      <img
        src={drawing ?? (lead ? photo?.full_url : photo?.thumb_url) ?? undefined}
        className={drawing && styles.drawing}
        alt=""
        width={400}
        height={480}
        loading={lead ? "eager" : "lazy"}
      />
      <div>
        <strong>{cat.name}</strong>
        {story && <p lang={story.lang}>{story.text}</p>}
        <span>{line}</span>
        {about && <span className={styles.about}>{about}</span>}
      </div>
    </Link>
  );
}
