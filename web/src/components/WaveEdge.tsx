import styles from "./waves.module.css";

/** Cuts a wave into the lower edge of whatever it sits in. */
export function WaveEdge() {
  return (
    <svg className={styles.edge} viewBox="0 0 384 40" preserveAspectRatio="none" aria-hidden="true">
      <path fill="#f2f7f8" d="M0 22C70 4 130 38 200 22S320 8 384 24V40H0Z" />
    </svg>
  );
}
