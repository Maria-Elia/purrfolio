import { useTranslation } from "react-i18next";

/** Searches what is on the phone already, while typing. */
export function SearchField({
  value,
  hint,
  onSearch,
}: {
  value: string;
  /** What can be searched for. */
  hint: string;
  onSearch: (text: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <label className="field">
      <span>
        {t("search.label")} <small>{hint}</small>
      </span>
      <input
        type="search"
        autoComplete="off"
        enterKeyHint="search"
        value={value}
        onChange={(event) => onSearch(event.target.value)}
      />
    </label>
  );
}
