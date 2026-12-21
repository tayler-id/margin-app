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
    "An abbreviation describes one table in one line. In a sql block, Tab puts the table's SQL in place of the abbreviation the caret is in, and one undo brings the abbreviation back. While the caret is in one, a preview under it shows the SQL that Tab would put in. Expand Abbreviation in the command palette does what Tab does.",
    "",
    "This file is generated from `web/src/schema/abbrev-fixtures.ts` by `make schema-doc`, and the tests assert every example in it.",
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
    "In the expansion the table's name and each column's name are fields. Tab goes to the next one and Shift-Tab to the one before, Esc leaves them, and a name typed over changes in every constraint and index named after it.",
    "",
    "## What Margin refuses",
    "",
    "An abbreviation with a fault expands to nothing, and Tab leaves it as it is. The preview says what is wrong, and a dotted line under the abbreviation starts at the character below, counting from 1. A fault at the end has no line, since nothing is there to stand under. Text that does not start with `table:` is not an abbreviation to the editor, so the first row below gets no preview there, and Tab does what it does anywhere else.",
    "",
    "| Abbreviation | What Margin says | Character |",
    "| --- | --- | --- |",
    ...faults,
    "",
  ].join("\n");
}
