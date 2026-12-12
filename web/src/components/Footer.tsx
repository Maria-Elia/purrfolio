import { useState } from "react";
import { useTranslation } from "react-i18next";
import { usePublicSettings } from "../api/queries";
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
      {data.privacy_url && <a href={data.privacy_url}>{t("footer.privacy")}</a>}
      {/* AGPL-3.0: whoever uses the app can get its source code. */}
      {data.source_url && <a href={data.source_url}>{t("footer.source")}</a>}
    </footer>
  );
}
