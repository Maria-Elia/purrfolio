import styles from "./lines.module.css";

/** Cuts a wave into the lower edge of whatever it sits in, and draws the line along it. */
export function WaveEdge() {
  return (
    <svg className={styles.edge} viewBox="0 0 390 44" preserveAspectRatio="none" aria-hidden="true">
      <path className={styles.ground} d="M0 20C70 6 130 34 200 20S320 8 390 22V44H0Z" />
      <path d="M0 29C70 15 130 43 200 29S320 17 390 31" />
    </svg>
  );
}
