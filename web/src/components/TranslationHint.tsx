import { useId } from "react";
import { useTranslation } from "react-i18next";
import { usePublicSettings } from "../api/queries";

/** While translation is on, a cat's texts go to DeepL: a line below the field says so,
 * and the field points to it. */
export function useTranslationHint() {
  const { t } = useTranslation();
  const { data: settings } = usePublicSettings();
  const id = useId();
  if (!settings?.translation_enabled) return { describedBy: undefined, hint: null };
  return {
    describedBy: id,
    hint: (
      <p id={id} className="soft">
        {t("translationHint")}
      </p>
    ),
  };
}
