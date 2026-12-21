import { expect, test } from "vitest";
import { plainText } from "./plain-text";

const lines = (...all: string[]) => all.join("\n");

test("plain text keeps list markers and table cells, drops marks, writes links as text (url), and gives calc lines their answers", () => {
  const note = lines(
    "---",
    "tags: trip",
    "---",
    "# Trip *plan*",
    "",
    "Some **bold**, _soft_ and ~~gone~~ words with `code` and \\*stars\\*.",
    'See [the plan](https://example.com/plan "Plan"), <https://example.com>, [[Budget|the budget]], [[Ideas]] and ![a map](map.png).',
    "",
    "> A quote",
    "",
    "- One",
    "- [ ] Two",
    "",
    "| Item | Cost |",
    "| --- | ---: |",
    "| *Fees* | $5 |",
    "",
    "Totals",
    "===",
    "",
    "<b>Bold</b> tag",
    "",
    "```js",
    "let a = 1;",
    "```",
    "",
    "```calc",
    "rent = $1,850",
    "rent * 2",
    "```",
  );
  expect(plainText(note, "all")).toBe(
    lines(
      "Trip plan",
      "",
      "Some bold, soft and gone words with code and *stars*.",
      "See the plan (https://example.com/plan), https://example.com, the budget, Ideas and a map.",
      "",
      "A quote",
      "",
      "- One",
      "- [ ] Two",
      "",
      "Item\tCost",
      "Fees\t$5",
      "",
      "Totals",
      "",
      "Bold tag",
      "",
      "let a = 1;",
      "",
      "rent = $1,850",
      "rent * 2 | $3,700.00",
    ),
  );
});

test("a calc note's lines line up their answers after a bar, a declaration shows none, and a link to itself is written once", () => {
  expect(plainText(lines("---", "calc: true", "---", "Airfares $420 × 2 flights", "Hotel $150 × 4 nights", "cap = $900"), "all")).toBe(
    lines("Airfares $420 × 2 flights | $840.00", "Hotel $150 × 4 nights     | $600.00", "cap = $900"),
  );
  expect(plainText("[https://example.com](https://example.com)", "all")).toBe("https://example.com");
  expect(plainText("Words 2 + 2\n\n```calc\n30 EUR to AED\n```", "all")).toBe("Words 2 + 2\n\n30 EUR to AED");
});

test("an embed reads as its file name, an HTML block as its text, an empty cell stays a cell, and a link over two lines keeps both", () => {
  expect(plainText("![[map.png|300]]", "all")).toBe("map.png");
  expect(plainText("## Done ##", "all")).toBe("Done");
  // A tag over two lines keeps both lines, so the fence lines below drop and the code stays.
  expect(plainText('<span\nclass="x">Hi</span>\n\n```\ncode\n```', "all")).toBe("\nHi\n\ncode");
  expect(plainText("<div>Box</div>", "all")).toBe("Box");
  expect(plainText("| a |  |\n| --- | --- |\n| b | c |", "all")).toBe("a\t\nb\tc");
  expect(plainText("[two\nlines](https://x.y) after", "all")).toBe("two\nlines (https://x.y) after");
});

test("a reference link reads text (url) and its definition goes, and an HTML block's script and style and its tag-only lines go (M15.F2)", () => {
  const text = lines(
    "See [a][r] and [b][] and [c].",
    "",
    "[r]: http://x.com",
    '[b]: http://b.com "B"',
    "[c]: <http://c.com>",
    "",
    "<div>",
    "<script>x()</script>",
    "<style>",
    "p { color: red }",
    "</style>",
    "<p>hi</p>",
    "</div>",
  );
  expect(plainText(text, "all")).toBe(lines("See a (http://x.com) and b (http://b.com) and c (http://c.com).", "", "", "hi"));
});
