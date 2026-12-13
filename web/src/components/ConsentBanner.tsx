import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation } from "react-router";
import { usePublicSettings } from "../api/queries";
import { answerConsent, countPage, startAnalytics, useConsent } from "../lib/consent";
import styles from "./consent.module.css";

const NAMES = {
  plausible: "Plausible Analytics",
  umami: "Umami",
  goatcounter: "GoatCounter",
} as const;

/**
 * Asks before any statistics are counted. Without a statistics service there is
 * nothing to ask: the app only stores what it needs to work.
 */
export function ConsentBanner() {
  const { t } = useTranslation();
  const analytics = usePublicSettings().data?.analytics;
  const { allowed, asking } = useConsent();
  const { pathname } = useLocation();
  const counts = analytics?.provider === "goatcounter" && allowed === true;

  useEffect(() => {
    if (analytics && allowed) startAnalytics(analytics);
  }, [analytics, allowed]);

  // The path only: a query string may carry an email address or a code.
  useEffect(() => {
    if (counts) countPage(pathname);
  }, [counts, pathname]);

  if (!analytics || !asking) return null;
  return (
    <section className={styles.banner} aria-labelledby="consent-title">
      <div className={styles.inner}>
        <h2 id="consent-title" className={styles.title}>
          {t("consent.title")}
        </h2>
        <p>
          {t("consent.text", { name: NAMES[analytics.provider] })}{" "}
          <Link className="link" to="/datenschutz">
            {t("consent.more")}
          </Link>
        </p>
        {/* Saying no is exactly as easy as saying yes. */}
        <div className={styles.choices}>
          <button type="button" className="button-quiet" onClick={() => answerConsent(false)}>
            {t("consent.no")}
          </button>
          <button type="button" className="button-quiet" onClick={() => answerConsent(true)}>
            {t("consent.yes")}
          </button>
        </div>
      </div>
    </section>
  );
}
