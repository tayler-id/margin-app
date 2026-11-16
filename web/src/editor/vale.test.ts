import { expect, test } from "vitest";
import { lint, parseRule, parseValeIni, settingsFor, vocabularyRules, type ValeRule } from "./vale";

// M24.531: a project's Vale styles, read as Vale reads them, with its existence and substitution rules run on a note's prose.

test("the ini's preamble, its sections in order with [*] under every one, a later BasedOnStyles replacing the list, and a rule's level", () => {
  const ini = parseValeIni("StylesPath = styles\nMinAlertLevel = warning\nVocab = Margin\n\n[*.md]\nBasedOnStyles = Vale, House\nHouse.Hedges = error\nHouse.Passive = NO\n\n[*]\nBasedOnStyles = Microsoft\nVocab = Docs\n\n[docs/*.md]\nBasedOnStyles = House\n");
  expect(ini.stylesPath).toBe("styles");
  expect(settingsFor(ini, "Trip/Pier.md")).toEqual({ styles: ["Vale", "House"], levels: { "House.Hedges": "error", "House.Passive": "off" }, vocab: ["Margin", "Docs"], minLevel: "warning" });
  expect(settingsFor(ini, "docs/Pier.md")).toEqual({ styles: ["House"], levels: { "House.Hedges": "error", "House.Passive": "off" }, vocab: ["Margin", "Docs"], minLevel: "warning" });
  expect(settingsFor(ini, "Pier.txt")).toEqual({ styles: ["Microsoft"], levels: {}, vocab: ["Margin", "Docs"], minLevel: "warning" });
  expect(settingsFor(parseValeIni("[*.md]\nBasedOnStyles = House\n"), "a.md").minLevel).toBe("suggestion");
});

const rule = (name: string, yaml: string): ValeRule => {
  const read = parseRule(name, yaml);
  if (!("rule" in read)) throw new Error(`${name} did not parse`);
  return read.rule;
};

test("existence tokens match whole words, spaces match any run of white space, and ignorecase and nonword change the match", () => {
  const hedges = rule("House.Hedges", "extends: existence\nmessage: \"Remove '%s'.\"\nlevel: warning\nignorecase: true\ntokens:\n  - appears to be\n  - arguably\n");
  expect(lint("It appears\nto be fine, Arguably. Arguably's", [hedges])).toEqual([
    { from: 3, to: 16, level: "warning", check: "House.Hedges", message: "Remove 'appears\nto be'.", match: "appears\nto be" },
    { from: 23, to: 31, level: "warning", check: "House.Hedges", message: "Remove 'Arguably'.", match: "Arguably" },
    { from: 33, to: 41, level: "warning", check: "House.Hedges", message: "Remove 'Arguably'.", match: "Arguably" },
  ]);
  const cased = rule("House.Cased", "extends: existence\nmessage: '%s'\ntokens: [Very]\n");
  expect(lint("very Very everywhere", [cased]).map((alert) => alert.from)).toEqual([5]);
  const inside = rule("House.Inside", "extends: existence\nmessage: '%s'\nnonword: true\ntokens: [ly]\n");
  expect(lint("quickly", [inside]).map((alert) => alert.match)).toEqual(["ly"]);
  expect(lint("quickly", [rule("House.Whole", "extends: existence\nmessage: '%s'\ntokens: [ly]\n")])).toEqual([]);
});

test("raw goes before the tokens, append puts it after, and exceptions keep a whole word quiet with their own case", () => {
  const raw = rule("House.Raw", "extends: existence\nmessage: '%s'\nnonword: true\nraw: ['\\d+', ' ']\ntokens: [px]\n");
  expect(lint("a 12 px gap", [raw]).map((alert) => alert.match)).toEqual(["12 px"]);
  const after = rule("House.After", "extends: existence\nmessage: '%s'\nnonword: true\nappend: true\nraw: ['!']\ntokens: [wow]\n");
  expect(lint("wow!", [after]).map((alert) => alert.match)).toEqual(["wow!"]);
  const words = rule("House.Words", "extends: existence\nmessage: '%s'\nignorecase: true\ntokens: [simply, just]\nexceptions: [Just]\n");
  expect(lint("Just simply just", [words]).map((alert) => alert.match)).toEqual(["simply", "just"]);
});

test("a substitution swaps the longest key first, fills the message with the value then the text, and is quiet when the text already reads as the value", () => {
  const swaps = rule("House.Swaps", "extends: substitution\nmessage: \"Use '%s' instead of '%s'.\"\nlevel: error\nignorecase: true\nswap:\n  e-mail: email\n  web site: website\n  (?:log in|login) page: sign-in page\n  utilize: use\n");
  expect(lint("Send an E-mail from the web site's login page. Use email; utilize it.", [swaps])).toEqual([
    { from: 8, to: 14, level: "error", check: "House.Swaps", message: "Use 'email' instead of 'E-mail'.", match: "E-mail" },
    { from: 24, to: 32, level: "error", check: "House.Swaps", message: "Use 'website' instead of 'web site'.", match: "web site" },
    { from: 35, to: 45, level: "error", check: "House.Swaps", message: "Use 'sign-in page' instead of 'login page'.", match: "login page" },
    { from: 58, to: 65, level: "error", check: "House.Swaps", message: "Use 'use' instead of 'utilize'.", match: "utilize" },
  ]);
  const options = rule("House.Options", "extends: substitution\nmessage: \"Prefer %s.\"\nswap:\n  whilst: while|as\n");
  expect(lint("whilst", [options]).map((alert) => alert.message)).toEqual(["Prefer while or as."]);
});

