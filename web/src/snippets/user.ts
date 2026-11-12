import type { Snippet, SnippetScope } from "./builtin";
import { parseSnippet } from "./parse";

/**
 * What native's `snippets` message leaves the page with: the file's snippets, or none and the
 * sentence to show when the file is there and cannot be used. No text and no problem is no file.
 */
export function snippetsFrom(file: { text?: string; problem?: string }): { snippets: readonly Snippet[]; notice?: string } {
  const read: UserSnippets = file.problem !== undefined ? { problem: file.problem } : file.text === undefined ? { snippets: [] } : parseUserSnippets(file.text);
  return "problem" in read ? { snippets: [], notice: `Margin could not use .margin/snippets.json. ${read.problem}` } : { snippets: read.snippets };
}

/** A snippets file as read: its snippets, or why Margin could not use it. */
export type UserSnippets = { readonly snippets: readonly Snippet[] } | { readonly problem: string };

type Fields = Readonly<Record<string, unknown>>;

const isFields = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value);

const unknownField = (fields: Fields, known: readonly string[]): string | undefined => Object.keys(fields).find((key) => !known.includes(key));

function scopeOf(value: unknown): SnippetScope | null {
  if (value === undefined || value === "prose") return "prose";
  if (!isFields(value) || unknownField(value, ["fence"]) !== undefined) return null;
  const { fence } = value;
  return typeof fence === "string" && fence.trim() !== "" ? { fence: fence.trim().toLowerCase() } : null;
}

/** One entry of the list, or the sentence that says what is wrong with it. */
function snippetOf(entry: unknown, number: number): Snippet | string {
  const name = isFields(entry) && typeof entry.name === "string" ? entry.name.trim() : "";
  if (!isFields(entry) || name === "") return `Snippet ${number} needs a name.`;
  const which = `Snippet ${number}, ${name},`;
  const stray = unknownField(entry, ["name", "trigger", "body", "scope"]);
  if (stray !== undefined) return `${which} has a field Margin does not know, ${stray}.`;
  const { body, trigger = "" } = entry;
  if (typeof body !== "string") return `${which} needs a body.`;
  if (typeof trigger !== "string") return `${which} has a trigger that is not text.`;
  if (/\s/.test(trigger)) return `${which} has a trigger with a space in it.`;
  const scope = scopeOf(entry.scope);
  if (scope === null) return `${which} has a scope that is neither "prose" nor a fence.`;
  // The editor counts a line end as one character, so \r\n would put every field after it too far along.
  return { name, trigger, scope, parts: parseSnippet(body.replace(/\r\n?/g, "\n")) };
}

/**
 * Reads `.margin/snippets.json` (M18.5): `{"version": 1, "snippets": [{"name", "body", "trigger"?,
 * "scope"?}]}`, where a scope is `"prose"`, the default, or `{"fence": "sql"}`. One bad snippet
 * fails the whole file, with a sentence that names it, so a typing mistake is never half applied.
 */
export function parseUserSnippets(text: string): UserSnippets {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { problem: "It is not valid JSON." };
  }
  if (!isFields(json) || json.version === undefined || !Array.isArray(json.snippets)) return { problem: "It needs a version and a snippets list." };
  if (json.version !== 1) return { problem: `Its version is ${String(json.version)}, and this Margin reads version 1.` };
  const stray = unknownField(json, ["version", "snippets"]);
  if (stray !== undefined) return { problem: `It has a field Margin does not know, ${stray}.` };
  const snippets: Snippet[] = [];
  for (const [index, entry] of (json.snippets as readonly unknown[]).entries()) {
    const read = snippetOf(entry, index + 1);
    if (typeof read === "string") return { problem: read };
    snippets.push(read);
  }
  return { snippets };
}
