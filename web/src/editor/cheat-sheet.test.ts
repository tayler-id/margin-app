import { expect, test } from "vitest";
import { cheatSections, filterCheat } from "./cheat-sheet";

// The owner's cheat sheets, 2026-11-15: every abbreviation and every math line people can learn
// from, built from the fixtures the tests assert, so a sheet shows only what Margin does.

test("the schema sheet lists each abbreviation rule with what is typed and the SQL Tab gives", () => {
  const [abbreviations] = cheatSections("schema");
  expect(abbreviations?.title).toBe("Abbreviations");
  expect(abbreviations?.rows[0]).toEqual({ said: "table:users>id:uuid+email:text", gives: "CREATE TABLE users (\n  id uuid,\n  email text\n);", note: "table:name> starts a table, and + joins its columns, each name:type." });
  expect(abbreviations?.rows.some((row) => row.said === "table:users>id:uuid.pk" && row.gives.includes("CONSTRAINT pk_users PRIMARY KEY (id)"))).toBe(true);
});

test("the math sheet groups lines by topic, each with its answer, and says why an answer depends on the clock or the rates", () => {
  const sections = cheatSections("math");
  const percentages = sections.find((section) => section.title === "Percentages");
  expect(percentages?.rows.slice(0, 3)).toEqual([
    { said: "10% of 200", gives: "20" },
    { said: "25% × 200", gives: "50" },
    { said: "200 + 10%", gives: "220" },
  ]);
  const dated = sections.flatMap((section) => section.rows).find((row) => row.note === "The answer depends on the date and time.");
  expect(dated?.gives).toBe("");
});

test("the filter keeps the rows that hold every word, in any part, and drops empty sections", () => {
  const found = filterCheat(cheatSections("schema"), "primary key");
  // The two .pk rules, the column group with a key and the full example.
  expect(found.flatMap((section) => section.rows.map((row) => row.said))).toEqual([
    "table:users>id:uuid.pk",
    "table:members>team_id:bigint.pk+user_id:bigint.pk",
    "table:users>id:uuid.pk+audit",
    "table:users>id:uuid.pk+email:text.required.unique+team_id:bigint.ref(teams.id).index.required",
  ]);
  expect(filterCheat(cheatSections("math"), "zzzz qqqq")).toEqual([]);
  expect(filterCheat(cheatSections("math"), "  ").length).toBe(cheatSections("math").length);
});

test("the HTML and CSS sheet lists each Emmet example by language with the text Tab gives", () => {
  const sections = cheatSections("emmet");
  expect(sections.map((section) => section.title)).toEqual(["HTML", "JSX and TSX", "CSS"]);
  expect(sections[0]?.rows[0]).toEqual({ said: "ul>li*3", gives: "<ul>\n  <li></li>\n  <li></li>\n  <li></li>\n</ul>", note: "A > puts the next element inside, and * repeats it." });
  expect(sections[1]?.rows).toEqual([{ said: "<div.card", gives: '<div className="card"></div>', note: "In a jsx or tsx block, start with <, so Tab after a word of JavaScript still types a tab." }]);
  expect(sections[2]?.rows.slice(0, 2)).toEqual([
    { said: "m10", gives: "margin: 10px;", note: "Letters name the property, and a number is its value in pixels." },
    { said: "p10-20", gives: "padding: 10px 20px;", note: "A hyphen starts the next value." },
  ]);
  expect(filterCheat(sections, "flex").flatMap((section) => section.rows.map((row) => row.said))).toEqual(["df"]);
});
