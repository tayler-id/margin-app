import { expect, test } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M24.392: schema findings that need the drawn preview.

// M22's review: Mermaid puts an edge's words on a half-clear box, and in dark the line shows through.
test("in dark a relationship's words in a schema's diagram sit on a solid box", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.setViewportSize({ width: 760, height: 700 });
  await openEditorPage(page);
  const text = "```sql\nCREATE TABLE users (id int PRIMARY KEY);\nCREATE TABLE orders (id int PRIMARY KEY, user_id int REFERENCES users(id));\n```\n";
  await receive(page, { type: "openDocument", id: "Schema.md", epoch: 1, text, profile: "all" });
  await receive(page, { type: "setMode", mode: "preview" });
  const box = page.locator(".mermaid-diagram svg .edgeLabel .labelBkg").first();
  await box.waitFor();
  const alpha = await box.evaluate((node) => {
    const color = getComputedStyle(node).backgroundColor;
    const parts = /rgba?\(([^)]+)\)/.exec(color)?.[1]?.split(",").map((part) => Number(part.trim())) ?? [];
    return parts.length === 4 ? parts[3] : 1;
  });
  expect(alpha).toBe(1);
});
