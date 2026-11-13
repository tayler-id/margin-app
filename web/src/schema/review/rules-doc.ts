import { reviewFixtures } from "./fixtures";
import { reviewRules } from "./index";

const fence = "```";
const proof = { structural: "the note's own text proves it", inferred: "it follows from the note's text and from how PostgreSQL works" } as const;

/** `docs/schema-rules.md`, made from the rule table and from each rule's first fixture, which the tests assert (M23.1). */
export function rulesDoc(): string {
  const rules = reviewRules.flatMap((rule) => {
    const fixture = reviewFixtures.find(({ name }) => name === rule.id);
    if (!fixture) throw new Error(`${rule.id} has no fixture of its own name`);
    const said = fixture.found.flatMap(({ at, severity, title, check, fixed }) => [
      `It says, at \`${at}\`, as ${severity === "info" ? "a note" : `a ${severity}`}: ${title}.`,
      "",
      ...(fixed === undefined ? ["It offers no fix, since no one answer is right for every schema."] : ["Its fix leaves the schema as:", "", `${fence}sql`, fixed, fence]),
      "",
      "To look for the same thing in the database:",
      "",
      `${fence}sql`,
      check,
      fence,
      "",
    ]);
    const stated = fixture.naming === undefined ? [] : [`With \`${JSON.stringify({ naming: fixture.naming })}\` in \`.margin/schema.json\`:`, ""];
    return [`## ${rule.id}`, "", rule.about, "", `Listed under ${rule.category}. Its evidence is ${rule.evidence}, which means ${proof[rule.evidence]}.`, "", rule.explanation, "", ...stated, `${fence}sql`, fixture.firing, fence, "", ...said];
  });
  return [
    "# Schema review rules",
    "",
    "Review reads a note's SQL schema for six things a careful reader would raise. Each rule below says what it looks for and why it matters, shows a schema it speaks about and what it says there, gives its fix when one answer is right for every schema, and gives a query that looks for the same thing in a real PostgreSQL.",
    "",
    "A rule stays quiet where the note cannot settle the question: about a table that takes columns from a parent, and about one that an `ALTER TABLE` Margin does not read has touched. The queries read PostgreSQL's catalogs, so a note in another dialect gets findings with no query, and no finding about a foreign key's index.",
    "",
    "This file is generated from `web/src/schema/review/` by `make schema-doc`. The tests assert every finding and fix in it. `make review-live` runs every query in a real PostgreSQL, where it must give a row for the schema shown and none for the same schema without the problem, and it tries there what each explanation says PostgreSQL does.",
    "",
    ...rules,
  ]
    .join("\n")
    .replace(/\n+$/, "\n");
}
