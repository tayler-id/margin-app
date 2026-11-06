import type { CommandId, CommandSpec, KeyChord } from "../commands/keys";

const row = (id: string, title: string, keys: readonly KeyChord[] = []): CommandSpec => ({ id: `ai.${id}` as CommandId, title, place: "editor", owner: "web", group: "AI", defaultKeys: keys });

export const aiMenuId = "ai.menu";

/** The AI rows of the table. They exist only while AI is on (SPEC "AI"). */
export const aiCommands: readonly CommandSpec[] = [
  row("rewrite", "Rewrite"),
  row("shorten", "Shorten"),
  row("expand", "Expand"),
  row("fixGrammar", "Fix Grammar"),
  row("changeTone", "Change Tone…"),
  row("changeReadingLevel", "Change Reading Level…"),
  row("translate", "Translate…"),
  row("outline", "Write Outline"),
  row("summarize", "Summarize"),
  row("notesToDraft", "Notes to Draft"),
  row("suggestHeadings", "Suggest Headings"),
  row("suggestTitle", "Suggest Title"),
  row("menu", "AI Commands", [{ key: "j", mods: ["cmd"] }]),
];

/** How a command differs from a rewrite of the selection, the caret's section or the note. */
export interface AIShape {
  /** "selectionOrNote" reads past the caret's section, and "note" also past a selection. */
  reads: "selectionOrNote" | "note";
  /** Where the reply goes: over what it read, below it, or on the title line. */
  lands: "over" | "below" | "title";
}

export const aiShapes: Readonly<Record<string, AIShape>> = {
  "ai.outline": { reads: "selectionOrNote", lands: "below" },
  "ai.summarize": { reads: "selectionOrNote", lands: "below" },
  "ai.suggestHeadings": { reads: "selectionOrNote", lands: "over" },
  "ai.suggestTitle": { reads: "note", lands: "title" },
};

/** What a command asks before it runs. */
export const aiAsks: Readonly<Record<string, string>> = {
  "ai.changeTone": "Which tone?",
  "ai.changeReadingLevel": "Which reading level?",
  "ai.translate": "Into which language?",
};
