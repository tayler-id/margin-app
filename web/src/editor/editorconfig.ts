// M24.52: a code block's conventions from the project's .editorconfig files, per spec.editorconfig.org.

/** One section of an .editorconfig: its glob and its pairs, with keys and known values in lower case. */
export interface Section {
  glob: string;
  pairs: Record<string, string>;
}

export interface EditorConfigFile {
  root: boolean;
  sections: Section[];
}

/** An .editorconfig as native sends it: its text, and the note's folder from the file's own folder. */
export interface FoundConfig {
  text: string;
  folder: string;
}

/** What the project asks of a block's code. */
export interface Conventions {
  style?: "tab" | "space";
  size?: number;
  tabWidth?: number;
  trim?: boolean;
}

const special = /[.+^$()|\\/[\]{}*?]/g;

/** The brace that closes the one at `open`, or -1. */
function closingBrace(glob: string, open: number): number {
  let depth = 0;
  for (let at = open; at < glob.length; at += 1) {
    const c = glob[at];
    if (c === "\\") at += 1;
    else if (c === "{") depth += 1;
    else if (c === "}" && --depth === 0) return at;
  }
  return -1;
}

/** `inner` split at its commas outside nested braces. */
function choices(inner: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let at = 0; at < inner.length; at += 1) {
    const c = inner[at];
    if (c === "\\") at += 1;
    else if (c === "{") depth += 1;
    else if (c === "}") depth -= 1;
    else if (c === "," && depth === 0) {
      parts.push(inner.slice(start, at));
      start = at + 1;
    }
  }
  return [...parts, inner.slice(start)];
}

/** The glob as a regular expression's source. Each number range adds a group, whose bounds go in `ranges` in the groups' order. */
function translate(glob: string, ranges: [number, number][]): string {
  let out = "";
  for (let at = 0; at < glob.length; at += 1) {
    const c = glob[at] ?? "";
    if (c === "\\" && at + 1 < glob.length) {
      out += (glob[at + 1] ?? "").replace(special, "\\$&");
      at += 1;
    } else if (c === "*") {
      if (glob[at + 1] === "*") {
        out += ".*";
        at += 1;
      } else out += "[^/]*";
    } else if (c === "?") out += "[^/]";
    else if (c === "[" && glob.indexOf("]", at + 2) !== -1) {
      const close = glob.indexOf("]", at + 2);
      const body = glob.slice(at + 1, close);
      const negated = body.startsWith("!");
      out += `[${negated ? "^" : ""}${(negated ? body.slice(1) : body).replace(/[\\\]^]/g, "\\$&")}]`;
      at = close;
    } else if (c === "{" && closingBrace(glob, at) !== -1) {
      const close = closingBrace(glob, at);
      const inner = glob.slice(at + 1, close);
      const range = /^([+-]?\d+)\.\.([+-]?\d+)$/.exec(inner);
      const parts = choices(inner);
      if (range) {
        ranges.push([Number(range[1]), Number(range[2])]);
        out += "([+-]?\\d+)";
      } else if (parts.length > 1) out += `(?:${parts.map((part) => translate(part, ranges)).join("|")})`;
      else out += `\\{${translate(inner, ranges)}\\}`;
      at = close;
    } else out += c.replace(special, "\\$&");
  }
  return out;
}

/**
 * Whether `glob` matches `path`, a file's path from the .editorconfig's folder. A glob with a slash
 * outside its sets starts at that folder, and any other may match at any depth below it.
 */
