import { useTranslation } from "react-i18next";
import { useLocation } from "react-router";
import { usePeople } from "../../api/admin";
import type { Person } from "../../api/client";
import { BottomBar } from "../../components/BottomBar";
import { Loading } from "../../components/Loading";
import { Page } from "../../components/Page";
import { Skeleton } from "../../components/Skeleton";
import { formatDate } from "../../lib/format";
import my from "../my.module.css";
import styles from "./admin.module.css";
import { PeopleList } from "./PeopleList";

/** What InvitePage passes on. */
export interface Invited {
  name: string;
  mailSent: boolean;
}

export function TeamPage() {
  const { t } = useTranslation();
  const people = usePeople();
  const { invited } = (useLocation().state ?? {}) as { invited?: Invited };
  const team = people.data?.filter((person) => person.role !== "adopter") ?? [];
  const active = team.filter((person) => person.active);
  const groups = [
    ["admins", active.filter((person) => person.role !== "rescuer")],
    ["rescuers", active.filter((person) => person.role === "rescuer")],
    ["removed", team.filter((person) => !person.active)],
  ] as const;

  function lines(person: Person): (string | null)[] {
    return [
      person.role === "operator" ? t("person.role.operator") : null,
      person.cat_count > 0 || person.role === "rescuer"
        ? t("person.cats", { count: person.cat_count })
        : null,
      person.deletes_at ? t("person.deletes", { date: formatDate(person.deletes_at) }) : null,
      person.active && person.last_active_at === null ? t("person.neverHere") : null,
    ];
  }

  return (
    <div className={my.withBar}>
      <Page title={t("team.title")} back>
        <h1>{t("team.title")}</h1>
        {invited && (
          <p role="status">
            {t(invited.mailSent ? "invite.done" : "invite.noMail", {
              name: invited.name,
              url: window.location.origin,
            })}
          </p>
        )}
        <Loading query={people} outline={<Skeleton shape="lines" />} />
        {groups.map(
          ([group, members]) =>
            members.length > 0 && (
              <section key={group} className={styles.group} aria-labelledby={group}>
                <h2 id={group}>{t(`team.${group}`)}</h2>
                <PeopleList people={members} lines={lines} />
              </section>
            ),
        )}
      </Page>
      <BottomBar to="/admin/team/invite" label={t("invite.title")} />
    </div>
  );
}
