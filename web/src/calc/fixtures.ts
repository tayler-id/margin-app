import type { Snapshot } from "./currencies";

/**
 * Every example line Margin's calculations answer, with the answer the reference app's own page
 * shows. `make calc-doc` writes docs/calc.md from this table, and each M14 box runs the rows it names.
 */

export type CalcBox = "M14.3" | "M14.4" | "M14.5" | "M14.6" | "M14.7" | "M14.8" | "M14.8b" | "M14.9" | "M14.9b" | "M14.10" | "M14.11" | "M14.12" | "M14.13" | "M14.18" | "M14.19" | "M14.20" | "M14.21";

/** Margin's answer where it differs from the page's, and why. */
export interface Differs {
  readonly margin: string;
  readonly why: string;
}

/** A typed line and the answer shown beside it, "" when the app shows none, with Margin's own where it differs. */
export type CalcRow = readonly [line: string, answer: string, differs?: Differs];

/** The answer Margin gives for a row. */
export const expected = (row: CalcRow): string => row[2]?.margin ?? row[1];

export interface CalcSettings {
  /** The clock the answers assume, as ISO 8601 with an offset. */
  readonly now?: string;
  /** The Mac's time zone, as an IANA name. */
  readonly zone?: string;
  /** The Mac's region, when the page's answers are not written in en_US. */
  readonly locale?: string;
  /** A fixed rates snapshot in place of the one `make rates` bundles, which changes with each fetch. */
  readonly rates?: Snapshot;
  /** The definitions note's text, whose variables, units and rates apply below the note's own. */
  readonly definitions?: string;
  /** Every random draw, from 0 up to 1, in place of a real one, so a random row has an answer to test. */
  readonly draw?: number;
}

/** Lines typed one under another, so a later line can read an earlier one. */
export interface CalcExample extends CalcSettings {
  readonly lines: readonly CalcRow[];
  readonly box: CalcBox;
  /** The page shows these lines without answers, so each answer is worked out from the operation the row names. */
  readonly worked?: true;
}

export interface CalcTopic {
  readonly topic: string;
  readonly source: string;
  readonly examples: readonly CalcExample[];
  /** Rows on the page that Margin does not answer, each with the reason. */
  readonly leftOut?: readonly (readonly [line: string, why: string])[];
}

/** Each row as an example of its own. */
const each = (box: CalcBox, rows: readonly CalcRow[], settings: CalcSettings = {}): CalcExample[] => rows.map((row) => ({ lines: [row], box, ...settings }));
const worked = (box: CalcBox, rows: readonly CalcRow[]): CalcExample[] => rows.map((row) => ({ lines: [row], box, worked: true }));

const soulver = (path: string) => `https://documentation.soulver.app/${path}.md`;
const numi = "https://github.com/nikolaeu/numi/wiki";

const liveRate = "Answers with the rate on the day the page was written, which no build's snapshot matches.";

// The page's relative dates fit one clock, Friday 10 September 2021, in an Australian region.
const september2021: CalcSettings = { now: "2021-09-10T12:00:00+10:00", zone: "Australia/Sydney", locale: "en_AU" };

