import { Link } from "react-router";
import styles from "./waves.module.css";

/** The sea at the bottom of the screen. All of it is the link. */
export function SeaLink({ to, label }: { to: string; label: string }) {
  return (
    <Link to={to} className={styles.sea}>
      <svg viewBox="0 0 384 118" preserveAspectRatio="none" aria-hidden="true">
        <path fill="#8fe3e0" d="M0 26C70 4 130 46 200 26S320 8 384 28V118H0Z" />
        <path fill="#0b6870" d="M0 44C70 24 130 62 200 44S320 28 384 46V118H0Z" />
      </svg>
      <span className={styles.label}>
        {label}
        <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true">
          <path
            d="M4 12H19M13 6L19 12L13 18"
            fill="none"
            stroke="#ffe7a6"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    </Link>
  );
}
