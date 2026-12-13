import { useTranslation } from "react-i18next";
import { Link, useLocation } from "react-router";
import { isKeeper, isStaff, useMe, useThreads, useUpdateMe } from "../api/queries";
import { setLanguage } from "../i18n";
import styles from "./shell.module.css";

/** The same on every page. It stands above the routes, so it stays put when the page changes. */
export function TopBar() {
  const { t, i18n } = useTranslation();
  const me = useMe();
  const { mutate } = useUpdateMe();
  const other = i18n.language === "de" ? "en" : "de";
  // Rescuers and admins answer questions: show how many wait for them.
  // Adopters ask them: show how many new answers they haven't read.
  const answers = !!me.data && (isStaff(me.data) || me.data.role === "rescuer");
  const count = useThreadCount(!!me.data, answers);

  function switchLanguage() {
    setLanguage(other);
    if (me.data) mutate({ language: other });
  }

  return (
    <header className={styles.top}>
      <Link to="/" className={styles.logo}>
        Purrfolio
      </Link>
      <nav className={styles.links}>
        <NavItem to="/" below="/cats/" label={t("nav.home")} />
        {me.data && isKeeper(me.data) && <NavItem to="/my/cats" label={t("nav.cats")} />}
        {me.data && (
          <NavItem
            to="/threads"
            label={t("nav.threads")}
            count={count}
            countLabel={t(answers ? "nav.threadsWaiting" : "nav.threadsUnread", { count })}
          />
        )}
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

/** Questions that wait for an answer, or unread answers. Shares its data with the
 * questions page. */
function useThreadCount(enabled: boolean, answers: boolean): number {
  const threads = useThreads(enabled);
  return (
    threads.data?.filter((thread) => (answers ? thread.waiting_since : thread.unread)).length ?? 0
  );
}

/** Wears cat ears while the visitor is on this page, on one `below` it, or on the one `also` named. */
function NavItem({
  to,
  below = `${to}/`,
  also,
  label,
  count = 0,
  countLabel,
}: {
  to: string;
  below?: string;
  also?: string;
  label: string;
  count?: number;
  countLabel?: string;
}) {
  const { pathname } = useLocation();
  const here = pathname === to;
  const current = here || pathname.startsWith(below) || pathname === also;
  return (
    <Link
      to={to}
      aria-current={here ? "page" : current || undefined}
      aria-label={count > 0 ? countLabel : undefined}
    >
      {current && (
        <svg className={styles.ears} viewBox="0 0 34 10" width="34" height="10" aria-hidden="true">
          <path d="M2 9L6 2L13 7M21 7L28 2L32 9" />
        </svg>
      )}
      <span>
        {label}
        {count > 0 && <span className={styles.count}> {count}</span>}
      </span>
    </Link>
  );
}
