import "@testing-library/jest-dom/vitest";
import "fake-indexeddb/auto";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";
import { setLanguage } from "../i18n";
import { resetConsentForTests } from "../lib/consent";

// jsdom has no layout, so it can't scroll, and it may not open dialogs.
window.scrollTo = () => {};
Element.prototype.scrollTo ??= function () {};
URL.createObjectURL = () => "blob:test";
URL.revokeObjectURL = () => {};
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

beforeEach(() => setLanguage("de"));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  localStorage.clear();
  resetConsentForTests();
  document.getElementById("purrfolio-analytics")?.remove();
});
