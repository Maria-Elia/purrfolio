import { useTranslation } from "react-i18next";
import styles from "./media.module.css";

/** A tile that opens the camera roll. */
export function FileInput({
  label,
  disabled,
  wide = false,
  onFiles,
}: {
  label: string;
  disabled?: boolean;
  /** As wide as the page, instead of a square. */
  wide?: boolean;
  onFiles: (files: File[]) => void;
}) {
  const { t } = useTranslation();
  return (
    <label className={[styles.tile, styles.add, wide && styles.wide].filter(Boolean).join(" ")}>
      <input
        className="visually-hidden"
        type="file"
        accept="image/*,video/*"
        multiple
        disabled={disabled}
        onChange={(event) => {
          onFiles([...(event.target.files ?? [])]);
          event.target.value = ""; // the same file can be chosen again
        }}
      />
      <Plus />
      {disabled ? t("media.preparing") : label}
    </label>
  );
}

export function Plus() {
  return (
    <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true">
      <path
        d="M12 4V20M4 12H20"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
    </svg>
  );
}
