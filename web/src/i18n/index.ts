import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import de from "./de.json";
import en from "./en.json";

export type Lang = "de" | "en";
const STORAGE_KEY = "lang";

/** The reader's own choice, else the browser's language, else English. */
export function detectLanguage(stored: string | null, browser: string): Lang {
  if (stored === "de" || stored === "en") return stored;
  return browser.toLowerCase().startsWith("de") ? "de" : "en";
}

export function currentLanguage(): Lang {
  return i18n.language === "de" ? "de" : "en";
}

export function setLanguage(lang: Lang): void {
  localStorage.setItem(STORAGE_KEY, lang);
  document.documentElement.lang = lang;
  void i18n.changeLanguage(lang);
}

const initial = detectLanguage(localStorage.getItem(STORAGE_KEY), navigator.language);
document.documentElement.lang = initial;
void i18n.use(initReactI18next).init({
  resources: { de: { translation: de }, en: { translation: en } },
  lng: initial,
  fallbackLng: "en",
  interpolation: { escapeValue: false }, // React escapes
});

export default i18n;
