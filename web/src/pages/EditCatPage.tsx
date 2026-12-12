import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useParams } from "react-router";
import type { Me, StaffCat } from "../api/client";
import { isStaff, mayEdit, useMe, useStaffCat } from "../api/queries";
import { AdminActions, AdminSection } from "../components/AdminSection";
import { Arrow } from "../components/Arrow";
import { GROUPS } from "../components/CatFields";
import { FarewellSheet } from "../components/FarewellSheet";
import { FieldSheet } from "../components/FieldSheet";
import { Fold } from "../components/Fold";
import { MediaStrip } from "../components/MediaStrip";
import { Page } from "../components/Page";
import { Loading } from "../components/Loading";
import { Skeleton } from "../components/Skeleton";
import { ProgressLine } from "../components/ProgressLine";
import { answerText, FIELDS, type Field, type FieldKey } from "../lib/catFields";
import { blockers, catLines, FACTS } from "../lib/catLines";
import type { Refused } from "../uploads/useAddFiles";
import styles from "./my.module.css";

/** Always in view: what people look for first. */
const FIRST: readonly FieldKey[] = ["name", "sex", "birth_date", "description"];

export default function EditCatPage() {
  const { t } = useTranslation();
  const { id = "" } = useParams();
  const cat = useStaffCat(id);
  const { data: me } = useMe();
  return (
    <Page
      title={cat.data ? (cat.data.name ?? t("my.noName")) : undefined}
      back={cat.data?.archived_at ? "/my/cats/archive" : true}
    >
      <Loading query={cat} outline={<Skeleton shape="cat" />} />
      {cat.data && me && <EditCat cat={cat.data} me={me} />}
    </Page>
  );
}

function EditCat({ cat, me }: { cat: StaffCat; me: Me }) {
  const { t } = useTranslation();
  const [asking, setAsking] = useState<Field | null>(null);
  const [leaving, setLeaving] = useState(false);
  const close = useCallback(() => setAsking(null), []);
  const stay = useCallback(() => setLeaving(false), []);
  const editable = mayEdit(me, cat);
  // What didn't work when the cat was added (NewCatPage).
  const { refused, vaccinationsLost } = (useLocation().state ?? {}) as {
    refused?: Refused[];
    vaccinationsLost?: boolean;
  };
  const ask = editable ? setAsking : undefined;

  const waits = !cat.is_public && !cat.keep_hidden && !cat.archived_at;
  const list = (keys: readonly FieldKey[]) => (
    <Facts cat={cat} keys={keys} needed={waits ? blockers(cat) : []} onAsk={ask} />
  );

  return (
    <>
      <h1>{cat.name ?? t("my.noName")}</h1>
      {/* While it isn't public, also why. */}
      {catLines(t, cat)
        .slice(0, waits ? 2 : 1)
        .map((line) => (
          <p key={line} className="soft">
            {line}
          </p>
        ))}
      {cat.adoption_details && <p>{cat.adoption_details}</p>}
      {cat.is_public && (
        <p>
          <Link className={`link ${styles.view}`} to={`/cats/${cat.id}`}>
            {t("my.view")}
          </Link>
        </p>
      )}
      {isStaff(me) && <AdminActions cat={cat} />}
      {vaccinationsLost && (
        <p className="error" role="alert">
          {t("my.vaccinationsLost")}
        </p>
      )}
      <MediaStrip cat={cat} me={me} editable={editable} refusedBefore={refused} />
      <div className={styles.progress}>
        <ProgressLine percent={cat.completeness} />
        <p>{t("my.progress", { done: FACTS - cat.missing.length, all: FACTS })}</p>
      </div>
      {list(FIRST)}
      <div className={styles.groups}>
        {(["looks", "nature", "health", "travel", "adoption"] as const).map((group) => {
          const keys = GROUPS[group];
          const done = keys.filter((key) => answerText(t, cat, key) !== null).length;
          const note =
            group === "adoption"
              ? answerText(t, cat, "status")!
              : t("my.answered", { done, all: keys.length });
          return (
            <Fold key={group} title={t(`section.${group}`)} note={note}>
              {list(keys)}
            </Fold>
          );
        })}
        {isStaff(me) && <AdminSection cat={cat} />}
      </div>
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
  cat,
  keys,
  needed,
  onAsk,
}: {
  cat: StaffCat;
  keys: readonly FieldKey[];
  /** What the gallery still needs. */
  needed: readonly string[];
  onAsk?: (field: Field) => void;
}) {
  const { t } = useTranslation();
  return (
    <ul className={styles.facts}>
      {keys.map((key) => {
        const answer = answerText(t, cat, key);
        const content = (
          <>
            <span>
              {t(`field.${key}`)}
              {needed.includes(key) && " *"}
            </span>
            <span className={answer === null ? styles.open : styles.answer}>
              {answer ?? t(onAsk ? "my.fillIn" : "my.open")}
            </span>
          </>
        );
        return (
          <li key={key}>
            {onAsk ? (
              <button
                type="button"
                className={styles.fact}
                onClick={() => onAsk(FIELDS.find((field) => field.key === key)!)}
              >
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
  );
}
