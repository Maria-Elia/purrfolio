import { useTranslation } from "react-i18next";
import styles from "./media.module.css";

/** A tile that opens the camera roll. */
export function FileInput({
  label,
  disabled,
  onFiles,
}: {
  label: string;
  disabled?: boolean;
  onFiles: (files: File[]) => void;
}) {
  const { t } = useTranslation();
  return (
    <label className={`${styles.tile} ${styles.add}`}>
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
