import { expect, test } from "vitest";
import { additionDetail, additionRows, asked, atChoices, atWord, chatAsking, finished, held, newChat, noteWords, opened, outgoing, received, released, withdrawn, withoutAt } from "./chat";

const id = "6F1C2A8E-0B5B-4C55-9A3E-7D2C1B0A9F11";

test("a turn shows the question at once, then the answer as it arrives", () => {
  let view = asked(newChat(id), "How deep is the harbour?");
  expect(view).toEqual({ id, turns: [], asked: "How deep is the harbour?", answer: "", line: null, waiting: null });
  view = received(received(view, "Four "), "metres.");
  expect(view.answer).toBe("Four metres.");
});

test("a finished turn joins the chat, with the line about turns left out on this Mac", () => {
  const view = finished(received(asked(newChat(id), "How deep?"), "Four metres."), { kind: "done" }, "2 earlier turns did not fit on this Mac and were left out.");
  expect(view).toEqual({
    id,
    turns: [
      { role: "user", text: "How deep?" },
      { role: "assistant", text: "Four metres." },
    ],
    asked: null,
    answer: null,
    line: "2 earlier turns did not fit on this Mac and were left out.",
    waiting: null,
  });
});

test("a turn that failed leaves the chat as it was and says why, as native saved nothing", () => {
  const before = opened(id, [
    { role: "user", text: "How wide?" },
    { role: "assistant", text: "Forty metres." },
  ]);
  const view = finished(received(asked(before, "How deep?"), "Fo"), { kind: "failed", reason: "Claude is busy. Try again soon." });
  expect(view).toEqual({ ...before, line: "Claude is busy. Try again soon." });
});

test("a stopped turn says so, and an answer cut at the length limit says that", () => {
  expect(finished(asked(newChat(id), "How deep?"), { kind: "cancelled" }).line).toBe("Stopped.");
  expect(finished(asked(newChat(id), "How deep?"), { kind: "length" }).line).toBe("The answer ran past the model's length limit, so the chat keeps the turns before it.");
});

test("text for another chat, or with no turn in flight, changes nothing", () => {
  const idle = newChat(id);
  expect(received(idle, "stray")).toBe(idle);
  expect(finished(idle, { kind: "done" })).toBe(idle);
});

test("the open note goes with its protected passages as placeholders, and an empty question sends nothing", () => {
  const text = "Pier notes.\n<!-- margin:protect -->Gate code 4411<!-- /margin:protect -->\n";
  expect(outgoing(id, "Pier.md", text, "  How deep?  ")).toEqual({ type: "chatSend", chat: id, note: "Pier.md", text: "Pier notes.\n(protected)\n", question: "How deep?" });
  expect(outgoing(id, "", "", "How deep?")).toEqual({ type: "chatSend", chat: id, text: "", question: "How deep?" });
  expect(outgoing(id, "Pier.md", text, "   ")).toBeNull();
});

const pier = "# Pier\n\nForty metres from the wall to the last post.\n(protected)\n";
const rules = [{ title: ".margin/ai.md", words: 12, bytes: 64 }];

test("with Claude, the line names the note, the earlier turns and the folder's rules, and counts their words", () => {
  const view = opened(id, [
    { role: "user", text: "How deep is it?" },
    { role: "assistant", text: "Four metres." },
  ]);
  expect(chatAsking(view, "Pier.md", pier, rules, "under $0.01")).toBe("Claude gets this note, 2 earlier turns, and .margin/ai.md, 30 words, an estimated cost of under $0.01, before thinking.");
  expect(chatAsking(newChat(id), "Pier.md", pier, [], "under $0.01")).toBe("Claude gets this note, 12 words, an estimated cost of under $0.01, before thinking.");
});

test("a first question with no note open asks nothing first, as a short selection does", () => {
  expect(chatAsking(newChat(id), "", "", [], "under $0.01")).toBeNull();
});

test("a held question shows, takes no answer, and goes on Send or comes back on Cancel", () => {
  const waiting = held(newChat(id), "How deep?", "Claude gets this note, 12 words, an estimated cost of under $0.01, before thinking.");
  expect(waiting).toEqual({ id, turns: [], asked: "How deep?", answer: null, line: null, waiting: "Claude gets this note, 12 words, an estimated cost of under $0.01, before thinking." });
  expect(received(waiting, "Four")).toBe(waiting);
  expect(released(waiting)).toEqual({ id, turns: [], asked: "How deep?", answer: "", line: null, waiting: null });
  expect(withdrawn(waiting)).toEqual(newChat(id));
});

// M41.4: `@` in the field adds a note or folder to the list of what goes along.

