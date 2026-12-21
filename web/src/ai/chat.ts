import type { ChatPassage, ChatReads, AIContextRow, AIFinishRow, AIPage, ChatAddition, ChatCallRow, ChatSearchRow, ChatToolRow, ChatTurn, WebToNative } from "../bridge/protocol";
import { plural } from "./across";
import { type AnswerPart, type AskSource, readAnswer } from "./answer";
import { withoutProtected } from "./protect";

/** Past this many words a question is no longer one the user read whole, as for a selection. */
const longQuestion = 1000;

// M41.3: what the chat pane shows. Native answers each turn and saves it once the answer is
// complete, so the pane adds a turn to the chat only when native says it finished.

export interface ChatView {
  id: string;
  turns: ChatTurn[];
  /** The question in flight, shown at once, and its answer as it arrives. */
  asked: string | null;
  answer: string | null;
  /** The line under the last turn: the turns left out on this Mac, or why a turn failed. */
  line: string | null;
  /** With Claude, what the turn would send, shown until Send or Cancel. */
  waiting: string | null;
  /** The web searches the turn in flight ran (M41.20). */
  searches: ChatSearchRow[];
  /** The tools the chat may call, and the calls of the turn in flight (M41.21). */
  tools: ChatToolRow[];
  calls: ChatCallRow[];
}

export function newChat(id: string): ChatView {
  return { id, turns: [], asked: null, answer: null, line: null, waiting: null, searches: [], tools: [], calls: [] };
}

export function opened(id: string, turns: ChatTurn[]): ChatView {
  return { ...newChat(id), turns };
}

export function asked(view: ChatView, question: string): ChatView {
  return { ...view, asked: question, answer: "", line: null };
}

/** The question held back while Claude's line asks first, or while the folder's rules are read. */
export function held(view: ChatView, question: string, sentence: string | null): ChatView {
  return { ...view, asked: question, answer: null, line: null, waiting: sentence };
}

/** Send: the question goes and its answer is awaited. */
export function released(view: ChatView): ChatView {
  return { ...view, answer: "", waiting: null };
}

/** Cancel: nothing went, and the chat is as it was. */
export function withdrawn(view: ChatView): ChatView {
  return { ...view, asked: null, answer: null, waiting: null };
}

/**
 * Claude's line before a turn leaves the Mac, worded as Ask About Notes words it: what goes, its words
 * and the cost. Null when only the typed question goes and it is short, as a short selection asks nothing.
 */
export function chatAsking(view: ChatView, note: string, text: string, context: readonly AIContextRow[], cost: string, provider = "Claude", searches = false, reads?: ChatReads): string | null {
  const count = (words: string) => words.split(/\s+/).filter(Boolean).length;
  const words = count(text) + view.turns.reduce((sum, turn) => sum + count(turn.text), 0) + context.reduce((sum, row) => sum + row.words, 0);
  const going = [...(note === "" ? [] : ["this note"]), ...(view.turns.length === 0 ? [] : [plural(view.turns.length, "earlier turn")]), ...context.map(({ title }) => title)];
  if (going.length === 0 && words <= longQuestion && reads === undefined) return null;
  const named = going.length === 0 ? "this question" : new Intl.ListFormat("en-US").format(going);
  // M50.9: the note tools' cap, which the estimate counts as read in full.
  const reading = reads === undefined ? "" : `, and may read up to ${reads.words.toLocaleString("en-US")} more words of your notes in up to ${plural(reads.rounds, "round")}`;
  return `${provider} gets ${named}, ${words.toLocaleString("en-US")} words${reading}${searches ? ", and up to 5 web searches" : ""}, an estimated cost of ${cost}, before thinking.`;
}

/** The tools the chat may call, once its servers have started (M41.21). */
export function toolsListed(view: ChatView, tools: readonly ChatToolRow[]): ChatView {
  return { ...view, tools: [...tools] };
}

/** A call of the turn in flight: one that asks, then the same call once it ran or was denied. */
export function called(view: ChatView, call: ChatCallRow): ChatView {
  if (view.asked === null) return view;
  const at = view.calls.findIndex(({ id }) => id === call.id);
  return { ...view, calls: at < 0 ? [...view.calls, call] : view.calls.map((each, index) => (index === at ? call : each)) };
}

/** A web search native ran for the turn in flight (M41.20). */
export function searched(view: ChatView, search: ChatSearchRow): ChatView {
  return view.asked === null ? view : { ...view, searches: [...view.searches, search] };
}

export function received(view: ChatView, text: string): ChatView {
  return view.answer === null ? view : { ...view, answer: view.answer + text };
}

