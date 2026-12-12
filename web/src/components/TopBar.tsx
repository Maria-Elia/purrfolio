import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { isKeeper, useMe, useUpdateMe } from "../api/queries";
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
    <header className={styles.top}>
      <Link to="/" className={styles.logo}>
        Purrfolio
      </Link>
      <nav className={styles.links}>
        {me.data && isKeeper(me.data) && <Link to="/my/cats">{t("nav.cats")}</Link>}
        {me.data && <Link to="/threads">{t("nav.threads")}</Link>}
        {me.data && <Link to="/account">{t("nav.account")}</Link>}
        {me.data === null && <Link to="/login">{t("nav.login")}</Link>}
        <button
          type="button"
          lang={other}
          aria-label={other === "de" ? "Deutsch" : "English"}
          onClick={switchLanguage}
        >
          {other.toUpperCase()}
        </button>
      </nav>
    </header>
  );
}
