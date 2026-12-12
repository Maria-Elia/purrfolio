import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router";
import type { Cat } from "../api/client";
import { useCat, useMe, usePublicSettings } from "../api/queries";
import { BottomBar } from "../components/BottomBar";
import { Footer } from "../components/Footer";
import { BackButton, Page, usePageTitle } from "../components/Page";
import { Loading } from "../components/Loading";
import { Skeleton } from "../components/Skeleton";
import { WaveEdge } from "../components/WaveEdge";
import { factGroups, summary } from "../lib/facts";
import { adoptionText, drawingOf } from "../lib/format";
import { currentLanguage } from "../i18n";
import { hasTranslation, shownText } from "../lib/texts";
import styles from "./cat.module.css";

export default function CatPage() {
  const { id = "" } = useParams();
  const cat = useCat(id);
  if (cat.isSuccess) return <CatProfile cat={cat.data} />;
  return (
    <Page back>
      <Loading query={cat} outline={<Skeleton shape="cat" />} />
    </Page>
  );
}

function CatProfile({ cat }: { cat: Cat }) {
  const { t, i18n } = useTranslation();
  const language = i18n.language;
  const [original, setOriginal] = useState(false);
  const me = useMe();
  const settings = usePublicSettings();
  const adoption = settings.data && adoptionText(settings.data, language);
  const groups = factGroups(t, cat);
  // Only what is known gets a row. The rest is one line, so a young profile
  // does not look like a list of gaps.
  const open = groups.flatMap((group) =>
    group.facts
      .filter((fact) => fact.value === null)
      // "Entwurmt am" and "Reisebereit ab" ask for a date; in the list the word alone reads better.
      .map((fact) => fact.label.replace(/ (am|ab|on|from)$/, "")),
  );
  const mayAsk = !me.data || me.data.role === "adopter";
  const media = cat.media.filter((item) => item.full_url);
  const drawing = drawingOf(cat);
  usePageTitle(cat.name ?? undefined);

  return (
    <div className={mayAsk ? styles.withAsk : undefined}>
      <BackButton />
      <section className={styles.photos} aria-label={t("cat.photos")}>
        <ul>
          {drawing && (
            <li>
              <img
                src={drawing}
                className={styles.drawing}
                alt={t("cat.drawing", { name: cat.name })}
              />
            </li>
          )}
          {media.map((item) => (
            <li key={item.id}>
              {item.kind === "video" ? (
                <video
                  src={item.video_url ?? undefined}
                  poster={item.full_url ?? undefined}
                  aria-label={t("cat.video", { name: cat.name })}
                  preload="none"
                  controls
                  muted
                  playsInline
                />
              ) : (
                <img src={item.full_url ?? undefined} alt={t("cat.photo", { name: cat.name })} />
              )}
            </li>
          ))}
        </ul>
        <WaveEdge />
      </section>
      <main className={styles.main}>
        <h1>{cat.name}</h1>
        <p className={styles.summary}>{summary(t, cat)}</p>
        {(["description", "personality"] as const).map((field) => {
          const shown = shownText(cat, field, language, original);
          return (
            shown && (
              <p key={field} className={styles.text} lang={shown.lang}>
                {shown.text}
              </p>
            )
          );
        })}
        {hasTranslation(cat, language) && (
          <p className={styles.translated}>
            {original ? null : `${t("cat.translated")} `}
            <button type="button" onClick={() => setOriginal(!original)}>
              {t(original ? "cat.showTranslation" : "cat.showOriginal")}
            </button>
          </p>
        )}
        {groups.map((group) => {
          const known = group.facts.filter((fact) => fact.value !== null);
          return (
            known.length > 0 && (
              <section key={group.title}>
                <h2>{group.title}</h2>
                <dl className={styles.facts}>
                  {known.map((fact) => (
                    <div key={fact.label}>
                      <dt>{fact.label}</dt>
                      <dd>{fact.value}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            )
          );
        })}
        {open.length > 0 && (
          <p className={styles.open}>
            {t("cat.stillOpen", {
              list: new Intl.ListFormat(currentLanguage()).format(open),
            })}
          </p>
        )}
        {adoption && (
          <section aria-labelledby="adoption">
            <h2 id="adoption">{t("adoption.title")}</h2>
            <p className={styles.text}>{adoption}</p>
          </section>
        )}
      </main>
      <Footer />
      {mayAsk && <BottomBar to={`/cats/${cat.id}/ask`} label={t("cat.ask", { name: cat.name })} />}
    </div>
  );
}
