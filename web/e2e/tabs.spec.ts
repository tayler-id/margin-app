import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

// M24.17: tabs. The page keeps the row and asks native for a tab's note, and native answers with
// openDocument, which this spec sends itself.

let epoch = 1;

async function open(page: Page, ids: string[] = ["Harbour.md", "Beta.md", "Gamma.md"], width = 760): Promise<void> {
  epoch = 1;
  await page.setViewportSize({ width, height: 600 });
  await openEditorPage(page, { noteIds: ids });
  await show(page, ids[0] ?? "Harbour.md");
  await page.locator(".cm-content").focus();
}

/** What native does when it opens a note: it sends the note to the page. */
async function show(page: Page, id: string): Promise<void> {
  epoch += 1;
  await receive(page, { type: "openDocument", id, epoch, text: `# ${id.replace(/\.md$/, "")}\n\nWords.\n`, profile: "all" });
}

const row = (page: Page) => page.getByRole("tablist", { name: "Tabs" });
/** Each tab's title. A tab's name for VoiceOver is its title too, and its close button is named apart. */
const tabs = (page: Page) => row(page).getByRole("tab");
const current = (page: Page) => row(page).getByRole("tab", { selected: true });
/** Each tab's name, which is its title. */
const names = (page: Page) => tabs(page).evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-label")));
/** The notes the page asked native to open, in order. */
const asked = async (page: Page) =>
  ((await sent(page)) as { type: string; id?: string }[]).filter(({ type }) => type === "openNote").map(({ id }) => id);

test("one note has no tab row, and New Tab makes a second tab and asks native for a blank note to fill it", async ({ page }) => {
  await open(page);
  await expect(page.getByRole("tablist")).toHaveCount(0);
  await page.keyboard.press("Meta+t");
  await expect.poll(() => names(page)).toEqual(["Harbour", "Harbour"]);
  await expect(current(page)).toHaveCount(1);
  expect(await tabs(page).evaluateAll((nodes) => nodes.map((node) => node.getAttribute("aria-selected")))).toEqual(["false", "true"]);
  // M41.F6, from the owner on 2026-11-20: the new tab is a blank note, which native makes and opens.
  expect(((await sent(page)) as { type: string }[]).filter(({ type }) => type === "newBlankNote")).toEqual([{ type: "newBlankNote" }]);
  expect(await asked(page)).toEqual([]);
  await show(page, "Untitled.md");
  await expect.poll(() => names(page)).toEqual(["Harbour", "Untitled"]);
  await expect(current(page)).toHaveAttribute("aria-label", "Untitled");
});

test("with no note open, New Tab still asks native for a blank note", async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 600 });
  await openEditorPage(page, { noteIds: [] });
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Meta+t");
  await expect.poll(async () => ((await sent(page)) as { type: string }[]).filter(({ type }) => type === "newBlankNote").length).toBe(1);
  await expect(page.getByRole("tablist")).toHaveCount(0);
});

test("the next note opened fills the new tab, and a click on a tab asks native for its note", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Meta+t");
  await show(page, "Beta.md");
  await expect.poll(() => names(page)).toEqual(["Harbour", "Beta"]);
  await expect(current(page)).toHaveAttribute("aria-label", "Beta");
  await tabs(page).first().click();
  expect(await asked(page)).toEqual(["Harbour.md"]);
  // The editor keeps the keys through the click.
  await expect(page.locator(".cm-content")).toBeFocused();
  await expect(current(page)).toHaveAttribute("aria-label", "Harbour");
  // Opening a note another tab holds goes to that tab.
  await show(page, "Beta.md");
  await expect.poll(() => names(page)).toEqual(["Harbour", "Beta"]);
  await expect(current(page)).toHaveAttribute("aria-label", "Beta");
});

test("Next Tab and Previous Tab go round the row", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Meta+t");
  await show(page, "Beta.md");
  await page.keyboard.press("Meta+t");
  await show(page, "Gamma.md");
  await expect.poll(() => names(page)).toEqual(["Harbour", "Beta", "Gamma"]);
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Shift+Meta+BracketRight");
  await expect(current(page)).toHaveAttribute("aria-label", "Harbour");
  await show(page, "Harbour.md");
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Shift+Meta+BracketLeft");
  await expect(current(page)).toHaveAttribute("aria-label", "Gamma");
  expect(await asked(page)).toEqual(["Harbour.md", "Gamma.md"]);
});

test("Close Tab closes the current tab and opens the one before it, and the row goes with the last but one", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Meta+t");
  await show(page, "Beta.md");
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Shift+Meta+w");
  expect(await asked(page)).toEqual(["Harbour.md"]);
  await show(page, "Harbour.md");
  await expect(page.getByRole("tablist")).toHaveCount(0);
  // The last tab stays.
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Shift+Meta+w");
  expect(await asked(page)).toEqual(["Harbour.md"]);
});

test("a tab's close button closes that tab only", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Meta+t");
  await show(page, "Beta.md");
  await page.keyboard.press("Meta+t");
  await show(page, "Gamma.md");
  // The click is the close button's alone: the tab that takes the closed one's place is not chosen.
  await expect(row(page).getByRole("button", { name: "Close Harbour" })).toBeVisible();
  await row(page).getByRole("button", { name: "Close Harbour" }).click();
  await expect.poll(() => names(page)).toEqual(["Beta", "Gamma"]);
  await expect(current(page)).toHaveAttribute("aria-label", "Gamma");
  await expect(row(page).getByRole("button", { name: "Close Beta" })).toBeVisible();
  await row(page).getByRole("button", { name: "Close Beta" }).click();
  await expect(page.getByRole("tablist")).toHaveCount(0);
  expect(await asked(page)).toEqual([]);
  await expect(page.locator(".cm-content")).toBeFocused();
});

