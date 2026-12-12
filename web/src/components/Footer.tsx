import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { usePublicSettings } from "../api/queries";
import { askAgain } from "../lib/consent";
import styles from "./shell.module.css";

export function Footer() {
  const { t } = useTranslation();
  const { data } = usePublicSettings();
  const [hasLogo, setHasLogo] = useState(true);
  if (!data) return null;
  return (
    <footer className={styles.footer}>
      {hasLogo && (
        <img src="/branding/logo.svg" alt="" height={40} onError={() => setHasLogo(false)} />
      )}
      <span>{data.org_name}</span>
      {data.impressum_url && <a href={data.impressum_url}>{t("footer.impressum")}</a>}
      {/* The app's own notice; it links to the website's policy. */}
      <Link to="/datenschutz">{t("footer.privacy")}</Link>
      {data.analytics && (
        <button type="button" className={styles.footerButton} onClick={askAgain}>
          {t("footer.statistics")}
        </button>
      )}
      {/* AGPL-3.0: whoever uses the app can get its source code. */}
      {data.source_url && <a href={data.source_url}>{t("footer.source")}</a>}
    </footer>
  );
}
