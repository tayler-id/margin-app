import { lex } from "../lexer";
import type { Column, Constraint, NameKey, NameRef, SchemaModel, Statement, Table } from "../model";
import { keyOf } from "../parse";

/** A constraint, and the table it sits on when the note has one. */
export interface Placed {
  constraint: Constraint;
  owner: { name: string; key: NameKey };
  table?: Table;
}

/** Each rule walks the same lists, so a model builds each one once. */
function remembered<Key extends object, Value>(build: (key: Key) => Value): (key: Key) => Value {
  const held = new WeakMap<Key, Value>();
  return (key) => {
    if (held.has(key)) return held.get(key) as Value;
    const value = build(key);
    held.set(key, value);
    return value;
  };
}

export const placedConstraints = remembered((model: SchemaModel): readonly Placed[] =>
  model.statements.flatMap((one): Placed[] => {
    if (one.kind === "table") return one.table.constraints.map((constraint) => ({ constraint, owner: one.table, table: one.table }));
    if (one.kind !== "alter") return [];
    const table = model.tables.get(one.table.key);
    return one.constraints.map((constraint) => (table ? { constraint, owner: one.table, table } : { constraint, owner: one.table }));
  }),
);

export const tablesIn = remembered((model: SchemaModel): readonly Table[] => model.statements.flatMap((one) => (one.kind === "table" ? [one.table] : [])));

/** Every column the note writes, in a `CREATE TABLE` or an `ALTER TABLE ... ADD`. */
export const columnsIn = remembered((model: SchemaModel): readonly Column[] =>
  model.statements.flatMap((one) => (one.kind === "table" ? one.table.columns : one.kind === "alter" ? one.columns : [])),
);

/** A table's own columns, or nothing when others come from a parent, which the note may not show. */
const ownColumns = remembered((table: Table): ReadonlySet<NameKey> | undefined => {
  if (table.options && /\b(?:INHERITS|PARTITION\s+OF)\b/i.test(table.options)) return undefined;
  return new Set(table.columns.map(({ key }) => key));
});

/** The columns a rule can trust. An `ALTER TABLE` Margin keeps as written may have changed them, so that table has none. */
export function closedColumns(model: SchemaModel, table: Table): ReadonlySet<NameKey> | undefined {
  return declaredUnread(model.statements).altered.has(table.key) ? undefined : ownColumns(table);
}

export function primaryKeyOf(table: Table): readonly NameRef[] | undefined {
  for (const constraint of table.constraints) if (constraint.kind === "primaryKey") return constraint.columns;
  return undefined;
}

/** A name as written, quoted parts whole, so `"my table"` is that name and not `my` (M20-P3-4). */
const name = String.raw`((?:"(?:[^"]|"")*"|[^\s(.";]+)(?:\s*\.\s*(?:"(?:[^"]|"")*"|[^\s(.";]+))*)`;
const relation = new RegExp(String.raw`^CREATE\s+(?:OR\s+REPLACE\s+)?(?:(?:GLOBAL|LOCAL)\s+)?(?:TEMP(?:ORARY)?\s+|UNLOGGED\s+)?(?:RECURSIVE\s+)?(?:MATERIALIZED\s+|FOREIGN\s+)?(?:TABLE|VIEW)\s+(?:IF\s+NOT\s+EXISTS\s+)?` + name, "i");
const type = new RegExp(String.raw`^CREATE\s+(?:DOMAIN|TYPE)\s+` + name, "i");
const altered = new RegExp(String.raw`^ALTER\s+(?:FOREIGN\s+)?TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?` + name, "i");
const renamedTo = new RegExp(String.raw`\bRENAME\s+TO\s+` + name, "i");
const schema = new RegExp(String.raw`^CREATE\s+SCHEMA\s+(?:IF\s+NOT\s+EXISTS\s+)?` + name, "i");

const keyOfText = (name: string): NameKey => keyOf(lex(name).filter(({ kind }) => kind !== "punct"));

export interface Unread {
  relations: ReadonlySet<NameKey>;
  types: ReadonlySet<NameKey>;
  /** Tables an `ALTER TABLE` touches in a way Margin does not read. */
  altered: ReadonlySet<NameKey>;
  schemas: ReadonlySet<NameKey>;
  hasExtension: boolean;
  hasSearchPath: boolean;
}

/** What the statements Margin keeps as written declare, so a reference to one is no finding. */
export const declaredUnread = remembered((statements: readonly Statement[]): Unread => {
  const relations = new Set<NameKey>();
  const types = new Set<NameKey>();
  const changed = new Set<NameKey>();
  const schemas = new Set<NameKey>();
  let hasExtension = false;
  let hasSearchPath = false;
  for (const one of statements) {
    if (one.kind !== "unknown") continue;
    const table = relation.exec(one.text)?.[1];
    if (table) relations.add(keyOfText(table));
    const named = type.exec(one.text)?.[1];
    if (named) types.add(keyOfText(named));
    const touched = altered.exec(one.text)?.[1];
    if (touched) changed.add(keyOfText(touched));
    const newName = touched && renamedTo.exec(one.text)?.[1];
    if (newName) relations.add(keyOfText(newName));
    const made = schema.exec(one.text)?.[1];
    if (made) schemas.add(keyOfText(made));
    if (/^CREATE\s+EXTENSION\b/i.test(one.text)) hasExtension = true;
    if (/^SET\s+(?:(?:LOCAL|SESSION)\s+)?search_path\b/i.test(one.text)) hasSearchPath = true;
  }
  return { relations, types, altered: changed, schemas, hasExtension, hasSearchPath };
});
