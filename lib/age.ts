// Age labels like "3 months, 2 weeks". Dates are plain calendar dates
// ("YYYY-MM-DD"), so there are no time-zone surprises.

type Ymd = { y: number; m: number; d: number };

function parse(date: string): Ymd {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) throw new Error("Expected a YYYY-MM-DD date");
  return { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) };
}

const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const dayNumber = ({ y, m, d }: Ymd) => Date.UTC(y, m - 1, d) / 86_400_000;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Whole months from `from` to `to`, counting a month only once its day is reached. */
function wholeMonths(from: Ymd, to: Ymd): number {
  let months = (to.y - from.y) * 12 + (to.m - from.m);
  // Born on the 31st: in a 30-day month, the 30th counts as the "monthiversary".
  const anniversaryDay = Math.min(from.d, daysInMonth(to.y, to.m));
  if (to.d < anniversaryDay) months -= 1;
  return months;
}

/** The date `months` after `from`, clamped to the end of shorter months. */
function addMonths(from: Ymd, months: number): Ymd {
  const total = from.m - 1 + months;
  const y = from.y + Math.floor(total / 12);
  const m = (total % 12) + 1;
  return { y, m, d: Math.min(from.d, daysInMonth(y, m)) };
}

/**
 * How old someone born on `birthdate` is on `onDate`.
 *   under 2 weeks:   "Born today", "5 days"
 *   under 2 months:  "3 weeks", "6 weeks"
 *   under 2 years:   "3 months, 2 weeks", "14 months"
 *   2 years or more: "2 years, 3 months", "7 years"
 */
export function ageLabel(birthdate: string, onDate: string): string {
  const born = parse(birthdate);
  const on = parse(onDate);
  const days = dayNumber(on) - dayNumber(born);

  if (days < 0) return "Not born yet";
  if (days === 0) return "Born today";
  if (days < 14) return plural(days, "day");

  const months = wholeMonths(born, on);
  if (months < 2) return plural(Math.floor(days / 7), "week");

  if (months < 24) {
    const weeks = Math.floor((dayNumber(on) - dayNumber(addMonths(born, months))) / 7);
    return weeks > 0 ? `${plural(months, "month")}, ${plural(weeks, "week")}` : plural(months, "month");
  }

  const years = Math.floor(months / 12);
  const rest = months % 12;
  return rest > 0 ? `${plural(years, "year")}, ${plural(rest, "month")}` : plural(years, "year");
}

/** Today's date ("YYYY-MM-DD") in the family's time zone. */
export function today(timeZone: string): string {
  // en-CA formats dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(),
  );
}
