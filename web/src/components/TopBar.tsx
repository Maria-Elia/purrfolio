import { useTranslation } from "react-i18next";
import { Link, useLocation } from "react-router";
import { isKeeper, isStaff, useMe, useUpdateMe } from "../api/queries";
import { setLanguage } from "../i18n";
import styles from "./shell.module.css";

/** The same on every page. It stands above the routes, so it stays put when the page changes. */
export function TopBar() {
  const { t, i18n } = useTranslation();
  const me = useMe();
  const { mutate } = useUpdateMe();
  const other = i18n.language === "de" ? "en" : "de";

  function switchLanguage() {
    setLanguage(other);
    if (me.data) mutate({ language: other });
  }

  return (
    <header className={me.data ? `${styles.top} ${styles.full}` : styles.top}>
      <Link to="/" className={styles.logo}>
        Purrfolio
      </Link>
      <nav className={styles.links}>
        <NavItem to="/" below="/cats/" label={t("nav.home")} />
        {me.data && isKeeper(me.data) && <NavItem to="/my/cats" label={t("nav.cats")} />}
        {me.data && <NavItem to="/threads" label={t("nav.threads")} />}
        {me.data && !isStaff(me.data) && <NavItem to="/account" label={t("nav.account")} />}
        {me.data && isStaff(me.data) && (
          <NavItem to="/admin" also="/account" label={t("nav.admin")} />
        )}
        {me.data === null && <NavItem to="/login" label={t("nav.login")} />}
      </nav>
      <button
        type="button"
        className={styles.language}
        lang={other}
        aria-label={other === "de" ? "Deutsch" : "English"}
        onClick={switchLanguage}
      >
        {other.toUpperCase()}
      </button>
    </header>
  );
}

/** Wears cat ears while the visitor is on this page, on one `below` it, or on the one `also` named. */
function NavItem({
  to,
  below = `${to}/`,
  also,
  label,
}: {
  to: string;
  below?: string;
  also?: string;
  label: string;
}) {
  const { pathname } = useLocation();
  const here = pathname === to;
  const current = here || pathname.startsWith(below) || pathname === also;
  return (
    <Link to={to} aria-current={here ? "page" : current || undefined}>
      {current && (
        <svg className={styles.ears} viewBox="0 0 34 10" width="34" height="10" aria-hidden="true">
          <path d="M2 9L6 2L13 7M21 7L28 2L32 9" />
        </svg>
      )}
      {label}
    </Link>
  );
}
