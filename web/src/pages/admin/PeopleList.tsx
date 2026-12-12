import { Link } from "react-router";
import type { Person } from "../../api/client";
import { Arrow } from "../../components/Arrow";
import styles from "./admin.module.css";

/** Rows that lead to one person each. */
export function PeopleList({
  people,
  lines,
}: {
  people: Person[];
  lines: (person: Person) => (string | null)[];
}) {
  return (
    <ul className={styles.people}>
      {people.map((person) => (
        <li key={person.id}>
          <Link to={`/admin/people/${person.id}`}>
            <span>
              <strong>{person.name ?? person.email}</strong>
              {lines(person).map((line) => line && <span key={line}>{line}</span>)}
            </span>
            <Arrow />
          </Link>
        </li>
      ))}
    </ul>
  );
}