test("the vocabulary's accept.txt quiets its words in every rule and, with the Vale style, must be written as listed, and reject.txt is an error", () => {
  const vocab = vocabularyRules({ accept: "# names\nMargin\nCodeMirror\n", reject: "obviously\n" }, true);
  const words = rule("House.Words", "extends: existence\nmessage: \"Avoid '%s'.\"\nignorecase: true\ntokens: [margin, very]\n");
  expect(lint("The Margin app is very good, and margin and codemirror obviously agree.", [words, ...vocab.rules], vocab.accepted).map(({ check, match, message }) => [check, match, message])).toEqual([
    ["House.Words", "very", "Avoid 'very'."],
    ["House.Words", "margin", "Avoid 'margin'."],
    ["Vale.Terms", "margin", "Use 'Margin' instead of 'margin'."],
    ["Vale.Terms", "codemirror", "Use 'CodeMirror' instead of 'codemirror'."],
    ["Vale.Avoid", "obviously", "Avoid using 'obviously'."],
  ]);
  expect(vocabularyRules({ accept: "Margin\n", reject: "obviously\n" }, false).rules).toEqual([]);
});

test("a rule of another type is passed over by its type, a level below the minimum is dropped, and alerts come in the note's order", () => {
  expect(parseRule("House.Caps", "extends: capitalization\nmessage: x\nmatch: $title\n")).toEqual({ skipped: "capitalization" });
  expect(parseRule("House.Bad", "extends: existence\ntokens: [a]\n")).toEqual({ problem: "House.Bad has no message." });
  const low = rule("House.Low", "extends: existence\nmessage: '%s'\nlevel: suggestion\ntokens: [maybe]\n");
  const high = rule("House.High", "extends: existence\nmessage: '%s'\nlevel: error\ntokens: [never]\n");
  expect(lint("never maybe", [low, high]).map((alert) => alert.check)).toEqual(["House.High", "House.Low"]);
  expect(lint("never maybe never", [low, high], [], "warning").map((alert) => [alert.check, alert.from])).toEqual([
    ["House.High", 0],
    ["House.High", 12],
  ]);
});

test("Go's inline flags and named groups read as JavaScript's, a value's $1 takes the key's group, and replace compares the value as written", () => {
  const go = rule("House.Go", "extends: existence\nmessage: '%s'\ntokens: ['(?i)colou?r', '(?P<n>grey)']\n");
  expect(lint("Color and grey", [go]).map((alert) => alert.match)).toEqual(["Color", "grey"]);
  const based = rule("House.Based", "extends: substitution\nmessage: \"Use '%s' instead of '%s'.\"\nswap:\n  '(\\w+)-based': based on $1\n  utilize: use\n");
  expect(lint("cloud-based, utilize", [based]).map((alert) => alert.message)).toEqual(["Use 'based on cloud' instead of 'cloud-based'.", "Use 'use' instead of 'utilize'."]);
  const prefix = rule("House.Prefix", "extends: substitution\nmessage: \"Use '%s'.\"\nswap:\n  web: internet\n  web site: website\n");
  expect(lint("a web site", [prefix]).map((alert) => alert.message)).toEqual(["Use 'website'."]);
  const pattern = "extends: substitution\nmessage: \"Use '%s'.\"\nswap:\n  abc: a.c\n";
  expect(lint("abc", [rule("House.Regex", pattern)])).toEqual([]);
  expect(lint("abc", [rule("House.Literal", `${pattern}action:\n  name: replace\n`)]).map((alert) => alert.message)).toEqual(["Use 'a.c'."]);
});

test("a phrase exception quiets a match inside it, vocab: false reads no accepted words, and an accepted term's dots are dots", () => {
  const very = rule("House.Very", "extends: existence\nmessage: '%s'\ntokens: [very]\nexceptions: [very well]\n");
  expect(lint("very well, very good", [very]).map((alert) => alert.from)).toEqual([11]);
  const own = rule("House.Own", "extends: existence\nmessage: '%s'\nignorecase: true\nvocab: false\ntokens: [margin]\n");
  expect(lint("Margin", [own], ["Margin"]).map((alert) => alert.match)).toEqual(["Margin"]);
  const vocab = vocabularyRules({ accept: "U.S.\n", reject: "" }, true);
  expect(lint("UXSX and u.s. and U.S.", vocab.rules, vocab.accepted).map((alert) => [alert.match, alert.message])).toEqual([["u.s.", "Use 'U.S.' instead of 'u.s.'."]]);
  const letters = rule("House.Letters", "extends: existence\nmessage: '%s'\nignorecase: true\ntokens: [uxsx]\n");
  expect(lint("UXSX", [letters], vocab.accepted).map((alert) => alert.match)).toEqual(["UXSX"]);
});
