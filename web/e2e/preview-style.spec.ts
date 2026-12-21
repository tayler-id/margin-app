import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// Computed styles that hold the preview to docs/SPEC.md's visual rules, in light and dark.

const note = [
  "Text with [a link](https://example.com), ==marked words== and $x^2$.",
  "",
  "```js",
  "const answer = 42;",
  "```",
  "",
  "> [!WARNING]",
  "> Mind the step.",
  "",
  "| Left | Right |",
  "|:-----|------:|",
  "| a | 42 |",
  "",
].join("\n");

async function openPreview(page: Page, scheme: "light" | "dark"): Promise<void> {
  await page.emulateMedia({ colorScheme: scheme });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Style.md", epoch: 1, text: note, profile: "all" });
  await receive(page, { type: "setMode", mode: "preview" });
  await expect(page.locator("article.preview .katex")).toHaveCount(1, { timeout: 5000 });
  await expect(page.locator("article.preview pre.shiki")).toHaveCount(1, { timeout: 10000 });
}

function styles(page: Page) {
  return page.evaluate(() => {
    const one = (selector: string) => {
      const element = document.querySelector(selector);
      if (!element) throw new Error(`no ${selector}`);
      return element;
    };
    const style = (selector: string) => getComputedStyle(one(selector));
    const token = one("pre.shiki span[style*='--shiki-dark']") as HTMLElement;
    const mathml = one("article.preview .katex-mathml").getBoundingClientRect();
    const callout = style("article.preview .callout");
    return {
      text: style("article.preview p").color,
      link: style("article.preview p a").color,
      linkUnderline: style("article.preview p a").textDecorationLine,
      mark: style("article.preview mark").backgroundColor,
      mathmlArea: Math.round(mathml.width * mathml.height),
      token: getComputedStyle(token).color,
      tokenLight: token.style.color,
      tokenDark: token.style.getPropertyValue("--shiki-dark"),
      rightCell: style("article.preview td:last-child").textAlign,
      // Highlighting carries meaning by weight and shade, so every token's color is a grey.
      colorfulTokens: [...document.querySelectorAll("pre.shiki span")]
        .map((span) => getComputedStyle(span).color)
        .filter((color) => {
          const [r, g, b] = (/\d+(\.\d+)?/g.exec(color) ? color.match(/\d+(\.\d+)?/g) ?? [] : []).map(Number);
          return !(r === g && g === b);
        }),
      calloutBorder: callout.borderTopColor,
      calloutFill: callout.backgroundColor,
      hairline: (() => {
        // WebKit writes the custom property as hex, so the token is read as a computed color.
        const probe = document.createElement("span");
        probe.style.color = "var(--hairline)";
        document.body.append(probe);
        const color = getComputedStyle(probe).color;
        probe.remove();
        return color;
      })(),
    };
  });
}

/** `#rrggbb` or `rgb(...)` as an `rgb(r, g, b)` string, as getComputedStyle writes colors. */
function rgb(color: string): string {
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color.trim());
  return hex ? `rgb(${parseInt(hex[1] ?? "0", 16)}, ${parseInt(hex[2] ?? "0", 16)}, ${parseInt(hex[3] ?? "0", 16)})` : color.trim();
}

for (const scheme of ["light", "dark"] as const) {
  test(`in ${scheme} mode, links are text-colored and underlined, marks sit on a neutral surface, math shows once, code takes its ${scheme} theme, callouts keep a hairline with no fill, table columns keep their alignment, and code is highlighted in greys`, async ({ page }) => {
    await openPreview(page, scheme);
    const s = await styles(page);
    expect(s.link).toBe(s.text);
    expect(s.linkUnderline).toBe("underline");
    expect(s.mark).toMatch(/^rgba\((0, 0, 0|255, 255, 255), 0\.\d+\)$/);
    expect(s.mathmlArea).toBeLessThanOrEqual(1);
    expect(rgb(s.token)).toBe(rgb(scheme === "dark" ? s.tokenDark : s.tokenLight));
    expect(s.calloutBorder.replace(/\s/g, "")).toBe(s.hairline.replace(/\s/g, ""));
    expect(s.calloutFill).toBe("rgba(0, 0, 0, 0)");
    // WebKit maps align="right" to its own -webkit-right.
    expect(s.rightCell).toMatch(/^(-webkit-)?right$/);
    expect(s.colorfulTokens).toEqual([]);
  });
}

test("printing shows only the preview, black on white with light code colors, even from split mode in dark appearance", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Style.md", epoch: 1, text: note, profile: "all" });
  await receive(page, { type: "setMode", mode: "split" });
  await expect(page.locator("article.preview pre.shiki")).toHaveCount(1, { timeout: 10000 });
  await page.emulateMedia({ media: "print", colorScheme: "dark" });
  const printed = await page.evaluate(() => {
    const style = (selector: string) => {
      const element = document.querySelector(selector);
      if (!element) throw new Error(`no ${selector}`);
      return getComputedStyle(element);
    };
    const token = document.querySelector<HTMLElement>("pre.shiki span[style*='--shiki-dark']");
    if (!token) throw new Error("no highlighted token");
    const probe = document.createElement("span");
    probe.style.color = token.style.color;
    document.body.append(probe);
    const light = getComputedStyle(probe).color;
    probe.remove();
    return {
      editor: style(".cm-editor").display,
      preview: style("article.preview").display,
      text: style("article.preview p").color,
      border: style("article.preview").borderLeftWidth,
      page: style("body").backgroundColor,
      codeIsLight: getComputedStyle(token).color === light,
    };
  });
  expect(printed).toEqual({ editor: "none", preview: "block", text: "rgb(0, 0, 0)", border: "0px", page: "rgb(255, 255, 255)", codeIsLight: true });
});
