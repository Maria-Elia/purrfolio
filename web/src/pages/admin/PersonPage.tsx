import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router";
import { mayManage, usePeople, useSetAccess } from "../../api/admin";
import type { Me, Person } from "../../api/client";
import { useMe } from "../../api/queries";
import { Loading } from "../../components/Loading";
import { Page } from "../../components/Page";
import { Sheet } from "../../components/Sheet";
import { Skeleton } from "../../components/Skeleton";
import { formatDate } from "../../lib/format";
import { NotFound } from "../NotFoundPage";
import styles from "./admin.module.css";
import { ChangeRole, Expiry, Failed, HandOver, TakeAccess } from "./PersonSheets";

export function PersonPage() {
  const { id } = useParams();
  const people = usePeople();
  const { data: me } = useMe();
  const person = people.data?.find((other) => other.id === id);
  return (
    <Page
      title={person ? (person.name ?? person.email) : undefined}
      back={person?.role === "adopter" ? "/admin/adopters" : "/admin/team"}
    >
      <Loading query={people} outline={<Skeleton shape="lines" />} />
      {people.data && !person && <NotFound />}
      {people.data && person && me && <Details person={person} people={people.data} me={me} />}
    </Page>
  );
}

type Question = "cats" | "role" | "access" | "expiry";

function Details({ person, people, me }: { person: Person; people: Person[]; me: Me }) {
  const { t } = useTranslation();
  const [asking, setAsking] = useState<Question | null>(null);
  const close = useCallback(() => setAsking(null), []);
  const giveBack = useSetAccess(person.id);
  const name = person.name ?? person.email;
  const adopter = person.role === "adopter";
  const handOver = t("person.handOver", { count: person.cat_count });
  const changeRole = t(person.role === "admin" ? "person.toRescuer" : "person.toAdmin");
  const sheet = { person, name, onClose: close };

  return (
    <div className="stack">
      <h1>{name}</h1>
      <p>
        <a className="link" href={`mailto:${person.email}`}>
          {person.email}
        </a>
      </p>
      {!person.active && <p>{t("person.noAccess")}</p>}
      <Facts person={person} />
      {mayManage(me, person) && (
        <div className={styles.actions}>
          {person.cat_count > 0 && (
            <button type="button" className="button-quiet" onClick={() => setAsking("cats")}>
              {handOver}
            </button>
          )}
          {me.role === "operator" && !adopter && person.active && (
            <button type="button" className="button-quiet" onClick={() => setAsking("role")}>
              {changeRole}
            </button>
          )}
          {adopter && (
            <button type="button" className="button-quiet" onClick={() => setAsking("expiry")}>
              {t("person.expiry")}
            </button>
          )}
          {person.active ? (
            <button type="button" className="button-quiet" onClick={() => setAsking("access")}>
              {t("person.takeAccess")}
            </button>
          ) : (
            <button
              type="button"
              className="button"
              disabled={giveBack.isPending}
              onClick={() => giveBack.mutate(true)}
            >
              {t("person.giveAccess")}
            </button>
          )}
          {giveBack.isError && <Failed />}
        </div>
      )}
      <Sheet open={asking === "cats"} title={handOver} onClose={close}>
        <HandOver {...sheet} people={people} />
      </Sheet>
      <Sheet open={asking === "role"} title={changeRole} onClose={close}>
        <ChangeRole {...sheet} />
      </Sheet>
      <Sheet open={asking === "access"} title={t("person.takeAccess")} onClose={close}>
        <TakeAccess {...sheet} onHandOver={() => setAsking("cats")} />
      </Sheet>
      <Sheet open={asking === "expiry"} title={t("person.expiry")} onClose={close}>
        <Expiry {...sheet} />
      </Sheet>
    </div>
  );
}

function Facts({ person }: { person: Person }) {
  const { t } = useTranslation();
  const ends = person.deletes_at ?? person.expires_at;
  const facts: [label: string, value: string | null][] = [
    [t("person.roleLabel"), t(`person.role.${person.role}`)],
    [t("person.catsLabel"), person.role === "adopter" ? null : String(person.cat_count)],
    [t("person.since"), formatDate(person.created_at)],
    [
      t("person.lastHere"),
      person.last_active_at ? formatDate(person.last_active_at) : t("person.neverHere"),
    ],
    [t("person.deletesLabel"), ends ? formatDate(ends) : null],
  ];
  return (
    <dl className={styles.facts}>
      {facts.map(
        ([label, value]) =>
          value !== null && (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ),
      )}
    </dl>
  );
}
