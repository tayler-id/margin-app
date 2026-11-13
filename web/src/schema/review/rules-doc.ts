import { reviewFixtures } from "./fixtures";
import { reviewRules } from "./index";

const fence = "```";
const proof = { structural: "the note's own text proves it", inferred: "it follows from the note's text and from how the database works", observed: "a plan the database gave shows it" } as const;

/** `docs/schema-rules.md`, made from the rule table and from each rule's first fixture, which the tests assert (M23.1). */
export function rulesDoc(): string {
  const rules = reviewRules.flatMap((rule) => {
    const fixture = reviewFixtures.find(({ name }) => name === rule.id);
    if (!fixture) throw new Error(`${rule.id} has no fixture of its own name`);
    const said = fixture.found.flatMap(({ at, severity, title, check, fixed }) => [
      `It says, at \`${at}\`, as ${severity === "info" ? "a note" : `a ${severity}`}: ${title}.`,
      "",
      ...(fixed === undefined ? ["It offers no fix, since no one answer is right every time."] : ["Its fix leaves the schema as:", "", `${fence}sql`, fixed, fence]),
      "",
      ...(check === undefined ? [] : ["To look for the same thing in the database:", "", `${fence}sql`, check, fence, ""]),
    ]);
    const stated = fixture.naming === undefined ? [] : [`With \`${JSON.stringify({ naming: fixture.naming })}\` in \`.margin/schema.json\`:`, ""];
    return [`## ${rule.id}`, "", rule.about, "", `Listed under ${rule.category}. Its evidence is ${rule.evidence}, which means ${proof[rule.evidence]}.`, "", rule.explanation, "", ...stated, `${fence}${fixture.lang ?? "sql"}`, fixture.firing, fence, "", ...said];
  });
  return [
    "# Schema review rules",
    "",
    "Review reads a note for fifteen things a careful reader would raise: six about its SQL schema, six about the queries beside it, and three about a plan pasted into it as `EXPLAIN (FORMAT JSON)` prints one. Each rule below says what it looks for and why it matters, shows what it speaks about and what it says there, and gives its fix when one answer is always right. A rule about the schema also gives a query that looks for the same thing in a real PostgreSQL.",
    "",
    "A rule stays quiet where the note cannot settle the question: about a table that takes columns from a parent, and about one that an `ALTER TABLE` Margin does not read has touched. When a query reads a table the note does not define, the two rules that need the table's columns say \"Cannot determine from the note\" and guess nothing. The queries to run read PostgreSQL's catalogs, so a note in another dialect gets findings without one, and no finding about a foreign key's index.",
    "",
    "Two findings depend on how large a table is: a foreign key with no index, and a filtered or joined column with no index. A note says how large with `workload:` in its front matter, each table with the rows it is expected to hold. Above 100,000 rows such a finding is a warning in place of a note, and it ends with the number it went by, as \"and this note expects 2,000,000 rows in orders\".",
    "",
    `${fence}yaml`,
    "---",
    "workload:",
    "  orders: 2000000",
    "  users: 50000",
    "---",
    fence,
    "",
    "This file is generated from `web/src/schema/review/` by `make schema-doc`. The tests assert every finding and fix in it. `make review-live` runs every query in a real PostgreSQL, where it must give a row for the schema shown and none for the same schema without the problem, and it tries there what each explanation says PostgreSQL does.",
    "",
    ...rules,
  ]
    .join("\n")
    .replace(/\n+$/, "\n");
}
