import { useTranslation } from "react-i18next";
import styles from "./Skeleton.module.css";

type Shape = "cat" | "cats" | "lines";

/** The outline of what is about to come. "cat": a photo and text. "cats": a list with photos. */
export function Skeleton({ shape }: { shape: Shape }) {
  const { t } = useTranslation();
  return (
    <div className={styles.skeleton} role="status">
      <span className="visually-hidden">{t("loading")}</span>
      {shape === "cat" && <div className={styles.photo} aria-hidden="true" />}
      {shape !== "cats" && <div className={`${styles.line} ${styles.title}`} aria-hidden="true" />}
      {[0, 1, 2, 3].map((n) =>
        shape === "cats" ? (
          <div key={n} className={styles.row} aria-hidden="true">
            <div className={styles.square} />
            <div className={styles.words}>
              <Line half />
              <Line />
            </div>
          </div>
        ) : (
          <div key={n} className={styles.words} aria-hidden="true">
            <Line half={n % 2 === 1} />
          </div>
        ),
      )}
    </div>
  );
}

function Line({ half = false }: { half?: boolean }) {
  return <div className={`${styles.line} ${half ? styles.short : styles.medium}`} />;
}
