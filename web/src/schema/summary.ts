import type { Constraint, SchemaModel, Statement } from "./model";

const names = (list: readonly { name: string }[]): string => list.map(({ name }) => name).join(",");

function constraint(one: Constraint): string {
  const name = one.name ? `${one.name.name}: ` : "";
  switch (one.kind) {
    case "primaryKey":
      return `${name}pk(${names(one.columns)})`;
    case "unique":
      return `${name}unique(${names(one.columns)})${one.nullsNotDistinct ? " nulls not distinct" : ""}`;
    case "check":
      return `${name}check(${one.expression})`;
    case "exclude":
      return `${name}exclude ${one.text}`;
    case "foreignKey": {
      const actions = [one.onDelete && `delete ${one.onDelete}`, one.onUpdate && `update ${one.onUpdate}`, one.deferrable === undefined ? "" : one.deferrable ? "deferrable" : "not deferrable"].filter(Boolean).join(" ");
      return `${name}fk(${names(one.columns)}) -> ${one.table.name}(${names(one.refColumns)})${actions ? ` ${actions}` : ""}`;
    }
  }
}

/** One line a statement, for tests to read the model in. */
export function describeStatement(one: Statement): string {
  switch (one.kind) {
    case "table": {
      const { name, columns, constraints, options } = one.table;
      const parts = columns.map((column) => {
        const type = column.params.length > 0 ? `${column.type}(${column.params.join(",")})` : column.type;
        return [column.name, type, column.notNull ? "not null" : "", column.default === undefined ? "" : `default ${column.default}`, column.generated ?? "", column.extra ?? ""].filter(Boolean).join(" ");
      });
      return `table ${name} [${[...parts, ...constraints.map(constraint)].join("; ")}]${options ? ` ${options}` : ""}`;
    }
    case "index": {
      const { name, table, parts, unique, method, include, nullsNotDistinct, where } = one.index;
      const list = parts.map(({ text, column }) => (column ? `col:${text}` : `expr:${text}`)).join(",");
      return [`${unique ? "unique " : ""}index ${name?.name ?? "(unnamed)"} on ${table.name}`, method ? `using ${method}` : "", `(${list})`, include ? `include ${names(include)}` : "", nullsNotDistinct ? "nulls not distinct" : "", where ? `where ${where}` : ""].filter(Boolean).join(" ");
    }
    case "alter":
      return `alter ${one.table.name} add ${[...one.columns.map(({ name, type }) => `${name} ${type}`), ...one.constraints.map(constraint)].join("; ")}`;
    case "drop":
      return `drop ${one.what} ${names(one.names)}`;
    case "enum":
      return `enum ${one.name} (${one.values.join("|")})`;
    case "comment":
      return `comment ${one.target} = ${one.text}`;
    case "query":
      return `query ${one.text.slice(0, 24).replaceAll("\n", " ")}`;
    case "unknown":
      return `unknown: ${one.reason}`;
    case "remark":
      return `remark ${one.text.slice(0, 24).replaceAll("\n", " ")}`;
  }
}

export function describeModel(model: SchemaModel): string[] {
  return model.statements.filter(({ kind }) => kind !== "remark").map(describeStatement);
}
