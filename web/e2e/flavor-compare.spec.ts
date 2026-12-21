import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M24.9: Compare flavors lists what each other flavor reads differently in the note, names the
// features behind it, and can write the flavor into the note.

// Line 1 a heading, 3 a wikilink and a highlight, 5 and 6 a callout with a title, 8 a task, 10 and 11 two lines of one paragraph.
const note = "# Title\n\nSee [[Other note]] and ==this==.\n\n> [!tip] A tip\n> body\n\n- [ ] task\n\none\ntwo\n";

async function open(page: Page, text: string, extra: Record<string, unknown> = {}, width = 760): Promise<() => Promise<string | null>> {
  await page.setViewportSize({ width, height: 640 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Flavors.md", epoch: 1, text, profile: "all", ...extra });
  await page.locator(".cm-line").first().waitFor();
  await page.locator(".cm-content").focus();
  return async () => ((await receive(page, { type: "flush" })) as { text: string } | null)?.text ?? null;
}

async function runCommand(page: Page): Promise<void> {
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("Compare flavors");
  await page.keyboard.press("Enter");
}

async function showList(page: Page): Promise<void> {
  await runCommand(page);
  await expect(page.getByRole("combobox", { name: "Filter flavors" })).toBeVisible();
}

const list = (page: Page) => page.getByRole("listbox", { name: "Flavors" });
const rows = (page: Page) => list(page).getByRole("option");
// A row's own text is the line that has no class name of its own.
const names = ':scope > div[class=""]';
const features = (page: Page) => page.locator(".cm-flavor-features > div");
const use = (page: Page) => page.getByRole("button", { name: "Use for this note" });

test("the list has a row for each other flavor with what it reads differently, and names the note's own", async ({ page }) => {
  await open(page, note);
  await showList(page);
  await expect(rows(page).locator(names)).toHaveText(["CommonMark", "GitHub", "Obsidian", "Pandoc", "MultiMarkdown"]);
  await expect(rows(page).locator(".cm-list-detail")).toHaveText([
    "4 places in this note read differently. The first is on line 1.",
    "2 places in this note read differently. The first is on line 3.",
    "1 place in this note reads differently. It is on line 10.",
    "2 places in this note read differently. The first is on line 3.",
    "3 places in this note read differently. The first is on line 3.",
  ]);
  await expect(page.locator(".cm-outline-empty")).toHaveText("This note is read as All.");
  // With the first flavor's five features under it, the two flavors after it are still in view whole.
  const inView = await list(page).evaluate((box) => {
    const { top, bottom } = box.getBoundingClientRect();
    return [...box.children].map((item) => item.getBoundingClientRect()).map((row) => row.top >= top - 0.5 && row.bottom <= bottom + 0.5);
  });
  expect(inView).toEqual([true, true, true, false, false]);
});

test("under the chosen flavor the list names each feature behind its places, and follows the arrow keys", async ({ page }) => {
  // The panel's own width, where a feature's line is longer than the list is wide.
  await open(page, note, {}, 510);
  await showList(page);
  await expect(features(page)).toHaveText([
    "Task lists: 1 place, on line 8. CommonMark does not read it.",
    "Callouts, foldable: 1 place, on line 5. CommonMark does not read it.",
    "Wikilinks and embeds: 1 place, on line 3. CommonMark does not read it.",
    "Highlight: 1 place, on line 3. CommonMark does not read it.",
    "Heading anchors: 1 place, on line 1. CommonMark does not read it.",
  ]);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(features(page)).toHaveText(["Hard line breaks on single newline: 1 place, on line 10. Obsidian reads it and All does not."]);
  // The features are under the chosen row and nowhere else.
  expect(await rows(page).evaluateAll((items) => items.map((item) => item.querySelector(".cm-flavor-features") !== null))).toEqual([false, false, true, false, false]);
  // The line wraps inside its row and none of it is cut off.
  const fit = await rows(page).nth(2).evaluate((item) => ({ cut: item.scrollWidth > item.clientWidth, rows: Math.round((item.querySelector(".cm-flavor-features > div")?.getBoundingClientRect().height ?? 0) / 15) }));
  expect(fit).toEqual({ cut: false, rows: 2 });
});

test("a row goes to the first place that flavor reads differently", async ({ page }) => {
  const text = await open(page, note, { selection: { anchor: 0, head: 0 } });
  await showList(page);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(list(page)).toHaveCount(0);
  await page.keyboard.type("!");
  expect(await text()).toBe(note.replace("one\ntwo", "!one\ntwo"));
});

test("Use for this note writes the flavor into the front matter as one step, and the note is then read as it", async ({ page }) => {
  const text = await open(page, note, { selection: { anchor: 0, head: 0 } });
  await showList(page);
  // CommonMark shows front matter as text, so a note cannot be set to it this way.
  await expect(use(page)).toHaveCount(0);
  await page.keyboard.press("Meta+Enter");
  await expect(list(page)).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await expect(use(page)).toHaveText("Use for this note ⌘↩");
  await page.keyboard.press("Meta+Enter");
  await expect(list(page)).toHaveCount(0);
  expect(await text()).toBe(`---\nflavor: github\n---\n${note}`);
  await showList(page);
  await expect(page.locator(".cm-outline-empty")).toHaveText("This note is read as GitHub.");
  await expect(rows(page).locator(names)).toHaveText(["CommonMark", "Obsidian", "Pandoc", "MultiMarkdown", "All"]);
  await page.keyboard.press("Escape");
  await expect(list(page)).toHaveCount(0);
  // Esc gives the note the keys, and one undo takes the flavor out again.
  await page.keyboard.press("Meta+z");
  expect(await text()).toBe(note);
  await showList(page);
  await expect(page.locator(".cm-outline-empty")).toHaveText("This note is read as All.");
});

test("a click on the button does the same, and a flavor a note already names is changed in place", async ({ page }) => {
  const text = await open(page, `---\ntitle: Plan\nflavor: github\n---\n${note}`);
  await showList(page);
  await expect(page.locator(".cm-outline-empty")).toHaveText("This note is read as GitHub.");
  await page.keyboard.press("ArrowDown");
  await expect(rows(page).nth(1).locator(names)).toHaveText("Obsidian");
  await use(page).click();
  await expect(list(page)).toHaveCount(0);
  expect(await text()).toBe(`---\ntitle: Plan\nflavor: obsidian\n---\n${note}`);
  // The note has the keys after the click.
  await page.keyboard.type("!");
  expect(await text()).toBe(`!---\ntitle: Plan\nflavor: obsidian\n---\n${note}`);
});

test("a flavor that reads the note alike says so, shows no features, and its row only closes the list", async ({ page }) => {
  const text = await open(page, "plain words\n", { profile: "github", selection: { anchor: 6, head: 6 } });
  await showList(page);
  await expect(page.locator(".cm-outline-empty")).toHaveText("This note is read as GitHub.");
  await expect(rows(page).locator(".cm-list-detail")).toHaveText(Array.from({ length: 5 }, () => "Reads this note as GitHub does."));
  await expect(page.locator(".cm-flavor-features")).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(list(page)).toHaveCount(0);
  await page.keyboard.type("!");
  expect(await text()).toBe("plain !words\n");
});

test("in a long note a row puts the place it goes to mid-view", async ({ page }) => {
  const lines = (from: number, to: number): string => Array.from({ length: to - from + 1 }, (_, n) => `line ${from + n}`).join("\n\n");
  const long = `${lines(1, 200)}\n\n==middle==\n\n${lines(201, 400)}\n`;
  const text = await open(page, long, { selection: { anchor: 0, head: 0 } });
  await showList(page);
  await expect(rows(page).first().locator(".cm-list-detail")).toHaveText("1 place in this note reads differently. It is on line 401.");
  await page.keyboard.press("Enter");
  const line = page.locator(".cm-line", { hasText: "middle" });
  await expect(line).toBeVisible();
  const place = (): Promise<number> =>
    line.evaluate((node) => {
      const view = node.closest(".cm-scroller")?.getBoundingClientRect();
      const box = node.getBoundingClientRect();
      return view ? (box.top + box.height / 2 - view.top) / view.height : -1;
    });
  await expect.poll(place).toBeGreaterThan(0.35);
  expect(await place()).toBeLessThan(0.65);
  await page.keyboard.type("!");
  expect(await text()).toBe(long.replace("==middle==", "!==middle=="));
});

test("a note with TOML front matter, and one that is read-only, offer no change of flavor", async ({ page }) => {
  await open(page, `+++\ntitle = "a"\n+++\n\n${note}`);
  await showList(page);
  await page.keyboard.press("ArrowDown");
  await expect(rows(page).nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(use(page)).toHaveCount(0);
  await receive(page, { type: "openDocument", id: "Locked.md", epoch: 2, text: note, profile: "all", readOnly: "This file is locked." });
  await page.locator(".cm-content").focus();
  await showList(page);
  await page.keyboard.press("ArrowDown");
  await expect(rows(page).nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(features(page)).toHaveCount(3);
  await expect(use(page)).toHaveCount(0);
  await page.keyboard.press("Meta+Enter");
  await expect(list(page)).toBeVisible();
});

test("a note over the limit is not compared, and the command a second time closes the list", async ({ page }) => {
  const text = await open(page, `${"word ".repeat(20001)}\n`, { selection: { anchor: 0, head: 0 } });
  await showList(page);
  await expect(rows(page)).toHaveCount(0);
  await expect(page.locator(".cm-outline-empty")).toHaveText("This note is too long to compare here.");
  await runCommand(page);
  await expect(page.getByRole("combobox", { name: "Filter flavors" })).toHaveCount(0);
  await page.keyboard.type("!");
  expect((await text())?.slice(0, 6)).toBe("!word ");
});
