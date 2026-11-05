import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// SPEC "Editor typography", marks shown (U14).
const words = "several more words so that this item has to wrap onto a second row at this width";
const text = [
  "# One",
  "",
  "## Two",
  "",
  "### Three",
  "",
  "##",
  "",
  "Title",
  "===",
  "",
  "Body line",
  "",
  `- Bullet item with **bold** and ${words}`,
  `- [ ] Task item with ${words}`,
  `  Continued line with ${words}`,
  `1. Numbered item with ${words}`,
  "",
  "Some `code` here",
  "",
  "```js",
  "const first = 1;",
  "",
  "const last = 2;",
  "```",
  "",
  "> Quoted text",
  "",
  "[Link text](https://example.com)",
  "",
].join("\n");

async function open(page: Page, width = 640, note = text, height = 1400): Promise<void> {
  await page.setViewportSize({ width, height });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 1, text: note, profile: "all" });
}

/** The first text node holding `words`, as the rows it draws on. Throws when nothing matches. */
async function rows(page: Page, words: string): Promise<{ left: number; right: number; top: number }[]> {
  return page.evaluate((target) => {
    const content = document.querySelector(".cm-content");
    if (!content) throw new Error("no .cm-content");
    const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = node.textContent?.indexOf(target) ?? -1;
      if (at < 0) continue;
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + target.length);
      return [...range.getClientRects()].map(({ left, right, top }) => ({ left, right, top }));
    }
    throw new Error(`no text ${target}`);
  }, words);
}

const firstLeft = async (page: Page, words: string) => {
  const found = await rows(page, words);
  const first = found[0];
  if (!first) throw new Error(`no rows for ${words}`);
  return first.left;
};

/** The element that directly holds `words`, with the styles the rules name. */
async function styleOf(page: Page, words: string) {
  return page.evaluate((target) => {
    const content = document.querySelector(".cm-content");
    if (!content) throw new Error("no .cm-content");
    const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent?.includes(target)) continue;
      const element = node.parentElement;
      if (!element) throw new Error("a text node with no parent");
      const style = getComputedStyle(element);
      return {
        color: style.color,
        size: style.fontSize,
        family: style.fontFamily,
        decoration: style.textDecorationLine,
        decorationColor: style.textDecorationColor,
        thickness: style.textDecorationThickness,
        offset: style.textUnderlineOffset,
      };
    }
    throw new Error(`no text ${target}`);
  }, words);
}

/** A token's computed color, read from a probe element so a test can name the token. */
const token = (page: Page, name: string) =>
  page.evaluate((variable) => {
    const probe = document.createElement("span");
    probe.style.color = `var(${variable})`;
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  }, name);

const line = (page: Page, words: string) => page.locator(".cm-line", { hasText: words }).first();

const surface = (page: Page, words: string) =>
  line(page, words).evaluate((node) => {
    const style = getComputedStyle(node);
    return {
      background: style.backgroundColor,
      radii: [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius],
    };
  });

test("a heading's text starts on the body's left edge, with its marks hanging in the margin", async ({ page }) => {
  await open(page);
  const body = await firstLeft(page, "Body line");
  for (const heading of ["One", "Two", "Three"]) expect(await firstLeft(page, heading)).toBeCloseTo(body, 1);
});

test("heading marks end where the text starts, one space away, in the tertiary color", async ({ page }) => {
  await open(page);
  const text = await firstLeft(page, "Two");
  const marks = page.locator(".cm-heading-mark", { hasText: "##" }).first();
  const box = await marks.evaluate((node) => {
    const { right } = node.getBoundingClientRect();
    return { right, color: getComputedStyle(node).color, weight: getComputedStyle(node).fontWeight };
  });
  expect(box.right).toBeCloseTo(text, 1);
  expect(box.weight).toBe("400");
  expect(await styleOf(page, "##").then(({ color }) => color)).toBe(await token(page, "--tertiary-label"));
});

