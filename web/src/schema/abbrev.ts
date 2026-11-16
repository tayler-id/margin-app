import { literal } from "../snippets/builtin";
import { expandSnippet } from "../snippets/expand";
import { parseSnippet, type SnippetPart } from "../snippets/parse";
import type { SchemaConfig } from "./config";

export type AbbrevModifier = "pk" | "required" | "unique" | "index";

type AbbrevColumn = {
  readonly kind: "column";
  readonly name: string;
  readonly type: string;
  readonly modifiers: readonly AbbrevModifier[];
  readonly ref?: { readonly table: string; readonly column?: string };
};

/** An abbreviation as a tree, so its preview and its expansion come from one reading (M21.5). */
export type AbbrevNode = { readonly kind: "table"; readonly name: string; readonly children: readonly AbbrevNode[] } | AbbrevColumn | { readonly kind: "group"; readonly name: string };

/** Why an abbreviation cannot be read, and the offset in it where the fault is. */
export interface AbbrevError {
  readonly error: string;
  readonly at: number;
}

const modifiers: readonly string[] = ["pk", "required", "unique", "index"];
const isModifier = (word: string): word is AbbrevModifier => modifiers.includes(word);
const needsTable = "A reference names a table, as in ref(teams) or ref(teams.id).";

/**
 * Reads `table:name>column:type.modifier+column:type+group`. `groups` are the names of the
 * settings' groups, which is what tells a group from a column with its type left off. The
 * grammar, rule by rule, is `abbrev-fixtures.ts`.
 */
/** Whether `text` holds `table:` at `at`, in any case, since macOS capitalizes a line's first letter (issue #6). */
const startsTable = (text: string, at = 0): boolean => text.slice(at, at + "table:".length).toLowerCase() === "table:";

export function parseAbbrev(text: string, groups: readonly string[]): AbbrevNode | AbbrevError {
  let at = 0;
  const fail = (error: string, where = at): AbbrevError => ({ error, at: where });
  const word = (): string => {
    const found = /^[A-Za-z_][A-Za-z0-9_]*/.exec(text.slice(at))?.[0] ?? "";
    at += found.length;
    return found;
  };
  const stray = (): AbbrevError => fail("This character does not belong in an abbreviation.");

  if (!startsTable(text)) return fail("An abbreviation starts with table: and the table's name.", 0);
  at = "table:".length;
  const name = word();
  if (name === "") return fail("The table needs a name.");
  if (at === text.length) return fail("A table needs columns after >, as in table:users>id:uuid.");
  if (text[at] !== ">") return stray();
  at += 1;

  const children: AbbrevNode[] = [];
  const columns = new Set<string>();
  for (;;) {
    const start = at;
    const item = word();
    if (item === "") return fail("A column or a group goes here.");
    if (text[at] !== ":") {
      if (!groups.includes(item)) return fail(`No group is named ${item}. A column needs a type, as in ${item}:uuid.`, start);
      children.push({ kind: "group", name: item });
    } else {
      at += 1;
      let type = word();
      if (type === "") return fail("A type goes here.");
      if (text[at] === "(") {
        const close = text.indexOf(")", at);
        if (close < 0) return fail("The type's size needs a closing parenthesis.", text.length);
        const size = text.slice(at + 1, close);
        if (!/^\d+(?:,\d+)*$/.test(size)) return fail("A type's size is digits, as in varchar(80) or numeric(10,2).", at + 1);
        type = `${type}(${size.split(",").join(", ")})`;
        at = close + 1;
      }
      const marks: AbbrevModifier[] = [];
      let ref: AbbrevColumn["ref"];
      while (text[at] === ".") {
        at += 1;
        const from = at;
        const modifier = word();
        if (modifier === "ref") {
          if (text[at] !== "(") return fail(needsTable);
          at += 1;
          const table = word();
          if (table === "") return fail(needsTable);
          let column: string | undefined;
          if (text[at] === ".") {
            at += 1;
            column = word();
            if (column === "") return fail(needsTable);
          }
          if (text[at] !== ")") return fail("The reference needs a closing parenthesis.");
          at += 1;
          ref = column === undefined ? { table } : { table, column };
        } else if (isModifier(modifier)) {
          if (!marks.includes(modifier)) marks.push(modifier);
        } else {
          return fail(modifier === "" ? "A modifier goes after the dot: pk, required, unique, index or ref." : `No modifier is named ${modifier}. The modifiers are pk, required, unique, index and ref.`, from);
        }
      }
      if (columns.has(item)) return fail(`The column ${item} is here twice.`, start);
      columns.add(item);
      children.push({ kind: "column", name: item, type, modifiers: marks, ...(ref ? { ref } : {}) });
    }
    if (at === text.length) return { kind: "table", name, children };
    if (text[at] !== "+") return stray();
    at += 1;
  }
}

