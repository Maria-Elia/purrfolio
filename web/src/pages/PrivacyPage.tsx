import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { usePublicSettings } from "../api/queries";
import { askAgain, useConsent } from "../lib/consent";
import { Page } from "../components/Page";
import { Loading } from "../components/Loading";
import { Skeleton } from "../components/Skeleton";
import styles from "./privacy.module.css";

interface Section {
  key: string;
  body: ReactNode;
}

/**
 * The app's privacy policy (GDPR Art. 13). The facts come from the installation:
 * who is responsible, which services receive data, how long things are kept,
 * and whether translation and statistics are on.
 */
export default function PrivacyPage() {
  const { t } = useTranslation();
  const query = usePublicSettings();
  const { allowed } = useConsent();
  const s = query.data;
  const org = s?.org_name;
  const p = (key: string, values: Record<string, unknown> = {}) => t(`privacyPage.${key}`, values);
  const mail = s?.privacy_email && (
    <a className={styles.mail} href={`mailto:${s.privacy_email}`}>
      {s.privacy_email}
    </a>
  );

  const sections: (Section | false)[] = s
    ? [
        {
          key: "controller",
          body: (
            <>
              <p>{p("controller.text")}</p>
              <address>
                {org}
                {s.org_address?.split(",").map((line) => (
                  <span key={line}>{line.trim()}</span>
                ))}
                {mail && (
                  <span>
                    {p("controller.email")} {mail}
                  </span>
                )}
              </address>
              {s.impressum_url && (
                <p>
                  <a className="link" href={s.impressum_url}>
                    {t("footer.impressum")}
                  </a>
                </p>
              )}
            </>
          ),
        },
        { key: "hosting", body: <DataAndBasis p={p} name="hosting" /> },
        { key: "account", body: <DataAndBasis p={p} name="account" /> },
        { key: "inquiries", body: <DataAndBasis p={p} name="inquiries" org={org} /> },
        { key: "team", body: <DataAndBasis p={p} name="team" org={org} /> },
        { key: "mail", body: <DataAndBasis p={p} name="mail" /> },
        { key: "media", body: <p>{p("media.data")}</p> },
        s.translates && {
          key: s.translator === "microsoft" ? "translationMicrosoft" : "translation",
          body: (
            <DataAndBasis
              p={p}
              name={s.translator === "microsoft" ? "translationMicrosoft" : "translation"}
            />
          ),
        },
        !!s.analytics && {
          key: "statistics",
          body: (
            <>
              <p>{p(`statistics.${statisticsService(s.analytics)}`)}</p>
              <p>{p("statistics.basis")}</p>
              <p>
                {p(`statistics.${allowed === null ? "unasked" : allowed ? "allowed" : "refused"}`)}{" "}
                <button type="button" className={styles.inline} onClick={askAgain}>
                  {p("statistics.change")}
                </button>
              </p>
            </>
          ),
        },
        {
          key: "storage",
          body: (
            <>
              <p>{p("storage.text")}</p>
              <ul>
                <li>{p("storage.cookie", { count: s.session_days })}</li>
                <li>{p("storage.language")}</li>
                <li>{p("storage.draft")}</li>
                <li>{p("storage.shuffle")}</li>
                <li>{p("storage.offline")}</li>
                {s.analytics && <li>{p("storage.consent")}</li>}
              </ul>
              <p>{p(s.analytics ? "storage.basisStatistics" : "storage.basis")}</p>
            </>
          ),
        },
        {
          key: "recipients",
          body: (
            <>
              {s.processors.length > 0 && (
                <>
                  <p>{p("recipients.text")}</p>
                  <ul>
                    {s.processors.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                  <p>{p("recipients.thirdCountry")}</p>
                </>
              )}
              <p>{p("recipients.none")}</p>
            </>
          ),
        },
        {
          key: "retention",
          body: (
            <>
              <p>{p("retention.text")}</p>
              <ul>
                <li>{p("retention.adopters", { count: s.adopter_retention_days })}</li>
                <li>{p("retention.team")}</li>
                <li>{p("retention.logs")}</li>
                <li>{p("retention.backups")}</li>
                <li>{p("retention.self")}</li>
              </ul>
            </>
          ),
        },
        {
          key: "rights",
          body: (
            <>
              <p>{p("rights.text")}</p>
              <p>{p("rights.withdraw")}</p>
              <p>
                {p("rights.app")}{" "}
                <Link className="link" to="/account">
                  {p("rights.account")}
                </Link>
              </p>
              {mail && (
                <p>
                  {p("rights.contact")} {mail}
                </p>
              )}
              <p>{p("rights.complaint")}</p>
            </>
          ),
        },
        // Art. 21(4) GDPR: shown clearly and apart from other information.
        { key: "object", body: <p className={styles.object}>{p("object.text")}</p> },
        { key: "obligation", body: <p>{p("obligation.text")}</p> },
        { key: "tls", body: <p>{p("tls.text")}</p> },
      ]
    : [];

  return (
    <Page title={p("title").replace(/­/g, "")} back>
      <Loading query={query} outline={<Skeleton shape="lines" />} />
      {s && (
        <article className={styles.text}>
          <h1>{p("title")}</h1>
          <p>{p("intro", { org })}</p>
          {sections
            .filter((section): section is Section => !!section)
            .map(({ key, body }, index) => (
              <section key={key} aria-labelledby={`privacy-${key}`}>
                <h2 id={`privacy-${key}`}>
                  {index + 1}. {p(`${key}.title`, { org })}
                </h2>
                {body}
              </section>
            ))}
          {s.privacy_url && (
            <p>
              {p("website", { org })}{" "}
              <a className="link" href={s.privacy_url}>
                {p("websiteLink")}
              </a>
            </p>
          )}
          <p className="soft">{p("asOf")}</p>
        </article>
      )}
    </Page>
  );
}

function DataAndBasis({
  p,
  name,
  org,
}: {
  p: (key: string, values?: Record<string, unknown>) => string;
  name: string;
  org?: string;
}) {
  return (
    <>
      <p>{p(`${name}.data`, { org })}</p>
      <p>{p(`${name}.basis`)}</p>
    </>
  );
}

/** GoatCounter runs as a service at goatcounter.com or on the rescue's own server. */
function statisticsService(analytics: { provider: string; site_id: string }): string {
  if (analytics.provider !== "goatcounter") return analytics.provider;
  return /^https:\/\/[^/]+\.goatcounter\.com\//.test(analytics.site_id)
    ? "goatcounter"
    : "goatcounterOwn";
}
