import { expect, test } from "vitest";
import { asked, chatAsking, finished, held, newChat, opened, outgoing, received, released, withdrawn } from "./chat";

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
