import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { usePublicSettings, useStaffCats } from "../../api/queries";
import { Arrow } from "../../components/Arrow";
import { Page } from "../../components/Page";
import { waitsForApproval } from "../../lib/catLines";
import styles from "./admin.module.css";

const PLACES = [
  ["/my/cats/all", "my.title.all"],
  ["/admin/team", "team.title"],
  ["/admin/adopters", "adopters.title"],
  ["/admin/history", "history.title"],
  ["/admin/settings", "adminSettings.title"],
  ["/account", "account.title"],
] as const;

export function AdminPage() {
  const { t } = useTranslation();
  return (
    <Page title={t("nav.admin")} back>
      <h1>{t("nav.admin")}</h1>
      <NoImpressum />
      <Waiting />
      <nav className={styles.places} aria-label={t("admin.places")}>
        {PLACES.map(([to, title]) => (
          <Link key={to} to={to}>
            {t(title)}
            <Arrow />
          </Link>
        ))}
      </nav>
      <h2 className={styles.later}>{t("admin.export")}</h2>
      <p className="soft">{t("admin.exportText")}</p>
      <p className={styles.buttons}>
        {(["xlsx", "csv"] as const).map((format) => (
          <a
            key={format}
            className="button-quiet"
            href={`/api/export/cats?format=${format}`}
            download
          >
            {t(`admin.${format}`)}
          </a>
        ))}
      </p>
    </Page>
  );
}

/** Without an Impressum the app must not be public. Stays until the link is set. */
function NoImpressum() {
  const { t } = useTranslation();
  const { data: settings } = usePublicSettings();
  if (!settings || settings.impressum_url) return null;
  return (
    <p className={styles.warning}>
      {t("admin.noImpressum")}{" "}
      <Link className="link" to="/admin/settings">
        {t("admin.setImpressum")}
      </Link>
    </p>
  );
}

/** Review mode only: how many cats an admin still has to look at. */
function Waiting() {
  const { t } = useTranslation();
  const { data: settings } = usePublicSettings();
  const reviewing = settings?.publish_mode === "review";
  const cats = useStaffCats("all", reviewing).data;
  if (!settings || !reviewing || !cats) return null;
  const count = cats.filter((cat) => waitsForApproval(cat, settings)).length;
  if (count === 0) return <p className={styles.waiting}>{t("admin.noneWaiting")}</p>;
  return (
    <p className={styles.waiting}>
      <Link className="link" to="/my/cats/all?show=waiting">
        {t("admin.waiting", { count })}
      </Link>
    </p>
  );
}
