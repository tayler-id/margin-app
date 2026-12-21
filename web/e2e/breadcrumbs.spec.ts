import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M24.16: the footer's left end shows the headings whose sections hold the caret. Each is a button
// that goes to its heading.

const filler = Array.from({ length: 40 }, (_, index) => `Filler line ${index + 1}.`).join("\n\n");
const note = ["# Harbour", "", "Intro.", "", "## Sizes", "", filler, "", "### Pier", "", "Forty metres.", "", "## Light", "", "Low.", ""].join("\n");

async function open(page: Page, text: string, caret: number, width = 760): Promise<() => Promise<string>> {
  await page.setViewportSize({ width, height: 600 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Harbour.md", epoch: 1, text, profile: "all", selection: { anchor: caret, head: caret } });
  await page.locator(".cm-line").first().waitFor();
  let last = text;
  return async () => {
    const flushed = (await receive(page, { type: "flush" })) as { text: string } | null;
    if (flushed) last = flushed.text;
    return last;
  };
}

const bar = (page: Page) => page.getByRole("navigation", { name: "Heading path" });
const crumbs = (page: Page) => bar(page).getByRole("button");

test("the footer shows the caret's heading path, outermost first, joined by arrows", async ({ page }) => {
  await open(page, note, note.indexOf("Forty"));
  await expect(crumbs(page)).toHaveText(["Harbour", "Sizes", "Pier"]);
  await expect(bar(page)).toHaveText("Harbour›Sizes›Pier");
  // The arrows are not read out, and the path is the footer's first thing, with the counts after it.
  expect(await bar(page).locator("[aria-hidden='true']").count()).toBe(2);
  const order = await page.locator(".counts").evaluate((footer) => [...footer.children].filter((child) => !(child as HTMLElement).hidden).map((child) => child.className || child.tagName));
  expect(order[0]).toBe("counts-path");
  // Each button's tooltip is its heading in full.
  expect(await crumbs(page).evaluateAll((buttons) => buttons.map((button) => button.getAttribute("title")))).toEqual(["Harbour", "Sizes", "Pier"]);
});

test("the path follows the caret, and is gone above the first heading", async ({ page }) => {
  await open(page, note, note.indexOf("Forty"));
  await expect(crumbs(page)).toHaveText(["Harbour", "Sizes", "Pier"]);
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Meta+ArrowDown");
  await expect(crumbs(page)).toHaveText(["Harbour", "Light"]);
  await page.keyboard.press("Meta+ArrowUp");
  await expect(crumbs(page)).toHaveText(["Harbour"]);
  await page.keyboard.type("Before\n\n");
  await page.keyboard.press("Meta+ArrowUp");
  await expect(bar(page)).toBeHidden();
});

test("with a selection the path is the caret's end of it", async ({ page }) => {
  await open(page, note, note.indexOf("Intro"));
  await expect(crumbs(page)).toHaveText(["Harbour"]);
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Shift+Meta+ArrowDown");
  await expect(crumbs(page)).toHaveText(["Harbour", "Light"]);
});

test("a click on an outer heading puts the caret at its end, with the heading at the editor's top", async ({ page }) => {
  const text = await open(page, note, note.indexOf("Forty"));
  await expect(crumbs(page)).toHaveText(["Harbour", "Sizes", "Pier"]);
  await crumbs(page).filter({ hasText: "Sizes" }).click();
  await expect(crumbs(page)).toHaveText(["Harbour", "Sizes"]);
  const place = await page.evaluate(() => {
    const scroller = document.querySelector(".cm-scroller");
    const line = [...document.querySelectorAll(".cm-line")].find((node) => node.textContent === "## Sizes");
    return scroller && line ? Math.round(line.getBoundingClientRect().top - scroller.getBoundingClientRect().top) : null;
  });
  expect(place === null ? "not drawn" : place >= 0 && place < 60 ? "near the top" : place).toBe("near the top");
  // The editor has the keys, and the caret is at the end of the heading's text.
  await page.keyboard.type("!");
  expect(await text()).toContain("## Sizes!\n");
});

test("in a note with no headings there is no path, for VoiceOver either", async ({ page }) => {
  await open(page, "Plain words, no headings.\n", 3);
  await expect(page.locator(".counts")).toContainText("4 words");
  // An empty bar has no height, so it would look hidden. The accessibility tree says whether it is.
  await expect(page.getByRole("navigation")).toHaveCount(0);
  await expect(bar(page)).toBeHidden();
});

test("the innermost heading is in the label color and the outer ones in the secondary color, with no outline", async ({ page }) => {
  await open(page, note, note.indexOf("Forty"));
  await expect(crumbs(page)).toHaveCount(3);
  const look = await bar(page).evaluate((nav) => {
    const token = (name: string) => {
      const probe = document.createElement("span");
      probe.style.color = `var(${name})`;
      nav.append(probe);
      const value = getComputedStyle(probe).color;
      probe.remove();
      return value;
    };
    const buttons = [...nav.querySelectorAll("button")];
    return {
      colors: buttons.map((button) => getComputedStyle(button).color),
      label: token("--label"),
      secondary: token("--secondary-label"),
      tertiary: token("--tertiary-label"),
      marks: [...nav.querySelectorAll("[aria-hidden='true']")].map((mark) => getComputedStyle(mark).color),
      sizes: buttons.map((button) => getComputedStyle(button).fontSize),
      edges: buttons.map((button) => `${getComputedStyle(button).borderTopStyle} ${getComputedStyle(button).outlineStyle}`),
    };
  });
  expect(look.colors).toEqual([look.secondary, look.secondary, look.label]);
  expect(look.marks).toEqual([look.tertiary, look.tertiary]);
  expect(look.sizes).toEqual(["11px", "11px", "11px"]);
  expect(look.edges).toEqual(["none none", "none none", "none none"]);
  // A button the keyboard reaches shows it with the label color and an underline, and no ring.
  await page.locator(".cm-content").focus();
  await page.keyboard.press("ArrowRight");
  const focused = await crumbs(page).first().evaluate((button) => {
    button.focus();
    const style = getComputedStyle(button);
    return { ring: style.outlineStyle, line: style.textDecorationLine, color: style.color };
  });
  expect(focused).toEqual({ ring: "none", line: "underline", color: look.label });
});

/** Each heading button's width, whether its text is whole, and the counts' lines, at the footer's width. */
const measure = (page: Page) =>
  page.locator(".counts").evaluate((footer) => {
    const nav = footer.querySelector(".counts-path");
    const buttons = [...footer.querySelectorAll(".counts-path button")];
    const counted = [...footer.children].find((child) => child.textContent?.includes("words"));
    if (!nav || !counted) throw new Error("the footer lacks a part");
    const words = document.createRange();
    words.selectNodeContents(counted);
    return {
      whole: buttons.map((button) => button.scrollWidth <= button.clientWidth + 1),
      widths: buttons.map((button) => Math.round(button.getBoundingClientRect().width)),
      room: Math.round(nav.getBoundingClientRect().width),
      clipped: buttons.map((button) => `${getComputedStyle(button).overflowX} ${getComputedStyle(button).textOverflow}`),
      countLines: new Set([...words.getClientRects()].map((rect) => Math.round(rect.top))).size,
      countWhole: counted.scrollWidth <= counted.clientWidth + 1,
      inside: footer.scrollWidth <= footer.clientWidth,
    };
  });

test("at the panel's width the outer headings shorten first, and the innermost and the counts stay whole", async ({ page }) => {
  const long = ["# The long history of the harbour and its trade", "", "## Everything about the sizes of things on the pier", "", "### Pier and posts", "", "Forty metres.", ""].join("\n");
  await open(page, long, long.indexOf("Forty"), 510);
  await expect(crumbs(page)).toHaveCount(3);
  // The counts are the whole note's.
  await expect(page.locator(".counts")).toContainText("23 words · 136 characters");
  const fits = await measure(page);
  expect({ whole: fits.whole, countLines: fits.countLines, countWhole: fits.countWhole, inside: fits.inside }).toEqual({ whole: [false, false, true], countLines: 1, countWhole: true, inside: true });
  // A shortened heading ends in an ellipsis and does not run into the next one.
  expect(fits.clipped).toEqual(["hidden ellipsis", "hidden ellipsis", "hidden ellipsis"]);
});

test("a long innermost heading takes at most half the path's room, and each outer one keeps two letters' width", async ({ page }) => {
  const long = ["# Harbour", "", "## Sizes", "", "### The pier, its posts, its rails, and every lamp along its length", "", "Forty metres.", ""].join("\n");
  await open(page, long, long.indexOf("Forty"), 510);
  await expect(crumbs(page)).toHaveCount(3);
  const fits = await measure(page);
  expect(fits.whole[2]).toBe(false);
  expect(fits.widths[2] ?? 0).toBeLessThanOrEqual(Math.ceil(fits.room / 2));
  // Two letters' width is 2 em of the footer's 11 px.
  expect(fits.widths.slice(0, 2).map((width) => width >= 22)).toEqual([true, true]);
});

test("six levels deep at the panel's width, each heading keeps two letters and the innermost ends inside the path", async ({ page }) => {
  const deep = ["# Harbour", "## Sizes", "### Posts", "#### Rails", "##### Lamps", "###### The pier, its posts, its rails, and every lamp along its length", "", "Forty metres.", ""].join("\n\n");
  await open(page, deep, deep.indexOf("Forty"), 510);
  await expect(crumbs(page)).toHaveCount(6);
  const fits = await measure(page);
  expect(fits.widths.map((width) => width >= 22)).toEqual([true, true, true, true, true, true]);
  const edges = await bar(page).evaluate((nav) => {
    const last = nav.querySelector("button:last-of-type");
    if (!last) throw new Error("no innermost heading");
    return { lastRight: Math.round(last.getBoundingClientRect().right), navRight: Math.round(nav.getBoundingClientRect().right) };
  });
  expect(edges.lastRight).toBeLessThanOrEqual(edges.navRight);
});

test("the path is hidden in preview mode, where no caret shows", async ({ page }) => {
  await open(page, note, note.indexOf("Forty"));
  await expect(crumbs(page)).toHaveCount(3);
  await receive(page, { type: "setMode", mode: "preview" });
  await expect(bar(page)).toBeHidden();
  await receive(page, { type: "setMode", mode: "split" });
  await expect(crumbs(page)).toHaveText(["Harbour", "Sizes", "Pier"]);
});
