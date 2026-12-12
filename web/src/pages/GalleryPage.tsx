import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";
import { useGallery, usePublicSettings } from "../api/queries";
import { CatCard } from "../components/CatCard";
import { CatLine } from "../components/CatLine";
import { FilterSheet } from "../components/FilterSheet";
import { Footer } from "../components/Footer";
import { usePageTitle } from "../components/Page";
import { Loading } from "../components/Loading";
import { parseFilters, toParams, type Filters } from "../lib/filters";
import { adoptionText } from "../lib/format";
import styles from "./gallery.module.css";

export default function GalleryPage() {
  const { t, i18n } = useTranslation();
  const [params, setParams] = useSearchParams();
  const [filtering, setFiltering] = useState(false);
  const filters = parseFilters(params);
  const count = Object.keys(filters).length;
  const gallery = useGallery(filters);
  const settings = usePublicSettings().data;
  const org = settings?.org_name;
  const adoption = settings && adoptionText(settings, i18n.language);
  const all = gallery.data?.pages.flat() ?? [];
  // The API mixes the cats. Only the first load is searched, so that the opening cat stays
  // when more are loaded.
  const lead = gallery.data?.pages[0]?.find((cat) => cat.status !== "reserved") ?? all[0];
  const cats = lead ? [lead, ...all.filter((cat) => cat.id !== lead.id)] : [];
  const heading = count
    ? t("gallery.filtered")
    : gallery.isSuccess && !gallery.hasNextPage
      ? t("gallery.count", { count: cats.length })
      : t("gallery.title");
  usePageTitle("Purrfolio");

  const closeFilter = useCallback(() => setFiltering(false), []);

  function apply(next: Filters) {
    setFiltering(false);
    setParams(toParams(next));
  }

  return (
    <>
      <div className={styles.header}>
        <h1>{t("gallery.welcome")}</h1>
        {/* The space keeps the line's height until the name is there. */}
        <p className="soft">
          {org ? t("gallery.from", { org }) : "\u00a0"}
          {/* Comes with the name, so the line does not grow later. */}
          {adoption && (
            <>
              {" "}
              <Link className={`link ${styles.how}`} to="/adoption">
                {t("adoption.title")}
              </Link>
            </>
          )}
        </p>
      </div>
      <CatLine />
      <main className={styles.main}>
        <div className={styles.bar}>
          <h2>{heading}</h2>
          <button type="button" onClick={() => setFiltering(true)}>
            {count ? t("filter.openCount", { count }) : t("filter.open")}
            <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
              <path d="M3 8H21M3 16H21" stroke="currentColor" strokeWidth="2.4" />
              <circle cx="15" cy="8" r="3.4" fill="currentColor" />
              <circle cx="9" cy="16" r="3.4" fill="currentColor" />
            </svg>
          </button>
        </div>

        <Loading
          query={gallery}
          outline={
            <>
              <p className="visually-hidden" role="status">
                {t("gallery.loading")}
              </p>
              <div className={`${styles.grid} ${styles.loading}`} aria-hidden="true">
                {[0, 1, 2, 3, 4].map((n) => (
                  <div key={n} className={styles.card}>
                    <div className={styles.empty} />
                    <div className={styles.line} />
                    <div className={styles.line} />
                  </div>
                ))}
              </div>
            </>
          }
        />
        {gallery.isSuccess && cats.length === 0 && (
          <div className="stack">
            <p>{t(count ? "gallery.noMatch" : "gallery.empty")}</p>
            {count > 0 && (
              <button type="button" className="button" onClick={() => apply({})}>
                {t("gallery.reset")}
              </button>
            )}
          </div>
        )}
        {cats.length > 0 && (
          <ul className={styles.grid}>
            {cats.map((cat) => (
              <li key={cat.id}>
                <CatCard cat={cat} lead={cat === lead} />
              </li>
            ))}
          </ul>
        )}
        {gallery.hasNextPage && (
          <button
            type="button"
            className={`button ${styles.more}`}
            disabled={gallery.isFetchingNextPage}
            onClick={() => void gallery.fetchNextPage()}
          >
            {t("gallery.more")}
          </button>
        )}
      </main>
      <Footer />
      <FilterSheet open={filtering} filters={filters} onApply={apply} onClose={closeFilter} />
    </>
  );
}
