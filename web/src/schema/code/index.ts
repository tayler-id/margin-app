import type { Node as SyntaxNode, Parser } from "web-tree-sitter";
import { allFences } from "../blocks";
import { lex } from "../lexer";
import type { Statement } from "../model";
import { parseStatements } from "../parse";

// M36.6: each string literal in a TypeScript, JavaScript, Python, Go or Ruby block that reads as
// SQL becomes a query statement at the string's offsets, so Review's query rules run over it (D52).

/** The grammars Margin bundles (D52), each loaded the first time a note's block needs it. */
export type GrammarId = "typescript" | "javascript" | "python" | "go" | "ruby";

const grammarOf: Readonly<Record<string, GrammarId>> = {
  ts: "typescript",
  typescript: "typescript",
  js: "javascript",
  javascript: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  py: "python",
  python: "python",
  go: "go",
  golang: "go",
  rb: "ruby",
  ruby: "ruby",
};

const wasmOf: Readonly<Record<GrammarId, () => Promise<{ default: string }>>> = {
  typescript: () => import("./grammar-typescript"),
  javascript: () => import("./grammar-javascript"),
  python: () => import("./grammar-python"),
  go: () => import("./grammar-go"),
  ruby: () => import("./grammar-ruby"),
};

/** Base64 text's bytes, decoded here, since a fetch of even a data URL meets connect-src. */
function bytesOf(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let at = 0; at < binary.length; at += 1) bytes[at] = binary.charCodeAt(at);
  return bytes;
}

let runtime: Promise<typeof import("web-tree-sitter")> | undefined;
const parsers = new Map<GrammarId, Parser>();
const loading = new Map<GrammarId, Promise<void>>();
let loads = 0;

async function startRuntime(): Promise<typeof import("web-tree-sitter")> {
  const [treeSitter, wasm] = await Promise.all([import("web-tree-sitter"), import("./grammar-runtime")]);
  await treeSitter.Parser.init({ wasmBinary: bytesOf(wasm.default) });
  return treeSitter;
}

async function load(id: GrammarId): Promise<void> {
  runtime ??= startRuntime();
  const treeSitter = await runtime;
  const language = await treeSitter.Language.load(bytesOf((await wasmOf[id]()).default));
  const parser = new treeSitter.Parser();
  parser.setLanguage(language);
  parsers.set(id, parser);
  loads += 1;
}

/** Loads each grammar not yet loaded. A load that fails may be tried again, and the runtime with it. */
export function loadGrammars(ids: readonly GrammarId[]): Promise<void> {
  return Promise.all(
    ids.map((id) => {
      const held = loading.get(id);
      if (held) return held;
      const pending = load(id).catch((error: unknown) => {
        loading.delete(id);
        if (parsers.size === 0) runtime = undefined;
        throw error;
      });
      loading.set(id, pending);
      return pending;
    }),
  ).then(() => undefined);
}

/** How many grammars have loaded, which changes when a block's strings can first be read. */
export function grammarsLoaded(): number {
  return loads;
}

/** The grammars the note's blocks need that have not loaded, once each, in the order the blocks name them. */
export function grammarsWanted(note: string): GrammarId[] {
  const wanted = new Set<GrammarId>();
  for (const { words } of allFences(note)) {
    const id = grammarOf[words[0] ?? ""];
    if (id && !parsers.has(id)) wanted.add(id);
  }
  return [...wanted];
}

/** Text put over part of a string so the SQL lexer reads past it, the same length as what it covers. */
interface Mask {
  from: number;
  to: number;
  fill: string;
  /** An interpolation, whose value the note does not hold. */
  hole: boolean;
}

/** A string literal's inside, without its quotes, and what in it is not the string's own text, in block offsets. */
interface Literal {
  from: number;
  to: number;
  masks: readonly Mask[];
}

const literals = new Set(["string", "template_string", "raw_string_literal", "interpreted_string_literal", "heredoc_body"]);
const holes = new Set(["template_substitution", "interpolation"]);

/**
 * The inside of a string node, from its opening delimiter's end to its closing one's start. A Ruby
 * heredoc's body runs up to its end word. A node with fewer than two children is no literal, such as
 * TypeScript's `string` type.
 */
function insideOf(node: SyntaxNode): { from: number; to: number } | undefined {
  const children = node.children;
  if (node.type === "heredoc_body") return { from: node.startIndex, to: children.find((child) => child.type === "heredoc_end")?.startIndex ?? node.endIndex };
  const [first, last] = [children[0], children.at(-1)];
  if (!first || !last || children.length < 2) return undefined;
  return { from: first.endIndex, to: last.startIndex };
}

const meant: Readonly<Record<string, string>> = { n: "\n", t: "\t", "'": "'", '"': '"', "`": "`", "\\": "\\" };

/**
 * What an escape stands for, at the escape's length: spaces and then the character, so `\n` still
 * ends a `--` comment and `\'` still closes a string. An escape the SQL lexer need not read is spaces.
 */
function escaped(text: string): string {
  const character = text.length === 2 ? meant[text[1] ?? ""] : undefined;
  return character === undefined ? " ".repeat(text.length) : ` ${character}`;
}

