import { useId } from "react";
import styles from "./lines.module.css";

const WAVE = "M2 7C60 1 110 13 175 7S290 1 348 7";

/** The pen line, drawn as far as the profile is filled in. The text beside it says it too. */
export function ProgressLine({ percent }: { percent: number }) {
  const id = useId();
  return (
    <svg
      className={styles.progress}
      viewBox="0 0 350 14"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <clipPath id={id}>
        <rect width={3.5 * percent} height="14" />
      </clipPath>
      <path className={styles.rest} d={WAVE} />
      <path d={WAVE} clipPath={`url(#${id})`} />
    </svg>
  );
}
