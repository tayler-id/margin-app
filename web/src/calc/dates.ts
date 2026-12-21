/** A calendar date with no time or zone: year, month 1 to 12, day 1 to 31. */
export interface Civil {
  readonly y: number;
  readonly m: number;
  readonly d: number;
}

const dayMs = 86_400_000;

export const dayNumber = (c: Civil): number => Math.round(Date.UTC(c.y, c.m - 1, c.d) / dayMs);

export function fromDayNumber(n: number): Civil {
  const date = new Date(n * dayMs);
  return { y: date.getUTCFullYear(), m: date.getUTCMonth() + 1, d: date.getUTCDate() };
}

export const daysInMonth = (y: number, m: number): number => new Date(Date.UTC(y, m, 0)).getUTCDate();

export const addDays = (c: Civil, days: number): Civil => fromDayNumber(dayNumber(c) + days);

/** Months added to a date, which lands on the month's last day when the day is past it, as Jan 31 + 1 month is Feb 29 in 2020. */
export function addMonths(c: Civil, months: number): Civil {
  const index = c.y * 12 + (c.m - 1) + months;
  const y = Math.floor(index / 12);
  const m = index - y * 12 + 1;
  return { y, m, d: Math.min(c.d, daysInMonth(y, m)) };
}

export const compareCivil = (a: Civil, b: Civil): number => dayNumber(a) - dayNumber(b);

/** Whole years and months from `from` to `to`, then the days left, so 3 March to 30 May is 2 months and 27 days. */
export function span(from: Civil, to: Civil): { readonly years: number; readonly months: number; readonly days: number } {
  let months = (to.y - from.y) * 12 + (to.m - from.m);
  while (months > 0 && compareCivil(addMonths(from, months), to) > 0) months -= 1;
  const days = dayNumber(to) - dayNumber(addMonths(from, months));
  return { years: Math.floor(months / 12), months: months % 12, days };
}

/** 0 for Monday through 6 for Sunday. */
export const weekday = (c: Civil): number => (((dayNumber(c) + 3) % 7) + 7) % 7;

export const dayOfYear = (c: Civil): number => dayNumber(c) - dayNumber({ y: c.y, m: 1, d: 1 }) + 1;

/** The ISO 8601 week, in which week 1 holds the year's first Thursday. */
export function isoWeek(c: Civil): number {
  const thursday = addDays(c, 3 - weekday(c));
  return Math.floor((dayOfYear(thursday) - 1) / 7) + 1;
}

/** Easter Sunday in the Gregorian calendar, by the anonymous computus. */
export function easter(y: number): Civil {
  const a = y % 19;
  const b = Math.floor(y / 100);
  const c = y % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  return { y, m: month, d: ((h + l - 7 * m + 114) % 31) + 1 };
}

/** Today's date where the Mac is, from the clock. */
const dayFormats = new Map<string, Intl.DateTimeFormat>();

export function todayIn(now: number, zone: string): Civil {
  let format = dayFormats.get(zone);
  if (format === undefined) {
    format = new Intl.DateTimeFormat("en-US", { timeZone: zone, year: "numeric", month: "numeric", day: "numeric" });
    dayFormats.set(zone, format);
  }
  const parts = format.formatToParts(new Date(now));
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? "0");
  return { y: part("year"), m: part("month"), d: part("day") };
}

const tag = (locale: string): string => locale.replace("_", "-");
const utc = (c: Civil): Date => new Date(Date.UTC(c.y, c.m - 1, c.d));

/** A date in the region's words, without the year when it is this year's, as 1 July or March 28, 2027. */
const formatters = new Map<string, Intl.DateTimeFormat>();

/** One formatter per region and set of options, since building one is slow next to using it. */
function formatter(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale}|${JSON.stringify(options)}`;
  let made = formatters.get(key);
  if (made === undefined) {
    made = new Intl.DateTimeFormat(tag(locale), { ...options, timeZone: "UTC" });
    formatters.set(key, made);
  }
  return made;
}

export function formatCivil(c: Civil, today: Civil, locale: string): string {
  return formatter(locale, { day: "numeric", month: "long", ...(c.y === today.y ? {} : { year: "numeric" }) }).format(utc(c));
}

/** A date in a pattern of EEEE, MMMM, MMM, MM, M, dd, d, yyyy and yy, as `March 12, 2023 as EEEE, MMM d, yyyy`. */
export function formatPattern(c: Civil, pattern: string, locale: string): string {
  const format = (options: Intl.DateTimeFormatOptions) => formatter(locale, options).format(utc(c));
  const fields: Readonly<Record<string, () => string>> = {
    EEEE: () => format({ weekday: "long" }),
    EEE: () => format({ weekday: "short" }),
    E: () => format({ weekday: "short" }),
    MMMM: () => format({ month: "long" }),
    MMM: () => format({ month: "short" }),
    MM: () => String(c.m).padStart(2, "0"),
    M: () => String(c.m),
    dd: () => String(c.d).padStart(2, "0"),
    d: () => String(c.d),
    yyyy: () => String(c.y),
    yy: () => String(c.y % 100).padStart(2, "0"),
  };
  return pattern.replace(/E{1,4}|M{1,4}|d{1,2}|y{4}|y{2}/g, (run) => fields[run]?.() ?? run);
}

/** A span in years, months, weeks and days, leaving out the parts that are zero, as 2 months 3 weeks 6 days. */
export function spanText(parts: { readonly years: number; readonly months: number; readonly days: number }): string {
  const named = (n: number, one: string, many: string) => (n === 0 ? [] : [`${n} ${n === 1 ? one : many}`]);
  const words = [...named(parts.years, "year", "years"), ...named(parts.months, "month", "months"), ...named(Math.floor(parts.days / 7), "week", "weeks"), ...named(parts.days % 7, "day", "days")];
  return words.length === 0 ? "0 days" : words.join(" ");
}
