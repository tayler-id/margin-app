import type { AIContextRow, AIFinishRow, ChatTurn, WebToNative } from "../bridge/protocol";
import { plural } from "./across";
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
}

export function newChat(id: string): ChatView {
  return { id, turns: [], asked: null, answer: null, line: null, waiting: null };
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
export function chatAsking(view: ChatView, note: string, text: string, context: readonly AIContextRow[], cost: string): string | null {
  const count = (words: string) => words.split(/\s+/).filter(Boolean).length;
  const words = count(text) + view.turns.reduce((sum, turn) => sum + count(turn.text), 0) + context.reduce((sum, row) => sum + row.words, 0);
  const going = [...(note === "" ? [] : ["this note"]), ...(view.turns.length === 0 ? [] : [plural(view.turns.length, "earlier turn")]), ...context.map(({ title }) => title)];
  if (going.length === 0 && words <= longQuestion) return null;
  const named = going.length === 0 ? "this question" : new Intl.ListFormat("en-US").format(going);
  return `Claude gets ${named}, ${words.toLocaleString("en-US")} words, an estimated cost of ${cost}, before thinking.`;
}

export function received(view: ChatView, text: string): ChatView {
  return view.answer === null ? view : { ...view, answer: view.answer + text };
}

export function finished(view: ChatView, finish: AIFinishRow, leftOut?: string): ChatView {
  if (view.asked === null) return view;
  const idle = { ...view, asked: null, answer: null };
  switch (finish.kind) {
    case "done":
      return { ...idle, turns: [...view.turns, { role: "user", text: view.asked }, { role: "assistant", text: view.answer ?? "" }], line: leftOut ?? null };
    case "cancelled":
      return { ...idle, line: "Stopped." };
    case "length":
      return { ...idle, line: "The answer ran past the model's length limit, so the chat keeps the turns before it." };
    case "refused":
    case "failed":
      return { ...idle, line: finish.reason ?? "The answer did not arrive." };
  }
}

/** The message a turn sends, with the open note's protected passages as placeholders, or null for an empty question. */
export function outgoing(chat: string, note: string, text: string, question: string): Extract<WebToNative, { type: "chatSend" }> | null {
  const trimmed = question.trim();
  if (trimmed === "") return null;
  return note === "" ? { type: "chatSend", chat, text: "", question: trimmed } : { type: "chatSend", chat, note, text: withoutProtected(text), question: trimmed };
}
