import { expect, test } from "@playwright/test";
import { openEditorPage } from "./editor-page";

// Increase Contrast and the user's highlight color reach the page only through WebKit's system color keywords.
const tokens: [token: string, keyword: string][] = [
  ["--label", "-apple-system-label"],
  ["--secondary-label", "-apple-system-secondary-label"],
  ["--tertiary-label", "-apple-system-tertiary-label"],
  ["--selection", "-apple-system-selected-text-background"],
  ["--hairline", "-apple-system-separator"],
];

for (const scheme of ["light", "dark"] as const) {
  test(`the label, selection and hairline colors follow the system in ${scheme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await openEditorPage(page);
    const colors = await page.evaluate((pairs) => {
      if (!CSS.supports("color", "-apple-system-label")) throw new Error("this WebKit has no system color keywords");
      const probe = (color: string) => {
        const node = document.createElement("span");
        node.style.color = color;
        document.body.append(node);
        const value = getComputedStyle(node).color;
        node.remove();
        return value;
      };
      return pairs.map(([token, keyword]) => ({ token, uses: probe(`var(${token})`), system: probe(keyword) }));
    }, tokens);
    for (const { token, uses, system } of colors) expect(uses, token).toBe(system);
  });
}

test("a chosen row in a list stays on a neutral surface even though text selection takes the highlight color", async ({ page }) => {
  await openEditorPage(page);
  const chosen = await page.evaluate(() => {
    if (getComputedStyle(document.documentElement).getPropertyValue("--chosen").trim() === "") throw new Error("no --chosen token");
    const node = document.createElement("span");
    node.style.color = "var(--chosen)";
    document.body.append(node);
    return getComputedStyle(node).color;
  });
  const [r, g, b] = chosen.match(/[\d.]+/g)?.map(Number) ?? [];
  expect([r, g]).toEqual([b, b]);
});
