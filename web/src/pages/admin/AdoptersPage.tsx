import { useState } from "react";
import { useTranslation } from "react-i18next";
import { usePeople } from "../../api/admin";
import type { Person } from "../../api/client";
import { Loading } from "../../components/Loading";
import { Page } from "../../components/Page";
import { SearchField } from "../../components/SearchField";
import { Skeleton } from "../../components/Skeleton";
import { formatDate } from "../../lib/format";
import { matches } from "../../lib/search";
import { PeopleList } from "./PeopleList";

export function AdoptersPage() {
  const { t } = useTranslation();
  const people = usePeople();
  const [search, setSearch] = useState("");
  const adopters = people.data?.filter((person) => person.role === "adopter");
  const found = adopters?.filter((person) => matches(search, person.name, person.email)) ?? [];

  const lines = (person: Person) => [
    person.name ? person.email : null,
    person.active ? null : t("person.noAccess"),
    person.expires_at ? t("person.deletes", { date: formatDate(person.expires_at) }) : null,
  ];

  return (
    <Page title={t("adopters.title")} back>
      <div className="stack">
        <h1>{t("adopters.title")}</h1>
        <Loading query={people} outline={<Skeleton shape="lines" />} />
        {adopters?.length === 0 && <p>{t("adopters.none")}</p>}
        {adopters && adopters.length > 0 && (
          <>
            <SearchField value={search} hint={t("adopters.searchHint")} onSearch={setSearch} />
            {found.length === 0 && <p role="status">{t("search.none", { search })}</p>}
          </>
        )}
        {found.length > 0 && <PeopleList people={found} lines={lines} />}
      </div>
    </Page>
  );
}