export function globMatches(glob: string, path: string): boolean {
  const ranges: [number, number][] = [];
  const anchored = glob.replace(/\[[^\]]*\]/g, "").includes("/");
  const source = anchored ? translate(glob.replace(/^\//, ""), ranges) : `(?:.*/)?${translate(glob, ranges)}`;
  const found = new RegExp(`^${source}$`).exec(path);
  if (!found) return false;
  return ranges.every(([a, b], index) => {
    const number = found[index + 1];
    return number === undefined || (Number(number) >= Math.min(a, b) && Number(number) <= Math.max(a, b));
  });
}

const known = new Set(["root", "indent_style", "indent_size", "tab_width", "end_of_line", "charset", "trim_trailing_whitespace", "insert_final_newline", "max_line_length"]);

/** An .editorconfig's root flag and its sections. A line that starts with ; or # is a comment. */
export function parseEditorConfig(text: string): EditorConfigFile {
  const file: EditorConfigFile = { root: false, sections: [] };
  let section: Section | null = null;
  for (const raw of text.split(/\r\n?|\n/)) {
    const line = raw.trim();
    if (line === "" || line.startsWith(";") || line.startsWith("#")) continue;
    if (line.startsWith("[") && line.endsWith("]")) {
      section = { glob: line.slice(1, -1), pairs: {} };
      file.sections.push(section);
      continue;
    }
    const equals = line.indexOf("=");
    if (equals <= 0) continue;
    const key = line.slice(0, equals).trim().toLowerCase();
    const written = line.slice(equals + 1).trim();
    const value = known.has(key) ? written.toLowerCase() : written;
    if (section) section.pairs[key] = value;
    else if (key === "root") file.root = value === "true";
  }
  return file;
}

function whole(text: string | undefined): number | undefined {
  return text !== undefined && /^\d+$/.test(text) && Number(text) > 0 ? Number(text) : undefined;
}

/** Every pair the files give `fileName` in the note's folder, the nearest file's winning, as M24.52 reads them. Prettier reads these too (M24.521). */
export function editorPairs(files: readonly FoundConfig[], fileName: string): Record<string, string> {
  const read: { file: EditorConfigFile; folder: string }[] = [];
  for (const found of files) {
    const file = parseEditorConfig(found.text);
    read.push({ file, folder: found.folder });
    if (file.root) break;
  }
  const pairs: Record<string, string> = {};
  for (const { file, folder } of read.reverse()) {
    const path = folder === "" ? fileName : `${folder}/${fileName}`;
    for (const section of file.sections) if (globMatches(section.glob, path)) Object.assign(pairs, section.pairs);
  }
  return pairs;
}

/**
 * The conventions for `fileName` in the note's folder. `files` run from the note's folder upward and
 * stop after one that says root = true. The farthest is read first, so the nearest file's pairs win,
 * and within a file a later section wins. A value the spec does not allow, unset among them, counts
 * as never set.
 */
export function codeConventions(files: readonly FoundConfig[], fileName: string): Conventions {
  const pairs = editorPairs(files, fileName);
  const conventions: Conventions = {};
  const style = pairs.indent_style;
  if (style === "tab" || style === "space") conventions.style = style;
  const tabWidth = whole(pairs.tab_width);
  const size = pairs.indent_size === "tab" ? tabWidth : whole(pairs.indent_size);
  if (size !== undefined) conventions.size = size;
  const width = tabWidth ?? size;
  if (width !== undefined) conventions.tabWidth = width;
  const trim = pairs.trim_trailing_whitespace;
  if (trim === "true" || trim === "false") conventions.trim = trim === "true";
  return conventions;
}

const extensions: Readonly<Record<string, string>> = {
  python: "py",
  javascript: "js",
  typescript: "ts",
  shell: "sh",
  bash: "sh",
  zsh: "sh",
  ruby: "rb",
  rust: "rs",
  golang: "go",
  kotlin: "kt",
  csharp: "cs",
  "c#": "cs",
  "c++": "cpp",
  "objective-c": "m",
  objc: "m",
  haskell: "hs",
  perl: "pl",
  powershell: "ps1",
  markdown: "md",
  text: "txt",
  plaintext: "txt",
};

const names: Readonly<Record<string, string>> = { makefile: "Makefile", make: "Makefile", dockerfile: "Dockerfile" };

/** The file a block's language names, which the sections are matched against, such as block.py for python. */
export function fileNameFor(language: string): string {
  const lower = language.toLowerCase();
  if (lower === "") return "block";
  return names[lower] ?? `block.${extensions[lower] ?? lower}`;
}

/**
 * The block's lines in the project's conventions. With trim, spaces and tabs at line ends go. With a
 * style, each indent is counted in columns, a tab reaching the next tab stop. When every indent is a
 * whole number of the smallest, each such step becomes one tab or `size` spaces. Otherwise each line
 * keeps its width, in tabs then spaces or in spaces.
 */
export function reindent(lines: readonly string[], conventions: Conventions): string[] {
  const trimmed = lines.map((line) => (conventions.trim ? line.replace(/[ \t]+$/, "") : line));
  const { style, size } = conventions;
  if (style === undefined) return trimmed;
  const tab = conventions.tabWidth ?? size ?? 4;
  const leads = trimmed.map((line) => /^[ \t]*/.exec(line)?.[0] ?? "");
  const widths = leads.map((lead, at) => ((trimmed[at] ?? "").trim() === "" ? 0 : [...lead].reduce((column, c) => (c === "\t" ? column + tab - (column % tab) : column + 1), 0)));
  const indented = widths.filter((width) => width > 0);
  const step = indented.length > 0 ? Math.min(...indented) : 0;
  const even = step > 0 && indented.every((width) => width % step === 0) && (style === "tab" || size !== undefined);
  return trimmed.map((line, at) => {
    const width = widths[at] ?? 0;
    if (width === 0) return line;
    const rest = line.slice(leads[at]?.length ?? 0);
    if (even) return (style === "tab" ? "\t".repeat(width / step) : " ".repeat((width / step) * (size ?? tab))) + rest;
    return (style === "tab" ? "\t".repeat(Math.floor(width / tab)) + " ".repeat(width % tab) : " ".repeat(width)) + rest;
  });
}

const quoteMark = /^ {0,3}> ?/;

/**
 * The lines between a block's fences in the project's conventions, keeping what stands before each:
 * the quote marks the opening fence has, then up to as many spaces as stand before its fence, list
 * marks counted as spaces. Null when a line lacks those quote marks.
 */
export function formatBody(open: string, body: readonly string[], conventions: Conventions): string[] | null {
  const split = splitBody(open, body);
  if (split === null) return null;
  return reindent(split.code, conventions).map((line, at) => (split.prefixes[at] ?? "") + line);
}

/**
 * A block's lines apart from what stands before each: the quote marks the opening fence has, then up
 * to as many spaces as stand before its fence, list marks counted as spaces. `lead` is the whole of
 * that for a line of code. Null when a line lacks those quote marks.
 */
export function splitBody(open: string, body: readonly string[]): { prefixes: string[]; code: string[]; lead: string } | null {
  let rest = open;
  let quotes = 0;
  let marks = "";
  for (let mark = quoteMark.exec(rest); mark; mark = quoteMark.exec(rest)) {
    quotes += 1;
    marks += mark[0];
    rest = rest.slice(mark[0].length);
  }
  const before = /^((?:[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+)*[ \t]*)(?:`{3,}|~{3,})/.exec(rest);
  if (!before) return null;
  const indent = (before[1] ?? "").length;
  const prefixes: string[] = [];
  const code: string[] = [];
  for (const line of body) {
    let text = line;
    let prefix = "";
    for (let quote = 0; quote < quotes; quote += 1) {
      const mark = quoteMark.exec(text);
      if (!mark) return null;
      prefix += mark[0];
      text = text.slice(mark[0].length);
    }
    const spaces = (/^ */.exec(text)?.[0] ?? "").slice(0, indent);
    prefixes.push(prefix + spaces);
    code.push(text.slice(spaces.length));
  }
  return { prefixes, code, lead: marks + " ".repeat(indent) };
}
