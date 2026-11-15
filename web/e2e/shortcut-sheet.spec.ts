import { expect, test, type Page } from "@playwright/test";
import { checkEdits } from "./edit-cases";
import { openEditorPage, receive } from "./editor-page";

type Mod = "cmd" | "shift" | "alt" | "ctrl" | "fn";
const command = (title: string, group: string, ...defaultKeys: { key: string; mods: Mod[] }[]) => ({ id: `native.${title}`, title, place: "panel", group, defaultKeys });

const native = [
  command("New Note", "Note", { key: "n", mods: ["cmd"] }),
  command("Find Notes", "Note", { key: "l", mods: ["cmd"] }),
  command("Keyboard Shortcuts", "View", { key: "/", mods: ["cmd"] }),
  { ...command("Select the next note", "Search field", { key: "ArrowDown", mods: [] }), place: "search", fixed: true },
  command("Quit Margin", "Margin", { key: "q", mods: ["cmd"] }),
];

const editorGroups: [string, string[]][] = [
  ["Format", ["Bold⌘B", "Italic⌘I", "Strikethrough⇧⌘X", "Inline code⇧⌘C"]],
  [
    "Blocks",
    [
      "Heading 1 to 6⌥⌘1–6",
      "Paragraph⌥⌘0",
      "Bullet list⇧⌘8",
      "Numbered list⇧⌘7",
      "Task item⇧⌘T",
      "Toggle the checkbox⇧⌘L",
      "Fenced code block⇧⌘K",
      "Move section up⌥⌘↑",
      "Move section down⌥⌘↓",
      "Move block up⌃⇧⌘↑",
      "Move block down⌃⇧⌘↓",
      "Run SQL block⇧⌘↩",
    ],
  ],
  ["Lists", ["Continue a list or quote↩", "Remove a list, quote or heading mark⌫", "Nest a list itemTab", "Unnest a list item⇧Tab"]],
  ["Links", ["Link⌘K", "Open a link⌘-click", "Link to a note[["]],
  ["Find", ["Find⌘F", "Find and replace⌥⌘F", "Find next⌘G", "Find previous⇧⌘G", "Use selection for find⌘E", "Regular expressions in find⌥⌘R", "Outline⇧⌘O", "Close find or outlineEsc"]],
];

async function openSheet(page: Page): Promise<void> {
  await openEditorPage(page);
  await page.evaluate(() =>
    window.addEventListener("keydown", (event) => {
      if (event.key === "Escape") (window as unknown as { escapePrevented: boolean }).escapePrevented = event.defaultPrevented;
    }),
  );
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 1, text: "line", profile: "all" });
  await page.locator(".cm-content").focus();
  await receive(page, { type: "commands", list: native });
  await receive(page, { type: "showShortcuts" });
}

const sheet = (page: Page) => page.getByRole("dialog", { name: "Keyboard Shortcuts" });

test("⌘/ shows every shortcut in groups by task, each row an action then its keys", async ({ page }) => {
  await openSheet(page);
  await expect(sheet(page)).toBeVisible();
  await expect(sheet(page).locator("h3")).toHaveText(["Note", "View", "Window", "Edit", "Search field", ...editorGroups.map(([name]) => name), "Margin"]);
  const rows = (index: number) => sheet(page).locator("section").nth(index).locator(".sheet-row");
  await expect(rows(0)).toHaveText(["New Note⌘N", "Find Notes⌘L"]);
  await expect(rows(1)).toHaveText(["Keyboard Shortcuts⌘/", "Fold section⌥⌘[", "Unfold section⌥⌘]"]);
  // M24.17's tab commands, which are the editor's, in the group native's window commands use.
  await expect(rows(2)).toHaveText(["New Tab⌘T", "Close Tab⇧⌘W", "Next Tab⇧⌘]", "Previous Tab⇧⌘["]);
  await expect(rows(3)).toHaveText(["Copy Answer⌥⇧⌘C", "Expand selection⌃⇧⌘→", "Shrink selection⌃⇧⌘←"]);
  await expect(rows(4)).toHaveText(["Select the next note↓"]);
  for (const [index, [, expected]] of editorGroups.entries()) await expect(rows(index + 5)).toHaveText(expected);
  await expect(rows(editorGroups.length + 5)).toHaveText(["Quit Margin⌘Q"]);
});

const groups = ["Note", "View", "Window", "Edit"];
const manyRows = Array.from({ length: 30 }, (_, at) => command(`Native action ${at}`, groups[at % groups.length] ?? "Note", { key: `F${at + 1}`, mods: ["shift", "cmd"] }));

async function openWith(page: Page, width: number, height: number): Promise<void> {
  await page.setViewportSize({ width, height });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 1, text: "line", profile: "all" });
  await receive(page, { type: "commands", list: manyRows });
  await receive(page, { type: "showShortcuts" });
}

const sectionLefts = (page: Page) =>
  sheet(page)
    .locator("section")
    .evaluateAll((nodes) => [...new Set(nodes.map((node) => Math.round(node.getBoundingClientRect().left)))].length);

test("the sheet is one column in the default panel's 512 px editor", async ({ page }) => {
  await openWith(page, 512, 540);
  expect(await sectionLefts(page)).toBe(1);
});

