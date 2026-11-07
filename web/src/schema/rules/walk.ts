import { lex } from "../lexer";
import type { Constraint, NameKey, NameRef, SchemaModel, Statement, Table } from "../model";
import { keyOf } from "../parse";

/** A constraint, and the table it sits on when the note has one. */
export interface Placed {
  constraint: Constraint;
  owner: { name: string; key: NameKey };
  table?: Table;
}

export function placedConstraints(model: SchemaModel): Placed[] {
  return model.statements.flatMap((one): Placed[] => {
    if (one.kind === "table") return one.table.constraints.map((constraint) => ({ constraint, owner: one.table, table: one.table }));
    if (one.kind !== "addConstraint") return [];
    const table = model.tables.get(one.table.key);
    return [table ? { constraint: one.constraint, owner: one.table, table } : { constraint: one.constraint, owner: one.table }];
  });
}

export function tablesIn(model: SchemaModel): Table[] {
  return model.statements.flatMap((one) => (one.kind === "table" ? [one.table] : []));
}

/** A table's own columns, or nothing when others come from a parent, which the note may not show. */
export function closedColumns(table: Table): ReadonlySet<NameKey> | undefined {
  if (/\b(?:INHERITS|PARTITION\s+OF)\b/i.test(table.options ?? "")) return undefined;
  return new Set(table.columns.map(({ key }) => key));
}

export function primaryKeyOf(table: Table): readonly NameRef[] | undefined {
  for (const constraint of table.constraints) if (constraint.kind === "primaryKey") return constraint.columns;
  return undefined;
}

const relation = /^CREATE\s+(?:OR\s+REPLACE\s+)?(?:(?:GLOBAL|LOCAL)\s+)?(?:TEMP(?:ORARY)?\s+|UNLOGGED\s+)?(?:RECURSIVE\s+)?(?:MATERIALIZED\s+|FOREIGN\s+)?(?:TABLE|VIEW)\s+(?:IF\s+NOT\s+EXISTS\s+)?([^\s(]+)/i;
const type = /^CREATE\s+(?:DOMAIN|TYPE)\s+([^\s(]+)/i;

const keyOfText = (name: string): NameKey => keyOf(lex(name).filter(({ kind }) => kind !== "punct"));

export interface Unread {
  relations: ReadonlySet<NameKey>;
  types: ReadonlySet<NameKey>;
  hasExtension: boolean;
}

/** What the statements Margin keeps as written declare, so a reference to one is no finding. */
export function declaredUnread(statements: readonly Statement[]): Unread {
  const relations = new Set<NameKey>();
  const types = new Set<NameKey>();
  let hasExtension = false;
  for (const one of statements) {
    if (one.kind !== "unknown") continue;
    const table = relation.exec(one.text)?.[1];
    if (table) relations.add(keyOfText(table));
    const named = type.exec(one.text)?.[1];
    if (named) types.add(keyOfText(named));
    if (/^CREATE\s+EXTENSION\b/i.test(one.text)) hasExtension = true;
  }
  return { relations, types, hasExtension };
}
