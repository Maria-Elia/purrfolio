import { memo, useDeferredValue, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";
import type { PublicSettings, StaffCat } from "../api/client";
import { isStaff, useMe, usePublicSettings, useStaffCats, type CatList } from "../api/queries";
import { Arrow } from "../components/Arrow";
import { BottomBar } from "../components/BottomBar";
import { Page } from "../components/Page";
import { Loading } from "../components/Loading";
import { SearchField } from "../components/SearchField";
import { Skeleton } from "../components/Skeleton";
import { catLines, waitsForApproval } from "../lib/catLines";
import { drawingOf, firstPhoto } from "../lib/format";
import { matches } from "../lib/search";
import type { Upload } from "../uploads/store";
import { useProgress, useUploads } from "../uploads/useUploads";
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
        <Loading query={cats} outline={<Skeleton shape="cats" />} />
        {cats.data?.length === 0 && <p className={styles.none}>{t(`my.none.${list}`)}</p>}
        {cats.data &&
          cats.data.length > 0 &&
          (mine ? <CatRows cats={cats.data} /> : <FindCats cats={cats.data} list={list} />)}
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

/** What "Alle Katzen" can be narrowed down to. */
const CHOICES = {
  waiting: waitsForApproval,
  hidden: (cat: StaffCat) => !cat.is_public,
  nobody: (cat: StaffCat) => cat.rescuer_id === null,
} satisfies Record<string, (cat: StaffCat, settings: PublicSettings) => boolean>;

/** Everybody's cats, with a search and a choice that stay in the address. */
function FindCats({ cats, list }: { cats: StaffCat[]; list: CatList }) {
  const { t } = useTranslation();
  const { data: me } = useMe();
  const { data: settings } = usePublicSettings();
  const [params, setParams] = useSearchParams();
  const saved = params.get("q") ?? "";
  const [search, setSearch] = useState(saved);
  // Hundreds of rows may follow later, the letters appear at once.
  const wanted = useDeferredValue(search).trim();

  const choices = (Object.keys(CHOICES) as (keyof typeof CHOICES)[]).filter(
    (key) => key !== "waiting" || (me && isStaff(me) && settings?.publish_mode === "review"),
  );
  const show = list === "all" ? choices.find((key) => key === params.get("show")) : undefined;
  const found = useMemo(
    () =>
      cats.filter(
        (cat) =>
          matches(wanted, cat.name, cat.rescuer_name) &&
          (!show || (settings && CHOICES[show](cat, settings))),
      ),
    [cats, wanted, show, settings],
  );

  function setParam(key: "q" | "show", value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  }

  // Not on every letter: browsers refuse to change the address that often.
  useEffect(() => {
    if (search === saved) return;
    const timer = setTimeout(() => setParam("q", search), 300);
    return () => clearTimeout(timer);
  });

  function result() {
    if (found.length > 0) return t("person.cats", { count: found.length });
    return wanted ? t("search.none", { search: wanted }) : t("my.noneSuch");
  }

  return (
    <>
      <div className={styles.find}>
        <SearchField value={search} hint={t("my.searchHint")} onSearch={setSearch} />
        {list === "all" && (
          <label className="field">
            {t("my.choose")}
            <select value={show ?? ""} onChange={(event) => setParam("show", event.target.value)}>
              <option value="">{t("my.only.all")}</option>
              {choices.map((key) => (
                <option key={key} value={key}>
                  {t(`my.only.${key}`)}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <p className="soft" role="status">
        {result()}
      </p>
      <CatRows cats={found} withRescuer />
    </>
  );
}

/** Drawn again only for other cats, not for each letter in the search. */
const CatRows = memo(function CatRows({
  cats,
  withRescuer = false,
}: {
  cats: StaffCat[];
  withRescuer?: boolean;
}) {
  const uploads = useUploads(useMe().data);
  return (
    <ul className={styles.list}>
      {cats.map((cat) => (
        <li key={cat.id}>
          <CatRow
            cat={cat}
            uploads={uploads.filter((upload) => upload.catId === cat.id)}
            withRescuer={withRescuer}
          />
        </li>
      ))}
    </ul>
  );
});

function CatRow({
  cat,
  uploads,
  withRescuer,
}: {
  cat: StaffCat;
  uploads: Upload[];
  withRescuer: boolean;
}) {
  const { t } = useTranslation();
  const drawing = drawingOf(cat);
  const src = drawing ?? firstPhoto(cat)?.thumb_url ?? undefined;
  return (
    <Link to={`/my/cats/${cat.id}`} className={styles.cat}>
      {src ? (
        <img
          src={src}
          alt=""
          width={92}
          height={92}
          loading="lazy"
          className={drawing && styles.drawing}
        />
      ) : (
        <span className={styles.blank} />
      )}
      <span>
        <strong>{cat.name ?? t("my.noName")}</strong>
        {catLines(t, cat).map((line) => (
          <span key={line}>{line}</span>
        ))}
        {withRescuer && (
          <span>
            {cat.rescuer_id
              ? t("my.with", { name: cat.rescuer_name ?? t("my.noName") })
              : t("my.withNobody")}
          </span>
        )}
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
