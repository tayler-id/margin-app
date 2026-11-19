import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

// M41.3: Ask in Chat opens a pane beside the editor that keeps the chat's turns, with the open
// note going along with each one.

const note = "# Pier\n\nForty metres from the wall to the last post.\n<!-- margin:protect -->Gate code 4411<!-- /margin:protect -->\n";
const id = "6F1C2A8E-0B5B-4C55-9A3E-7D2C1B0A9F11";

const claude = { model: "claude-opus-5-5", rates: { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 }, pricesDate: "2026-10-06" };

async function open(page: Page, options: Parameters<typeof openEditorPage>[1] = {}, withClaude = false): Promise<void> {
  await openEditorPage(page, options);
  await receive(page, { type: "openDocument", id: "Pier.md", epoch: 1, text: note, profile: "all" });
  await receive(page, { type: "setAI", enabled: true, ...(withClaude ? { claude } : {}) });
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("Ask in Chat");
  await page.keyboard.press("Enter");
}

const pane = (page: Page) => page.getByRole("complementary", { name: "Chat" });
const field = (page: Page) => pane(page).getByRole("textbox", { name: "Ask about this note" });
const turns = (page: Page) => pane(page).locator(".chat-turn");

async function chatSends(page: Page): Promise<{ chat: string; note?: string; text: string; question: string }[]> {
  return (await sent(page)).filter((message): message is { type: "chatSend"; chat: string; note?: string; text: string; question: string } => (message as { type: string }).type === "chatSend");
}

test("Ask in Chat opens the pane beside the editor with the field ready", async ({ page }) => {
  await open(page);
  await expect(pane(page)).toBeVisible();
  await expect(field(page)).toBeFocused();
  await expect(pane(page).locator(".chat-empty")).toHaveText("Ask about the open note. It goes along with each question, as it is when you ask.");
  const box = await pane(page).boundingBox();
  const editor = await page.locator(".cm-editor").boundingBox();
  expect(box?.x).toBeGreaterThan((editor?.x ?? 0) + (editor?.width ?? 0) - 1);
  expect(Math.round(box?.width ?? 0)).toBe(320);
});

test("Return sends the question with the open note, its protected passage a placeholder, and the answer streams in", async ({ page }) => {
  await open(page);
  await field(page).fill("How deep is it?");
  await page.keyboard.press("Enter");
  const [turn] = await chatSends(page);
  expect(turn).toEqual({ type: "chatSend", chat: turn?.chat, note: "Pier.md", text: note.replace(/<!-- margin:protect -->.*<!-- \/margin:protect -->/, "(protected)"), question: "How deep is it?" });
  await expect(field(page)).toHaveValue("");
  await expect(turns(page)).toHaveText(["YouHow deep is it?", "Margin…"]);
  await receive(page, { type: "chatText", chat: turn?.chat, text: "Four " });
  await receive(page, { type: "chatText", chat: turn?.chat, text: "metres." });
  await expect(turns(page)).toHaveText(["YouHow deep is it?", "MarginFour metres."]);
  await receive(page, { type: "chatDone", chat: turn?.chat, finish: { kind: "done" }, leftOut: "2 earlier turns did not fit on this Mac and were left out." });
  await expect(pane(page).locator(".chat-line")).toHaveText("2 earlier turns did not fit on this Mac and were left out.");
  await field(page).fill("And at low tide?");
  await page.keyboard.press("Enter");
  expect((await chatSends(page)).map((each) => each.chat)).toEqual([turn?.chat, turn?.chat]);
});

test("Shift-Return makes a new line, and the field sends nothing while a turn is answering", async ({ page }) => {
  await open(page);
  await field(page).pressSequentially("Two");
  await page.keyboard.press("Shift+Enter");
  await field(page).pressSequentially("lines");
  await expect(field(page)).toHaveValue("Two\nlines");
  await page.keyboard.press("Enter");
  await field(page).fill("Again");
  await page.keyboard.press("Enter");
  expect((await chatSends(page)).map((each) => each.question)).toEqual(["Two\nlines"]);
});

test("a turn that failed shows why, and the question is not kept", async ({ page }) => {
  await open(page);
  await field(page).fill("How deep is it?");
  await page.keyboard.press("Enter");
  const [turn] = await chatSends(page);
  await receive(page, { type: "chatDone", chat: turn?.chat, finish: { kind: "failed", reason: "Claude is busy. Try again soon." } });
  await expect(turns(page)).toHaveCount(0);
  await expect(pane(page).locator(".chat-line")).toHaveText("Claude is busy. Try again soon.");
});

