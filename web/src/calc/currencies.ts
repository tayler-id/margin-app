/** Exchange rates against one base on one day, as `make rates` writes them from the ECB's daily list. */
export interface Snapshot {
  readonly date: string;
  readonly base: string;
  /** Units of each code per one of the base, as decimal strings. */
  readonly rates: Readonly<Record<string, string>>;
}

/** The names people type for a currency, as `10 dollars`. Pounds stay the weight the units table reads. */
const names: Readonly<Record<string, string>> = {
  dollar: "USD",
  dollars: "USD",
  euro: "EUR",
  euros: "EUR",
  yen: "JPY",
  ruble: "RUB",
  rubles: "RUB",
  rouble: "RUB",
  roubles: "RUB",
  rupee: "INR",
  rupees: "INR",
  yuan: "CNY",
  renminbi: "CNY",
};

/** Codes common enough to read before an amount, as `EUR 50`. A rarer code such as TOP or ALL is also an English word, so it reads only after an amount. */
const common = new Set(["USD", "EUR", "GBP", "JPY", "CHF", "CAD", "AUD", "NZD", "CNY", "HKD", "SGD", "INR", "KRW", "RUB", "SEK", "NOK", "DKK", "PLN", "CZK", "HUF", "BRL", "MXN", "ZAR", "ILS", "AED", "THB"]);

/** The common codes that may be typed in lower case, as `5 usd`, leaving out rub, which is a word. */
const lower = new Set([...common].filter((code) => code !== "RUB").map((code) => code.toLowerCase()));

let iso: ReadonlySet<string> | undefined;

/** Every ISO 4217 code, from WebKit's own list. */
const isoCodes = (): ReadonlySet<string> => (iso ??= new Set(Intl.supportedValuesOf("currency")));

/**
 * The ISO code a word names, or undefined. `after` says the word follows an amount, a conversion word,
 * a slash or `per`, where any code in capitals counts; elsewhere only a common code or a name does.
 */
export function currencyOf(raw: string, after: boolean): string | undefined {
  const named = names[raw.toLowerCase()];
  if (named !== undefined && /^[A-Za-z][a-z]*$/.test(raw)) return named;
  if (/^[A-Z]{3}$/.test(raw)) return common.has(raw) || (after && isoCodes().has(raw)) ? raw : undefined;
  return lower.has(raw) ? raw.toUpperCase() : undefined;
}

/** Whether a word in capitals is an ISO code, for a rate line such as `EUR = 1.09 USD`. */
export const isCode = (raw: string): boolean => /^[A-Z]{3}$/.test(raw) && isoCodes().has(raw);
