import assert from "node:assert/strict";
import { test } from "node:test";
import { expand } from "../../docs/site/expand.js";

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