test("the marks of H1 to H3 stay inside the editor at the narrowest margin", async ({ page }) => {
  await open(page, 512);
  const editor = await page.locator(".cm-scroller").evaluate((node) => node.getBoundingClientRect().left);
  const marks = await page.locator(".cm-heading-mark").evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().left));
  expect(marks.length).toBe(3);
  for (const left of marks) expect(left).toBeGreaterThanOrEqual(editor);
});

test("a heading with no text keeps its marks in the line, so the line keeps its height", async ({ page }) => {
  await open(page);
  const bare = page.locator(".cm-line.cm-heading", { hasText: /^##$/ });
  expect(await bare.evaluate((node) => node.getBoundingClientRect().height)).toBeGreaterThan(15);
  expect(await bare.locator(".cm-heading-mark").count()).toBe(0);
});

test("a Setext heading's text stays on the left edge with no hanging marks", async ({ page }) => {
  await open(page);
  expect(await firstLeft(page, "Title")).toBeCloseTo(await firstLeft(page, "Body line"), 1);
  expect(await page.locator(".cm-heading-mark", { hasText: "=" }).count()).toBe(0);
});

for (const [item, opening] of [
  ["a bullet item that holds bold text", "Bullet item"],
  ["a task item", "Task item"],
  ["a numbered item", "Numbered item"],
  ["a continued line", "Continued line"],
] as const) {
  test(`${item} wraps under its text, not under its marker`, async ({ page }) => {
    await open(page);
    const start = await firstLeft(page, opening);
    const wrapped = await rows(page, words);
    const tops = new Set(wrapped.map(({ top }) => top));
    expect(tops.size).toBeGreaterThan(1);
    const last = wrapped.at(-1);
    if (!last) throw new Error("no rows");
    const lines = await page.locator(".cm-line", { hasText: opening }).first().evaluate((node, target) => {
      const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
      for (let at = walker.nextNode(); at; at = walker.nextNode()) {
        const from = at.textContent?.indexOf(target) ?? -1;
        if (from < 0) continue;
        const range = document.createRange();
        range.setStart(at, from);
        range.setEnd(at, from + target.length);
        return [...range.getClientRects()].map(({ left }) => left);
      }
      throw new Error("no wrapped text");
    }, words);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.at(-1)).toBeCloseTo(start, 1);
  });
}

test("a search term inside a list item leaves its text in one piece", async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 1400 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 1, text, profile: "all", highlightTerms: ["several"] });
  await expect(page.locator(".cm-search-term").first()).toHaveText("several");
  const item = line(page, "Bullet item");
  expect(await item.locator(".cm-list-text").count()).toBe(1);
  expect(await item.locator(".cm-list-text .cm-search-term").count()).toBe(1);
});

test("the text after bold in a list item stays on the same first row", async ({ page }) => {
  await open(page);
  const [bold] = await rows(page, "bold");
  const [before] = await rows(page, "Bullet item with");
  if (!bold || !before) throw new Error("no rows");
  expect(bold.top).toBeCloseTo(before.top, 0);
  expect(bold.left).toBeGreaterThan(before.right - 1);
});

for (const [scheme, fill] of [
  ["light", "rgba(0, 0, 0, 0.05)"],
  ["dark", "rgba(255, 255, 255, 0.08)"],
] as const) {
  test(`inline code sits on the ${scheme} surface in the monospaced font at 0.9 em`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await open(page);
    const code = page.locator(".cm-inline-code").first();
    const read = await code.evaluate((node) => {
      const style = getComputedStyle(node);
      return { background: style.backgroundColor, radius: style.borderTopLeftRadius, left: style.paddingLeft, right: style.paddingRight };
    });
    expect(read).toEqual({ background: fill, radius: "4px", left: "3px", right: "3px" });
    const inner = await styleOf(page, "code");
    expect(inner.size).toBe("13.5px");
    expect(inner.family).toContain("ui-monospace");
    expect(await styleOf(page, "`").then(({ color }) => color)).toBe(await token(page, "--tertiary-label"));
  });

  test(`a fenced block's lines share the ${scheme} surface with rounded ends`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await open(page);
    expect(await surface(page, "```js")).toEqual({ background: fill, radii: ["6px", "6px", "0px", "0px"] });
    expect(await surface(page, "const first")).toEqual({ background: fill, radii: ["0px", "0px", "0px", "0px"] });
    const blank = page.locator(".cm-line.cm-code-line", { hasText: /^$/ });
    expect(await blank.evaluate((node) => getComputedStyle(node).backgroundColor)).toBe(fill);
    expect(await surface(page, "const last")).toEqual({ background: fill, radii: ["0px", "0px", "0px", "0px"] });
    const closing = page.locator(".cm-line.cm-code-line").last();
    expect(await closing.textContent()).toBe("```");
    expect(await closing.evaluate((node) => getComputedStyle(node).borderBottomLeftRadius)).toBe("6px");
    expect(await closing.evaluate((node) => getComputedStyle(node).borderTopLeftRadius)).toBe("0px");
  });
}