test("Recent lists the saved chats and opens one, and New starts another", async ({ page }) => {
  await open(page, { chatList: { chats: [{ id, title: "How wide is the harbour?" }] }, chatOpened: { turns: [{ role: "user", text: "How wide is the harbour?" }, { role: "assistant", text: "Forty metres." }] } });
  await pane(page).getByRole("button", { name: "Recent" }).click();
  await pane(page).getByRole("button", { name: "How wide is the harbour?" }).click();
  await expect(turns(page)).toHaveText(["YouHow wide is the harbour?", "MarginForty metres."]);
  expect((await sent(page)).filter((message) => (message as { type: string }).type === "chatOpen")).toEqual([{ type: "chatOpen", chat: id }]);
  await field(page).fill("And how deep?");
  await page.keyboard.press("Enter");
  expect((await chatSends(page)).map((each) => each.chat)).toEqual([id]);
  await pane(page).getByRole("button", { name: "New" }).click();
  await expect(turns(page)).toHaveCount(0);
});

test("an answer for a chat the pane has left stays out of the chat it shows", async ({ page }) => {
  await open(page);
  await field(page).fill("How deep is it?");
  await page.keyboard.press("Enter");
  await pane(page).getByRole("button", { name: "New" }).click();
  await field(page).fill("Who built it?");
  await page.keyboard.press("Enter");
  const [left, shown] = await chatSends(page);
  expect(left?.chat).not.toBe(shown?.chat);
  await receive(page, { type: "chatText", chat: left?.chat, text: "Four metres." });
  await receive(page, { type: "chatDone", chat: left?.chat, finish: { kind: "done" } });
  await receive(page, { type: "chatText", chat: shown?.chat, text: "The harbour board." });
  await expect(turns(page)).toHaveText(["YouWho built it?", "MarginThe harbour board."]);
});

const asking = (page: Page) => pane(page).getByRole("group", { name: "Before this leaves your Mac" });

test("with Claude, a question waits under a line saying what goes and its cost, and Send sends it", async ({ page }) => {
  await open(page, { aiPrepared: { context: [{ title: ".margin/ai.md", words: 12, bytes: 64 }] } }, true);
  await field(page).fill("How deep is it?");
  await page.keyboard.press("Enter");
  await expect(asking(page)).toContainText("Claude gets this note and .margin/ai.md, 24 words, an estimated cost of under $0.01, before thinking.");
  await expect(turns(page)).toHaveText(["YouHow deep is it?"]);
  expect(await chatSends(page)).toEqual([]);
  await asking(page).getByRole("button", { name: "Send" }).click();
  await expect(asking(page)).toHaveCount(0);
  await expect(turns(page)).toHaveText(["YouHow deep is it?", "Margin…"]);
  expect((await chatSends(page)).map((each) => each.question)).toEqual(["How deep is it?"]);
});

test("with Claude, Cancel sends nothing and puts the question back in the field", async ({ page }) => {
  await open(page, {}, true);
  await field(page).fill("How deep is it?");
  await page.keyboard.press("Enter");
  await asking(page).getByRole("button", { name: "Cancel" }).click();
  await expect(asking(page)).toHaveCount(0);
  await expect(field(page)).toHaveValue("How deep is it?");
  await expect(turns(page)).toHaveCount(0);
  expect(await chatSends(page)).toEqual([]);
});

test("with Claude, Command-Return in the field sends the waiting question", async ({ page }) => {
  await open(page, {}, true);
  await field(page).fill("How deep is it?");
  await page.keyboard.press("Enter");
  await expect(asking(page)).toContainText("Claude gets this note, 12 words");
  await page.keyboard.press("Meta+Enter");
  await expect(asking(page)).toHaveCount(0);
  expect((await chatSends(page)).map((each) => each.question)).toEqual(["How deep is it?"]);
});

test("Close takes the pane away and gives the keys back to the editor", async ({ page }) => {
  await open(page);
  await pane(page).getByRole("button", { name: "Close" }).click();
  await expect(pane(page)).toHaveCount(0);
  await expect(page.locator(".cm-content")).toBeFocused();
});

// M41.4: the list above the field holds what goes along, the open note first, and `@` adds a note or folder.

