export type AgeUnit = "weeks" | "months" | "years";

function iso(date: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

export function todayIso(): string {
  return iso(new Date());
}

/** "8 weeks" as a birth date. Weeks are exact to the day, the rest to the month. */
export function birthFromAge(count: number, unit: AgeUnit, today = new Date()) {
  const [year, month] = [today.getFullYear(), today.getMonth()];
  if (unit === "weeks") {
    const day = new Date(year, month, today.getDate() - 7 * count);
    return { birth_date: iso(day), birth_date_precision: "day" as const };
  }
  const months = unit === "years" ? 12 * count : count;
  return {
    birth_date: iso(new Date(year, month - months, 1)),
    birth_date_precision: "month" as const,
  };
}