/** The turn as native ended it. A done answer keeps the notes native says went with it, which its quotes are checked against. */
export function finished(view: ChatView, finish: AIFinishRow, leftOut?: string, notes?: readonly string[], sources?: readonly AIPage[]): ChatView {
  if (view.asked === null) return view;
  const idle = { ...view, asked: null, answer: null, searches: [], calls: [] };
  const found = { ...(sources === undefined || sources.length === 0 ? {} : { sources: [...sources] }), ...(view.searches.length === 0 ? {} : { searches: view.searches }), ...(view.calls.length === 0 ? {} : { calls: view.calls }) };
  switch (finish.kind) {
    case "done":
      return { ...idle, turns: [...view.turns, { role: "user", text: view.asked }, { role: "assistant", text: view.answer ?? "", ...(notes === undefined || notes.length === 0 ? {} : { notes: [...notes] }), ...found }], line: leftOut ?? null };
    case "cancelled":
      return { ...idle, line: "Stopped." };
    case "length":
      return { ...idle, line: "The answer ran past the model's length limit, so the chat keeps the turns before it." };
    case "refused":
    case "failed":
      return { ...idle, line: finish.reason ?? "The answer did not arrive." };
  }
}

/** The `@` word the caret ends, from its `@`, and what follows it so far. Null when the caret ends no such word. */
export function atWord(value: string, caret: number): { start: number; query: string } | null {
  const found = /(?:^|\s)@([^\s@]*)$/.exec(value.slice(0, caret));
  // A caret inside a word completes nothing, so editing the middle of one leaves it alone.
  if (!found || /^\S/.test(value.slice(caret))) return null;
  const query = found[1] ?? "";
  return { start: caret - query.length - 1, query };
}

