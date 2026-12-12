import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { usePublicSettings } from "../api/queries";
import { Loading } from "../components/Loading";
import { Page } from "../components/Page";
import { Skeleton } from "../components/Skeleton";
import { adoptionText } from "../lib/format";
import styles from "./privacy.module.css";

/** How an adoption works, in the org's own words. Linked from the gallery. */
export default function AdoptionPage() {
  const { t, i18n } = useTranslation();
  const query = usePublicSettings();
  const text = query.data && adoptionText(query.data, i18n.language);
  return (
    <Page title={t("adoption.title")} back>
      <Loading query={query} outline={<Skeleton shape="lines" />} />
      {query.data && (
        <article className={styles.text}>
          <h1>{t("adoption.title")}</h1>
          <p className={styles.long}>{text ?? t("adoption.none")}</p>
          <p>
            <Link className="link" to="/">
              {t("adoption.cats")}
            </Link>
          </p>
        </article>
      )}
    </Page>
  );
}
