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

// M41.20: Web Search in Chat, with Claude only, off until turned on.
const searchSwitch = (page: Page) => pane(page).getByRole("button", { name: "Web Search" });
const pier = { title: "Pier - Wikipedia", url: "https://en.wikipedia.org/wiki/Pier" };

test("the Web Search switch shows only with Claude, starts off, and a turn with it on may search", async ({ page }) => {
  await open(page, {}, true);
  await expect(searchSwitch(page)).toHaveAttribute("aria-pressed", "false");
  await field(page).fill("How deep is it?");
  await page.keyboard.press("Enter");
  await expect(asking(page)).toContainText("Claude gets this note, 12 words, an estimated cost of under $0.01, before thinking.");
  await asking(page).getByRole("button", { name: "Send" }).click();
  await receive(page, { type: "chatDone", chat: (await chatSends(page))[0]?.chat, finish: { kind: "done" } });
  await searchSwitch(page).click();
  await expect(searchSwitch(page)).toHaveAttribute("aria-pressed", "true");
  await field(page).fill("How long is it?");
  await page.keyboard.press("Enter");
  await expect(asking(page)).toContainText("and up to 5 web searches, an estimated cost of about $0.05, before thinking.");
  await asking(page).getByRole("button", { name: "Send" }).click();
  const sends = (await chatSends(page)) as { webSearch?: boolean }[];
  expect(sends.map((each) => each.webSearch)).toEqual([undefined, true]);
});

test("there is no Web Search switch on this Mac", async ({ page }) => {
  await open(page);
  await expect(pane(page)).toBeVisible();
  await expect(searchSwitch(page)).toHaveCount(0);
});

test("each search shows its query and its pages, and the answer lists the pages it cites", async ({ page }) => {
  await open(page, {}, true);
  await searchSwitch(page).click();
  await field(page).fill("How long is the pier?");
  await page.keyboard.press("Enter");
  await asking(page).getByRole("button", { name: "Send" }).click();
  const chat = (await chatSends(page))[0]?.chat;
  await receive(page, { type: "chatSearch", chat, query: "pier length", pages: [pier] });
  await receive(page, { type: "chatSearch", chat, query: "pier depth", pages: [], problem: "Claude made the five searches a turn allows." });
  const searches = pane(page).locator(".chat-search");
  await expect(searches).toHaveCount(2);
  await expect(searches.nth(0)).toContainText("Searched the web for “pier length”");
  await expect(searches.nth(0).getByRole("link", { name: "Pier - Wikipedia" })).toHaveAttribute("href", pier.url);
  await expect(searches.nth(1)).toContainText("Searched the web for “pier depth”. Claude made the five searches a turn allows.");
  await receive(page, { type: "chatText", chat, text: "Forty metres." });
  await receive(page, { type: "chatDone", chat, finish: { kind: "done" }, sources: [pier] });
  const sources = pane(page).getByRole("list", { name: "Sources" });
  await expect(sources.getByRole("link", { name: "Pier - Wikipedia" })).toHaveAttribute("href", pier.url);
  await expect(pane(page).locator(".chat-search")).toHaveCount(2);
});

// M41.21: the user's MCP tools in a chat. A tool that only reads runs and shows its call, and any other asks first.
async function askedTurn(page: Page): Promise<string | undefined> {
  await open(page, {}, true);
  await field(page).fill("When is high tide at North?");
  await page.keyboard.press("Enter");
  await asking(page).getByRole("button", { name: "Send" }).click();
  return (await chatSends(page))[0]?.chat;
}

const toolAnswers = async (page: Page) => (await sent(page)).filter((message) => (message as { type: string }).type === "chatToolAnswer");

test("the chat lists the tools it may call, and a read-only call shows what it ran and got back", async ({ page }) => {
  const chat = await askedTurn(page);
  await receive(page, { type: "chatTools", chat, tools: [{ server: "fixture", name: "read_tide", readOnly: true }, { server: "fixture", name: "log_visit", readOnly: false }] });
  await expect(pane(page).getByRole("list", { name: "Tools" }).getByRole("listitem")).toHaveText(["read_tide from fixture", "log_visit from fixture, asks first"]);
  await receive(page, { type: "chatToolCall", chat, id: "toolu_1", server: "fixture", tool: "read_tide", arguments: '{"pier": "North"}', result: "High tide at North is 14:02.", state: "ran" });
  const call = pane(page).locator(".chat-call");
  await expect(call).toContainText("Ran read_tide from fixture");
  await expect(call.locator(".chat-call-arguments")).toHaveText('{"pier": "North"}');
  await expect(call.locator(".chat-call-result")).toHaveText("High tide at North is 14:02.");
});