/** The notes and folders an `@` word completes to, best first, at most eight, leaving out what the list holds. A folder ends in a slash. */
export function atChoices(ids: readonly string[], query: string, taken: readonly string[]): string[] {
  const folders = new Set<string>();
  for (const id of ids) {
    const parts = id.split("/");
    for (let end = 1; end < parts.length; end += 1) folders.add(`${parts.slice(0, end).join("/")}/`);
  }
  const wanted = query.toLowerCase();
  const all = !taken.includes(allNotes) && "all notes".startsWith(wanted) ? [allNotes] : [];
  const name = (path: string) => (path.endsWith("/") ? (path.slice(0, -1).split("/").pop() ?? "") : (path.split("/").pop() ?? "").replace(/\.[^.]+$/, "")).toLowerCase();
  const ranked = [...folders, ...ids].flatMap((path) => {
    if (taken.includes(path)) return [];
    if (name(path).startsWith(wanted)) return [{ path, rank: 0 }];
    return path.toLowerCase().includes(wanted) ? [{ path, rank: 1 }] : [];
  });
  ranked.sort((a, b) => a.rank - b.rank || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return [...all, ...ranked.map(({ path }) => path)].slice(0, 8);
}

/** The field once the `@` word's note or folder joined the list. */
export function withoutAt(value: string, at: { start: number; query: string }): string {
  const before = value.slice(0, at.start);
  const after = value.slice(at.start + 1 + at.query.length);
  return before.endsWith(" ") && after.startsWith(" ") ? before + after.slice(1) : before + after;
}

/** The words of the open note as they would go, its protected passages as placeholders. */
export function noteWords(text: string): number {
  return withoutProtected(text).split(/\s+/).filter(Boolean).length;
}

/** What a row of the list says beside its name: why nothing goes, or the words that go and from how many notes. */
export function additionDetail(row: ChatAddition): string {
  if (row.path === allNotes) return "Finds passages for each question";
  if (row.problem !== undefined) return row.problem;
  if (row.searched === true) return `Up to ${plural(row.words, "word")} found for each question, from ${plural(row.notes, "note")}`;
  const from = row.path.endsWith("/") ? ` from ${plural(row.notes, "note")}` : "";
  return `${plural(row.words, "word")}${from}${row.keptOut > 0 ? `, ${row.keptOut.toLocaleString("en-US")} kept out of AI` : ""}`;
}

/** The list's rows as Claude's line names and counts them: each that sends a note. */
export function additionRows(additions: readonly ChatAddition[]): AIContextRow[] {
  return additions.filter(({ notes }) => notes > 0).map(({ path, words }) => ({ title: path, words, bytes: 0 }));
}

/** The list's All notes row (M50.7). No note's path is one character with no extension, so it names no note. */
export const allNotes = "*";

/** What a choice of the `@` list shows. */
export function choiceLabel(path: string): string {
  return path === allNotes ? "All notes" : path;
}

/** A passage as the list and the line name it: its note, and its heading when it has one. */
export function passageTitle({ note, heading }: ChatPassage): string {
  return heading === undefined ? note : `${note} › ${heading}`;
}

/** The passages All notes found, as Claude's line names and counts them. */
export function passageRows(passages: readonly ChatPassage[]): AIContextRow[] {
  return passages.map((passage) => ({ title: passageTitle(passage), words: passage.words, bytes: 0 }));
}

/** The sentence Chat's instructions ask for when the notes given do not hold the answer (M50.10). */
export const notFound = "The notes given do not say.";

/** Whether an answer says the notes given do not hold it, which offers Search Harder. */
export function missed(answer: string): boolean {
  return answer.toLowerCase().includes(notFound.slice(0, -1).toLowerCase());
}

/** All notes' count from the index, as Claude's line names and counts it (M50.8). */
export function countRows(count: string | null): AIContextRow[] {
  return count === null ? [] : [{ title: "a count from the index", words: count.split(/\s+/).filter(Boolean).length, bytes: 0 }];
}

/** On this Mac, what the line says goes along with a question All notes searched for. */
export function passagesLine(passages: readonly ChatPassage[]): string {
  if (passages.length === 0) return "All notes found no passage for this question, so it goes without one.";
  const words = passages.reduce((sum, { words }) => sum + words, 0);
  return `${plural(passages.length, "passage")} from your notes ${passages.length === 1 ? "goes" : "go"} along, ${words.toLocaleString("en-US")} words. Nothing leaves this Mac.`;
}

/** The message a turn sends, with the open note's protected passages as placeholders, or null for an empty question. */
export function outgoing(chat: string, note: string, text: string, question: string, adds: readonly string[] = []): Extract<WebToNative, { type: "chatSend" }> | null {
  const trimmed = question.trim();
  if (trimmed === "") return null;
  const message: Extract<WebToNative, { type: "chatSend" }> = note === "" ? { type: "chatSend", chat, text: "", question: trimmed } : { type: "chatSend", chat, note, text: withoutProtected(text), question: trimmed };
  return adds.length === 0 ? message : { ...message, adds: [...adds] };
}

/** A piece of an answer: text, a citation checked against the notes that went, or a change it suggests to the open note. */
export type ChatPart = AnswerPart | { kind: "change"; search: string; replace: string };

/**
 * A change in the form Chat's instructions ask for, as Aider's edit format writes one: the open
 * note's text exactly as it is, then the text as it should read. A block not yet ended stays text.
 */
const changeBlock = /<<<<<<< SEARCH\n([\s\S]*?)\n=======\n([\s\S]*?)\n>>>>>>> REPLACE/g;

/** An answer split into its text, its citations checked as Ask About Notes checks them, and the changes it suggests. */
export function answerParts(reply: string, sources: readonly AskSource[]): ChatPart[] {
  const parts: ChatPart[] = [];
  let at = 0;
  for (const match of reply.matchAll(changeBlock)) {
    if (match.index > at) parts.push(...readAnswer(reply.slice(at, match.index), sources));
    parts.push({ kind: "change", search: match[1] ?? "", replace: match[2] ?? "" });
    at = match.index + match[0].length;
  }
  if (at < reply.length) parts.push(...readAnswer(reply.slice(at), sources));
  return parts;
}

/** Where a suggested change goes: the one place the note holds its text, or why there is none. */
export function placeChange(note: string, search: string): { from: number; to: number } | { problem: string } {
  if (search === "") return { problem: "This change names no text to replace." };
  const from = note.indexOf(search);
  if (from < 0) return { problem: "The note does not hold the text this change replaces. It may have changed since the answer." };
  let count = 0;
  // Bounded by the note's length, so the count ends even for a search that matches everywhere.
  for (let at = from; at >= 0 && at < note.length; at = note.indexOf(search, at + 1)) count += 1;
  if (count > 1) return { problem: `The note holds the text this change replaces in ${count.toLocaleString("en-US")} places, so Margin cannot tell which one.` };
  return { from, to: from + search.length };
}

/**
 * What an answer's quotes are checked against: each note that went with its turn, the open note
 * as it is now and any other as native reads it, its protected passages as placeholders as they went.
 * A note not read yet is left out until it is.
 */
export function turnSources(notes: readonly string[] | undefined, open: { id: string; text: string }, texts: ReadonlyMap<string, string>): AskSource[] {
  return (notes ?? []).flatMap((id) => {
    const text = id === open.id ? open.text : texts.get(id);
    return text === undefined ? [] : [{ id, text: withoutProtected(text) }];
  });
}
