export type VariableName = "TITLE" | "DATE" | "TIME" | "CLIPBOARD";

/** One piece of a snippet body. A field's index is its tab stop number, and 0 is where the caret ends. */
export type SnippetPart =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "field"; readonly index: number; readonly default: string; readonly choices?: readonly string[] }
  | { readonly kind: "variable"; readonly name: VariableName };

const variables: ReadonlySet<string> = new Set<VariableName>(["TITLE", "DATE", "TIME", "CLIPBOARD"]);
const isVariable = (name: string): name is VariableName => variables.has(name);

interface Read {
  readonly part: SnippetPart;
  readonly end: number;
}

/**
 * Text up to the first of `stops` that no backslash escapes, with each escaped character of
 * `escapable` as itself. Null when the body ends first.
 */
function until(body: string, from: number, stops: string, escapable: string): { text: string; at: number } | null {
  let text = "";
  for (let at = from; at < body.length; at += 1) {
    const char = body[at] ?? "";
    const next = body[at + 1];
    if (char === "\\" && next !== undefined && escapable.includes(next)) {
      text += next;
      at += 1;
    } else if (stops.includes(char)) {
      return { text, at };
    } else {
      text += char;
    }
  }
  return null;
}

/** The choices of `${1|a,b|}`, read from after its first bar. An empty one is left out, and none at all is no field. */
function choicesAt(body: string, from: number): { choices: string[]; end: number } | null {
  const choices: string[] = [];
  for (let at = from; ; ) {
    const read = until(body, at, ",|", ",|\\");
    if (!read) return null;
    if (read.text !== "") choices.push(read.text);
    if (body[read.at] === ",") at = read.at + 1;
    else return body[read.at + 1] === "}" && choices.length > 0 ? { choices, end: read.at + 2 } : null;
  }
}

/** The field or variable that starts at the `$` at `at`, or null when what follows is text. */
function marker(body: string, at: number): Read | null {
  const bare = /^\$(?:(\d+)|([A-Z_]+))/.exec(body.slice(at, at + 32));
  if (bare?.[1] !== undefined) return { part: { kind: "field", index: Number(bare[1]), default: "" }, end: at + bare[0].length };
  if (bare?.[2] !== undefined) return isVariable(bare[2]) ? { part: { kind: "variable", name: bare[2] }, end: at + bare[0].length } : null;
  const open = /^\$\{(?:(\d+)([}:|])|([A-Z_]+)\})/.exec(body.slice(at, at + 32));
  if (!open) return null;
  const name = open[3];
  if (name !== undefined) return isVariable(name) ? { part: { kind: "variable", name }, end: at + open[0].length } : null;
  const index = Number(open[1]);
  const after = at + open[0].length;
  if (open[2] === "}") return { part: { kind: "field", index, default: "" }, end: after };
  if (open[2] === ":") {
    const read = until(body, after, "}", "$}\\");
    return read && { part: { kind: "field", index, default: read.text }, end: read.at + 1 };
  }
  const read = choicesAt(body, after);
  return read && { part: { kind: "field", index, default: read.choices[0] ?? "", choices: read.choices }, end: read.end };
}

/**
 * A snippet body in TextMate's syntax (M18.2): `$1` and `${1}` are fields, `${1:text}` has a default,
 * `${1|a,b|}` has choices, and `$TITLE`, `$DATE`, `$TIME` and `$CLIPBOARD` are variables. A backslash
 * keeps `$`, `}` or a backslash as text. A default is plain text, so fields do not nest, and anything
 * that does not parse stays as typed.
 */
export function parseSnippet(body: string): SnippetPart[] {
  const parts: SnippetPart[] = [];
  let text = "";
  const push = (part: SnippetPart): void => {
    if (text !== "") parts.push({ kind: "text", text });
    text = "";
    parts.push(part);
  };
  for (let at = 0; at < body.length; ) {
    const char = body[at] ?? "";
    const next = body[at + 1];
    const read = char === "$" ? marker(body, at) : null;
    if (read) {
      push(read.part);
      at = read.end;
    } else if (char === "\\" && next !== undefined && "$}\\".includes(next)) {
      text += next;
      at += 2;
    } else {
      text += char;
      at += 1;
    }
  }
  if (text !== "") parts.push({ kind: "text", text });
  return parts;
}
