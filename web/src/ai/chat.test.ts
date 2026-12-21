import { expect, test } from "vitest";
import { additionDetail, additionRows, allNotes, answerParts, missed, notFound, asked, atChoices, atWord, chatAsking, choiceLabel, finished, held, newChat, noteWords, opened, outgoing, passageRows, passagesLine, placeChange, received, released, turnSources, withdrawn, withoutAt } from "./chat";

const id = "6F1C2A8E-0B5B-4C55-9A3E-7D2C1B0A9F11";

test("a turn shows the question at once, then the answer as it arrives", () => {
  let view = asked(newChat(id), "How deep is the harbour?");
  expect(view).toEqual({ id, turns: [], asked: "How deep is the harbour?", answer: "", line: null, waiting: null, searches: [], tools: [], calls: [] });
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
    searches: [],
    tools: [],
    calls: [],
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
  expect(waiting).toEqual({ id, turns: [], asked: "How deep?", answer: null, line: null, waiting: "Claude gets this note, 12 words, an estimated cost of under $0.01, before thinking.", searches: [], tools: [], calls: [] });
  expect(received(waiting, "Four")).toBe(waiting);
  expect(released(waiting)).toEqual({ id, turns: [], asked: "How deep?", answer: "", line: null, waiting: null, searches: [], tools: [], calls: [] });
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

// M41.5: citations, Apply and Save Chat as Note.

const pierNote = "# Pier\n\nForty metres from the wall\nto the last post.\n";

test("an answer's citations are checked against the notes that went with it, as Ask About Notes checks them", () => {
  const reply = 'It is long [[Pier]] "Forty metres from the wall to the last post" and deep [[Pier#Depth]] "sixty metres". [[Tides]] "low water at six"';
  expect(answerParts(reply, [{ id: "Pier.md", text: pierNote }])).toEqual([
    { kind: "text", text: "It is long " },
    { kind: "citation", note: "Pier", quote: "Forty metres from the wall to the last post", found: true },
    { kind: "text", text: " and deep " },
    { kind: "citation", note: "Pier", heading: "Depth", quote: "sixty metres", found: false },
    { kind: "text", text: ". " },
    { kind: "citation", note: "Tides", quote: "low water at six", found: false },
  ]);
  // A quote from a note that did not go along is not found, even when that note holds it.
  expect(answerParts('[[Pier]] "Forty metres from the wall"', [])).toEqual([{ kind: "citation", note: "Pier", quote: "Forty metres from the wall", found: false }]);
});

test("a suggested change is its own part, with the text it replaces and the text it suggests", () => {
  const reply = "Say how long it is:\n\n<<<<<<< SEARCH\nForty metres from the wall\nto the last post.\n=======\nForty metres from the wall to the last post, [[Tides]] \"at low water\".\n>>>>>>> REPLACE\n\nThat is all.";
  expect(answerParts(reply, [])).toEqual([
    { kind: "text", text: "Say how long it is:\n\n" },
    { kind: "change", search: "Forty metres from the wall\nto the last post.", replace: 'Forty metres from the wall to the last post, [[Tides]] "at low water".' },
    { kind: "text", text: "\n\nThat is all." },
  ]);
  // A block still arriving, or one missing its end, stays text.
  expect(answerParts("<<<<<<< SEARCH\nForty\n=======\nFifty", [])).toEqual([{ kind: "text", text: "<<<<<<< SEARCH\nForty\n=======\nFifty" }]);
});

test("a change goes where the note holds its text exactly once, and says why it cannot otherwise", () => {
  expect(placeChange(pierNote, "Forty metres from the wall\nto the last post.")).toEqual({ from: 8, to: 52 });
  expect(placeChange(pierNote, "Fifty metres")).toEqual({ problem: "The note does not hold the text this change replaces. It may have changed since the answer." });
  expect(placeChange("the post\nthe post\n", "the post")).toEqual({ problem: "The note holds the text this change replaces in 2 places, so Margin cannot tell which one." });
  expect(placeChange(pierNote, "")).toEqual({ problem: "This change names no text to replace." });
});

test("a turn's sources are the notes that went with it: the open note as it is now, and the others as native reads them", () => {
  const open = { id: "Pier.md", text: "Gate <!-- margin:protect -->4411<!-- /margin:protect --> by the wall.\n" };
  const texts = new Map([["Tides.md", "Low water at six.\n"]]);
  expect(turnSources(["Pier.md", "Tides.md", "Harbour/Map.md"], open, texts)).toEqual([
    { id: "Pier.md", text: "Gate (protected) by the wall.\n" },
    { id: "Tides.md", text: "Low water at six.\n" },
  ]);
  expect(turnSources(undefined, open, texts)).toEqual([]);
});

test("a finished answer keeps the notes native says went with it", () => {
  const view = finished(received(asked(newChat(id), "How long?"), "Forty metres."), { kind: "done" }, undefined, ["Pier.md"]);
  expect(view.turns).toEqual([{ role: "user", text: "How long?" }, { role: "assistant", text: "Forty metres.", notes: ["Pier.md"] }]);
});

// M50.7: Chat's All notes row.
const passages = [
  { note: "Pier.md", heading: "Pier", hash: "a538a10fe2b4d57613d631cd29e7f278a0c4389541d1e508afe29a8a1177ab11", words: 9 },
  { note: "Harbour.md", hash: "92c411a317272a4cede969cc1f395c19f64cb2f83225f9a27ef58fbff60d6741", words: 7 },
];

test("@ offers All notes first while what follows it could start those words, and once only", () => {
  expect(atChoices(["Pier.md", "Harbour/Tides.md"], "", [])).toEqual([allNotes, "Harbour/", "Harbour/Tides.md", "Pier.md"]);
  expect(atChoices(["Pier.md", "Harbour/Tides.md"], "all n", [])).toEqual([allNotes]);
  expect(atChoices(["Pier.md", "Harbour/Tides.md"], "har", [])).toEqual(["Harbour/", "Harbour/Tides.md"]);
  expect(atChoices(["Pier.md"], "", [allNotes])).toEqual(["Pier.md"]);
  expect(choiceLabel(allNotes)).toBe("All notes");
  expect(choiceLabel("Harbour/")).toBe("Harbour/");
});

test("the All notes row says what it does, and adds no note of its own to the line's count", () => {
  const row = { path: allNotes, words: 0, notes: 0, keptOut: 0 };
  expect(additionDetail(row)).toBe("Finds passages for each question");
  expect(additionRows([row])).toEqual([]);
});

test("each passage is a row the line counts, named by its note and heading", () => {
  expect(passageRows(passages)).toEqual([
    { title: "Pier.md › Pier", words: 9, bytes: 0 },
    { title: "Harbour.md", words: 7, bytes: 0 },
  ]);
});

test("on this Mac the line counts the passages and their words", () => {
  expect(passagesLine(passages)).toBe("2 passages from your notes go along, 16 words. Nothing leaves this Mac.");
  expect(passagesLine(passages.slice(0, 1))).toBe("1 passage from your notes goes along, 9 words. Nothing leaves this Mac.");
  expect(passagesLine([])).toBe("All notes found no passage for this question, so it goes without one.");
});

test("with Claude the line names each passage and counts its words", () => {
  expect(chatAsking(newChat("c"), "", "", passageRows(passages), "under $0.01")).toBe("Claude gets Pier.md › Pier and Harbour.md, 16 words, an estimated cost of under $0.01, before thinking.");
});

test("with the note tools the line says how much more the model may read, before anything goes (M50.9)", () => {
  expect(chatAsking(newChat("c"), "", "", passageRows(passages), "under $0.05", "Claude", false, { rounds: 5, words: 8000 })).toBe(
    "Claude gets Pier.md › Pier and Harbour.md, 16 words, and may read up to 8,000 more words of your notes in up to 5 rounds, an estimated cost of under $0.05, before thinking.",
  );
  expect(chatAsking(newChat("c"), "", "", [], "under $0.01", "OpenAI", false, { rounds: 1, words: 500 })).toBe(
    "OpenAI gets this question, 0 words, and may read up to 500 more words of your notes in up to 1 round, an estimated cost of under $0.01, before thinking.",
  );
});

test("a folder too big for the room says each question searches it (M50.10)", () => {
  expect(additionDetail({ path: "Journal/", words: 6000, notes: 140, keptOut: 0, searched: true })).toBe("Up to 6,000 words found for each question, from 140 notes");
});

test("an answer that says the notes given do not say it offers Search Harder", () => {
  expect(notFound).toBe("The notes given do not say.");
  expect(missed("The notes given do not say.")).toBe(true);
  expect(missed("The notes given do not say how deep it is.")).toBe(true);
  expect(missed("Four metres. [[Pier]] \"forty metres\"")).toBe(false);
});

