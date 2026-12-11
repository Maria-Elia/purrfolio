import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useParams } from "react-router";
import type { Me, StaffCat } from "../api/client";
import { mayEdit, useMe, useStaffCat } from "../api/queries";
import { Arrow } from "../components/Arrow";
import { FarewellSheet } from "../components/FarewellSheet";
import { FieldSheet } from "../components/FieldSheet";
import { MediaStrip } from "../components/MediaStrip";
import { Page } from "../components/Page";
import { Problem } from "../components/Problem";
import { Skeleton } from "../components/Skeleton";
import { ProgressLine } from "../components/ProgressLine";
import { answerText, FIELDS, type Field } from "../lib/catFields";
import { blockers, FACTS, statusText } from "../lib/catLines";
import type { Refused } from "../uploads/useAddFiles";
import styles from "./my.module.css";

export default function EditCatPage() {
  const { t } = useTranslation();
  const { id = "" } = useParams();
  const cat = useStaffCat(id);
  const { data: me } = useMe();
  return (
    <Page title={cat.data ? (cat.data.name ?? t("my.noName")) : undefined} back>
      {cat.isPending && <Skeleton shape="cat" />}
      {cat.isError && !cat.data && <Problem error={cat.error} onRetry={() => void cat.refetch()} />}
      {cat.data && me && <EditCat cat={cat.data} me={me} />}
    </Page>
  );
}

function EditCat({ cat, me }: { cat: StaffCat; me: Me }) {
  const { t } = useTranslation();
  const [asking, setAsking] = useState<Field | null>(null);
  const [leaving, setLeaving] = useState(false);
  const close = useCallback(() => setAsking(null), []);
  // The row that was tapped may have moved to another list, and its focus with it.
  const progress = useRef<HTMLParagraphElement>(null);
  const asked = useRef(false);
  useEffect(() => {
    if (asking) asked.current = true;
    else if (asked.current && document.activeElement === document.body) progress.current?.focus();
  }, [asking]);
  const stay = useCallback(() => setLeaving(false), []);
  const editable = mayEdit(me, cat);
  // What didn't work when the cat was added (NewCatPage).
  const { refused, vaccinationsLost } = (useLocation().state ?? {}) as {
    refused?: Refused[];
    vaccinationsLost?: boolean;
  };
  const ask = editable ? setAsking : undefined;

  const counted = FIELDS.filter((field) => !field.extra);
  const blocking: string[] = blockers(cat);
  // What keeps the cat from being public comes first. sort() keeps the order otherwise.
  const missing = counted
    .filter((field) => cat.missing.includes(field.key))
    .sort((a, b) => Number(blocking.includes(b.key)) - Number(blocking.includes(a.key)));
  const known = counted.filter((field) => !cat.missing.includes(field.key));
  const extra = FIELDS.filter((field) => field.extra);

  return (
    <>
      <h1>{cat.name ?? t("my.noName")}</h1>
      <p className="soft">{statusText(t, cat)}</p>
      {cat.adoption_details && <p>{cat.adoption_details}</p>}
      {cat.is_public && (
        <p>
          <Link className={`link ${styles.view}`} to={`/cats/${cat.id}`}>
            {t("my.view")}
          </Link>
        </p>
      )}
      {vaccinationsLost && (
        <p className="error" role="alert">
          {t("my.vaccinationsLost")}
        </p>
      )}
      <MediaStrip cat={cat} me={me} editable={editable} refusedBefore={refused} />
      <div className={styles.progress}>
        <ProgressLine percent={cat.completeness} />
        <p ref={progress} tabIndex={-1}>
          {t("my.progress", { done: FACTS - cat.missing.length, all: FACTS })}
        </p>
      </div>
      <Facts title={t("my.missing")} cat={cat} fields={missing} open="" onAsk={ask} />
      <Facts title={t("my.known")} cat={cat} fields={known} onAsk={ask} />
      <Facts title={t("my.extra")} cat={cat} fields={extra} onAsk={ask} />
      {editable && (
        <button type="button" className="button-quiet" onClick={() => setLeaving(true)}>
          {t("farewell.title")}
        </button>
      )}
      <FieldSheet cat={cat} field={asking} onClose={close} />
      <FarewellSheet cat={cat} me={me} open={leaving} onClose={stay} />
    </>
  );
}

function Facts({
  title,
  cat,
  fields,
  open,
  onAsk,
}: {
  title: string;
  cat: StaffCat;
  fields: readonly Field[];
  /** What stands in for an answer. Left out, it says that nobody knows yet. */
  open?: string;
  onAsk?: (field: Field) => void;
}) {
  const { t } = useTranslation();
  if (fields.length === 0) return null;
  return (
    <section>
      <h2>{title}</h2>
      <ul className={styles.facts}>
        {fields.map((field) => {
          const known = answerText(t, cat, field.key);
          const answer = known ?? open ?? t("my.open");
          const content = (
            <>
              <span>{t(`field.${field.key}`)}</span>
              {answer && (
                <span className={known === null ? styles.open : styles.answer}>{answer}</span>
              )}
            </>
          );
          return (
            <li key={field.key}>
              {onAsk ? (
                <button type="button" className={styles.fact} onClick={() => onAsk(field)}>
                  {content}
                  <Arrow />
                </button>
              ) : (
                <div className={styles.fact}>{content}</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
