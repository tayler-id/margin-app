import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, scrollToEnd } from "./editor-page";

// M24.8: a line that ends in a hard break shows a mark, the mark explains itself, and Line breaks
// in the palette lists what each line's end does.

const note = "one  \ntwo\n\nthree  \n\nfour\\\nfive\n\nsix\nseven\neight\n";

async function open(page: Page, text: string, extra: Record<string, unknown> = {}): Promise<() => Promise<string | null>> {
  await page.setViewportSize({ width: 760, height: 640 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Breaks.md", epoch: 1, text, profile: "all", ...extra });
  await page.locator(".cm-line").first().waitFor();
  await page.locator(".cm-content").focus();
  return async () => ((await receive(page, { type: "flush" })) as { text: string } | null)?.text ?? null;
}

const marks = (page: Page) => page.locator(".cm-break-mark");
/** The text of each line that holds a mark, with the mark where it is drawn. */
const marked = (page: Page): Promise<string[]> =>
  page.locator(".cm-line").evaluateAll((lines) => lines.filter((line) => line.querySelector(".cm-break-mark")).map((line) => line.textContent ?? ""));

async function showList(page: Page): Promise<void> {
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("Line breaks");
  await page.keyboard.press("Enter");
  // With no rows the list has no height, so the filter is what to look for.
  await expect(page.getByRole("combobox", { name: "Filter line breaks" })).toBeVisible();
}

test("a line that ends in a hard break shows a mark after its text, and spaces that make no break show none", async ({ page }) => {
  const text = await open(page, note);
  await expect(marks(page)).toHaveText(["↵", "↵"]);
  expect(await marked(page)).toEqual(["one  ↵", "four\\↵"]);
  await expect(marks(page).first()).toHaveAttribute("aria-label", "hard break");
  // The mark is drawn and is not text: the note has nothing to save.
  expect(await text()).toBeNull();
  const colors = await marks(page).first().evaluate((node) => {
    const probe = document.createElement("span");
    probe.style.color = "var(--tertiary-label)";
    node.parentElement?.append(probe);
    const tertiary = getComputedStyle(probe).color;
    probe.remove();
    return { mark: getComputedStyle(node).color, tertiary };
  });
  expect(colors.mark).toBe(colors.tertiary);
});

test("the mark comes when the second space is typed and goes when it is taken away", async ({ page }) => {
  const text = await open(page, "one\ntwo", { selection: { anchor: 3, head: 3 } });
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowRight");
  await expect(marks(page)).toHaveCount(0);
  await page.keyboard.type(" ");
  await expect(marks(page)).toHaveCount(0);
  await page.keyboard.type(" ");
  await expect(marks(page)).toHaveCount(1);
  expect(await marked(page)).toEqual(["one  ↵"]);
  expect(await text()).toBe("one  \ntwo");
  await page.keyboard.press("Backspace");
  await expect(marks(page)).toHaveCount(0);
});

test("pointing at the mark says what makes the break and what the note would do without it", async ({ page }) => {
  await open(page, note);
  await marks(page).first().hover();
  const tip = page.locator(".cm-break-tip");
  await expect(tip).toBeVisible();
  await expect(tip.locator(".cm-schema-word")).toHaveText("Hard break");
  await expect(tip.locator(".cm-schema-title")).toHaveText("A new line starts after this one");
  await expect(tip.locator(".cm-schema-why")).toHaveText("Two or more spaces at a line's end make the break. Without them this line and the next join into one.");
});

test("pointing at the backslash says the same of the backslash, and the line after a break says nothing", async ({ page }) => {
  await open(page, note);
  const box = await marks(page).nth(1).boundingBox();
  if (!box) throw new Error("the second mark is not drawn");
  await page.mouse.move(box.x - 3, box.y + box.height / 2);
  const tip = page.locator(".cm-break-tip");
  await expect(tip.locator(".cm-schema-why")).toHaveText("The backslash at the line's end makes the break. Without it this line and the next join into one.");
  // "five" is the line after the backslash's break, and "four" is text before it.
  for (const word of ["five", "four"]) {
    const line = await page.locator(".cm-line", { hasText: word }).boundingBox();
    if (!line) throw new Error(`no line holds ${word}`);
    await page.mouse.move(line.x + 6, line.y + line.height / 2);
    await page.waitForTimeout(700);
    await expect(tip).toHaveCount(0);
  }
});

test("in a flavor where each Return breaks, the explanation says the spaces keep the break elsewhere", async ({ page }) => {
  await open(page, note, { profile: "obsidian" });
  await marks(page).first().hover();
  await expect(page.locator(".cm-break-tip .cm-schema-why")).toHaveText(
    "Two or more spaces at a line's end make the break. This note's flavor starts a new line at each Return anyway, and the spaces keep the break in flavors that do not.",
  );
});

test("Line breaks, from the palette, lists each hard break, each run of joined lines and each line of spare spaces", async ({ page }) => {
  await open(page, note);
  await showList(page);
  const rows = page.getByRole("listbox", { name: "Line breaks" }).getByRole("option");
  await expect(rows).toHaveCount(4);
  await expect(rows.locator(".cm-list-kicker")).toHaveText(["Hard breaks", "Soft breaks", "Spaces that do nothing"]);
  await expect(rows.locator(".cm-list-lead")).toHaveText(["Line 1", "Line 6", "Lines 9 to 11", "Line 4"]);
  await expect(rows.locator(".cm-list-detail")).toHaveText([
    "The spaces at its end make a hard break. A new line starts after it.",
    "The backslash at its end makes a hard break. A new line starts after it.",
    "The preview joins these 3 lines into one.",
    "The spaces at its end make no break. A break needs another line of the same paragraph after it.",
  ]);
  await expect(page.locator(".cm-outline-empty")).toHaveText("One Return alone starts no new line here. Two spaces or a backslash before it do, and a blank line starts a paragraph.");
});

test("choosing a hard break selects its spaces, and choosing a run of joined lines puts the caret where the first two meet", async ({ page }) => {
  const text = await open(page, note);
  await showList(page);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("listbox", { name: "Line breaks" })).toHaveCount(0);
  await page.keyboard.type("!");
  expect(await text()).toBe(note.replace("one  \n", "one!\n"));
  await page.keyboard.press("Meta+z");
  await showList(page);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page.keyboard.type("!");
  expect(await text()).toBe(note.replace("six\n", "six!\n"));
  await page.keyboard.press("Meta+z");
  await showList(page);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page.keyboard.type("!");
  expect(await text()).toBe(note.replace("three  \n", "three!\n"));
});

test("the list says so when the note has none, says the other rule in a flavor where each Return breaks, and Esc closes it", async ({ page }) => {
  await open(page, "one\n\ntwo\n");
  await showList(page);
  await expect(page.locator(".cm-outline-empty")).toHaveText("No paragraph here has a line break inside it, and no line ends in two spaces.");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("listbox", { name: "Line breaks" })).toHaveCount(0);
  // Esc gives the keys back to the note.
  await page.keyboard.type("!");
  expect(((await receive(page, { type: "flush" })) as { text: string } | null)?.text).toBe("!one\n\ntwo\n");
  await receive(page, { type: "openDocument", id: "Poem.md", epoch: 2, text: "six\nseven\n", profile: "obsidian" });
  await page.locator(".cm-content").focus();
  await showList(page);
  await expect(page.getByRole("listbox", { name: "Line breaks" }).getByRole("option").locator(".cm-list-detail")).toHaveText([
    "This note's flavor starts a new line at each Return. Other flavors join these 2 lines into one.",
  ]);
  await expect(page.locator(".cm-outline-empty")).toHaveText("In this note's flavor each Return starts a new line.");
  // The command a second time closes the list.
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("Line breaks");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("listbox", { name: "Line breaks" })).toHaveCount(0);
  // The note has the keys again.
  await page.keyboard.type("!");
  expect(((await receive(page, { type: "flush" })) as { text: string } | null)?.text).toBe("!six\nseven\n");
});

