import type { ReactNode } from "react";
import { Link } from "react-router";
import styles from "./shell.module.css";

/** The button that stays at the bottom of the screen while the page scrolls, and settles
 * above the footer at its end. */
export function BottomBar({ to, label }: { to: string; label: string }) {
  return (
    <BottomArea>
      <Link to={to} className="button">
        {label}
      </Link>
    </BottomArea>
  );
}

/** What stays at the bottom of the screen. */
export function BottomArea({ children }: { children: ReactNode }) {
  return <div className={styles.bottom}>{children}</div>;
}
