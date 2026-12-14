import { useCallback, useEffect, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router";
import { cameFromAbove, parentOf } from "../lib/back";
import { leaveGuarded } from "../lib/leaveGuard";
import { Footer } from "./Footer";
import styles from "./shell.module.css";

export function usePageTitle(title: string | undefined) {
  useEffect(() => {
    document.title = title && title !== "Purrfolio" ? `${title} | Purrfolio` : "Purrfolio";
  }, [title]);
}

/** To the page above this one, not simply to the last one. `to`: where that is. */
export function useGoBack(to?: string) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  return useCallback(() => {
    const parent = to ?? parentOf(pathname);
    void (cameFromAbove(pathname, parent) ? navigate(-1) : navigate(parent));
  }, [navigate, pathname, to]);
}

export function BackButton({ to }: { to?: string }) {
  const { t } = useTranslation();
  const goBack = useGoBack(to);
  // A page with unsaved input catches the way back and asks first.
  const back = () => (leaveGuarded() ? window.history.back() : goBack());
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

/** Pages with their own link in the top bar. They have nothing above them to go back to. */
const ROOTS = ["/threads", "/my/cats", "/admin", "/account", "/login"];

/** An ordinary page: one column of content, footer. */
export function Page({
  title,
  back = false,
  bottom,
  children,
}: {
  title?: string;
  /** Or the page that back leads to, if the address doesn't say. */
  back?: boolean | string;
  /** A button that stays at the bottom of the screen, above the footer. */
  bottom?: ReactNode;
  children: ReactNode;
}) {
  usePageTitle(title);
  const { pathname } = useLocation();
  // An empty row instead of the arrow, so the heading stays where it is on every page.
  const root = back === true && ROOTS.includes(pathname);
  return (
    <>
      {root ? (
        <div className={styles.backRow} aria-hidden="true">
          <span className={styles.backSpace} />
        </div>
      ) : (
        back && <BackButton to={back === true ? undefined : back} />
      )}
      <main className={styles.main}>{children}</main>
      {bottom}
      <Footer />
    </>
  );
}
