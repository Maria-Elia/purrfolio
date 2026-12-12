import type { TFunction } from "i18next";
import type { Cat } from "../api/client";
import { currentLanguage } from "../i18n";
import { ageText, formatDate, vaccineName } from "./format";

/** The cat in one or two sentences: "Weiblich, 9 Monate, kastriert. Wohnt in Chania." */
export function summary(t: TFunction, cat: Cat): string {
  const traits = [
    cat.sex === "female" || cat.sex === "male" ? t(`cat.${cat.sex}`) : null,
    ageText(t, cat),
    cat.neutered === "yes" ? t("cat.neutered") : null,
  ].filter((part) => part !== null);

  const first = traits.join(", ");
  const sentences = first ? [`${first[0]!.toUpperCase()}${first.slice(1)}.`] : [];
  if (cat.region) sentences.push(t("cat.livesIn", { region: cat.region }));
  if (cat.status === "reserved") sentences.push(t("cat.reserved"));
  if (cat.status === "available_from") {
    sentences.push(
      cat.available_from
        ? t("cat.availableFrom", { date: formatDate(cat.available_from) })
        : t("cat.availableSoon"),
    );
  }
  return sentences.join(" ");
}

/** What the cat is like, in a few words, most telling first: "verschmust", "nur drinnen". */
export function traits(t: TFunction, cat: Cat): string[] {
  const likes = (["cats", "dogs", "kids"] as const).filter(
    (kind) => cat[`good_with_${kind}`] === "yes",
  );
  return [
    cat.affection === null ? null : t(`affection.${cat.affection}`),
    cat.indoor_only === "yes" ? t("traits.indoor") : null,
    cat.indoor_only === "no" ? t("traits.outdoor") : null,
    likes.length > 0
      ? t("traits.likes", {
          list: new Intl.ListFormat(currentLanguage()).format(
            likes.map((kind) => t(`facts.${kind}`)),
          ),
        })
      : null,
    cat.energy === null ? null : t(`energy.${cat.energy}`),
  ].filter((trait) => trait !== null);
}

export interface Fact {
  label: string;
  /** null: nobody knows yet. */
  value: string | null;
}

export interface FactGroup {
  title: string;
  facts: Fact[];
}

export function factGroups(t: TFunction, cat: Cat): FactGroup[] {
  const tri = (value: "yes" | "no" | "unknown") => (value === "unknown" ? null : t(value));
  const bool = (value: boolean | null) => (value === null ? null : t(value ? "yes" : "no"));
  const day = (value: string | null) => (value === null ? null : formatDate(value));
  const test = (result: Cat["fiv"], on: string | null) => {
    if (result === "not_tested") return null;
    const text = t(`facts.${result}`);
    return on ? t("facts.testedOn", { result: text, date: formatDate(on) }) : text;
  };
  const scale = (name: "energy" | "affection", value: number | null) =>
    value === null ? null : t(`${name}.${value}`);
  const vaccinations = cat.vaccinations
    .map((v) => `${vaccineName(t, v.vaccine)} (${formatDate(v.given_on)})`)
    .join(", ");

  return [
    {
      title: t("facts.matches"),
      facts: [
        { label: t("facts.cats"), value: tri(cat.good_with_cats) },
        { label: t("facts.dogs"), value: tri(cat.good_with_dogs) },
        { label: t("facts.kids"), value: tri(cat.good_with_kids) },
      ],
    },
    {
      title: t("facts.nature"),
      facts: [
        { label: t("facts.energy"), value: scale("energy", cat.energy) },
        { label: t("facts.affection"), value: scale("affection", cat.affection) },
        { label: t("facts.indoor"), value: tri(cat.indoor_only) },
      ],
    },
    {
      title: t("facts.health"),
      facts: [
        {
          label: t("facts.neutered"),
          value: cat.neutered === "planned" ? t("facts.planned") : tri(cat.neutered),
        },
        { label: t("facts.vaccinated"), value: vaccinations || null },
        { label: t("facts.fiv"), value: test(cat.fiv, cat.fiv_tested_at) },
        { label: t("facts.felv"), value: test(cat.felv, cat.felv_tested_at) },
        { label: t("facts.dewormed"), value: day(cat.dewormed_at) },
        // "we don't know yet" would sound alarming here, so it only shows when set.
        ...(cat.special_needs
          ? [{ label: t("facts.specialNeeds"), value: cat.special_needs }]
          : []),
      ],
    },
    {
      title: t("facts.travel"),
      facts: [
        { label: t("facts.microchip"), value: bool(cat.microchip) },
        { label: t("facts.passport"), value: bool(cat.eu_passport) },
        { label: t("facts.ready"), value: day(cat.travel_ready_date) },
      ],
    },
  ];
}
