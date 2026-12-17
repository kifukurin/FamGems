// "On this day": memories from today's date in earlier years.

const leap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const pad = (n: number) => String(n).padStart(2, "0");

/**
 * Today's date (YYYY-MM-DD) in each of the earlier years, newest first,
 * going back `years` years. Memories from 29 February show up on
 * 28 February in years that don't have a 29th.
 */
export function earlierDates(today: string, years = 100): string[] {
  const [y, m, d] = today.split("-").map(Number);
  const out: string[] = [];
  for (let year = y - 1; year >= y - years; year--) {
    if (m === 2 && d === 29 && !leap(year)) continue;
    out.push(`${year}-${pad(m)}-${pad(d)}`);
    if (m === 2 && d === 28 && !leap(y) && leap(year)) out.push(`${year}-02-29`);
  }
  return out;
}

/** "1 year ago", "3 years ago" */
export function yearsAgo(today: string, date: string): string {
  const n = Number(today.slice(0, 4)) - Number(date.slice(0, 4));
  return n === 1 ? "1 year ago" : `${n} years ago`;
}
