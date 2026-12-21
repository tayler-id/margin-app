import { load } from "js-yaml";
import { globMatches } from "./editorconfig";

// M24.531: a project's Vale styles, read as Vale's docs and source describe them on 2026-11-14,
// with its existence and substitution rules run on a note's prose.

export type Level = "suggestion" | "warning" | "error";
const levels: readonly Level[] = ["suggestion", "warning", "error"];

/** A .vale.ini: its StylesPath, MinAlertLevel and Vocab before any section, and its sections in order. */
export interface ValeIni {
  stylesPath?: string;
  minLevel: Level;
  vocab: string[];
  sections: { glob: string; pairs: [string, string][] }[];
}

const list = (value: string) =>
  value
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part !== "");

export function parseValeIni(text: string): ValeIni {
  const ini: ValeIni = { minLevel: "suggestion", vocab: [], sections: [] };
  let section: ValeIni["sections"][number] | null = null;
  for (const raw of text.split(/\r\n?|\n/)) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#") || line.startsWith(";")) continue;
    if (line.startsWith("[") && line.endsWith("]")) {
      section = { glob: line.slice(1, -1), pairs: [] };
      ini.sections.push(section);
      continue;
    }
    const equals = line.indexOf("=");
    if (equals <= 0) continue;
    const key = line.slice(0, equals).trim();
    const value = line.slice(equals + 1).trim();
    if (section) section.pairs.push([key, value]);
    else if (key === "StylesPath") ini.stylesPath = value;
    else if (key === "MinAlertLevel" && levels.includes(value.toLowerCase() as Level)) ini.minLevel = value.toLowerCase() as Level;
    else if (key === "Vocab") ini.vocab.push(...list(value));
  }
  return ini;
}

/** What applies to one file: its styles, each rule's level or off, its vocabularies, and the lowest level shown. */
export interface ValeSettings {
  styles: string[];
  levels: Record<string, Level | "off">;
  vocab: string[];
  minLevel: Level;
}

/**
 * The settings for `path`, the note's path from the .vale.ini's folder. `[*]` comes first wherever
 * it is written, then each other section that matches, in order. A later BasedOnStyles replaces the
 * list, a later level for a rule wins, and vocabularies add up.
 */
export function settingsFor(ini: ValeIni, path: string): ValeSettings {
  const settings: ValeSettings = { styles: [], levels: {}, vocab: [...ini.vocab], minLevel: ini.minLevel };
  const matched = [...ini.sections.filter((section) => section.glob === "*"), ...ini.sections.filter((section) => section.glob !== "*" && globMatches(section.glob, path))];
  for (const section of matched) {
    for (const [key, value] of section.pairs) {
      if (key === "BasedOnStyles") settings.styles = list(value);
      else if (key === "Vocab") settings.vocab.push(...list(value).filter((name) => !settings.vocab.includes(name)));
      else if (key.includes(".")) {
        const lower = value.toLowerCase();
        if (lower === "no") settings.levels[key] = "off";
        else if (levels.includes(lower as Level)) settings.levels[key] = lower as Level;
      }
    }
  }
  return settings;
}

/** One existence or substitution rule, its regex built as Vale builds it. */
export interface ValeRule {
  check: string;
  level: Level;
  message: string;
  pattern: RegExp;
  /** For a substitution, each key's value, by the group that holds it, and for a vocabulary term the pattern a match already written as listed matches. */
  swaps?: { key: string; value: string; accept?: string }[];
  exceptions: string[];
  vocab: boolean;
  literal: boolean;
}

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);

