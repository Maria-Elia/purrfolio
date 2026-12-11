import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";
import { useGallery } from "../api/queries";
import { CatCard } from "../components/CatCard";
import { FilterSheet } from "../components/FilterSheet";
import { Footer } from "../components/Footer";
import { usePageTitle } from "../components/Page";
import { Problem } from "../components/Problem";
import { Sunset } from "../components/Sunset";
import { parseFilters, toParams, type Filters } from "../lib/filters";
import styles from "./gallery.module.css";

export default function GalleryPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const [filtering, setFiltering] = useState(false);
  const filters = parseFilters(params);
  const count = Object.keys(filters).length;
  const gallery = useGallery(filters);
  const cats = gallery.data?.pages.flat() ?? [];
  usePageTitle("Purrfolio");

  const closeFilter = useCallback(() => setFiltering(false), []);

  function apply(next: Filters) {
    setFiltering(false);
    setParams(toParams(next));
  }

  return (
    <>
      <Sunset />
      <main className={styles.main}>
        <div className={styles.bar}>
          <h1>{t(count ? "gallery.filtered" : "gallery.title")}</h1>
          <button type="button" onClick={() => setFiltering(true)}>
            {count ? t("filter.openCount", { count }) : t("filter.open")}
            <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
              <path d="M3 8H21M3 16H21" stroke="currentColor" strokeWidth="2.4" />
              <circle cx="15" cy="8" r="3.4" fill="currentColor" />
              <circle cx="9" cy="16" r="3.4" fill="currentColor" />
            </svg>
          </button>
        </div>

        {gallery.isPending && (
          <>
            <p className="visually-hidden" role="status">
              {t("gallery.loading")}
            </p>
            <div className={styles.grid} aria-hidden="true">
              {[0, 1, 2, 3].map((n) => (
                <div key={n} className={styles.empty} />
              ))}
            </div>
          </>
        )}
        {gallery.isError && cats.length === 0 && (
          <Problem error={gallery.error} onRetry={() => void gallery.refetch()} />
        )}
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
                <CatCard cat={cat} />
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
