import { sqlBlocks } from "./blocks";
import { defaultDialect } from "./dialects";
import type { Constraint, NameKey, Table } from "./model";
import { parseSchema } from "./parse";

type ForeignKey = Extract<Constraint, { kind: "foreignKey" }>;

/**
 * Mermaid checks every label for markup and draws what passes, so a table named `<img src=x>`
 * would be an image. It reads `#lt;` and `#35;` as one character each, after that check. So the
 * characters that are markup, that end a quoted name or a backticked word, or that start such a
 * code are written as codes, and a name is drawn as it is written.
 */
const codes: Readonly<Record<string, string>> = { "#": "#35;", "<": "#lt;", ">": "#gt;", "&": "#amp;", '"': "#quot;", "%": "#37;", "\\": "#92;", "`": "#96;", ":": "#58;" };
const plain = (text: string): string => text.replace(/[\u0000-\u001f]+/g, " ").replace(/[#<>&"%\\`:]/g, (character) => codes[character] ?? character);

/**
 * What Mermaid 12's ER grammar takes bare for an attribute's type or name: no blank, and none of
 * the three words it reads as a key's mark. Anything else goes in backticks, which it reads whole.
 */
const bare = /^[A-Za-z_][A-Za-z0-9_[\]().,-]*$/;
const keyMark = /^(?:pk|fk|uk)$/i;

const word = (text: string): string => (bare.test(text) && !keyMark.test(text) ? text : `\`${plain(text)}\``);

/** An entity's name in quotes, which keeps a table called `one` or `to` from reading as a cardinality. */
const entity = (name: string): string => `"${plain(name)}"`;

const namesOf = (columns: readonly { key: NameKey }[]): ReadonlySet<NameKey> => new Set(columns.map(({ key }) => key));

/** A name with each run of blanks as one, which is how a drawn label reads back. */
const folded = (text: string): string => text.replace(/\s+/g, " ").trim();

/**
 * The tables as the text of a Mermaid `erDiagram` (M22.1), or null when there are none. Each table
 * is an entity with its columns, marked PK, FK and UK, and each foreign key is one line from the
 * table it references. That end is "exactly one" when every column of the key is NOT NULL or in
 * the primary key, and "zero or one" otherwise. The key's own end is "zero or one" when a unique
 * constraint or the primary key lies within the key's columns, and "zero or more" otherwise.
 */
export function erDiagram(tables: readonly Table[]): string | null {
  if (tables.length === 0) return null;
  // A reference to public.orders goes to the orders drawn here, since the two names fold to one key.
  const drawn = new Map(tables.map((table) => [table.key, table.name]));
  const out = ["erDiagram"];
  const relations: string[] = [];
  for (const table of tables) {
    const primary = namesOf(table.constraints.flatMap((each) => (each.kind === "primaryKey" ? each.columns : [])));
    const foreign = table.constraints.filter((each): each is ForeignKey => each.kind === "foreignKey");
    const referencing = namesOf(foreign.flatMap(({ columns }) => columns));
    const alone = namesOf(table.constraints.flatMap((each) => (each.kind === "unique" && each.columns.length === 1 ? each.columns : [])));
    // Sets of columns that hold one row each: the primary key and every unique constraint.
    const unique = table.constraints.flatMap((each) => (each.kind === "primaryKey" || each.kind === "unique" ? [namesOf(each.columns)] : []));
    const notNull = namesOf(table.columns.filter((column) => column.notNull));

    out.push(`  ${entity(table.name)} {`);
    for (const column of table.columns) {
      const type = column.params.length > 0 ? `${column.type}(${column.params.join(",")})` : column.type;
      const marks = [primary.has(column.key) ? "PK" : "", referencing.has(column.key) ? "FK" : "", alone.has(column.key) ? "UK" : ""].filter((mark) => mark !== "");
      out.push(`    ${word(type)} ${word(column.name)}${marks.length > 0 ? ` ${marks.join(", ")}` : ""}`);
    }
    out.push("  }");

    for (const key of foreign) {
      const columns = namesOf(key.columns);
      const exactlyOne = key.columns.every((column) => notNull.has(column.key) || primary.has(column.key));
      const atMostOne = unique.some((set) => set.size > 0 && [...set].every((column) => columns.has(column)));
      const label = key.columns.map(({ name }) => plain(name)).join(", ");
      relations.push(`  ${entity(drawn.get(key.table.key) ?? key.table.name)} ${exactlyOne ? "||" : "|o"}--${atMostOne ? "o|" : "o{"} ${entity(table.name)} : "${label}"`);
    }
  }
  return [...out, ...relations].join("\n");
}

/** One sql block's own tables as an `erDiagram`. It reads the block alone, so the preview can draw a block again without reading the note. */
export function erDiagramOf(sql: string): string | null {
  return erDiagram([...parseSchema(`\`\`\`sql\n${sql}\n\`\`\`\n`, defaultDialect).tables.values()]);
}

/**
 * Where the table an entity stands for is defined (M22.2): the offset of its name in the note, or
 * null. `name` is the entity's label as drawn, and `line` the note line of the sql block's fence
 * the diagram sits under.
 */
export function tableDefinition(note: string, name: string, line: number): number | null {
  // The block's SQL starts on the line after its fence.
  const block = sqlBlocks(note).find(({ from }) => note.slice(0, from).split("\n").length - 1 === line + 1);
  if (!block) return null;
  const model = parseSchema(note, defaultDialect);
  const wanted = folded(name);
  const here = model.statements.filter(({ span }) => block.from <= span.from && span.to <= block.to);
  // The block's own table of that name, which is not always the note's first of that name.
  for (const one of here) if (one.kind === "table" && folded(one.table.name) === wanted) return one.table.nameSpan.from;
  // A table the block only references is drawn under the name the reference writes, and is found by what that name folds to.
  for (const one of here) {
    const constraints = one.kind === "table" ? one.table.constraints : one.kind === "alter" ? one.constraints : [];
    for (const each of constraints) if (each.kind === "foreignKey" && folded(each.table.name) === wanted) return model.tables.get(each.table.key)?.nameSpan.from ?? null;
  }
  return null;
}