test("an @ word runs from its @ to the caret, after a space or at the start, and no further", () => {
  expect(atWord("@Pi", 3)).toEqual({ start: 0, query: "Pi" });
  expect(atWord("compare @Harbour/Pi", 19)).toEqual({ start: 8, query: "Harbour/Pi" });
  expect(atWord("compare @", 9)).toEqual({ start: 8, query: "" });
  expect(atWord("mail me@home.org", 16)).toBeNull();
  expect(atWord("@Pier and more", 14)).toBeNull();
  expect(atWord("@Pier and more", 5)).toEqual({ start: 0, query: "Pier" });
  expect(atWord("@Pier", 3)).toBeNull();
});

test("an @ word completes to notes by name first, then by path, with each folder that holds a note, leaving out what the list holds", () => {
  const ids = ["Harbour/Pier.md", "Harbour/Tides/Spring.md", "Piano.md", "Journal/Pier walk.markdown", "Recipes.md"];
  expect(atChoices(ids, "pi", [])).toEqual(["Harbour/Pier.md", "Journal/Pier walk.markdown", "Piano.md"]);
  expect(atChoices(ids, "har", [])).toEqual(["Harbour/", "Harbour/Pier.md", "Harbour/Tides/", "Harbour/Tides/Spring.md"]);
  expect(atChoices(ids, "tides", ["Harbour/Tides/"])).toEqual(["Harbour/Tides/Spring.md"]);
  expect(atChoices(ids, "", []).length).toBe(8);
  expect(atChoices(ids, "zzz", [])).toEqual([]);
});

test("picking takes the @ word out of the field and keeps the rest", () => {
  expect(withoutAt("compare @Pi with the old one", { start: 8, query: "Pi" })).toBe("compare with the old one");
  expect(withoutAt("@Pi", { start: 0, query: "Pi" })).toBe("");
});

test("the open note's words count its protected passage as one placeholder", () => {
  expect(noteWords("Forty metres.\n<!-- margin:protect -->Gate code 4411<!-- /margin:protect -->\n")).toBe(3);
  expect(noteWords("")).toBe(0);
});

test("only the list's rows that send a note count toward Claude's line", () => {
  expect(
    additionRows([
      { path: "Harbour/", words: 412, notes: 3, keptOut: 1 },
      { path: "Private.md", words: 0, notes: 0, keptOut: 1, problem: "This note says ai: false, so it stays out of AI." },
    ]),
  ).toEqual([{ title: "Harbour/", words: 412, bytes: 0 }]);
});

test("a turn names the list's notes and folders, and sends none with no list", () => {
  expect(outgoing(id, "Pier.md", "Forty metres.", "Which is deeper?", ["Harbour/", "Tides.md"])).toEqual({ type: "chatSend", chat: id, note: "Pier.md", text: "Forty metres.", question: "Which is deeper?", adds: ["Harbour/", "Tides.md"] });
  expect(outgoing(id, "", "", "Which is deeper?", ["Harbour/"])).toEqual({ type: "chatSend", chat: id, text: "", question: "Which is deeper?", adds: ["Harbour/"] });
  expect(outgoing(id, "Pier.md", "Forty metres.", "How deep?", [])).toEqual({ type: "chatSend", chat: id, note: "Pier.md", text: "Forty metres.", question: "How deep?" });
});

test("with Claude, the line names each folder or note the list adds and counts its words", () => {
  const sentence = chatAsking(newChat(id), "Pier.md", "Forty metres.", [{ title: ".margin/ai.md", words: 12, bytes: 64 }, ...additionRows([{ path: "Harbour/", words: 412, notes: 3, keptOut: 0 }])], "$0.02");
  expect(sentence).toBe("Claude gets this note, .margin/ai.md, and Harbour/, 426 words, an estimated cost of $0.02, before thinking.");
});

test("a row says why nothing goes, or the words that go, from how many notes for a folder, and how many were kept out", () => {
  expect(additionDetail({ path: "Harbour/", words: 1240, notes: 3, keptOut: 1 })).toBe("1,240 words from 3 notes, 1 kept out of AI");
  expect(additionDetail({ path: "Harbour/", words: 9, notes: 1, keptOut: 0 })).toBe("9 words from 1 note");
  expect(additionDetail({ path: "Tides.md", words: 1, notes: 1, keptOut: 0 })).toBe("1 word");
  expect(additionDetail({ path: "Private.md", words: 0, notes: 0, keptOut: 1, problem: "This note says ai: false, so it stays out of AI." })).toBe("This note says ai: false, so it stays out of AI.");
});
