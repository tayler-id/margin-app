/** A place's time zone: an IANA name for a city, country or airport, or a fixed offset for an abbreviation or GMT+8. */
export type Zone = { readonly iana: string } | { readonly offset: number };

/** Places by name, with a country at its capital's zone, as Soulver's page says. */
const places: Readonly<Record<string, string>> = {
  sydney: "Australia/Sydney", melbourne: "Australia/Melbourne", brisbane: "Australia/Brisbane", perth: "Australia/Perth", adelaide: "Australia/Adelaide", australia: "Australia/Sydney",
  auckland: "Pacific/Auckland", "new zealand": "Pacific/Auckland",
  tokyo: "Asia/Tokyo", japan: "Asia/Tokyo", seoul: "Asia/Seoul", korea: "Asia/Seoul", beijing: "Asia/Shanghai", shanghai: "Asia/Shanghai", china: "Asia/Shanghai",
  "hong kong": "Asia/Hong_Kong", singapore: "Asia/Singapore", bangkok: "Asia/Bangkok", thailand: "Asia/Bangkok", delhi: "Asia/Kolkata", mumbai: "Asia/Kolkata", india: "Asia/Kolkata", dubai: "Asia/Dubai",
  moscow: "Europe/Moscow", russia: "Europe/Moscow", istanbul: "Europe/Istanbul", athens: "Europe/Athens", berlin: "Europe/Berlin", germany: "Europe/Berlin", paris: "Europe/Paris", france: "Europe/Paris",
  madrid: "Europe/Madrid", spain: "Europe/Madrid", rome: "Europe/Rome", italy: "Europe/Rome", amsterdam: "Europe/Amsterdam", stockholm: "Europe/Stockholm", zurich: "Europe/Zurich", london: "Europe/London", uk: "Europe/London", dublin: "Europe/Dublin",
  "new york": "America/New_York", nyc: "America/New_York", boston: "America/New_York", washington: "America/New_York", usa: "America/New_York", toronto: "America/Toronto", canada: "America/Toronto",
  chicago: "America/Chicago", dallas: "America/Chicago", denver: "America/Denver", phoenix: "America/Phoenix", "los angeles": "America/Los_Angeles", "san francisco": "America/Los_Angeles", seattle: "America/Los_Angeles",
  vancouver: "America/Vancouver", "mexico city": "America/Mexico_City", "sao paulo": "America/Sao_Paulo", honolulu: "Pacific/Honolulu",
  lax: "America/Los_Angeles", sfo: "America/Los_Angeles", jfk: "America/New_York", ord: "America/Chicago", lhr: "Europe/London", cdg: "Europe/Paris", nrt: "Asia/Tokyo", hnd: "Asia/Tokyo", syd: "Australia/Sydney",
  "eastern time": "America/New_York", "central time": "America/Chicago", "mountain time": "America/Denver", "pacific time": "America/Los_Angeles",
};

/** Abbreviations as fixed offsets in minutes, since PST names standard time whatever the date. */
const abbreviations: Readonly<Record<string, number>> = {
  utc: 0, gmt: 0, est: -300, edt: -240, cst: -360, cdt: -300, mst: -420, mdt: -360, pst: -480, pdt: -420, akst: -540, akdt: -480, hst: -600,
  aest: 600, aedt: 660, acst: 570, acdt: 630, awst: 480, nzst: 720, nzdt: 780, jst: 540, kst: 540, hkt: 480, sgt: 480, ist: 330, msk: 180, cet: 60, cest: 120, bst: 60,
};

/** The zone the words at the start of `words` name, and how many words it takes, as `new york` or `gmt + 8`. */
export function zoneNamed(words: readonly string[]): { readonly zone: Zone; readonly length: number } | undefined {
  for (const length of [3, 2, 1]) {
    const name = words.slice(0, length).join(" ");
    const place = places[name];
    if (place !== undefined && length <= words.length) return { zone: { iana: place }, length };
  }
  const first = words[0] ?? "";
  const fixed = abbreviations[first];
  if (fixed === undefined) return undefined;
  const sign = words[1];
  const hours = Number(words[2]);
  if ((first === "gmt" || first === "utc") && (sign === "+" || sign === "-") && Number.isInteger(hours) && hours <= 14) return { zone: { offset: (sign === "+" ? 1 : -1) * hours * 60 }, length: 3 };
  return { zone: { offset: fixed }, length: 1 };
}

/** Minutes the zone's clocks run ahead of UTC at instant `at`. */
export function offsetAt(zone: Zone, at: number): number {
  if ("offset" in zone) return zone.offset;
  const wall = wallAt(zone, at);
  return Math.round((Date.UTC(wall.y, wall.m - 1, wall.d, wall.h, wall.min) - Math.floor(at / 60_000) * 60_000) / 60_000);
}

export interface Wall {
  readonly y: number;
  readonly m: number;
  readonly d: number;
  readonly h: number;
  readonly min: number;
}

/** The date and clock a zone shows at instant `at`. */
export function wallAt(zone: Zone, at: number): Wall {
  if ("offset" in zone) {
    const shifted = new Date(at + zone.offset * 60_000);
    return { y: shifted.getUTCFullYear(), m: shifted.getUTCMonth() + 1, d: shifted.getUTCDate(), h: shifted.getUTCHours(), min: shifted.getUTCMinutes() };
  }
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: zone.iana, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" }).formatToParts(new Date(at));
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? "0");
  return { y: part("year"), m: part("month"), d: part("day"), h: part("hour"), min: part("minute") };
}

/** The instant a zone's clock shows a wall time, found by adjusting for the offset twice, as daylight time may change it. */
export function instantOf(zone: Zone, wall: Wall): number {
  const asUtc = Date.UTC(wall.y, wall.m - 1, wall.d, wall.h, wall.min);
  const first = asUtc - offsetAt(zone, asUtc) * 60_000;
  return asUtc - offsetAt(zone, first) * 60_000;
}

/** A clock time as the region writes it: 1:00 am where clocks run to 12, as Soulver's pages show, and 01:00 where they run to 24. */
export function clockText(wall: Wall, locale: string): string {
  const tag = locale.replace("_", "-");
  if (new Intl.DateTimeFormat(tag, { hour: "numeric" }).resolvedOptions().hour12 === false) {
    return new Intl.DateTimeFormat(tag, { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC" }).format(Date.UTC(2000, 0, 1, wall.h, wall.min));
  }
  const hour = wall.h % 12 === 0 ? 12 : wall.h % 12;
  return `${hour}:${String(wall.min).padStart(2, "0")} ${wall.h < 12 ? "am" : "pm"}`;
}

/** The words a region puts between a date and its time, as " at " in English and " um " in German, from WebKit's own date and time pattern. */
export function dateTimeJoin(locale: string): string {
  const parts = new Intl.DateTimeFormat(locale.replace("_", "-"), { day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "UTC" }).formatToParts(0);
  const hour = parts.findIndex((part) => part.type === "hour");
  return parts[hour - 1]?.type === "literal" ? (parts[hour - 1]?.value ?? " ") : " ";
}