test("the sheet flows into three columns and needs no scrolling on a full screen panel", async ({ page }) => {
  await openWith(page, 1430, 950);
  expect(await sectionLefts(page)).toBe(3);
  const scroll = await sheet(page).locator(".sheet-body").evaluate((node) => ({ content: node.scrollHeight, shown: node.clientHeight }));
  expect(scroll.content).toBeLessThanOrEqual(scroll.shown);
});

test("no row wraps, at any width", async ({ page }) => {
  for (const [width, height] of [[512, 540], [900, 700], [1430, 950]] as const) {
    await openWith(page, width, height);
    const heights = await sheet(page).locator(".sheet-row").evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().height));
    expect(Math.max(...heights)).toBeLessThanOrEqual(22);
  }
});

test("a long keys cell stays on one line beside its action", async ({ page }) => {
  await page.setViewportSize({ width: 512, height: 540 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 1, text: "line", profile: "all" });
  await receive(page, { type: "commands", list: [command("Enter Full Screen", "Window", { key: "f", mods: ["ctrl", "cmd"] }, { key: "f", mods: ["fn"] }, { key: "f", mods: ["shift", "cmd"] })] });
  await receive(page, { type: "showShortcuts" });
  const height = await sheet(page).locator(".sheet-row").first().evaluate((node) => node.getBoundingClientRect().height);
  expect(height).toBeLessThanOrEqual(22);
});

test("an action too long for its row cuts off on one line and keeps its keys in view", async ({ page }) => {
  await page.setViewportSize({ width: 300, height: 540 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 1, text: "line", profile: "all" });
  await receive(page, { type: "commands", list: [command("An action with far more words than one row of this sheet can ever hold", "Note", { key: "n", mods: ["cmd"] })] });
  await receive(page, { type: "showShortcuts" });
  const row = sheet(page).locator(".sheet-row").first();
  const read = await row.evaluate((node) => {
    const keys = node.querySelector(".sheet-keys");
    if (!keys) throw new Error("no keys");
    return { height: node.getBoundingClientRect().height, gap: node.getBoundingClientRect().right - keys.getBoundingClientRect().right };
  });
  expect(read.height).toBeLessThanOrEqual(22);
  expect(read.gap).toBe(0);
});

test("rows carry no rule, the action leads in the label color, and keys sit right in the secondary color", async ({ page }) => {
  await openWith(page, 900, 700);
  const row = sheet(page).locator(".sheet-row").first();
  const read = await row.evaluate((node) => {
    const action = node.querySelector(".sheet-action");
    const keys = node.querySelector(".sheet-keys");
    if (!action || !keys) throw new Error("a row is missing a part");
    const box = node.getBoundingClientRect();
    const probe = (variable: string) => {
      const span = document.createElement("span");
      span.style.color = `var(${variable})`;
      document.body.append(span);
      const color = getComputedStyle(span).color;
      span.remove();
      return color;
    };
    return {
      rule: getComputedStyle(node).borderTopWidth,
      actionLeft: action.getBoundingClientRect().left - box.left,
      keysRight: box.right - keys.getBoundingClientRect().right,
      actionColor: getComputedStyle(action).color === probe("--label"),
      keysColor: getComputedStyle(keys).color === probe("--secondary-label"),
    };
  });
  expect(read).toEqual({ rule: "0px", actionLeft: 0, keysRight: 0, actionColor: true, keysColor: true });
});

for (const scheme of ["light", "dark"] as const) {
  test(`the ${scheme} sheet is solid, so no note text shows through it`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await openWith(page, 900, 700);
    const background = await sheet(page).evaluate((node) => getComputedStyle(node).backgroundColor);
    expect(background).toBe(scheme === "light" ? "rgb(255, 255, 255)" : "rgb(44, 44, 46)");
  });
}

test("the title and Done stay in view while a short panel scrolls the groups", async ({ page }) => {
  await openWith(page, 512, 540);
  const done = sheet(page).getByRole("button", { name: "Done" });
  const before = await done.boundingBox();
  await sheet(page).locator(".sheet-body").evaluate((node) => {
    node.scrollTop = node.scrollHeight;
  });
  expect(await done.boundingBox()).toEqual(before);
  expect(await sheet(page).locator(".sheet-body").evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
});

test("Esc, Done, a click outside, or ⌘/ again close the sheet, and Esc goes no further", async ({ page }) => {
  await openSheet(page);
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toBeHidden();
  expect(await page.evaluate(() => (window as unknown as { escapePrevented?: boolean }).escapePrevented)).toBe(true);
  await receive(page, { type: "showShortcuts" });
  await sheet(page).getByRole("button", { name: "Done" }).click();
  await expect(sheet(page)).toBeHidden();
  await receive(page, { type: "showShortcuts" });
  await page.mouse.click(4, 4);
  await expect(sheet(page)).toBeHidden();
  await receive(page, { type: "showShortcuts" });
  await receive(page, { type: "showShortcuts" });
  await expect(sheet(page)).toBeHidden();
  await expect(page.locator(".cm-content")).toBeFocused();
});

test("the sheet sits on a neutral surface with a neutral hairline", async ({ page }) => {
  await openSheet(page);
  const border = await sheet(page).evaluate((node) => getComputedStyle(node).borderTopColor);
  const [r, g, b] = border.match(/[\d.]+/g)?.map(Number) ?? [];
  expect([r, g]).toEqual([b, b]);
});

test("⌘/ in the editor leaves the text alone, so the menu can show the sheet", async ({ page }) => {
  await checkEdits(page, [["line|", ["Meta+Slash"], "line|"]]);
});
