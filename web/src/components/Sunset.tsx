import styles from "./Sunset.module.css";
import { TopLinks } from "./TopLinks";

const STAR = "M0-10Q1.5-1.5 10 0Q1.5 1.5 0 10Q-1.5 1.5-10 0Q-1.5-1.5 0-10Z";

/** The gallery's header: an evening on Crete. Sky and sea stretch to the window's width,
 * sun and island keep their shape. Each layer ends behind the next one, not at the bottom
 * edge, so that no thin line of colour shows there. */
export function Sunset() {
  return (
    <header className={styles.sunset}>
      <svg
        className={styles.wide}
        viewBox="0 0 384 262"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path fill="#a29bfd" d="M0 0H384V230H0Z" />
        <path fill="#d7a5ec" d="M0 74C90 50 170 96 250 74S350 58 384 70V230H0Z" />
        <path fill="#fc97d1" d="M0 122C80 102 160 142 240 120S350 108 384 118V230H0Z" />
      </svg>
      <svg className={styles.land} viewBox="0 0 384 262" aria-hidden="true">
        <g className={styles.stars}>
          <path fill="#ffe7a6" transform="translate(222 60) scale(.6)" d={STAR} />
          <path fill="#fff" transform="translate(252 88) scale(.4)" d={STAR} />
        </g>
        <circle fill="#ffe7a6" cx="300" cy="166" r="46" />
        <path
          fill="#5540a5"
          d="M0 196L34 172L62 180L104 140L132 158L160 148L214 188L262 198V230H0Z"
        />
        <path fill="#fee9fb" d="M104 140L94 152L106 156L114 150L122 157L132 158Z" />
      </svg>
      <svg
        className={styles.wide}
        viewBox="0 0 384 262"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path fill="#8fe3e0" d="M0 196C64 180 120 212 190 198S320 184 384 198V240H0Z" />
        <path fill="#0f7f88" d="M0 218C70 200 130 236 200 219S320 206 384 222V254H0Z" />
        <path fill="#f2f7f8" d="M0 244C70 226 130 260 200 244S320 230 384 246V262H0Z" />
      </svg>
      <div className={styles.top}>
        <p className={styles.logo}>Purrfolio</p>
        <TopLinks />
      </div>
    </header>
  );
}