/** Go's inline flags at a pattern's start become the regex's own, and a named group's (?P<name>) its JS spelling. */
function jsSource(source: string, flags: Set<string>): string {
  let rest = source;
  for (let found = /^\(\?([imsU]+)\)/.exec(rest); found; found = /^\(\?([imsU]+)\)/.exec(rest)) {
    for (const flag of found[1] ?? "") if (flag !== "U") flags.add(flag);
    rest = rest.slice(found[0].length);
  }
  return rest.replace(/\(\?P</g, "(?<");
}

/**
 * A rule file's rule, the type it is when Margin does not run it, or what is wrong with it. As in
 * Vale, existence tokens are joined in `\b(?:…)\b`, a space in a token matching any white space,
 * with raw before them or, with append, after, and nonword drops the `\b`. A substitution's keys
 * go longest first, each its own group.
 */
export function parseRule(check: string, yaml: string): { rule: ValeRule } | { skipped: string } | { problem: string } {
  let data: unknown;
  try {
    data = load(yaml);
  } catch {
    return { problem: `${check} is not YAML.` };
  }
  if (data === null || typeof data !== "object" || Array.isArray(data)) return { problem: `${check} is not YAML.` };
  const fields = data as Record<string, unknown>;
  const kind = fields.extends;
  if (kind !== "existence" && kind !== "substitution") return { skipped: typeof kind === "string" ? kind : "a rule with no extends" };
  if (typeof fields.message !== "string") return { problem: `${check} has no message.` };
  const level = levels.includes(fields.level as Level) ? (fields.level as Level) : "warning";
  const flags = new Set(["g", "m"]);
  if (fields.ignorecase === true) flags.add("i");
  const nonword = fields.nonword === true;
  const word = (inner: string) => (nonword ? `(?:${inner})` : `\\b(?:${inner})\\b`);
  let source = "";
  let swaps: ValeRule["swaps"];
  if (kind === "existence") {
    const tokens = strings(fields.tokens).map((token) => jsSource(token, flags).replace(/ /g, "\\s+"));
    const raw = strings(fields.raw).map((piece) => jsSource(piece, flags)).join("");
    const joined = tokens.length > 0 ? `(?:${tokens.join("|")})` : "";
    const both = fields.append === true ? joined + raw : raw + joined;
    source = tokens.length > 0 && !nonword ? word(both) : both;
  } else {
    const swap = fields.swap !== null && typeof fields.swap === "object" && !Array.isArray(fields.swap) ? Object.entries(fields.swap as Record<string, unknown>) : [];
    swaps = swap
      .filter((entry): entry is [string, string] => typeof entry[1] === "string")
      .map(([key, value]) => ({ key: jsSource(key, flags), value }))
      .sort((a, b) => b.key.length - a.key.length);
    source = word(swaps.map(({ key }) => `(${key.replace(/\((?!\?)/g, "(?:")})`).join("|"));
  }
  if (source === "" || source === "\\b(?:)\\b" || source === "(?:)") return { problem: `${check} has no tokens.` };
  let pattern: RegExp;
  try {
    pattern = new RegExp(source, [...flags].join(""));
  } catch {
    return { problem: `${check} has a pattern Margin cannot read.` };
  }
  return { rule: { check, level, message: fields.message, pattern, ...(swaps ? { swaps } : {}), exceptions: strings(fields.exceptions), vocab: fields.vocab !== false, literal: fields.action !== null && typeof fields.action === "object" && (fields.action as Record<string, unknown>).name === "replace" } };
}

/** A vocabulary file's entries, one a line, with `# ` lines as comments: each as written, and as the regex Vale reads it, its dots literal unless it uses another regex mark. */
function entries(text: string): { written: string; pattern: string }[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"))
    .map((written) => ({ written, pattern: (/[\\[\](){}*+?|^$]/.test(written) ? written : written.replace(/\./g, "\\.")).replace(/ /g, "\\s+") }));
}

/**
 * A vocabulary's accepted entries, which keep a match quiet in every rule that reads the vocabulary,
 * and, with the Vale style named, Vale.Terms, which wants each accepted term written as listed, and
 * Vale.Avoid, which makes each rejected one an error.
 */
export function vocabularyRules(files: { accept: string; reject: string }, valeStyle: boolean): { rules: ValeRule[]; accepted: string[] } {
  const terms = entries(files.accept);
  const accepted = terms.map((term) => term.pattern);
  if (!valeStyle) return { rules: [], accepted };
  const rules: ValeRule[] = [];
  if (terms.length > 0) {
    const swaps = terms.map((term) => ({ key: `(?<!\\w)${term.pattern}(?!\\w)`, value: term.written, accept: term.pattern })).sort((a, b) => b.key.length - a.key.length);
    rules.push({ check: "Vale.Terms", level: "error", message: "Use '%s' instead of '%s'.", pattern: new RegExp(`(?:${swaps.map(({ key }) => `(${key})`).join("|")})`, "gmi"), swaps, exceptions: [], vocab: false, literal: false });
  }
  const rejected = entries(files.reject).map((term) => term.pattern);
  if (rejected.length > 0) rules.push({ check: "Vale.Avoid", level: "error", message: "Avoid using '%s'.", pattern: new RegExp(`\\b(?:${rejected.join("|")})\\b`, "gm"), exceptions: [], vocab: true, literal: false });
  return { rules, accepted };
}

/** One alert: where it sits in the text, its level, the rule's name, its message and the text it matched. */
export interface ValeAlert {
  from: number;
  to: number;
  level: Level;
  check: string;
  message: string;
  match: string;
}

/** The message with each `%s` filled in order, as Vale fills it. */
function fill(message: string, values: readonly string[]): string {
  let at = 0;
  return message.replace(/%s/g, () => values[at++] ?? "");
}

/** A value with options, `a|b|c`, as Vale writes it in a message: a, b or c. */
function spoken(value: string): string {
  const options = value.split("|");
  return options.length < 2 ? value : `${options.slice(0, -1).join(", ")} or ${options[options.length - 1]}`;
}

function quiets(rule: ValeRule, accepted: readonly string[], text: string, at: number, match: string): boolean {
  const exceptions = [...rule.exceptions, ...(rule.vocab ? accepted : [])].sort((a, b) => b.length - a.length);
  if (exceptions.length === 0) return false;
  const words = exceptions.filter((exception) => !exception.includes(" ") && !exception.includes("\\s"));
  if (words.length > 0 && new RegExp(`\\b(?:${words.join("|")})\\b`).test(match.trim())) return true;
  for (const phrase of exceptions.filter((exception) => !words.includes(exception))) {
    for (const found of text.matchAll(new RegExp(phrase.replace(/ /g, "\\s+"), "gi"))) {
      if (found.index <= at && at + match.length <= found.index + found[0].length) return true;
    }
  }
  return false;
}

/**
 * Every alert the rules raise in `text`, in the text's order, a rule's before a later rule's at the
 * same place, with levels under `minLevel` left out. A substitution is quiet where the text already
 * reads as its value.
 */
export function lint(text: string, rules: readonly ValeRule[], accepted: readonly string[] = [], minLevel: Level = "suggestion"): ValeAlert[] {
  const alerts: ValeAlert[] = [];
  for (const rule of rules) {
    if (levels.indexOf(rule.level) < levels.indexOf(minLevel)) continue;
    for (const found of text.matchAll(rule.pattern)) {
      const match = found[0];
      if (match === "") continue;
      let message: string;
      if (rule.swaps) {
        const index = found.slice(1).findIndex((group) => group !== undefined);
        const swap = rule.swaps[index];
        if (swap === undefined) continue;
        const value = swap.value.includes("$") ? match.replace(new RegExp(`^(?:${swap.key})$`, rule.pattern.flags.replace(/[gm]/g, "")), swap.value) : swap.value;
        const already = rule.literal ? value === match : new RegExp(`^(?:${swap.accept ?? value})$`).test(match);
        if (already) continue;
        message = fill(rule.message, [spoken(value), match]);
      } else message = fill(rule.message, [match]);
      if (quiets(rule, accepted, text, found.index, match)) continue;
      alerts.push({ from: found.index, to: found.index + match.length, level: rule.level, check: rule.check, message, match });
    }
  }
  return alerts.sort((a, b) => a.from - b.from);
}
