import { useTranslation } from "react-i18next";
import { useParams } from "react-router";
import type { Cat } from "../api/client";
import { useCat, useMe } from "../api/queries";
import { BottomBar } from "../components/BottomBar";
import { Footer } from "../components/Footer";
import { BackButton, Page, usePageTitle } from "../components/Page";
import { Problem } from "../components/Problem";
import { Skeleton } from "../components/Skeleton";
import { TopLinks } from "../components/TopLinks";
import { WaveEdge } from "../components/WaveEdge";
import { factGroups, summary } from "../lib/facts";
import { drawingOf } from "../lib/format";
import styles from "./cat.module.css";

export default function CatPage() {
  const { id = "" } = useParams();
  const cat = useCat(id);
  if (cat.isSuccess) return <CatProfile cat={cat.data} />;
  return (
    <Page back>
      {cat.isPending && <Skeleton shape="cat" />}
      {cat.isError && <Problem error={cat.error} onRetry={() => void cat.refetch()} />}
    </Page>
  );
}

function CatProfile({ cat }: { cat: Cat }) {
  const { t } = useTranslation();
  const me = useMe();
  const mayAsk = !me.data || me.data.role === "adopter";
  const media = cat.media.filter((item) => item.full_url);
  const drawing = drawingOf(cat);
  usePageTitle(cat.name ?? undefined);

  return (
    <div className={mayAsk ? styles.withAsk : undefined}>
      <header className={styles.bar}>
        <BackButton />
        <TopLinks />
      </header>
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
        {cat.description && (
          <p className={styles.text} lang={cat.description_lang ?? undefined}>
            {cat.description}
          </p>
        )}
        {cat.personality && (
          <p className={styles.text} lang={cat.personality_lang ?? undefined}>
            {cat.personality}
          </p>
        )}
        {factGroups(t, cat).map((group) => (
          <section key={group.title}>
            <h2>{group.title}</h2>
            <dl className={styles.facts}>
              {group.facts.map((fact) => (
                <div key={fact.label}>
                  <dt>{fact.label}</dt>
                  <dd className={fact.value === null ? styles.unknown : undefined}>
                    {fact.value ?? t("unknown")}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </main>
      <Footer />
      {mayAsk && <BottomBar to={`/cats/${cat.id}/ask`} label={t("cat.ask", { name: cat.name })} />}
    </div>
  );
}
