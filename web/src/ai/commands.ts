import type { CommandId, CommandSpec, KeyChord } from "../commands/keys";
import type { AICheck } from "./check";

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
  row("draftFromTemplate", "Draft from Template…"),
  row("suggestHeadings", "Suggest Headings"),
  row("suggestTitle", "Suggest Title"),
  row("proseToTable", "Prose to Table"),
  row("proseToChecklist", "Prose to Checklist"),
  row("actionItems", "Pull Action Items"),
  row("meetingNotes", "Meeting Notes from Transcript"),
  row("proseToDiagram", "Prose to Diagram"),
  row("explain", "Explain"),
  row("writeTests", "Write Tests for Block"),
  row("reviewDraft", "Review Draft"),
  row("checkAgainst", "Check Against…"),
  row("ask", "Ask About Notes…"),
  row("chat", "Ask in Chat"),
  row("describeImage", "Describe Image"),
  row("needsReview", "Notes Needing Review"),
  row("reviewProposals", "Review Agent Proposals"),
  row("across", "Change Across Notes…"),
  row("undoAcross", "Undo Change Across Notes"),
  row("menu", "AI Commands", [{ key: "j", mods: ["cmd"] }]),
];

/** How a command differs from a rewrite of the selection, the caret's section or the note. */
export interface AIShape {
  /** "selectionOrNote" reads past the caret's section, "note" also past a selection, and "block" only the code or equation at the caret. */
  reads?: "selectionOrNote" | "note" | "block";
  /** Where the reply goes: over what it read, below it, on the title line, in a popover that can insert it below, or in a list above the note. */
  lands: "over" | "below" | "title" | "popover" | "list";
  /** The shape the reply must have before the user is offered it. */
  check?: AICheck;
  /** The reply pours what it read into text that came with the run, so that text's details are not new. */
  fills?: true;
  /**
   * Margin selected the text and not the user, and the detail that goes with it names what the
   * text holds. So Claude always asks first, and protected text anywhere in it stops the run.
   */
  picked?: true;
  /** What the run's box says while a reply that lands in a list is on its way, when the run reads less than the note. */
  waiting?: string;
  /** The heading a reply that lands below goes under (M24.49). */
  heading?: string;
  /** What the run says when the reply is empty, in place of "Did not parse" (M24.49). */
  empty?: string;
  /**
   * The reply's new names and numbers are claims that running it checks, such as a test's expected
   * values (M35.4), so none is flagged for a second look.
   */
  checkedByRun?: true;
  /** Text the command reads only when it holds a transcript's times, as Transcribe Audio… writes them (M41.9). */
  needs?: "transcript";
}

export const aiShapes: Readonly<Record<string, AIShape>> = {
  "ai.outline": { reads: "selectionOrNote", lands: "below" },
  "ai.summarize": { reads: "selectionOrNote", lands: "below" },
  "ai.suggestHeadings": { reads: "selectionOrNote", lands: "over" },
  "ai.draftFromTemplate": { reads: "selectionOrNote", lands: "over", fills: true },
  "ai.suggestTitle": { reads: "note", lands: "title" },
  "ai.proseToTable": { lands: "over", check: "table" },
  "ai.proseToChecklist": { lands: "over", check: "checklist" },
  "ai.actionItems": { reads: "note", lands: "below", check: "checklist", heading: "Action items", empty: "The note holds no action items." },
  "ai.meetingNotes": { reads: "selectionOrNote", lands: "below", check: "meetingNotes", needs: "transcript" },
  "ai.proseToDiagram": { lands: "below", check: "mermaid" },
  "ai.explain": { reads: "block", lands: "popover" },
  "ai.writeTests": { reads: "block", lands: "below", check: "testBlock", checkedByRun: true },
  "ai.reviewDraft": { reads: "note", lands: "list" },
  "ai.checkAgainst": { reads: "note", lands: "list" },
  // Review's two (M23.7). Each reads the statement Review selects. One answers into Review's list, and one is a proposal over the statement.
  "ai.explainFinding": { lands: "list", picked: true, waiting: "Explaining this finding" },
  "ai.proposeFix": { lands: "over", picked: true },
};

/** What a command asks before it runs. */
export const aiAsks: Readonly<Record<string, string>> = {
  "ai.changeTone": "Which tone?",
  "ai.changeReadingLevel": "Which reading level?",
  "ai.translate": "Into which language?",
  "ai.ask": "What do you want to know?",
  "ai.across": "What should change?",
};