test("a renamed note keeps its tab under its new title, and a tab whose note is gone closes", async ({ page }) => {
  // The notes native lists once the folder changes: the renamed one under its new name, and no Beta.md.
  await open(page, ["Harbour.md", "Gamma.md", "Work/Port.md"]);
  await page.keyboard.press("Meta+t");
  await show(page, "Beta.md");
  await page.keyboard.press("Meta+t");
  await show(page, "Gamma.md");
  await receive(page, { type: "noteMoved", from: "Harbour.md", to: "Work/Port.md" });
  await expect.poll(() => names(page)).toEqual(["Port", "Beta", "Gamma"]);
  // Beta.md is not among the notes native lists, so its tab closes once the folder changes.
  await receive(page, { type: "notesChanged" });
  await expect.poll(() => names(page)).toEqual(["Port", "Gamma"]);
  await expect(current(page)).toHaveAttribute("aria-label", "Gamma");
});

test("a banner about the open note sits under the tab row", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Meta+t");
  epoch += 1;
  await receive(page, { type: "openDocument", id: "Beta.md", epoch, text: "# Beta\n", profile: "all", readOnly: "This file is locked." });
  await expect(page.locator(".banner")).toHaveText("This file is locked.");
  const order = await page.evaluate(() => {
    const list = document.querySelector("[role='tablist']");
    const banner = document.querySelector(".banner");
    if (!list || !banner) return "missing";
    return list.compareDocumentPosition(banner) & Node.DOCUMENT_POSITION_FOLLOWING ? "under" : "over";
  });
  expect(order).toBe("under");
});

test("the current tab is on the neutral chosen surface in the label color, with one hairline under the row and no accent", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Meta+t");
  await show(page, "Beta.md");
  await expect(tabs(page)).toHaveCount(2);
  const look = await row(page).evaluate((list) => {
    const token = (name: string, property: "color" | "backgroundColor") => {
      const probe = document.createElement("span");
      probe.style[property] = `var(${name})`;
      list.append(probe);
      const value = getComputedStyle(probe)[property];
      probe.remove();
      return value;
    };
    const [first, second] = [...list.querySelectorAll("[role='tab']")];
    if (!first || !second) throw new Error("no tabs");
    const style = (node: Element) => getComputedStyle(node);
    return {
      other: [style(first).color, style(first).backgroundColor],
      current: [style(second).color, style(second).backgroundColor],
      label: token("--label", "color"),
      secondary: token("--secondary-label", "color"),
      chosen: token("--chosen", "backgroundColor"),
      row: `${style(list).borderBottomWidth} ${style(list).borderBottomStyle} ${style(list).borderBottomColor}`,
      hairline: `1px solid ${token("--hairline", "color")}`,
      edges: [first, second].map((tab) => `${style(tab).borderTopStyle} ${style(tab).outlineStyle}`),
    };
  });
  expect(look.current).toEqual([look.label, look.chosen]);
  expect(look.other).toEqual([look.secondary, "rgba(0, 0, 0, 0)"]);
  expect(look.row).toBe(look.hairline);
  expect(look.edges).toEqual(["none none", "none none"]);
});

test("at the panel's width, many tabs shorten with an ellipsis and stay inside the row", async ({ page }) => {
  const ids = ["The long history of the harbour.md", "Everything about the pier.md", "Notes on the lamps along it.md", "Measurements of the posts.md", "The trade that came through.md"];
  await open(page, ids, 510);
  for (const id of ids.slice(1)) {
    await page.keyboard.press("Meta+t");
    await show(page, id);
    await page.locator(".cm-content").focus();
  }
  await expect(tabs(page)).toHaveCount(5);
  const fits = await row(page).evaluate((list) => ({
    inside: list.scrollWidth <= list.clientWidth,
    cut: [...list.querySelectorAll(".tab-title")].map((title) => title.scrollWidth > title.clientWidth),
    clipped: [...new Set([...list.querySelectorAll(".tab-title")].map((title) => `${getComputedStyle(title).overflowX} ${getComputedStyle(title).textOverflow}`))],
    titles: [...list.querySelectorAll("[role='tab']")].map((tab) => tab.getAttribute("title")),
  }));
  expect(fits).toEqual({ inside: true, cut: [true, true, true, true, true], clipped: ["hidden ellipsis"], titles: ["The long history of the harbour", "Everything about the pier", "Notes on the lamps along it", "Measurements of the posts", "The trade that came through"] });
});

test("the four tab commands are in the palette with their keys, and in the shortcut sheet under Window", async ({ page }) => {
  await open(page);
  const palette = page.getByRole("combobox", { name: "Command" });
  for (const [title, keys] of [["New Tab", ["⌘", "T"]], ["Close Tab", ["⇧", "⌘", "W"]], ["Next Tab", ["⇧", "⌘", "]"]], ["Previous Tab", ["⇧", "⌘", "["]]] as const) {
    await receive(page, { type: "showPalette" });
    await palette.fill(title);
    const first = page.locator(".palette-row").first();
    await expect(first.locator(".palette-title")).toHaveText(title);
    await expect(first.locator(".keycap")).toHaveText([...keys]);
    await page.keyboard.press("Escape");
  }
  await page.locator(".cm-content").focus();
  await receive(page, { type: "commands", list: [] });
  await receive(page, { type: "showShortcuts" });
  const window = page.getByRole("dialog", { name: "Keyboard Shortcuts" }).locator("section").filter({ has: page.locator("h3", { hasText: /^Window$/ }) });
  await expect(window.locator(".sheet-row")).toHaveText(["New Tab⌘T", "Close Tab⇧⌘W", "Next Tab⇧⌘]", "Previous Tab⇧⌘["]);
});