const listed = ["Pier.md", "Harbour/Tides.md", "Harbour/Wall.md", "Private.md"];
const added = {
  "Harbour/": { path: "Harbour/", words: 412, notes: 2, keptOut: 1 },
  "Harbour/Tides.md": { path: "Harbour/Tides.md", words: 88, notes: 1, keptOut: 0 },
  "Private.md": { path: "Private.md", words: 0, notes: 0, keptOut: 1, problem: "This note says ai: false, so it stays out of AI." },
};
const going = (page: Page) => pane(page).getByRole("list", { name: "Goes along" }).getByRole("listitem");
const choices = (page: Page) => pane(page).getByRole("listbox", { name: "Notes and folders" }).getByRole("option");

test("the list shows the open note with its words, and @ adds a folder that the turn names", async ({ page }) => {
  await open(page, { noteIds: listed, chatAdded: added });
  await expect(going(page)).toHaveText(["Pier.md12 wordsRemove"]);
  await field(page).pressSequentially("Compare @har");
  await expect(choices(page)).toHaveText(["Harbour/", "Harbour/Tides.md", "Harbour/Wall.md"]);
  await expect(choices(page).first()).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(field(page)).toHaveValue("Compare ");
  await expect(choices(page)).toHaveCount(0);
  await expect(going(page)).toHaveText(["Pier.md12 wordsRemove", "Harbour/412 words from 2 notes, 1 kept out of AIRemove"]);
  expect((await sent(page)).filter((message) => (message as { type: string }).type === "chatAdd")).toEqual([{ type: "chatAdd", paths: ["Harbour/"] }]);
  await field(page).pressSequentially("with the pier");
  await page.keyboard.press("Enter");
  const [turn] = await chatSends(page);
  expect(turn?.question).toBe("Compare with the pier");
  expect((turn as { adds?: string[] }).adds).toEqual(["Harbour/"]);
});

test("arrow keys move through the choices, Tab picks, and Esc closes them and keeps the field", async ({ page }) => {
  await open(page, { noteIds: listed, chatAdded: added });
  await field(page).pressSequentially("@har");
  await page.keyboard.press("ArrowDown");
  await expect(choices(page).nth(1)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Tab");
  await expect(going(page).nth(1)).toHaveText("Harbour/Tides.md88 wordsRemove");
  await expect(field(page)).toBeFocused();
  await field(page).pressSequentially("@pri");
  await expect(choices(page)).toHaveText(["Private.md"]);
  await page.keyboard.press("Escape");
  await expect(choices(page)).toHaveCount(0);
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toHaveValue("@pri");
});

test("a note kept out of AI says why on the list, and Remove takes rows off, the open note too", async ({ page }) => {
  await open(page, { noteIds: listed, chatAdded: added });
  await field(page).pressSequentially("@Private");
  await page.keyboard.press("Enter");
  await expect(going(page)).toHaveText(["Pier.md12 wordsRemove", "Private.mdThis note says ai: false, so it stays out of AI.Remove"]);
  await pane(page).getByRole("button", { name: "Remove Private.md" }).click();
  await pane(page).getByRole("button", { name: "Remove Pier.md" }).click();
  await expect(going(page)).toHaveCount(0);
  await field(page).fill("What is the tide today?");
  await page.keyboard.press("Enter");
  const [turn] = await chatSends(page);
  expect(turn).toEqual({ type: "chatSend", chat: turn?.chat, text: "", question: "What is the tide today?" });
});

test("New starts a chat with an empty list beside the open note", async ({ page }) => {
  await open(page, { noteIds: listed, chatAdded: added });
  await field(page).pressSequentially("@har");
  await page.keyboard.press("Enter");
  await pane(page).getByRole("button", { name: "Remove Pier.md" }).click();
  await pane(page).getByRole("button", { name: "New" }).click();
  await expect(going(page)).toHaveText(["Pier.md12 wordsRemove"]);
});

test("with Claude, the line names the folder the list adds and counts its words before anything leaves", async ({ page }) => {
  await open(page, { noteIds: listed, chatAdded: added, aiPrepared: { context: [{ title: ".margin/ai.md", words: 12, bytes: 64 }] } }, true);
  await field(page).pressSequentially("@Harbour/");
  await page.keyboard.press("Enter");
  await field(page).pressSequentially("Which is deeper?");
  await page.keyboard.press("Enter");
  await expect(pane(page).locator(".chat-asking-text")).toHaveText("Claude gets this note, .margin/ai.md, and Harbour/, 436 words, an estimated cost of under $0.01, before thinking.");
  expect(await chatSends(page)).toEqual([]);
});
