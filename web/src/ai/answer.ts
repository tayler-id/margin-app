/** What an answer read, so a quote can be checked against it. */
export interface AskSource {
  id: string;
  heading?: string;
  text: string;
}

export type AnswerPart = { kind: "text"; text: string } | { kind: "citation"; note: string; heading?: string; quote: string; found: boolean };

const citation = /\[\[([^\]#|]+)(?:#([^\]|]+))?\]\]\s*[“"]([^”"]+)[”"]/g;

/** A note wraps its lines where a quote does not. */
const squeezed = (text: string) => text.replace(/\s+/g, " ").trim();

function answersTo({ id }: AskSource, note: string): boolean {
  const path = id.toLowerCase().replace(/\.md$/, "");
  const wanted = note.toLowerCase().replace(/\.md$/, "");
  return path === wanted || path.split("/").at(-1) === wanted;
}

/** An answer split at its citations, each marked with whether its quote is in the note it names. */
export function readAnswer(reply: string, sources: readonly AskSource[]): AnswerPart[] {
  const parts: AnswerPart[] = [];
  let at = 0;
  for (const match of reply.matchAll(citation)) {
    const [whole, note = "", heading, quote = ""] = match;
    if (match.index > at) parts.push({ kind: "text", text: reply.slice(at, match.index) });
    const found = sources.some((source) => answersTo(source, note) && squeezed(source.text).includes(squeezed(quote)));
    parts.push({ kind: "citation", note, ...(heading === undefined ? {} : { heading }), quote, found });
    at = match.index + whole.length;
  }
  if (at < reply.length) parts.push({ kind: "text", text: reply.slice(at) });
  return parts;
}
