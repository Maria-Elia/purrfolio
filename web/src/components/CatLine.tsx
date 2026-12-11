import styles from "./lines.module.css";

/** One pen stroke across the window that turns into a sleeping cat. Only the straight
 * parts stretch, so the cat keeps its shape. */
export function CatLine() {
  return (
    <div className={styles.line} aria-hidden="true">
      <svg className={styles.before} viewBox="0 0 100 74" preserveAspectRatio="none">
        <path d="M0 59C25 50 40 52 55 57S85 60 100 60" />
      </svg>
      <svg className={styles.cat} viewBox="0 0 160 74">
        <path d="M0 60C12 60 22 62 32 62C30 40 50 29 76 31C90 32 96 27 98 20L100 6Q106 10 110 16Q116 14 122 16Q127 10 133 7L134 22C140 34 133 43 122 45C117 47 115 54 117 62C130 63 145 62 160 62" />
        <path d="M32 62C14 66 3 54 11 45C17 39 26 44 22 50" />
        <path d="M104 26Q107 29 110 26M121 26Q124 29 127 26M114 33L116 35L118 33" />
      </svg>
      <svg className={styles.after} viewBox="0 0 100 74" preserveAspectRatio="none">
        <path d="M0 62C30 62 60 54 100 57" />
      </svg>
    </div>
  );
}
