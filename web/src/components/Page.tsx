import { useEffect, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { Footer } from "./Footer";
import styles from "./shell.module.css";
import { TopLinks } from "./TopLinks";

export function usePageTitle(title: string | undefined) {
  useEffect(() => {
    document.title = title && title !== "Purrfolio" ? `${title} | Purrfolio` : "Purrfolio";
  }, [title]);
}

export function BackButton() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  function back() {
    // React Router counts its own history entries. 0: the visitor came here directly.
    const state = window.history.state as { idx?: number } | null;
    void (state?.idx ? navigate(-1) : navigate("/"));
  }
  return (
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
  );
}

/** An ordinary page: navigation, one column of content, footer. */
export function Page({
  title,
  back = false,
  children,
}: {
  title?: string;
  back?: boolean;
  children: ReactNode;
}) {
  usePageTitle(title);
  return (
    <>
      <header className={styles.header}>
        {back ? <BackButton /> : <span />}
        <TopLinks />
      </header>
      <main className={styles.main}>{children}</main>
      <Footer />
    </>
  );
}
