// One answer formatter for every option, so a row passes or fails on its value, not its layout.
import type { Shown } from "./evaluate.ts";
import type { Kit } from "./num.ts";

const signs: Record<string, string> = { USD: "$", EUR: "€", GBP: "£", RUB: "₽", JPY: "¥" };
const si = ["", "k", "M", "G", "T"];

function grouped(text: string): string {
  const negative = text.startsWith("-");
  const [whole = "", fraction] = (negative ? text.slice(1) : text).split(".");
  const withCommas = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${negative ? "-" : ""}${withCommas}${fraction === undefined ? "" : `.${fraction}`}`;
}

export function format<T>(kit: Kit<T>, shown: Shown<T>): string {
  if (shown === null) return "";
  const { value, declaration } = shown;
  const fixed = (v: T, places: number) => {
    const text = kit.text(kit.round(v, places, "half-up"));
    const [whole, fraction = ""] = text.split(".");
    return places > 0 ? `${whole}.${fraction.padEnd(places, "0")}` : (whole as string);
  };
  const trimmed = (v: T, places = 10) => kit.text(kit.round(v, places, "half-up"));
  const notation = (v: T) => {
    const x = Math.abs(kit.toNumber(v));
    const k = Math.min(Math.floor(Math.log10(x) / 3), si.length - 1);
    const scaled = kit.toNumber(v) / 1000 ** k;
    return `${Number(scaled.toPrecision(4))}${si[k]}`;
  };
  const wantsNotation = (v: T, flagged: boolean | undefined) => {
    const x = Math.abs(kit.toNumber(v));
    if (flagged) return x >= 1000;
    if (x >= 1e9) return true;
    if (x < 1e5 || !kit.isInteger(v)) return false;
    return kit.text(v).replace(/0+$/, "").replace("-", "").length <= 2;
  };

  if (value.kind === "pct") return `${grouped(trimmed(kit.mul(value.v, kit.fromInt(100n))))}%`;
  if (value.radix !== undefined) {
    const prefix = { 16: "0x", 8: "0o", 2: "0b" }[value.radix];
    return `${prefix}${kit.toBigInt(value.v).toString(value.radix)}`;
  }
  const per = value.per ? `/${value.per.name}` : "";
  if (value.money !== undefined) {
    const sign = signs[value.money] ?? `${value.money} `;
    let amount: string;
    if (value.notation && wantsNotation(value.v, true)) amount = notation(value.v);
    else if (declaration) amount = grouped(trimmed(value.v));
    else amount = grouped(fixed(value.v, value.places ?? 2));
    return `${sign}${amount}${per}`;
  }
  const amount = wantsNotation(value.v, value.notation) ? notation(value.v) : grouped(trimmed(value.v));
  const unit = value.unit ? ` ${value.unit.name}` : "";
  return `${amount}${unit}${per}`;
}