/** An interpolation reads as a name of its length and an escape as what it stands for, so offsets stay the note's. */
function masksIn(node: SyntaxNode): Mask[] {
  const masks: Mask[] = [];
  const visit = (child: SyntaxNode): void => {
    const length = child.endIndex - child.startIndex;
    if (holes.has(child.type)) masks.push({ from: child.startIndex, to: child.endIndex, fill: "_".repeat(length), hole: true });
    else if (child.type === "escape_sequence") masks.push({ from: child.startIndex, to: child.endIndex, fill: escaped(child.text), hole: false });
    else child.children.forEach(visit);
  };
  node.children.forEach(visit);
  return masks;
}

function literalsIn(root: SyntaxNode): Literal[] {
  const found: Literal[] = [];
  const visit = (node: SyntaxNode): void => {
    const inside = literals.has(node.type) ? insideOf(node) : undefined;
    if (inside) found.push({ ...inside, masks: masksIn(node) });
    else node.children.forEach(visit);
  };
  visit(root);
  return found;
}

/** Each block's literals, kept by grammar and text, so an edit elsewhere in the note parses no block again. */
const held = new Map<string, readonly Literal[]>();
const holdAtMost = 200;

function literalsOf(id: GrammarId, parser: Parser, code: string): readonly Literal[] {
  const key = `${id}\u0000${code}`;
  const known = held.get(key);
  if (known) return known;
  const tree = parser.parse(code);
  const found = tree ? literalsIn(tree.rootNode) : [];
  // The tree lives in WebAssembly memory, which nothing collects.
  tree?.delete();
  if (held.size >= holdAtMost) held.delete(held.keys().next().value ?? "");
  held.set(key, found);
  return found;
}

/** What the statement must hold besides its first word to read as SQL and not as words that start the same. */
const shapes: Readonly<Record<string, RegExp>> = {
  SELECT: /\bfrom\b/i,
  INSERT: /^insert\s+into\b/i,
  DELETE: /^delete\s+from\b/i,
  UPDATE: /^update\s+\S+[\s\S]*\bset\b/i,
  WITH: /^with\s+(?:recursive\s+)?\S+[\s\S]*?\bas\s+(?:(?:not\s+)?materialized\s+)?\(/i,
  MERGE: /^merge\s+into\b/i,
};

/**
 * Whether a string's text reads as SQL: its first word is a query's, all in capitals or all in lower
 * case so "Select a file from the list" stays a sentence, the rest has the query's shape, and the SQL
 * lexer closes every string and name in it.
 */
function readsAsSql(text: string): boolean {
  const first = /^[A-Za-z]+/.exec(text)?.[0];
  if (first === undefined || (first !== first.toUpperCase() && first !== first.toLowerCase())) return false;
  const shape = shapes[first.toUpperCase()];
  return shape !== undefined && shape.test(text) && !lex(text).some(({ open }) => open);
}

const tablePlaces = new Set(["FROM", "JOIN", "UPDATE", "INTO", "TABLE"]);

/** Whether an interpolation stands where the query names a table, which leaves Review nothing to name. */
function tableIsHole(readable: string, span: { from: number; to: number }, holeAt: ReadonlySet<number>): boolean {
  const tokens = lex(readable, span.from, span.to);
  return tokens.some((token, at) => holeAt.has(token.from) && tablePlaces.has(tokens[at - 1]?.upper ?? ""));
}

interface Read {
  readonly statements: readonly Statement[];
  readonly readable: string;
}

let last: { note: string; loads: number; read: Read } | undefined;

function readNote(note: string): Read {
  if (last?.note === note && last.loads === loads) return last.read;
  const sql: { from: number; to: number }[] = [];
  const masks: Mask[] = [];
  for (const { from, to, words } of allFences(note)) {
    const id = grammarOf[words[0] ?? ""];
    const parser = id === undefined ? undefined : parsers.get(id);
    if (id === undefined || parser === undefined) continue;
    for (const literal of literalsOf(id, parser, note.slice(from, to))) {
      let text = note.slice(from + literal.from, from + literal.to);
      for (const mask of literal.masks) text = text.slice(0, mask.from - literal.from) + mask.fill + text.slice(mask.to - literal.from);
      const start = text.length - text.trimStart().length;
      const trimmed = text.trim();
      if (!readsAsSql(trimmed)) continue;
      sql.push({ from: from + literal.from + start, to: from + literal.from + start + trimmed.length });
      masks.push(...literal.masks.map((mask) => ({ ...mask, from: from + mask.from, to: from + mask.to })));
    }
  }
  let readable = "";
  let at = 0;
  for (const mask of masks) {
    readable += note.slice(at, mask.from) + mask.fill;
    at = mask.to;
  }
  readable += note.slice(at);
  const holeAt = new Set(masks.filter(({ hole }) => hole).map(({ from }) => from));
  const statements = sql.flatMap(({ from, to }) => parseStatements(readable, from, to).filter((one) => one.kind === "query" && !tableIsHole(readable, one.span, holeAt)));
  const read = { statements, readable };
  last = { note, loads, read };
  return read;
}

/** The query statements of the note's code strings, for the blocks whose grammar has loaded. */
export function codeStatements(note: string): Statement[] {
  return [...readNote(note).statements];
}

/** The note as Review's query rules lex it: each SQL string's interpolations and escapes blanked to their length. */
export function codeReadable(note: string): string {
  return readNote(note).readable;
}
