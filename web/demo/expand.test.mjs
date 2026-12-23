import assert from "node:assert/strict";
import { test } from "node:test";
import { calculate, expand } from "../../docs/site/expand.js";

test("SQL uses the default constraint names and reports the parser's errors", () => {
  assert.deepEqual(expand("sql", "table:users>id:uuid.pk+email:text.unique"), {
    text: [
      "CREATE TABLE users (",
      "  id uuid,",
      "  email text,",
      "  CONSTRAINT pk_users PRIMARY KEY (id),",
      "  CONSTRAINT uq_users_email UNIQUE (email)",
      ");",
    ].join("\n"),
  });
  assert.deepEqual(expand("sql", "table:teams>name:text.required"), {
    text: "CREATE TABLE teams (\n  name text NOT NULL\n);",
  });
  assert.deepEqual(expand("sql", "table:teams>name:"), { error: "A type goes here." });
});

test("Emmet writes text, including tags, indentation and units", () => {
  assert.deepEqual(expand("html", "ul>li*3"), { text: "<ul>\n  <li></li>\n  <li></li>\n  <li></li>\n</ul>" });
  assert.deepEqual(expand("html", "div.card>h2+p"), { text: '<div class="card">\n  <h2></h2>\n  <p></p>\n</div>' });
  assert.deepEqual(expand("css", "m10"), { text: "margin: 10px;" });
  assert.deepEqual(expand("css", "p10-20"), { text: "padding: 10px 20px;" });
});

test("the web demo declines empty, incomplete and oversized abbreviations", () => {
  for (const input of ["", "10", "ul*8>li*9", "lorem999", "ul>li*500", "ul>li".repeat(100)]) {
    assert.ok(expand("html", input).error, input);
  }
});

test("a print quote uses the quantity, unit price and previous line", () => {
  const quote = ["prints = 24", "price = $15", "prints * price", "10% off prev"];
  assert.deepEqual(calculate(quote), ["24", "$15", "$360.00", "$324.00"]);
  assert.deepEqual(calculate(["prints = 30", ...quote.slice(1)]), ["30", "$15", "$450.00", "$405.00"]);
});

test("math keeps answers aligned with blank lines and starts a fresh total after a break", () => {
  const lines = ["8 inches in cm", "10 inches in cm", "", "Paper: $18", "Ink: $27", "Shipping: $8", "total", "1 / 0"];
  assert.deepEqual(calculate(lines), ["20.32 cm", "25.4 cm", "", "$18.00", "$27.00", "$8.00", "$53.00", ""]);
});
