import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// SPEC "Commands". The e2e suite runs a native command from the real menu.
const native = [
  { id: "native.newNote", title: "New Note", place: "panel", group: "Note", defaultKeys: [{ key: "n", mods: ["cmd"] }] },
  { id: "native.exportNote", title: "Export…", place: "panel", group: "Note", defaultKeys: [] },
  { id: "native.showPalette", title: "Command Palette…", place: "panel", group: "View", defaultKeys: [{ key: "p", mods: ["shift", "cmd"] }] },
  { id: "search.next", title: "Select the next note", place: "search", group: "Search field", defaultKeys: [{ key: "ArrowDown", mods: [] }], fixed: true },
];

async function openPalette(page: Page, text = "A word here\n"): Promise<void> {
  await page.setViewportSize({ width: 640, height: 500 });
  await openEditorPage(page);
  await receive(page, { type: "commands", list: native });
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 1, text, profile: "all" });
  await page.locator(".cm-line").first().waitFor();
  await page.locator(".cm-content").focus();
  await receive(page, { type: "showPalette" });
  await expect(palette(page)).toBeVisible();
}

const palette = (page: Page) => page.getByRole("dialog", { name: "Commands" });
const field = (page: Page) => page.getByRole("combobox", { name: "Command" });
const rows = (page: Page) => palette(page).getByRole("option");
const chosen = (page: Page) => palette(page).locator('[role=option][aria-selected="true"]');
const closes = (page: Page) => page.evaluate(() => (window as unknown as { __sent: { type: string }[] }).__sent.filter((message) => message.type === "paletteClosed"));

test("it opens with the field focused and the first command chosen", async ({ page }) => {
  await openPalette(page);
  await expect(field(page)).toBeFocused();
  await expect(chosen(page)).toHaveText("New Note⌘N");
});

test("it groups rows under Panel and Editor, each with its keycaps", async ({ page }) => {
  await openPalette(page);
  await expect(palette(page).locator(".palette-kicker")).toHaveText(["Panel", "Editor"]);
  await expect(palette(page).locator(".palette-row", { hasText: "Fenced code block" }).locator(".keycap")).toHaveText(["⇧", "⌘", "K"]);
  await expect(palette(page).locator(".palette-row", { hasText: "Export…" }).locator(".keycap")).toHaveCount(0);
});

test("typing filters, ignoring case and diacritics", async ({ page }) => {
  await openPalette(page);
  await field(page).fill("BÓLD");
  await expect(rows(page)).toHaveText(["Bold⌘B"]);
  await field(page).fill("zzz");
  await expect(rows(page)).toHaveCount(0);
  await expect(palette(page)).toContainText("No commands");
});

test("the arrow keys move the choice and stop at the ends", async ({ page }) => {
  await openPalette(page);
  await page.keyboard.press("ArrowUp");
  await expect(chosen(page)).toHaveText("New Note⌘N");
  await page.keyboard.press("ArrowDown");
  await expect(chosen(page)).toHaveText("Export…");
  await page.keyboard.press("ArrowUp");
  await expect(chosen(page)).toHaveText("New Note⌘N");
});

test("Enter runs a web command on the note, and the caret goes back to it", async ({ page }) => {
  await openPalette(page, "word\n");
  await page.keyboard.press("Escape");
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Meta+a");
  await receive(page, { type: "showPalette" });
  await page.keyboard.type("bold");
  await page.keyboard.press("Enter");
  await expect(palette(page)).toBeHidden();
  await expect(page.locator(".cm-content")).toBeFocused();
  await expect(page.locator(".cm-line").first()).toHaveText("**word**");
  expect((await closes(page)).at(-1)).toEqual({ type: "paletteClosed", ran: "page" });
});

test("Enter on a native command asks native to run it", async ({ page }) => {
  await openPalette(page);
  await page.keyboard.type("new note");
  await page.keyboard.press("Enter");
  await expect(palette(page)).toBeHidden();
  expect(await closes(page)).toEqual([{ type: "paletteClosed", ran: "native", id: "native.newNote" }]);
});

test("Enter runs the chosen row, not the first", async ({ page }) => {
  await openPalette(page);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  expect(await closes(page)).toEqual([{ type: "paletteClosed", ran: "native", id: "native.exportNote" }]);
});

test("a click runs the row under it", async ({ page }) => {
  await openPalette(page);
  await palette(page).locator(".palette-row", { hasText: "Export…" }).click();
  await expect(palette(page)).toBeHidden();
  expect(await closes(page)).toEqual([{ type: "paletteClosed", ran: "native", id: "native.exportNote" }]);
});

test("Esc closes it, tells native and puts the caret back", async ({ page }) => {
  await openPalette(page);
  await page.keyboard.press("Escape");
  await expect(palette(page)).toBeHidden();
  await expect(page.locator(".cm-content")).toBeFocused();
  expect(await closes(page)).toEqual([{ type: "paletteClosed", ran: "nothing" }]);
});

test("a click outside closes it, and ⇧⌘P again closes it", async ({ page }) => {
  await openPalette(page);
  await page.mouse.click(4, 490);
  await expect(palette(page)).toBeHidden();
  await receive(page, { type: "showPalette" });
  await expect(palette(page)).toBeVisible();
  await receive(page, { type: "showPalette" });
  await expect(palette(page)).toBeHidden();
  expect(await closes(page)).toEqual([{ type: "paletteClosed", ran: "nothing" }, { type: "paletteClosed", ran: "nothing" }]);
});

test("the panel closing closes it, so it is not waiting when the panel comes back", async ({ page }) => {
  await openPalette(page);
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await expect(palette(page)).toBeHidden();
  expect(await closes(page)).toEqual([{ type: "paletteClosed", ran: "nothing" }]);
});

test("with only the preview showing, the editor's commands are not offered", async ({ page }) => {
  await openPalette(page);
  await page.keyboard.press("Escape");
  await receive(page, { type: "setMode", mode: "preview" });
  await receive(page, { type: "showPalette" });
  await expect(palette(page).locator(".palette-kicker")).toHaveText(["Panel"]);
});

test("the chosen row sits on the neutral chosen surface, with no border or outline", async ({ page }) => {
  await openPalette(page);
  const style = await chosen(page).evaluate((node) => {
    const computed = getComputedStyle(node);
    const probe = document.createElement("div");
    probe.style.background = "var(--chosen)";
    document.body.append(probe);
    const surface = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return { background: computed.backgroundColor, surface, border: computed.borderTopWidth, outline: computed.outlineStyle };
  });
  expect(style.background).toBe(style.surface);
  expect(style.border).toBe("0px");
  expect(style.outline).toBe("none");
});

test("the list scrolls to keep the choice in view, and no row wraps", async ({ page }) => {
  await openPalette(page);
  for (let at = 0; at < 20; at++) await page.keyboard.press("ArrowDown");
  const seen = await chosen(page).evaluate((node) => {
    const list = node.closest(".palette-list");
    if (!list) throw new Error("no list");
    const [row, frame] = [node.getBoundingClientRect(), list.getBoundingClientRect()];
    return { inView: row.top >= frame.top && row.bottom <= frame.bottom, height: row.height };
  });
  expect(seen.inView).toBe(true);
  expect(seen.height).toBeLessThanOrEqual(30);
});
