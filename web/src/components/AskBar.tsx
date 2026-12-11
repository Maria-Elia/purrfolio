import { Link } from "react-router";
import styles from "./shell.module.css";

/** The button that stays at the bottom of the screen. */
export function AskBar({ to, label }: { to: string; label: string }) {
  return (
    <div className={styles.ask}>
      <Link to={to} className="button">
        {label}
      </Link>
    </div>
  );
}
