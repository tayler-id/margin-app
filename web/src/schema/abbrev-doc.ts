import { abbrevFaults, abbrevFixtures } from "./abbrev-fixtures";
import { defaultSchemaConfig } from "./config";

const fence = "```";

/** `docs/schema-abbreviations.md`, made from the fixture tables that the tests assert (M21.5). */
export function abbrevDoc(): string {
  const { naming } = defaultSchemaConfig;
  const rules = abbrevFixtures.flatMap(({ rule, abbreviation, sql }) => [rule, "", `${fence}text`, abbreviation, fence, "", `${fence}sql`, sql, fence, ""]);
  const faults = abbrevFaults.map(({ abbreviation, error, at }) => `| \`${abbreviation}\` | ${error} | ${at + 1} |`);
  return [
    "# Schema abbreviations",
    "",
    "An abbreviation describes one table in one line, and Margin expands it into SQL. This file is generated from `web/src/schema/abbrev-fixtures.ts` by `make schema-doc`, and the tests assert every example in it.",
    "",
    "## Grammar",
    "",
    `${fence}text`,
    "table:name>item+item+...",
    "",
    "item      name:type with any modifiers, or the name of a group of columns",
    "name      letters, digits and underscores, not starting with a digit",
    "type      a word, with its size in parentheses when it has one: varchar(80), numeric(10,2)",
    "modifier  .pk  .required  .unique  .index  .ref(table)  .ref(table.column)",
    fence,
    "",
    "## Rules",
    "",
    ...rules,
    "## Names",
    "",
    `A constraint's or an index's name is made by the convention in \`.margin/schema.json\`. With no file a primary key is \`${naming.pk}\`, a foreign key \`${naming.fk}\`, a unique constraint \`${naming.unique}\` and an index \`${naming.index}\`. The groups of columns are that file's too, and \`audit\` is built in.`,
    "",
    "In the expansion the table's name and each column's name are fields. A name typed over changes in every constraint and index named after it.",
    "",
    "## What Margin refuses",
    "",
    "An abbreviation with a fault expands to nothing. Margin says what is wrong and at which character, counting from 1.",
    "",
    "| Abbreviation | What Margin says | Character |",
    "| --- | --- | --- |",
    ...faults,
    "",
  ].join("\n");
}