test("fence lines are 0.85 em in the tertiary color and code lines are monospaced at 0.9 em", async ({ page }) => {
  await open(page);
  const fence = await line(page, "```js").evaluate((node) => ({ size: getComputedStyle(node).fontSize, color: getComputedStyle(node).color }));
  expect(fence).toEqual({ size: "12.75px", color: await token(page, "--tertiary-label") });
  const code = await line(page, "const first").evaluate((node) => ({ size: getComputedStyle(node).fontSize, family: getComputedStyle(node).fontFamily }));
  expect(code.size).toBe("13.5px");
  expect(code.family).toContain("ui-monospace");
  const closing = page.locator(".cm-line.cm-code-line").last();
  expect(await closing.evaluate((node) => getComputedStyle(node).fontSize)).toBe("12.75px");
});

test("an unclosed fence rounds its last line and keeps that line at code size", async ({ page }) => {
  await open(page, 640, "```\nconst open = 1;");
  const last = line(page, "const open");
  expect(await last.evaluate((node) => ({ radius: getComputedStyle(node).borderBottomLeftRadius, size: getComputedStyle(node).fontSize }))).toEqual({ radius: "6px", size: "13.5px" });
});

test("a one-line fence rounds all four corners", async ({ page }) => {
  await open(page, 640, "```");
  expect((await surface(page, "```")).radii).toEqual(["6px", "6px", "6px", "6px"]);
});

test("an indented code line is monospaced at 0.9 em with no surface", async ({ page }) => {
  await open(page, 640, "Before\n\n    indented code\n");
  const read = await line(page, "indented code").evaluate((node) => {
    const style = getComputedStyle(node);
    return { size: style.fontSize, family: style.fontFamily, background: style.backgroundColor };
  });
  expect(read.size).toBe("13.5px");
  expect(read.family).toContain("ui-monospace");
  expect(read.background).toBe("rgba(0, 0, 0, 0)");
});

test("a fence that starts above the viewport still fills the lines in view, and ends on its closing line", async ({ page }) => {
  const body = Array.from({ length: 400 }, (_, at) => `line ${at}`).join("\n");
  await open(page, 640, `\`\`\`\n${body}\n\`\`\`\n\nAfter`, 300);
  await page.locator(".cm-scroller").evaluate((node) => {
    node.scrollTop = node.scrollHeight;
  });
  const closing = page.locator(".cm-line.cm-code-last");
  await closing.waitFor();
  expect(await closing.textContent()).toBe("```");
  const inView = page.locator(".cm-line", { hasText: "line 399" });
  expect(await inView.evaluate((node) => getComputedStyle(node).backgroundColor)).toBe("rgba(0, 0, 0, 0.05)");
  expect(await page.locator(".cm-code-first").count()).toBe(0);
});

test("a line with two list markers hangs once, under the text", async ({ page }) => {
  await open(page, 640, `- - Doubled item with ${words}\n`);
  expect(await page.locator(".cm-list-text").count()).toBe(1);
  expect(await page.locator(".cm-list-marker").textContent()).toBe("- - ");
});