test("a call that changes something waits for Allow Once, and runs only then", async ({ page }) => {
  const chat = await askedTurn(page);
  await receive(page, { type: "chatToolAsk", chat, id: "toolu_2", server: "fixture", tool: "log_visit", arguments: '{"note": "North pier"}' });
  const call = pane(page).locator(".chat-call");
  await expect(call).toContainText("fixture wants to run log_visit");
  await expect(call.locator(".chat-call-arguments")).toHaveText('{"note": "North pier"}');
  expect(await toolAnswers(page)).toEqual([]);
  await call.getByRole("button", { name: "Allow Once" }).click();
  expect(await toolAnswers(page)).toEqual([{ type: "chatToolAnswer", chat, id: "toolu_2", allow: true }]);
  await expect(call.getByRole("button", { name: "Allow Once" })).toHaveCount(0);
  await receive(page, { type: "chatToolCall", chat, id: "toolu_2", server: "fixture", tool: "log_visit", arguments: '{"note": "North pier"}', result: "Logged.", state: "ran" });
  await expect(pane(page).locator(".chat-call")).toHaveCount(1);
  await expect(call).toContainText("Ran log_visit from fixture");
});

test("Deny refuses the call", async ({ page }) => {
  const chat = await askedTurn(page);
  await receive(page, { type: "chatToolAsk", chat, id: "toolu_2", server: "fixture", tool: "log_visit", arguments: '{"note": "North pier"}' });
  await pane(page).locator(".chat-call").getByRole("button", { name: "Deny" }).click();
  expect(await toolAnswers(page)).toEqual([{ type: "chatToolAnswer", chat, id: "toolu_2", allow: false }]);
  await receive(page, { type: "chatToolCall", chat, id: "toolu_2", server: "fixture", tool: "log_visit", arguments: '{"note": "North pier"}', result: "", state: "denied" });
  await expect(pane(page).locator(".chat-call")).toContainText("Denied log_visit from fixture");
});

