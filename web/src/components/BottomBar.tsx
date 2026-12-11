import { Link } from "react-router";
import styles from "./shell.module.css";

/** The button that stays at the bottom of the screen. */
export function BottomBar({ to, label }: { to: string; label: string }) {
  return (
    <div className={styles.bottom}>
      <Link to={to} className="button">
        {label}
      </Link>
    </div>
  );
}
