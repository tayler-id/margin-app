import { load } from "js-yaml";

/** A front matter value as a base reads it. App/Notes/NoteProperties.swift has the same five. */
export type PropertyValue = { text: string } | { number: number } | { bool: boolean } | { date: string } | { list: PropertyValue[] };

export interface NoteProperties {
  /** Each front matter key but `tags`, with the values a base can compare. */
  properties: Record<string, PropertyValue>;
  /** Front matter tags first, then the text's, each once whatever its case, as first written. */
  tags: string[];
}

const fence = /^(---|\+\+\+)[ \t]*\r?\n([\s\S]*?)\r?\n\1[ \t]*(?:\r?\n|$)/;
const day = /^\d{4}-\d{2}-\d{2}$/;

/** A date is written as a day, quoted or not, so both readers can tell one by its text. */
function valueOf(raw: unknown): PropertyValue | undefined {
  if (typeof raw === "boolean") return { bool: raw };
  if (typeof raw === "number") return Number.isFinite(raw) ? { number: raw } : undefined;
  if (typeof raw === "string") return day.test(raw) ? { date: raw } : { text: raw };
  if (Array.isArray(raw)) return { list: raw.flatMap((item) => valueOf(item) ?? []) };
  return undefined;
}

function tagNames(raw: unknown): string[] {
  const words = typeof raw === "string" ? raw.split(/[,\s]+/) : Array.isArray(raw) ? raw.filter((item): item is string => typeof item === "string") : [];
  return words.map((word) => word.replace(/^#+/, "")).filter((word) => word !== "");
}

/** `#tag` in the text as the Obsidian profile draws one: after whitespace or at a line's start, not in code, not only digits. */
function textTags(body: string): string[] {
  const found: string[] = [];
  let open: { mark: string; size: number } | undefined;
  for (const line of body.split(/\r?\n/)) {
    const marks = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (open) {
      if (marks && marks[0] === open.mark && marks.length >= open.size && /^ {0,3}(`+|~+)[ \t]*$/.test(line)) open = undefined;
      continue;
    }
    if (marks) {
      open = { mark: marks[0] ?? "`", size: marks.length };
      continue;
    }
    const plain = line.replace(/(`+)[^`]*?\1/g, (code) => " ".repeat(code.length));
    for (const [, , name = ""] of plain.matchAll(/(^|\s)#([\p{L}\p{N}_\-/]+)/gu)) if (!/^\d+$/.test(name)) found.push(name);
  }
  return found;
}

function once(names: readonly string[]): string[] {
  const seen = new Set<string>();
  return names.filter((name) => {
    const key = name.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * A note's properties and tags (D30). YAML front matter only, which js-yaml 5 reads with YAML 1.2's
 * core schema, and a front matter that does not parse gives no properties. Native's reader holds to
 * the same fixture file.
 */
export function propertiesOf(text: string): NoteProperties {
  const match = fence.exec(text);
  const body = match ? text.slice(match[0].length) : text;
  const properties: Record<string, PropertyValue> = {};
  let front: string[] = [];
  if (match?.[1] === "---") {
    let data: unknown;
    try {
      data = load(match[2] ?? "");
    } catch {
      data = undefined;
    }
    if (typeof data === "object" && data !== null && !Array.isArray(data)) {
      for (const [key, raw] of Object.entries(data)) {
        if (key === "tags") {
          front = tagNames(raw);
          continue;
        }
        const value = valueOf(raw);
        if (value !== undefined) properties[key] = value;
      }
    }
  }
  return { properties, tags: once([...front, ...textTags(body)]) };
}

/** One top-level key of a note's front matter, as the Properties sheet lists it. */
export interface FrontEntry {
  key: string;
  /** Null for an empty value, and for a map, which the sheet leaves to the source. */
  value: PropertyValue | null;
  map: boolean;
}

/** Every top-level key of a note's YAML front matter in order, with `tags` as a list of names. */
export function frontMatterOf(text: string): { kind: "none" | "yaml" | "toml" | "broken"; entries: FrontEntry[] } {
  const match = fence.exec(text);
  if (!match) return { kind: "none", entries: [] };
  if (match[1] === "+++") return { kind: "toml", entries: [] };
  let data: unknown;
  try {
    data = load(match[2] ?? "");
  } catch {
    return { kind: "broken", entries: [] };
  }
  if (data === null || data === undefined) return { kind: "yaml", entries: [] };
  if (typeof data !== "object" || Array.isArray(data)) return { kind: "broken", entries: [] };
  const entries = Object.entries(data).map(([key, raw]): FrontEntry => {
    if (key === "tags") return { key, value: { list: tagNames(raw).map((name) => ({ text: name })) }, map: false };
    const map = typeof raw === "object" && raw !== null && !Array.isArray(raw);
    return { key, value: map ? null : (valueOf(raw) ?? null), map };
  });
  return { kind: "yaml", entries };
}