test("closing the chat or starting a new one stops its servers", async ({ page }) => {
  const chat = await askedTurn(page);
  await receive(page, { type: "chatDone", chat, finish: { kind: "done" } });
  await pane(page).getByRole("button", { name: "New" }).click();
  await pane(page).getByRole("button", { name: "Close" }).click();
  const closes = (await sent(page)).filter((message) => (message as { type: string }).type === "chatClose");
  expect(closes.length).toBe(2);
  expect(closes[0]).toEqual({ type: "chatClose", chat });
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

// M41.5: an answer's citations, Apply for a change it suggests, and Save Chat as Note.

async function answer(page: Page, text: string, notes: string[] = ["Pier.md"]): Promise<string> {
  await field(page).fill("How long is it?");
  await page.keyboard.press("Enter");
  const turn = (await chatSends(page)).at(-1);
  await receive(page, { type: "chatText", chat: turn?.chat, text });
  await receive(page, { type: "chatDone", chat: turn?.chat, finish: { kind: "done" }, notes });
  return turn?.chat ?? "";
}

const citations = (page: Page) => pane(page).locator(".chat-citation");

test("an answer's quotes link to their notes, and a quote the note does not hold says so", async ({ page }) => {
  await open(page, { peeks: { "Tides.md": "Low water at six.\n" } });
  await answer(page, 'It is long [[Pier]] "Forty metres from the wall to the last post" at [[Tides]] "Low water at six", not [[Pier#Depth]] "sixty metres".', ["Pier.md", "Tides.md"]);
  await expect(citations(page)).toHaveCount(3);
  await expect(citations(page).nth(1)).toContainText("Low water at six");
  await expect(citations(page).locator(".chat-missing")).toHaveCount(1);
  await expect(citations(page).nth(2).locator(".chat-missing")).toHaveText("Not found in note");
  await citations(page).nth(2).getByRole("link", { name: "Pier#Depth" }).click();
  expect((await sent(page)).filter((message) => (message as { type: string }).type === "openWikiLink")).toEqual([{ type: "openWikiLink", target: "Pier#Depth", create: false }]);
});

test("a quote from a note that did not go with the turn is not found", async ({ page }) => {
  await open(page, { peeks: { "Tides.md": "Low water at six.\n" } });
  await answer(page, '[[Tides]] "Low water at six"');
  await expect(citations(page).locator(".chat-missing")).toHaveText(["Not found in note"]);
});

const changeAnswer = "Say the length:\n\n<<<<<<< SEARCH\nForty metres from the wall to the last post.\n=======\nForty-two metres from the wall to the last post.\n>>>>>>> REPLACE";

test("Apply puts a suggested change in the note as a proposal, and the note stays as it was until Accept", async ({ page }) => {
  await open(page);
  await answer(page, changeAnswer);
  const change = pane(page).locator(".chat-change");
  await expect(change.locator(".chat-change-after")).toHaveText("Forty-two metres from the wall to the last post.");
  await change.getByRole("button", { name: "Apply" }).click();
  const proposal = page.getByRole("region", { name: "AI proposal" });
  await proposal.getByRole("button", { name: "Side by Side" }).click();
  await expect(proposal.locator(".cm-proposal-after")).toContainText("Forty-two metres from the wall");
  // The page holds no unsaved text until Accept, so the note on disk stays as it was.
  const unsaved = async () => ((await receive(page, { type: "flush" })) as { text: string } | null)?.text ?? null;
  expect(await unsaved()).toBeNull();
  await proposal.getByRole("button", { name: "Accept All" }).click();
  expect(await unsaved()).toBe(note.replace("Forty metres", "Forty-two metres"));
});

test("Apply says why when the note no longer holds the text a change replaces", async ({ page }) => {
  await open(page);
  await answer(page, changeAnswer.replace("SEARCH\nForty metres", "SEARCH\nFifty metres"));
  await pane(page).locator(".chat-change").getByRole("button", { name: "Apply" }).click();
  await expect(pane(page).locator(".chat-line")).toHaveText("The note does not hold the text this change replaces. It may have changed since the answer.");
  await expect(page.getByRole("region", { name: "AI proposal" })).toHaveCount(0);
});

test("Save as Note asks native to write the chat, and says where it went", async ({ page }) => {
  await open(page, { chatSaved: { title: "How long is it?" } });
  const chat = await answer(page, "Forty metres.");
  await pane(page).getByRole("button", { name: "Save as Note" }).click();
  expect((await sent(page)).filter((message) => (message as { type: string }).type === "chatSave")).toEqual([{ type: "chatSave", chat }]);
  await expect(pane(page).locator(".chat-line")).toHaveText("Saved as the note \u201cHow long is it?\u201d.");
});

test("Save as Note says why when native could not save it", async ({ page }) => {
  await open(page, { chatSaved: { problem: "This chat has no turns to save yet." } });
  await pane(page).getByRole("button", { name: "Save as Note" }).click();
  await expect(pane(page).locator(".chat-line")).toHaveText("This chat has no turns to save yet.");
});

// M50.7: All notes finds passages for each question, listed before Send.

const found = {
  passages: [
    { note: "Pier.md", heading: "Pier", hash: "a538a10fe2b4d57613d631cd29e7f278a0c4389541d1e508afe29a8a1177ab11", words: 9 },
    { note: "Harbour.md", hash: "92c411a317272a4cede969cc1f395c19f64cb2f83225f9a27ef58fbff60d6741", words: 7 },
  ],
};

test("All notes finds passages for the question, each a row Remove takes off, and the turn sends the rest", async ({ page }) => {
  await open(page, { noteIds: listed, chatFound: found });
  await field(page).pressSequentially("@");
  await expect(choices(page).first()).toHaveText("All notes");
  await page.keyboard.press("Enter");
  await expect(going(page)).toHaveText(["Pier.md12 wordsRemove", "All notesFinds passages for each questionRemove"]);
  await field(page).pressSequentially("How long is the pier?");
  await page.keyboard.press("Enter");
  await expect(pane(page).locator(".chat-asking-text")).toHaveText("2 passages from your notes go along, 16 words. Nothing leaves this Mac.");
  const finds = (await sent(page)).filter((message) => (message as { type: string }).type === "chatFind");
  expect(finds).toEqual([{ type: "chatFind", chat: (finds[0] as { chat: string }).chat, question: "How long is the pier?" }]);
  await expect(going(page)).toHaveText(["Pier.md12 wordsRemove", "All notesFinds passages for each questionRemove", "Pier.md › Pier9 wordsRemove", "Harbour.md7 wordsRemove"]);
  await pane(page).getByRole("button", { name: "Remove Harbour.md" }).click();
  await expect(pane(page).locator(".chat-asking-text")).toHaveText("1 passage from your notes goes along, 9 words. Nothing leaves this Mac.");
  expect(await chatSends(page)).toEqual([]);
  await pane(page).getByRole("button", { name: "Send", exact: true }).click();
  const [turn] = await chatSends(page);
  expect(turn).toEqual({ type: "chatSend", chat: turn?.chat, note: "Pier.md", text: note.replace(/<!-- margin:protect -->.*<!-- \/margin:protect -->/, "(protected)"), question: "How long is the pier?", passages: [{ note: "Pier.md", hash: "a538a10fe2b4d57613d631cd29e7f278a0c4389541d1e508afe29a8a1177ab11", words: 9 }] });
  await expect(going(page)).toHaveText(["Pier.md12 wordsRemove", "All notesFinds passages for each questionRemove"]);
});

test("with Claude, the line names the passages All notes found and counts their words with the note", async ({ page }) => {
  await open(page, { noteIds: listed, chatFound: found, aiPrepared: { context: [] } }, true);
  await field(page).pressSequentially("@all");
  await page.keyboard.press("Enter");
  await field(page).pressSequentially("How long is the pier?");
  await page.keyboard.press("Enter");
  await expect(pane(page).locator(".chat-asking-text")).toHaveText("Claude gets this note, Pier.md › Pier, and Harbour.md, 28 words, an estimated cost of under $0.01, before thinking.");
  expect(await chatSends(page)).toEqual([]);
});

// M50.8: a "how many" question's count from the index is a row too.
test("All notes lists a count from the index as a row, and the turn says to send it only while the row stays", async ({ page }) => {
  const counted = "Counted from the index: 2 notes AI may read match recipes and tested.";
  await open(page, { noteIds: listed, chatFound: { passages: [{ note: "Pier.md", heading: "Pier", hash: "a538a10fe2b4d57613d631cd29e7f278a0c4389541d1e508afe29a8a1177ab11", words: 9 }], count: counted } });
  await field(page).pressSequentially("@");
  await page.keyboard.press("Enter");
  await field(page).pressSequentially("How many recipes are tested?");
  await page.keyboard.press("Enter");
  await expect(going(page)).toHaveText(["Pier.md12 wordsRemove", "All notesFinds passages for each questionRemove", `Count from the index${counted}Remove`, "Pier.md › Pier9 wordsRemove"]);
  await pane(page).getByRole("button", { name: "Send", exact: true }).click();
  const [first] = await chatSends(page);
  expect((first as { count?: boolean }).count).toBe(true);
  await receive(page, { type: "chatDone", chat: first?.chat, finish: { kind: "done" } });
  await field(page).pressSequentially("And how many are drafts?");
  await page.keyboard.press("Enter");
  await pane(page).getByRole("button", { name: "Remove Count from the index" }).click();
  await pane(page).getByRole("button", { name: "Send", exact: true }).click();
  const [, second] = await chatSends(page);
  expect((second as { count?: boolean }).count).toBeUndefined();
});

// M50.9: with a model that takes tools, the line says how much more it may read, and the turn says so.
test("with Claude, All notes' line says how many more words of notes the model may read, and the turn lets it", async ({ page }) => {
  await open(page, { noteIds: listed, chatFound: { ...found, reads: { rounds: 5, words: 8000 } }, aiPrepared: { context: [] } }, true);
  await field(page).pressSequentially("@all");
  await page.keyboard.press("Enter");
  await field(page).pressSequentially("How long is the pier?");
  await page.keyboard.press("Enter");
  await expect(pane(page).locator(".chat-asking-text")).toHaveText(/^Claude gets this note, Pier\.md › Pier, and Harbour\.md, 28 words, and may read up to 8,000 more words of your notes in up to 5 rounds, an estimated cost of .+, before thinking\.$/);
  await pane(page).getByRole("button", { name: "Send", exact: true }).click();
  const [turn] = await chatSends(page);
  expect((turn as { notes?: boolean }).notes).toBe(true);
});

// M50.10: an answer that says the notes do not hold it can ask again across all notes, without the notes it had.
test("Search Harder asks the question again across all notes, leaving out the notes the answer had", async ({ page }) => {
  await open(page, { noteIds: listed, chatFound: found });
  await field(page).fill("How deep is the harbour?");
  await page.keyboard.press("Enter");
  const [turn] = await chatSends(page);
  await receive(page, { type: "chatText", chat: turn?.chat, text: "The notes given do not say." });
  await receive(page, { type: "chatDone", chat: turn?.chat, finish: { kind: "done" }, notes: ["Pier.md"] });
  await pane(page).getByRole("button", { name: "Search Harder" }).click();
  const finds = (await sent(page)).filter((message) => (message as { type: string }).type === "chatFind");
  expect(finds).toEqual([{ type: "chatFind", chat: turn?.chat, question: "How deep is the harbour?", excluding: ["Pier.md"] }]);
  await expect(going(page)).toHaveText(["Pier.md12 wordsRemove", "All notesFinds passages for each questionRemove", "Pier.md › Pier9 wordsRemove", "Harbour.md7 wordsRemove"]);
});

