import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { Cat } from "../api/client";
import { ageText, firstPhoto } from "../lib/format";
import styles from "../pages/gallery.module.css";

export function CatCard({ cat }: { cat: Cat }) {
  const { t } = useTranslation();
  const photo = firstPhoto(cat);
  const line = [
    ageText(t, cat),
    cat.region,
    cat.status === "reserved" ? t("filter.reserved") : null,
    cat.status === "available_from" ? t("filter.available_from") : null,
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <Link to={`/cats/${cat.id}`} className={styles.cat}>
      {/* The name follows as text, so the photo needs no description. */}
      <img src={photo?.thumb_url ?? undefined} alt="" width={400} height={480} loading="lazy" />
      <strong>{cat.name}</strong>
      <span>{line}</span>
    </Link>
  );
}
