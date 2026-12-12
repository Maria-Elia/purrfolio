import { useEffect, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router";
import { cameFromAbove, parentOf } from "../lib/back";
import { Footer } from "./Footer";
import styles from "./shell.module.css";

export function usePageTitle(title: string | undefined) {
  useEffect(() => {
    document.title = title && title !== "Purrfolio" ? `${title} | Purrfolio` : "Purrfolio";
  }, [title]);
}

/** Leads to the page above this one, not simply to the last one. `to`: where that is. */
export function BackButton({ to }: { to?: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  function back() {
    const parent = to ?? parentOf(pathname);
    void (cameFromAbove(pathname, parent) ? navigate(-1) : navigate(parent));
  }
  return (
    <div className={styles.backRow}>
      <button type="button" className={styles.back} aria-label={t("back")} onClick={back}>
        <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
          <path
            d="M20 12H5M11 6L5 12L11 18"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
    </div>
  );
}

/** An ordinary page: one column of content, footer. */
export function Page({
  title,
  back = false,
  children,
}: {
  title?: string;
  /** Or the page that back leads to, if the address doesn't say. */
  back?: boolean | string;
  children: ReactNode;
}) {
  usePageTitle(title);
  return (
    <>
      {back && <BackButton to={back === true ? undefined : back} />}
      <main className={styles.main}>{children}</main>
      <Footer />
    </>
  );
}