export const calcTopics: readonly CalcTopic[] = [
  {
    topic: "Operators",
    source: soulver("syntax-reference/general/operators"),
    examples: each("M14.4", [
      ["30 plus 20", "50"],
      ["3,000 minus 12", "2,988"],
      ["3 multiplied by 4", "12"],
      ["1,000 divided by 200", "5"],
      ["3 to the power of 2", "9"],
      ["remainder of 21 divided by 5", "1"],
    ]),
  },
  {
    topic: "Numi's examples",
    source: numi,
    examples: [
      ...each("M14.4", [
        ["6 (3)", "18"],
        ["pi", "3.1415926536"],
        ["e", "2.7182818285"],
      ]),
      ...each("M14.5", [
        ["# This is header", ""],
        ["// This is comment", ""],
      ]),
      ...each("M14.8", [
        ["1 meter 20 cm", "120 cm"],
        ["1 inch in px", "96 px"],
      ]),
    ],
  },
  {
    topic: "Miscellaneous",
    source: soulver("syntax-reference/general/general"),
    examples: [
      ...each("M14.4", [["$100 as number", "100"]]),
      ...each("M14.8b", [["40/day to decimal", "40"]]),
      ...each("M14.7", [["20% as dec", "0.2"]]),
      ...each("M14.4", [
        ["6 is to 60 as 8 is to what", "80"],
        ["5 is to 10 as what is to 80", "40"],
      ]),
      ...each("M14.8", [
        ["5 km is to 500m as 5 cm is to what", "5 mm"],
        ["30 minutes is to 3 hours as what is to 60 seconds", "10 seconds"],
      ]),
      ...each("M14.4", [
      ["larger of 100 and 200", "200"],
      ["greater of 100 and 200", "200"],
      ["smaller of 5 and 10", "5"],
      ["lesser of 5 and 10", "5"],
      ["half of 175", "87.5"],
      ["midpoint between 150 and 300", "225"],
      ["gcd of 20 and 30", "10"],
      ["lcm of 5 and 8", "40"],
      ["10 permutation 3", "720"],
      ["25 combination 3", "2,300"],
      ["3 permutations of 10", "720"],
      ["3 combinations of 25", "2,300"],
      ["clamp 26 between 5 and 25", "25"],
      ["clamp 4 from 5 to 25", "5"],
      ]),
    ],
  },
  {
    topic: "Logarithms and roots",
    source: soulver("syntax-reference/general/logarithms-and-roots"),
    examples: each("M14.4", [
      ["sqrt(16)", "4"],
      ["cbrt(343)", "7"],
      ["square root of 81", "9"],
      ["cube root of 27", "3"],
      ["root 5 of 100", "2.5118864315"],
      ["log 20 base 4", "2.1609640474"],
      ["81 is 9 to what power", "2"],
      ["27 is 3 to the what power", "3"],
    ]),
  },
  {
    topic: "Margin's own rows",
    source: "docs/SPEC.md, Math in notes",
    examples: [...each("M14.3", [["- [ ] Rent 1,850", "1,850"]]), ...each("M14.4", [["0.1 + 0.2", "0.3"]])],
  },
  {
    topic: "Comments and labels",
    source: soulver("syntax-reference/headings-and-comments"),
    examples: [
      ...each("M14.5", [
        ["# This is a heading", ""],
        ["Cost of 128 GB iPhone 16: $999", "$999.00"],
      ]),
      {
        lines: [
          ["// 1 + 2", ""],
          ["1 + 2", "3"],
        ],
        box: "M14.5",
      },
      ...each("M14.5", [
        ["I spent $128 + $45 on clothes // on 10-02-2019", "$173.00"],
        ["$999 (for iPhone 16)", "$999.00"],
        ['Boing "747" is $386.8M', "$386.8M"],
      ]),
    ],
  },
  {
    topic: "Getting started",
    source: soulver("documentation/getting-started"),
    examples: [
      ...each("M14.4", [["3 × 3", "9"]]),
      ...each("M14.5", [["$19 for breakfast + $22 for the uber", "$41.00"]]),
      ...each("M14.7", [
        ["120 + 30%", "156"],
        ["30% of 700", "210"],
      ]),
      ...each("M14.8b", [["$30/day is what per year", "$10,957.28/year"]]),
      ...each("M14.9", [["June 12 + 3 weeks", "3 July"]], september2021),
      ...each("M14.9b", [["7:45am - 4:20pm", "8 hours 35 min", { margin: "8 hours 35 minutes", why: "Margin names time units in full, as the page's other time answers do." }]], september2021),
    ],
    leftOut: [
      ["Time in Chicago", "Shows the clock when the page was written."],
      ["100 EUR in USD", liveRate],
    ],
  },
  {
    topic: "Variables",
    source: soulver("documentation/variables"),
    examples: [
      {
        lines: [
          ["discount = 10%", "10%"],
          ["cost = $550", "$550"],
          ["cost - discount", "$495.00"],
        ],
        box: "M14.7",
      },
      {
        lines: [
          ["monthly rent = $1,900 // 2018", "$1,900"],
          ["monthly rent = $2,150 // 2019", "$2,150"],
          ["monthly rent / 4 people", "$537.50"],
        ],
        box: "M14.6",
      },
    ],
  },
  {
    topic: "Percentages",
    source: soulver("syntax-reference/percentages"),
    examples: [
      ...each("M14.7", [
      ["10% of 200", "20"],
      ["25% × 200", "50"],
      ["200 + 10%", "220"],
      ["10% on 200", "220"],
      ["200 - 10%", "180"],
      ["10% off 200", "180"],
      ["20 is 10% of what", "200"],
      ["180 is 10% off what", "200"],
      ["220 is 10% on what", "200"],
      ["20% is 500, what is 750", "30%"],
      ["if 20 is 30%, what is 60%", "40"],
      ["50 to 75 is what %", "50%"],
      ["40 to 90 as %", "125%"],
      ["180 is what % off 200", "10%"],
      ["180 is what % on 150", "20%"],
      ["20 is what % of 200", "10%"],
      ["20 as a % of 200", "10%"],
      ["20/200 as %", "10%"],
      ["20/200 %", "10%"],
      ["0.35 as %", "35%"],
      ["2/5 as percent", "40%"],
      ["3/20 is what %", "15%"],
      ["3 in 20 is what %", "15%"],
      ["10% + 20%", "30%"],
      ["90% − 40%", "50%"],
      ["30% + 0.4", "70%"],
      ["100% - 1/2", "50%"],
      ["100% + 2 + 30%", "330%"],
      ["50% × 30", "15"],
      ["30 × 50%", "15"],
      ]),
    ],

  },
  {
    topic: "Rounding",
    source: soulver("syntax-reference/general/number-rounding"),
    examples: [
      ...each("M14.10", [
      ["1/3 to 2 dp", "0.33"],
      ["π to 5 digits", "3.14159"],
      ["5.5 rounded", "6"],
      ["5.5 rounded down", "5"],
      ["5.5 rounded up", "6"],
      ["37 to nearest 10", "40"],
      ["$490 rounded to nearest hundred", "$500"],
      ["2,100 to nearest thousand", "2,000"],
      ["21 rounded up to nearest 5", "25"],
      ["17 rounded down to nearest 3", "15"],
      ]),
    ],
  },
  {
    topic: "Bases",
    source: soulver("syntax-reference/bases-and-bitwise"),
    examples: each("M14.10", [
      ["256 as hex", "0x100"],
      ["99 in binary", "0b1100011"],
      ["0x9F31 to decimal", "40,753"],
      ["0b1000101 to octal", "0o105"],
      ["0b101101 as base 8", "0o55"],
      ["0x2D as base 2", "0b101101"],
      ["int(0o55)", "45"],
      ["hex(99)", "0x63"],
      ["bin(0x73)", "0b1110011"],
    ]),
  },
  {
    topic: "Number formats",
    source: soulver("documentation/formatting/region-settings"),
    examples: each("M14.10", [
      ["1_000_000 + 2_000", "1,002,000"],
      ["0b_1100_0001 to decimal", "193"],
      ["0xCAFE_F00D to decimal", "3.406G"],
    ]),
  },
  {
    topic: "Large numbers",
    source: soulver("syntax-reference/large-number-symbols"),
    examples: each("M14.10", [
      ["100,000 + 200,000", "300k"],
      ["3 million + 10%", "3.3M"],
    ]),
  },
  {
    topic: "Converting units",
    source: soulver("syntax-reference/units-and-conversions/units"),
    examples: each("M14.8", [
      ["10 km in m", "10,000 m"],
      ["5 hours 30 minutes to seconds", "19,800 seconds"],
      ["100 pounds in kg", "45.36 kg"],
      ["meters in 10 km", "10,000 m"],
      ["days in 3 weeks", "21 days"],
      ["seconds in a day", "86,400 s", { margin: "86,400 seconds", why: "Margin names time units in full, as the page's other time answers do, such as 19,800 seconds and 21 days." }],
      ["km m", "1,000 m"],
      ["5 km cast miles", "5 mi"],
      ["12h 30m in degrees", "187.5°"],
      ["90 degrees in hours", "6h 0m 0s", { margin: "6 hours", why: "The page shows hours, minutes and seconds for this one conversion; Margin shows the unit the line asks for." }],
      ["1 cm in px at 326 ppi", "128.35 px"],
      ["300 + 20 km", "320 km"],
      ["$20 + 30", "$50.00"],
      ["1km + 1,000m", "2 km"],
      ["10m × 10m", "100 m²"],
      ["$30 × 4 days", "$120.00"],
    ]),
    leftOut: [["$200 + €200", liveRate]],
  },
  {
    topic: "Rates",
    source: soulver("syntax-reference/units-and-conversions/rates"),
    examples: each("M14.8b", [
      ["3 hours / day", "3 hours/day"],
      ["$99 per week", "$99.00/week"],
      ["30 bottles / week", "30/week"],
      ["30/week as / month", "130/month", { margin: "130.44/month", why: "The page rounds this rate to a whole number but shows 182,621.25/year two rows on, so Margin keeps two places for both." }],
      ["$20/day + $300/week", "$440.00/week"],
      ["€30/day in €/month", "€913.11/month"],
      ["90 km / 3 day", "30 km/day"],
      ["$50/week × 12 weeks", "$600.00"],
      ["$24 a day for a year", "$8,765.82"],
      ["500/day to / year", "182,621.25/year"],
      ["30 hours at $30/hour", "$900.00"],
      ["$500 at $20/hour", "25 hours"],
      ["time to upload 3GB at 10 MB/s", "5 min", { margin: "5 minutes", why: "Margin names time units in full, as the page's other time answers do." }],
      ["5 km in 25 min", "05:00/km"],
      ["10 mi in 55 min", "05:30/mi"],
    ]),
  },
  {
    topic: "Currencies",
    source: soulver("syntax-reference/units-and-conversions/currencies"),
    examples: [
      ...each("M14.11", [
        ["50 EUR in USD at 1.05 USD/EUR", "$52.50"],
        ["50 EUR in RUB @ 80 RUB/EUR", "₽4,000.00"],
      ]),
      // A rate set above, a rate changed further down, and a missing rate, which the page has no rows for.
      { lines: [["GBP = 1.27 USD", "$1.27"], ["£40 in USD", "$50.80"]], box: "M14.11", worked: true },
      { lines: [["EUR = 1.09 USD", "$1.09"], ["200 EUR in USD", "$218.00"], ["EUR = 1.12 USD", "$1.12"], ["200 EUR as USD", "$224.00"]], box: "M14.11", worked: true },
      { lines: [["30 EUR to JPY", "no EUR rate"]], box: "M14.11", worked: true },
      // The bundled snapshot, fixed here, after the line's rates and the note's.
      { lines: [["10 EUR in USD", "$10.80"], ["£100 in JPY", "¥19,412"]], box: "M14.12", worked: true, rates: { date: "2026-11-06", base: "EUR", rates: { USD: "1.08", JPY: "165", GBP: "0.85" } } },
    ],
    leftOut: [
      ["10 USD in EUR", liveRate],
      ["20 GBP as AUD", liveRate],
      ["1500 RUB to DKK", liveRate],
      ["10 USD in EUR on March 20", "Needs a historical exchange rate, and Margin fetches none."],
      ["1 BTC in USD one year ago", "Needs a historical exchange rate, and Margin fetches none."],
    ],
  },
  {
    topic: "Custom units and the definition sheet",
    source: soulver("syntax-reference/units-and-conversions/units"),
    examples: [
      { lines: [["40 lb in watermelons", "2 watermelons"]], box: "M14.13", definitions: "1 watermelon = 20 lb" },
      { lines: [["20 lb in watermelons", "1 watermelon"]], box: "M14.13", definitions: "1 watermelon = 20 lb" },
      { lines: [["3 operations/second × 5 minutes", "900 operations"]], box: "M14.13", definitions: "operation = new unit" },
      // Soulver's variables page: a sheet's own `discount = 20%` overrides the definition sheet's 10% for the lines below it.
      { lines: [["cost = $550", "$550"], ["cost - discount", "$495.00"], ["discount = 20%", "20%"], ["cost - discount after", "$440.00"]], box: "M14.13", worked: true, definitions: "discount = 10%" },
    ],
  },
  {
    topic: "Calendar calculations",
    source: soulver("syntax-reference/dates/dates-and-times"),
    examples: [
      ...each("M14.9", [
        ["10 June + 3 weeks", "1 July"],
        ["April 1, 2019 − 3 months 5 days", "27 December 2018"],
        ["12/02/1988 + 32 years", "12 February 2020"],
        ["01.05.2005 + 3 years 2 months 3 weeks", "22 July 2008"],
        ["3 weeks after March 14, 2019", "4 April 2019"],
        ["28 days before March 12", "12 February"],
        ["2 months 3 days after June 5", "8 August"],
        ["yesterday - 8 weeks 3 days", "12 July"],
        ["today + 3 weeks", "1 October"],
        ["4 days from now", "14 September"],
        ["3 days ago", "7 September"],
        ["January 10 - February 5", "3 weeks 5 days"],
        ["3 March to 30 May", "2 months 3 weeks 6 days"],
        ["days since July 15", "57 days"],
        ["days till December 25", "106 days"],
        ["days between 3 March and 30 May", "88 days"],
        ["1978 to 2021", "42 years", { margin: "43 years", why: "The page shows one year short of the span between the two years." }],
        ["April 1 through April 30 in days", "30 days"],
        ["week of year", "36"],
        ["week number on march 12, 2021", "10"],
        ["day number on March 15, 2024", "75"],
        ["day of month on March 15, 2024", "15"],
        ["days in Q3", "92 days"],
        ["days in February 2020", "29 days"],
        ["midpoint between March 12 and April 5", "24 March"],
        ["halfway between today and next Thursday", "13 September"],
        ["Feb 28 + 1 month", "28 March"],
        ["January 31 2020 + 1 month", "February 29 2020", { margin: "29 February 2020", why: "The page writes this one date month first; Margin writes dates in the region's order, as the page's other answers in this region are." }],
      ], september2021),
      ...each("M14.9", [
        ["now − 1 month", "5 May"],
        ["Yesterday + 1 week", "11 June"],
      ], { now: "2021-06-05T12:00:00+10:00", zone: "Australia/Sydney", locale: "en_AU" }),
      ...each("M14.9", [
        ["January 12 + 3 weeks", "2 February 2020"],
        ["November 1 - 5 days", "27 October 2019", { margin: "27 October", why: "The page names the year to show which year it assumed; Margin leaves out the current year, as the page's other answers do." }],
      ], { now: "2019-12-15T12:00:00+11:00", zone: "Australia/Sydney", locale: "en_AU" }),
      ...each("M14.9", [
        ["Easter 2027", "March 28, 2027"],
        ["March 12, 2023 as EEEE, MMM d, yyyy", "Sunday, Mar 12, 2023"],
      ], { now: "2021-09-10T12:00:00-04:00", zone: "America/New_York" }),
    ],
  },
  {
    topic: "Time zones",
    source: soulver("syntax-reference/time/time-zones-and-cities"),
    examples: [
      // Sydney on daylight time and Chicago on standard time, so a southern summer.
      ...each("M14.9b", [
        ["6pm Sydney in Chicago", "1:00 am"],
        ["2am PST to GMT", "10:00 am"],
        ["3pm GMT+8 to Paris", "8:00 am"],
      ], { now: "2025-01-15T12:00:00+11:00", zone: "Australia/Sydney", locale: "en_AU" }),
      // Los Angeles and Seattle on daylight time, so a northern summer.
      ...each("M14.9b", [
        ["7:30am LAX to Japan", "11:30 pm"],
        ["time difference between Seattle and Moscow", "10 hours"],
        ["difference between PDT & AEST", "17 hours"],
      ], { now: "2025-07-15T12:00:00+10:00", zone: "Australia/Sydney", locale: "en_AU" }),
    ],
    leftOut: [
      ["time in Paris", "Shows the clock when the page was written, and Tokyo's and Thailand's answers do not fit one clock with it."],
      ["Tokyo time", "Shows the clock when the page was written, and Tokyo's and Thailand's answers do not fit one clock with it."],
      ["time in Thailand", "Shows the clock when the page was written, and Tokyo's and Thailand's answers do not fit one clock with it."],
      ["date in Vancouver", "Shows the day when the page was written."],
    ],
  },
  {
    topic: "Numi's operations, numbers, scales and functions",
    source: numi,
    examples: [
      ...worked("M14.4", [
        ["8 times 9", "72"],
        ["8 + 2", "10"],
        ["8 plus 2", "10"],
        ["8 and 2", "10"],
        ["8 with 2", "10"],
        ["8 - 2", "6"],
        ["8 minus 2", "6"],
        ["8 subtract 2", "6"],
        ["8 without 2", "6"],
        ["8 * 2", "16"],
        ["8 multiplied by 2", "16"],
        ["8 mul 2", "16"],
        ["8 / 2", "4"],
        ["8 divide 2", "4"],
        ["8 divide by 2", "4"],
        ["8 ^ 2", "64"],
        ["12 & 10", "8"],
        ["12 | 10", "14"],
        ["12 xor 10", "6"],
        ["1 << 4", "16"],
        ["256 >> 2", "64"],
        ["17 mod 5", "2"],
        ["0b110111011", "443"],
        ["$2k", "$2k"],
        ["root 2 (8)", "2.8284271247"],
        ["sqrt 16", "4"],
        ["cbrt 8", "2"],
        ["abs(-4)", "4"],
        ["log 2 (10)", "3.3219280949"],
        ["ln 3", "1.0986122887"],
        ["fact 5", "120"],
        ["round 3.45", "3"],
        ["ceil 3.76", "4"],
        ["floor 2.56", "2"],
        ["sin 45°", "0.7071067812"],
        ["cos 3.45", "-0.9528182146"],
        ["tan 8", "-6.7997114552"],
        ["arcsin 30", ""],
        ["arccos 85", ""],
        ["arctan 9", "1.4601391056"],
        ["sinh 3", "10.0178749274"],
        ["cosh 9", "4,051.5420254926"],
        ["tanh 11", "0.9999999994"],
      ]),
      ...worked("M14.10", [
        ["0o1435343 in hex", "0x63ae3"],
        ["5 300 in sci", "5.3e3"],
      ]),
      ...worked("M14.11", [["2M eur", "€2M"]]),
    ],
  },
  {
    topic: "Comment styles",
    source: soulver("syntax-reference/headings-and-comments"),
    examples: worked("M14.5", [
      ["123: 456", "456"],
      ["// 123", ""],
      ["(123 comment) 456", "456"],
      ['"123" 456', "456"],
    ]),
  },
  {
    topic: "Numi's format",
    source: numi,
    examples: worked("M14.5", [
      ['$275 for the "Model 227"', "$275.00"],
      ["Price: $11 + $34.45", "$45.45"],
    ]),
  },
  {
    topic: "Numi's variables",
    source: numi,
    examples: [
      {
        lines: [
          ["v = $20", "$20"],
          ["v2 = 5%", "5%"],
          ["v times 7 - v2", "$133.00"],
          ["v + $10", "$30.00"],
        ],
        box: "M14.7",
        worked: true,
      },
    ],
  },
  {
    topic: "Numi's previous result",
    source: numi,
    examples: [
      {
        lines: [
          ["Cost: $20 + $56", "$76.00"],
          ["Discounted: prev * 0.95", "$72.20"],
        ],
        box: "M14.6",
        worked: true,
      },
    ],
    leftOut: [
      ["Cost: $20 + 56 EUR", liveRate],
      ["Discounted: prev - 5% discount", "Reads the line above, which needs a live EUR rate."],
    ],
  },
  {
    topic: "Numi's sum",
    source: numi,
    examples: [
      {
        lines: [
          ["Line 1: $10", "$10.00"],
          ["Line 2: $15", "$15.00"],
          ["Result: sum", "$25.00"],
        ],
        box: "M14.6",
        worked: true,
      },
    ],
  },
  {
    topic: "Numi's average",
    source: numi,
    examples: [
      {
        lines: [
          ["Line 1: $10", "$10.00"],
          ["Line 2: $20", "$20.00"],
          ["Result: average", "$15.00"],
        ],
        box: "M14.6",
        worked: true,
      },
    ],
  },
  {
    topic: "Numi's percentages",
    source: numi,
    examples: [
      ...worked("M14.7", [
        ["$10 - 40%", "$6.00"],
        ["20% of $10", "$2.00"],
        ["5% on $30", "$31.50"],
        ["$50 as a % of $100", "50%"],
        ["$70 as a % on $20", "250%"],
        ["$20 as a % off $70", "71.4285714286%"],
      ]),
      ...worked("M14.11", [
        ["6% off 40 EUR", "€37.60"],
        ["5% of what is 6 EUR", "€120.00"],
        ["5% on what is 6 EUR", "€5.71"],
        ["5% off what is 6 EUR", "€6.32"],
      ]),
    ],
  },
  {
    topic: "Numi's CSS units",
    source: numi,
    examples: [
      ...worked("M14.8", [["12 pt in px", "16 px"]]),
      {
        lines: [
          ["em = 20px", "20 px"],
          ["1.2 em in px", "24 px"],
        ],
        box: "M14.8",
        worked: true,
      },
      {
        lines: [
          ["ppi = 326", "326"],
          ["1 cm in px", "128.35 px"],
        ],
        box: "M14.8",
        worked: true,
      },
    ],
  },
  {
    topic: "Numi's date and time",
    source: numi,
    examples: [
      { lines: [["round(1 month in days)", "30 days"]], box: "M14.9", worked: true, ...september2021 },
      { lines: [["fromunix(1446587186)", "3 November 2015 at 9:46 pm"]], box: "M14.9b", worked: true, now: "2021-09-10T12:00:00+00:00", zone: "UTC", locale: "en_AU" },
    ],
  },
  // M14.18 rows sit after the first 120, which M14.2's spike measured, so that slice stays as it was.
  {
    topic: "Fractions",
    source: soulver("syntax-reference/percentages"),
    examples: each("M14.18", [
      ["2/10 as fraction", "1/5"],
      ["50% as fraction", "1/2"],
      ["5% is 1 in what", "1/20"],
      ["40% is 1 in what", "1/2.5"],
      ["2/3 of 600", "400"],
      ["50 is 1/5 of what", "250"],
    ]),
  },
  {
    topic: "Rounding to fractions",
    source: soulver("syntax-reference/general/number-rounding"),
    examples: each("M14.18", [["0.534 to nearest 16th", "9/16"]]),
  },
  {
    topic: "Random numbers",
    source: soulver("syntax-reference/general/general"),
    examples: [
      {
        lines: [
          ["random number between 1 and 10", "6"],
          ["random number between 0 and 1", "0.5"],
        ],
        box: "M14.20",
        worked: true,
        draw: 0.5,
      },
    ],
  },
  // The pages' own `Time in Chicago` and `time in Paris` stay left out, as they show the clock when each page was written.
  {
    topic: "A place's time now",
    source: soulver("syntax-reference/time/time-zones-and-cities"),
    examples: [
      {
        lines: [
          ["time in Chicago", "7:00 pm"],
          ["time in Paris", "2:00 am"],
          ["current time in Tokyo", "10:00 am"],
        ],
        box: "M14.21",
        worked: true,
        now: "2025-01-15T12:00:00+11:00",
        zone: "Australia/Sydney",
        locale: "en_AU",
      },
    ],
  },
  {
    topic: "Multipliers",
    source: soulver("syntax-reference/percentages"),
    examples: each("M14.19", [
      ["20/5 as multiplier", "4x"],
      ["50 as x of 5", "10x"],
      ["2 as multiplier of 1", "2x"],
      ["2 as multiplier on 1", "1x"],
      ["1 as x off 2", "0.5x"],
      ["50 to 75 is what x", "1.5x"],
      ["20 to 40 as x", "2x"],
    ]),
  },
];

/** Every row in table order, as M14.2 counts them. */
export const calcRows = (): readonly { readonly line: string; readonly answer: string; readonly box: CalcBox }[] =>
  calcTopics.flatMap(({ examples }) => examples.flatMap(({ lines, box }) => lines.map((row) => ({ line: row[0], answer: expected(row), box }))));

/** The examples a box makes pass, each with its topic. */
export const examplesOf = (box: CalcBox): readonly { readonly topic: string; readonly example: CalcExample }[] =>
  calcTopics.flatMap(({ topic, examples }) => examples.filter((example) => example.box === box).map((example) => ({ topic, example })));
