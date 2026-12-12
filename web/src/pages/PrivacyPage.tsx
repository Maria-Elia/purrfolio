import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { usePublicSettings } from "../api/queries";
import { askAgain, useConsent } from "../lib/consent";
import { Page } from "../components/Page";
import { Loading } from "../components/Loading";
import { Skeleton } from "../components/Skeleton";
import styles from "./privacy.module.css";

/**
 * The app's privacy notice (GDPR Art. 13). The facts come from the installation:
 * who is responsible, which services receive data, how long things are kept.
 */
export default function PrivacyPage() {
  const { t } = useTranslation();
  const query = usePublicSettings();
  const s = query.data;
  const org = s?.org_name;
  const { allowed } = useConsent();
  const choice = allowed === null ? "unasked" : allowed ? "allowed" : "refused";
  return (
    <Page title={t("privacyPage.title")} back>
      <Loading query={query} outline={<Skeleton shape="lines" />} />
      {s && (
        <article className={styles.text}>
          <h1>{t("privacyPage.title")}</h1>
          <p>{t("privacyPage.intro", { org })}</p>

          <h2>{t("privacyPage.who.title")}</h2>
          <p>{t("privacyPage.who.text")}</p>
          <address>
            {org}
            {s.org_address?.split(",").map((line) => (
              <span key={line}>{line.trim()}</span>
            ))}
          </address>
          {s.privacy_email && (
            <p>
              {t("privacyPage.who.contact")}{" "}
              <a className={styles.mail} href={`mailto:${s.privacy_email}`}>
                {s.privacy_email}
              </a>
            </p>
          )}
          {s.impressum_url && (
            <p>
              <a className="link" href={s.impressum_url}>
                {t("footer.impressum")}
              </a>
            </p>
          )}

          <h2>{t("privacyPage.collect.title")}</h2>
          <h3>{t("privacyPage.visit.title")}</h3>
          <p>{t("privacyPage.visit.text")}</p>
          <h3>{t("privacyPage.login.title")}</h3>
          <p>{t("privacyPage.login.text")}</p>
          <h3>{t("privacyPage.ask.title")}</h3>
          <p>{t("privacyPage.ask.text", { org })}</p>
          <h3>{t("privacyPage.team.title", { org })}</h3>
          <p>{t("privacyPage.team.text")}</p>
          <h3>{t("privacyPage.media.title")}</h3>
          <p>{t("privacyPage.media.text")}</p>

          <h2>{t("privacyPage.keep.title")}</h2>
          <ul>
            <li>{t("privacyPage.keep.adopters", { count: s.adopter_retention_days })}</li>
            <li>{t("privacyPage.keep.team")}</li>
            <li>{t("privacyPage.keep.logs")}</li>
            <li>{t("privacyPage.keep.backups")}</li>
          </ul>

          <h2>{t("privacyPage.recipients.title")}</h2>
          {s.processors.length > 0 && (
            <>
              <p>{t("privacyPage.recipients.text")}</p>
              <ul>
                {s.processors.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </>
          )}
          {s.translates && <p>{t("privacyPage.recipients.deepl")}</p>}
          <p>
            {t("privacyPage.recipients.none")}
            {!s.analytics && <> {t("privacyPage.recipients.noStatistics")}</>}
          </p>

          {s.analytics && (
            <>
              <h2>{t("privacyPage.statistics.title")}</h2>
              <p>{t(`privacyPage.statistics.${s.analytics.provider}`)}</p>
              <p>{t("privacyPage.statistics.basis")}</p>
              <p>
                {t(`privacyPage.statistics.${choice}`)}{" "}
                <button type="button" className={styles.inline} onClick={askAgain}>
                  {t("privacyPage.statistics.change")}
                </button>
              </p>
            </>
          )}

          <h2>{t("privacyPage.storage.title")}</h2>
          <p>{t("privacyPage.storage.text")}</p>
          <ul>
            <li>{t("privacyPage.storage.cookie", { count: s.session_days })}</li>
            <li>{t("privacyPage.storage.language")}</li>
            <li>{t("privacyPage.storage.draft")}</li>
            <li>{t("privacyPage.storage.offline")}</li>
            {s.analytics && <li>{t("privacyPage.storage.consent")}</li>}
          </ul>
          <p>{t("privacyPage.storage.basis")}</p>

          <h2>{t("privacyPage.rights.title")}</h2>
          <p>{t("privacyPage.rights.text")}</p>
          <p>
            {t("privacyPage.rights.app")}{" "}
            <Link className="link" to="/account">
              {t("privacyPage.rights.account")}
            </Link>
          </p>
          {s.privacy_email && (
            <p>
              {t("privacyPage.rights.contact")}{" "}
              <a className={styles.mail} href={`mailto:${s.privacy_email}`}>
                {s.privacy_email}
              </a>
            </p>
          )}
          <p>{t("privacyPage.rights.complaint")}</p>
          <h3>{t("privacyPage.rights.withdrawTitle")}</h3>
          <p>{t("privacyPage.rights.withdraw")}</p>
          <h3>{t("privacyPage.rights.objectTitle")}</h3>
          <p className={styles.object}>{t("privacyPage.rights.object")}</p>

          <h2>{t("privacyPage.must.title")}</h2>
          <p>{t("privacyPage.must.text")}</p>

          {s.privacy_url && (
            <p className="soft">
              {t("privacyPage.website", { org })}{" "}
              <a className="link" href={s.privacy_url}>
                {t("privacyPage.websiteLink")}
              </a>
            </p>
          )}
        </article>
      )}
    </Page>
  );
}
