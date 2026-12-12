import { useTranslation } from "react-i18next";
import type { Person } from "../api/client";

/** Who can look after cats, as the form field "to". Leaves out who does so now. */
export function KeeperSelect({ people, now }: { people: Person[]; now: string | null }) {
  const { t } = useTranslation();
  const others = people.filter(
    (person) => person.active && person.role !== "adopter" && person.id !== now,
  );
  return (
    <label className="field">
      {t("person.newRescuer")}
      <select name="to" required defaultValue="">
        <option value="" disabled>
          {t("person.choose")}
        </option>
        {others.map((person) => (
          <option key={person.id} value={person.id}>
            {person.name ?? person.email}
          </option>
        ))}
      </select>
    </label>
  );
}
