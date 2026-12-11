import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { StaffCat } from "../api/client";
import { useMe, useStaffCats, type CatList } from "../api/queries";
import { Arrow } from "../components/Arrow";
import { BottomBar } from "../components/BottomBar";
import { Page } from "../components/Page";
import { Problem } from "../components/Problem";
import { Skeleton } from "../components/Skeleton";
import { catLines } from "../lib/catLines";
import { drawingOf, firstPhoto } from "../lib/format";
import type { Upload } from "../uploads/store";
import { useProgress, useUploads } from "../uploads/useUploads";
import styles from "./my.module.css";

export default function MyCatsPage({ list }: { list: CatList }) {
  const { t } = useTranslation();
  const cats = useStaffCats(list);
  const uploads = useUploads(useMe().data);
  const title = t(`my.title.${list}`);
  const mine = list === "mine";
  return (
    <div className={mine ? styles.withBar : undefined}>
      <Page title={title} back>
        <h1>{title}</h1>
        {cats.isPending && <Skeleton shape="cats" />}
        {cats.isError && <Problem error={cats.error} onRetry={() => void cats.refetch()} />}
        {cats.data?.length === 0 && <p className={styles.none}>{t(`my.none.${list}`)}</p>}
        <ul className={styles.list}>
          {cats.data?.map((cat) => (
            <li key={cat.id}>
              <CatRow cat={cat} uploads={uploads.filter((upload) => upload.catId === cat.id)} />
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

function CatRow({ cat, uploads }: { cat: StaffCat; uploads: Upload[] }) {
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
        {uploads[0] && <Uploading first={uploads[0]} count={uploads.length} />}
      </span>
    </Link>
  );
}

/** "Ein Foto wird hochgeladen, 64 %" */
function Uploading({ first, count }: { first: Upload; count: number }) {
  const { t } = useTranslation();
  const percent = useProgress(first.id);
  if (first.state === "failed") return <span>{t("upload.someFailed")}</span>;
  const text = t("upload.some", { count });
  return <span>{percent === null ? text : `${text}, ${t("upload.percent", { percent })}`}</span>;
}
