import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { StaffCat } from "../api/client";
import { useStaffCats, type CatList } from "../api/queries";
import { Arrow } from "../components/Arrow";
import { BottomBar } from "../components/BottomBar";
import { Page } from "../components/Page";
import { Problem } from "../components/Problem";
import { catLines } from "../lib/catLines";
import { drawingOf, firstPhoto } from "../lib/format";
import styles from "./my.module.css";

export default function MyCatsPage({ list }: { list: CatList }) {
  const { t } = useTranslation();
  const cats = useStaffCats(list);
  const title = t(`my.title.${list}`);
  const mine = list === "mine";
  return (
    <div className={mine ? styles.withBar : undefined}>
      <Page title={title} back>
        <h1>{title}</h1>
        {cats.isError && <Problem error={cats.error} onRetry={() => void cats.refetch()} />}
        {cats.data?.length === 0 && <p className={styles.none}>{t(`my.none.${list}`)}</p>}
        <ul className={styles.list}>
          {cats.data?.map((cat) => (
            <li key={cat.id}>
              <CatRow cat={cat} />
            </li>
          ))}
        </ul>
        {mine && (
          <nav className={styles.more} aria-label={t("my.others")}>
            <Link to="/my/cats/all">
              {t("my.title.all")}
              <Arrow />
            </Link>
            <Link to="/my/cats/archive">
              {t("my.title.archive")}
              <Arrow />
            </Link>
          </nav>
        )}
      </Page>
      {mine && <BottomBar to="/my/cats/new" label={t("my.new")} />}
    </div>
  );
}

function CatRow({ cat }: { cat: StaffCat }) {
  const { t } = useTranslation();
  const drawing = drawingOf(cat);
  const src = drawing ?? firstPhoto(cat)?.thumb_url ?? undefined;
  return (
    <Link to={`/my/cats/${cat.id}`} className={styles.cat}>
      {src ? (
        <img src={src} alt="" width={92} height={92} className={drawing && styles.drawing} />
      ) : (
        <span className={styles.blank} />
      )}
      <span>
        <strong>{cat.name ?? t("my.noName")}</strong>
        {catLines(t, cat).map((line) => (
          <span key={line}>{line}</span>
        ))}
      </span>
    </Link>
  );
}