test("in a long note a break far down is marked once it is scrolled to, and the list puts the one it goes to mid-view", async ({ page }) => {
  const lines = (from: number, to: number): string => Array.from({ length: to - from + 1 }, (_, n) => `line ${from + n}`).join("\n\n");
  const long = `${lines(1, 200)}\n\nmiddle one  \nmiddle two\n\n${lines(201, 400)}\n\nlast but one  \nlast\n`;
  const text = await open(page, long, { selection: { anchor: 0, head: 0 } });
  await expect(marks(page)).toHaveCount(0);
  await scrollToEnd(page, "last but one");
  await expect(marks(page)).toHaveCount(1);
  expect(await marked(page)).toEqual(["last but one  ↵"]);
  await page.locator(".cm-scroller").evaluate((node) => {
    node.scrollTop = 0;
  });
  await expect(page.locator(".cm-line", { hasText: "middle one" })).toHaveCount(0);
  await showList(page);
  await expect(page.getByRole("listbox", { name: "Line breaks" }).getByRole("option").locator(".cm-list-lead")).toHaveText(["Line 401", "Line 804"]);
  await page.keyboard.press("Enter");
  const line = page.locator(".cm-line", { hasText: "middle one" });
  await expect(line).toBeVisible();
  // How far down the view the line's middle is, from 0 at the top to 1 at the bottom.
  const place = (): Promise<number> =>
    line.evaluate((node) => {
      const view = node.closest(".cm-scroller")?.getBoundingClientRect();
      const box = node.getBoundingClientRect();
      return view ? (box.top + box.height / 2 - view.top) / view.height : -1;
    });
  // Before the scroll lands the line sits many views below, so wait for it to come up into view.
  await expect.poll(place).toBeLessThan(0.65);
  expect(await place()).toBeGreaterThan(0.35);
  await page.keyboard.type("!");
  expect(await text()).toBe(long.replace("middle one  \n", "middle one!\n"));
});
