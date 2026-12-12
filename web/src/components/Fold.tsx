import type { ReactNode } from "react";
import { Arrow } from "./Arrow";
import styles from "./catForm.module.css";

/** A part of a page that opens on a tap. `note` says what is inside while it is closed. */
export function Fold({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children: ReactNode;
}) {
  return (
    <details className={styles.fold}>
      <summary>
        <span>{title}</span>
        {note && <span className="soft">{note}</span>}
        <Arrow />
      </summary>
      <div>{children}</div>
    </details>
  );
}