/**
 * A table's abbreviation as a snippet: `CREATE TABLE` with its columns and the groups' columns in
 * the order written, then the key, the unique constraints and the foreign keys, then an index
 * for each `.index` after the table. The table's name is field 1 and each column's name the next
 * field, and every constraint's and index's name is made by the convention from those same
 * fields, so a name typed over changes everywhere it is used. Anything but a table prints nothing.
 */
export function printAbbrev(node: AbbrevNode, { naming, groups }: SchemaConfig): readonly SnippetPart[] {
  if (node.kind !== "table") return [];
  const columns = node.children.filter((child): child is AbbrevColumn => child.kind === "column");
  const numbers = new Map(columns.map((column, at) => [column.name, at + 2]));
  // Every place a name stands is the same numbered field, which is what links them.
  const field = (index: number, shown: string): string => `\${${index}:${shown}}`;
  const table = (): string => field(1, node.name);
  const column = (name: string): string => field(numbers.get(name) ?? 0, name);
  const named = (pattern: string, of?: string): string => pattern.replace(/\{(\w+)\}/g, (_, part: string) => (part === "table" ? table() : part === "column" && of !== undefined ? column(of) : ""));
  const marked = (modifier: AbbrevModifier): AbbrevColumn[] => columns.filter((each) => each.modifiers.includes(modifier));

  const head = `CREATE TABLE ${table()} (`;
  const lines = node.children.flatMap((child): string[] => {
    if (child.kind === "column") return [`${column(child.name)} ${literal(child.type)}${child.modifiers.includes("required") ? " NOT NULL" : ""}`];
    return child.kind === "group" ? (groups[child.name] ?? []).map(literal) : [];
  });
  const key = marked("pk");
  if (key.length > 0) lines.push(`CONSTRAINT ${named(naming.pk)} PRIMARY KEY (${key.map(({ name }) => column(name)).join(", ")})`);
  for (const { name } of marked("unique")) lines.push(`CONSTRAINT ${named(naming.unique, name)} UNIQUE (${column(name)})`);
  for (const { name, ref } of columns) {
    if (ref) lines.push(`CONSTRAINT ${named(naming.fk, name)} FOREIGN KEY (${column(name)}) REFERENCES ${literal(ref.table)}${ref.column === undefined ? "" : ` (${literal(ref.column)})`}`);
  }
  const indexes = marked("index").map(({ name }) => `\nCREATE INDEX ${named(naming.index, name)} ON ${table()} (${column(name)});`);
  return parseSnippet(`${head}\n${lines.map((line) => `  ${line}`).join(",\n")}\n);${indexes.join("")}`);
}

/** The longest abbreviation Margin reads. The preview asks on every key, and a caret in a megabyte of unbroken text must not cost a megabyte each time. */
export const longestAbbrev = 2000;

/**
 * The abbreviation a caret at `column` of `line` is in or at the end of (M21.6): the run of
 * characters with no blank in it that touches the caret, when it starts with `table:` and is no
 * longer than `longestAbbrev`.
 */
export function abbrevIn(line: string, column: number): { readonly from: number; readonly to: number } | null {
  const blank = (at: number): boolean => /\s/.test(line.charAt(at));
  let from = column;
  while (from > 0 && !blank(from - 1)) {
    if (column - from === longestAbbrev) return null;
    from -= 1;
  }
  let to = column;
  while (to < line.length && !blank(to)) {
    if (to - from === longestAbbrev) return null;
    to += 1;
  }
  return startsTable(line, from) ? { from, to } : null;
}

/** What an abbreviation would expand to, for its preview: the SQL line by line, or the fault. */
export function previewAbbrev(text: string, config: SchemaConfig): { readonly lines: readonly string[] } | AbbrevError {
  const node = parseAbbrev(text, Object.keys(config.groups));
  if ("error" in node) return node;
  // The printer writes no variable, so none needs a value here.
  return { lines: expandSnippet(printAbbrev(node, config), { TITLE: "", DATE: "", TIME: "", CLIPBOARD: "" }).text.split("\n") };
}