test("a quote's text is secondary and its mark is tertiary", async ({ page }) => {
  await open(page);
  expect((await styleOf(page, "Quoted text")).color).toBe(await token(page, "--secondary-label"));
  expect((await styleOf(page, ">")).color).toBe(await token(page, "--tertiary-label"));
});

test("link text is the label color over a 1 px tertiary underline offset 2 px, and its URL is tertiary", async ({ page }) => {
  await open(page);
  const link = await styleOf(page, "Link text");
  expect(link.color).toBe(await token(page, "--label"));
  expect(link.decoration).toBe("underline");
  expect(link.decorationColor).toBe(await token(page, "--tertiary-label"));
  expect(link.thickness).toBe("1px");
  expect(link.offset).toBe("2px");
  const url = await styleOf(page, "https://example.com");
  expect(url.color).toBe(await token(page, "--tertiary-label"));
  expect(url.decoration).toBe("none");
});

test("a link's brackets carry no underline, though the link's class reaches them", async ({ page }) => {
  await open(page);
  const bracket = line(page, "Link text").locator("span", { hasText: /^\[$/ }).first();
  const read = await bracket.evaluate((node) => ({ line: getComputedStyle(node).textDecorationLine, color: getComputedStyle(node).color }));
  expect(read).toEqual({ line: "none", color: await token(page, "--tertiary-label") });
});

/** Where the page's rows put `words`, as a point to click, a pixel inside its left edge. */
async function pointAt(page: Page, words: string, row = 0) {
  const found = await rows(page, words);
  const rect = found[row];
  if (!rect) throw new Error(`no row ${row} for ${words}`);
  return { x: rect.left + 1, y: rect.top + 8 };
}

test("a click on a list item's wrapped row puts the caret there", async ({ page }) => {
  await open(page);
  const found = await rows(page, words);
  const wrappedTop = found.at(-1)?.top;
  if (wrappedTop === undefined) throw new Error("no rows");
  const { left } = found.at(-1) ?? { left: 0 };
  await page.mouse.click(left + 1, wrappedTop + 8);
  await page.keyboard.type("Z");
  const edited = await line(page, "Bullet item").textContent();
  expect(edited).toContain("Z");
  expect(edited?.startsWith("- Bullet item with **bold** and several")).toBe(true);
  expect(edited?.replace("Z", "")).toBe(`- Bullet item with **bold** and ${words}`);
});

test("the down arrow moves through a list item's rows before it leaves the line", async ({ page }) => {
  await open(page);
  const start = await pointAt(page, "Numbered item");
  await page.mouse.click(start.x, start.y);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.type("Z");
  const edited = await line(page, "Numbered item").textContent();
  expect(edited?.replace("Z", "")).toBe(`1. Numbered item with ${words}`);
  expect(edited?.indexOf("Z")).toBeGreaterThan("1. Numbered item".length);
});

test("a click on hanging marks edits them, so a third # makes an H3", async ({ page }) => {
  await open(page);
  const marks = await rows(page, "##");
  const first = marks[0];
  if (!first) throw new Error("no marks");
  await page.mouse.click(first.left + 1, first.top + 8);
  await page.keyboard.type("#");
  const heading = page.locator(".cm-line", { hasText: "Two" }).first();
  expect(await heading.textContent()).toBe("### Two");
  expect(await heading.getAttribute("class")).toContain("cm-heading-3");
});

test("typing past a bare heading's marks hangs them", async ({ page }) => {
  await open(page);
  const bare = page.locator(".cm-line.cm-heading", { hasText: /^##$/ });
  await bare.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Typed");
  const heading = page.locator(".cm-line", { hasText: "Typed" }).first();
  expect(await heading.locator(".cm-heading-mark").count()).toBe(1);
  expect(await firstLeft(page, "Typed")).toBeCloseTo(await firstLeft(page, "Body line"), 1);
});

test("marks stay in the text, so the note saves exactly what was opened", async ({ page }) => {
  await open(page);
  const copied = await page.evaluate(() => document.querySelector(".cm-content")?.textContent ?? "");
  for (const mark of ["## ", "- ", "- [ ] ", "```js", "> "]) expect(copied).toContain(mark);
});
