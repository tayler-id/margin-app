import { setProperty, typed } from "../bases/front-matter-writer";
import { frontMatterOf, type PropertyValue } from "../bases/properties";
import type { AcrossReview } from "./across-state";

// M41.12: Fill Property with AI. Each row's reply is one value, which goes into that note's front
// matter line for the property as the one hunk of its review, so the rest of the note never changes.

const quotes = /^(["'`])(.*)\1$/;

/** The value a reply gives: its first line, without the key or the quotes a model adds. */
export function filledValue(reply: string, key: string): string {
  let line = reply.split(/\r?\n/).map((part) => part.trim()).find((part) => part !== "") ?? "";
  if (line.toLowerCase().startsWith(`${key.toLowerCase()}:`)) line = line.slice(key.length + 1).trim();
  return (quotes.exec(line)?.[2] ?? line).trim();
}

/** The value as the kind the note already holds for the key, else as the text reads. */
function valueFor(text: string, old: PropertyValue | null | undefined): PropertyValue {
  if (old && "list" in old) {
    const items = text.replace(/^\[(.*)\]$/, "$1").split(",").map((part) => part.trim()).filter((part) => part !== "");
    return { list: items.map((item) => typed(item)) };
  }
  if (old && "text" in old) return { text };
  return typed(text);
}

/** The note's review with one hunk on the property's line, or why it has none. */
export function fillReview(id: string, base: string, digest: string, reply: string, key: string): AcrossReview | string {
  const text = filledValue(reply, key);
  if (text === "") return "No value came back.";
  if (text.includes("⟦margin-protected-")) return "The reply held a protected passage, so it was left out.";
  const old = frontMatterOf(base).entries.find((entry) => entry.key === key)?.value;
  const edit = setProperty(base, key, valueFor(text, old));
  if (edit === null) return "This note's front matter is TOML, which Fill Property leaves alone.";
  if (base.slice(edit.from, edit.to) === edit.insert) return { id, base, digest, hunks: [] };
  return { id, base, digest, hunks: [{ id: 1, ...edit, choice: "pending", flags: [] }] };
}
