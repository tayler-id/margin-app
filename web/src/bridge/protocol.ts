import type { FoundConfig } from "../editor/editorconfig";
import type { FoundPrettierConfig } from "../editor/prettier";
import type { ProjectFile } from "../editor/frontmatter-check";
import type { ValeFiles } from "../editor/style-check";
import type { PropertyValue } from "../bases/properties";
import type { QueryTarget } from "../schema/run-plan";

export type NoteId = string;

export const profiles = ["commonmark", "github", "obsidian", "pandoc", "multimarkdown", "all"] as const;
export type Profile = (typeof profiles)[number];
export const editorModes = ["edit", "split", "preview"] as const;
export type EditorMode = (typeof editorModes)[number];
export const fontFamilies = ["system", "monospaced", "serif"] as const;
export type FontFamily = (typeof fontFamilies)[number];
/** Settings' Text direction (M24.351). */
export const textDirections = ["auto", "ltr", "rtl"] as const;
export type TextDirection = (typeof textDirections)[number];
/** Settings' Theme (M24.37). */
export const themes = ["standard", "sepia"] as const;
export type Theme = (typeof themes)[number];
export const saveOutcomes = ["written", "unchanged", "stale", "readOnly", "failed"] as const;
export type SaveOutcome = (typeof saveOutcomes)[number];

export const nativePlaces = ["panel", "search"] as const;
export const keyMods = ["cmd", "shift", "alt", "ctrl", "fn"] as const;
export const paletteOutcomes = ["nothing", "page", "native"] as const;
export const aiScopes = ["selection", "section", "note"] as const;
export const aiFinishes = ["done", "cancelled", "length", "refused", "failed"] as const;
export const authorshipKinds = ["ai", "you", "unknown"] as const;
export const dependsStates = ["changed", "missing"] as const;

/** Dollars per million tokens, from a table dated `pricesDate`. */
/** A plugin that is on, as native lists it for the page to make its frame (M32.31). */
export interface PluginSpec {
  name: string;
  commands: { id: string; title: string }[];
  slash: { id: string; title: string }[];
  blocks: string[];
}

export interface AIClaudeState {
  model: string;
  rates: { input: number; output: number; cacheRead: number; cacheWrite: number };
  pricesDate: string;
  /** What native adds to every run before the note, in bytes (M25-P3-2). */
  promptBytes?: number;
  /** The provider's name for the Send bar, when it is not Claude (M41.15). */
  provider?: string;
}

/** Who wrote a passage (D26). */
export interface AuthorshipSource {
  kind: (typeof authorshipKinds)[number];
  provider?: string;
  model?: string;
  at?: string;
}

/** A passage with its text, so it can find its place again after an edit outside Margin. */
export interface AuthorshipSpan {
  from: number;
  to: number;
  quote: string;
  source: AuthorshipSource;
}

/** A change an agent asks for, which waits for the user. A new note has an empty `base` and `digest`. */
export interface AgentProposal {
  id: number;
  client: string;
  why: string;
  path: NoteId;
  base: string;
  digest: string;
  text: string;
}

/** A note whose `depends:` needs a look. */
export interface DependsRow {
  id: NoteId;
  target: string;
  dependency?: NoteId;
  state: (typeof dependsStates)[number];
}

/** A part of a note a question points at. */
export interface AskPassage {
  id: NoteId;
  heading?: string;
  text: string;
}

/** The reply to aiAskRead. */
export interface AskNotes {
  passages: AskPassage[];
  context: AIContextRow[];
}

/** One note's accepted text, with the digest of the bytes it was made from. */
export interface AcrossEdit {
  id: NoteId;
  digest: string;
  text: string;
  authorship?: AuthorshipSpan[];
}

/** One note as it stands, or why it stays out. */
export interface AcrossNote {
  id: NoteId;
  text?: string;
  digest?: string;
  problem?: string;
}

/** The reply to aiAcrossRead. */
export interface AcrossNotes {
  notes: AcrossNote[];
  context: AIContextRow[];
}

/** The reply to aiAcrossApply and aiAcrossUndo. */
export interface AcrossResult {
  applied: NoteId[];
  held: { id: NoteId; reason: string }[];
}

/** A file in `.margin/templates/`: its name without `.md`, and its text in the snippet syntax. */
export interface TemplateRow {
  name: string;
  text: string;
}

/** A file in `.margin/commands/`. `problem` says why it cannot run. */
export interface SavedCommandRow {
  id: string;
  title: string;
  problem?: string;
}

/** A command's own model and its dated rates (M41.19). */
export interface CommandModelRow {
  command: string;
  model: string;
  rates: { input: number; output: number; cacheRead: number; cacheWrite: number };
}

export interface AIFinishRow {
  kind: (typeof aiFinishes)[number];
  reason?: string;
}

export interface AIUsageRow {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

export interface KeyChordRow {
  key: string;
  mods: (typeof keyMods)[number][];
}

/** A menu item or search field key, as the command table holds it. Native runs it. */
export interface NativeCommand {
  id: string;
  title: string;
  place: (typeof nativePlaces)[number];
  group: string;
  defaultKeys: KeyChordRow[];
  fixed?: boolean;
}

/** The page's answer to bindings: what every command really has after the rules in SPEC "Commands". */
export interface ResolvedKeys {
  commands: { id: string; title: string; place: "panel" | "search" | "editor"; group: string; keys: KeyChordRow[]; defaultKeys: KeyChordRow[]; fixed?: boolean }[];
  conflicts: { chord: KeyChordRow; ids: string[] }[];
  textSystem: { chord: KeyChordRow; id: string }[];
}

export interface TextSelection {
  anchor: number;
  head: number;
}

export interface EditorSettings {
  /** The flavor for notes whose front matter names none. */
  profile: Profile;
  fontFamily: FontFamily;
  fontSize: number;
  /** Characters per line; absent means no limit. */
  maxLineWidth?: number;
  lineNumbers: boolean;
  spellCheck: boolean;
  remoteImages: boolean;
  /** Hides Markdown marks away from the caret. */
  hideSyntax: boolean;
  /** Edit Without Marks: with hidden syntax on, the caret's line hides its marks too (M33.1). Absent is off. */
  editWithoutMarks?: boolean;
  /** False on a device that runs no code block or SQL block, the phone (M37.4). Absent means it does. */
  runsCode?: boolean;
  /** Focus Mode: the editor dims every block but the caret's and hides its footer (M17.1). */
  focusMode: boolean;
  /** Typewriter scrolling: the caret's line stays at the middle of the editor (M17.2). */
  typewriter: boolean;
  /** The body's line height as a multiple of its size, 1.6 by default (M17.3). */
  lineHeight: number;
  /** Extra space under each paragraph, in body text sizes, 0 by default (M17.3). */
  paragraphSpacing: number;
  /** The SQL dialect for notes whose front matter names none. */
  sqlDialect: string;
  /** The direction of notes whose front matter names none, absent for Automatic (M24.351). */
  textDirection?: TextDirection;
  /** The colors of the editor, the preview and the slides, absent for Standard (M24.37). */
  theme?: Theme;
  /** The Mac's region, which answers in calc scopes are read and written in (M14.14). */
  region: CalcRegion;
  /** Whether a large answer shows in notation, as 1.5M, and every answer's decimal places, absent for automatic (M14.22). */
  calcNotation: boolean;
  calcPlaces?: number;
}

/** The Mac's region as a BCP 47 tag, its number marks, which System Settings may set apart from the region, and its time zone. */
export interface CalcRegion {
  locale: string;
  timeZone: string;
  decimal: string;
  group: string;
}

export const chatRoles = ["user", "assistant"] as const;
/** A page on the web, by its title and address (M41.20). */
export interface AIPage {
  title: string;
  url: string;
}

/** A tool a chat may call: its server, its name, and whether it only reads (M41.21). */
export interface ChatToolRow {
  server: string;
  name: string;
  readOnly: boolean;
}

export const chatCallStates = ["ran", "denied", "failed"] as const;

/** One round's call in a chat turn, waiting for the user or done. */
export interface ChatCallRow {
  id: string;
  server: string;
  tool: string;
  arguments: string;
  state: "asked" | (typeof chatCallStates)[number];
  result?: string;
}

/** One web search in a chat turn: its query and the pages it read, or why none came (M41.20). */
export interface ChatSearchRow {
  query: string;
  pages: AIPage[];
  problem?: string;
}

export interface ChatTurn {
  role: (typeof chatRoles)[number];
  text: string;
  /** An answer's notes that went with its turn, by path, which its quotes are checked against (M41.5). */
  notes?: string[];
  /** The web pages an answer cites (M41.20). */
  sources?: AIPage[];
  /** The searches its turn ran, shown in this session only. */
  searches?: ChatSearchRow[];
  /** The tool calls its turn made, shown in this session only (M41.21). */
  calls?: ChatCallRow[];
}
export interface ChatEntry {
  id: string;
  title: string;
}

export type NativeToWeb =
  | {
      type: "openDocument";
      id: NoteId;
      /** Counts openings, so native can drop a save from an earlier opening of the same note. */
      epoch: number;
      text: string;
      profile: Profile;
      selection?: TextSelection;
      scrollTop?: number;
      highlightTerms?: string[];
      /** Why the note is read-only, shown as a banner. Absent when it can be edited. */
      readOnly?: string;
      authorship?: AuthorshipSpan[];
      /** The note's HTML blocks draw without their scripts, since one stopped the page answering (M38.F1). */
      holdScripts?: boolean;
    }
  | { type: "applyExternalText"; id: NoteId; text: string }
  | { type: "flush" }
  /** What happened to the text a flush returned, sent once native has written it. */
  | { type: "saveReport"; epoch: number; version: number; outcome: SaveOutcome; reason?: string }
  /** A short message the page shows for a few seconds. */
  | { type: "notice"; text: string }
  /** The open note's file is gone. The page keeps the text and says so until the next save writes it. */
  | { type: "markDeleted"; id: NoteId }
  /** The open note's file is back with the bytes Margin last read or wrote, so "Deleted on disk" goes. */
  | { type: "markRestored"; id: NoteId }
  /** The note went to the Trash and no other note opened, so the editor shows its empty state. */
  | { type: "closeDocument"; id: NoteId }
  /** The open note was renamed outside Margin, so its saves go to the new path. */
  | { type: "noteMoved"; from: NoteId; to: NoteId }
  | { type: "setMode"; mode: EditorMode }
  | { type: "setSettings"; settings: EditorSettings }
  /** The definitions note's text, whose variables, units and rates apply in every calc scope, or empty for none (M14.13). */
  | { type: "calcDefinitions"; text: string }
  /** Asks for the open note as one self-contained HTML document, for copy, export and print. */
  | { type: "renderHTML" }
  | { type: "renderDiagram" }
  /** Asks for the open note as Markdown with its images pointed at `attachments/`, for Export as Markdown (M15.3). */
  | { type: "markdownBundle" }
  /** The notes that link to `id`, the open note, for the footer (M16.2). */
  | { type: "backlinks"; id: NoteId; notes: BacklinkNote[]; mentions: MentionNote[] }
  /** Text for the caret of `id`, such as the wikilink a Related row's Link button makes (M41.2). */
  | { type: "insertText"; id: NoteId; text: string }
  /** A piece of a chat's answer, then the turn's end, with on this Mac the line saying how many earlier turns were left out (M41.3). */
  | { type: "chatText"; chat: string; text: string }
  | { type: "chatDone"; chat: string; finish: AIFinishRow; leftOut?: string; notes?: string[]; sources?: AIPage[] }
  | ({ type: "chatSearch"; chat: string } & ChatSearchRow)
  | { type: "chatTools"; chat: string; tools: ChatToolRow[] }
  | { type: "chatToolAsk"; chat: string; id: string; server: string; tool: string; arguments: string }
  | { type: "chatToolCall"; chat: string; id: string; server: string; tool: string; arguments: string; result: string; state: (typeof chatCallStates)[number] }
  /** The open note's links that lead nowhere, for the Note Health panel (M16.3). */
  | { type: "noteHealth"; id: NoteId; issues: HealthIssue[] }
  /** Asks for a base's filter, for a saved search in the folder menu (M28.8). */
  | { type: "readBaseFilter"; text: string }
  /** Draws a note's text as one HTML document, as Export… draws the open note (M24.281). */
  | { type: "renderNote"; id: NoteId; text: string }
  /** Tagged PDF (M24.592): the note as a block list, its styles computed with the template's CSS. */
  | { type: "taggedDocument"; id: NoteId; text: string; css: string }
  /** Transcribe Audio… (M41.8): a recording's transcript, to land below the line in the note that links it. */
  | { type: "transcript"; id: NoteId; path: string; markdown: string }
  /** Native's menu items and search field keys, sent when the page says ready. */
  | { type: "commands"; list: NativeCommand[] }
  /** The selection popover's buttons by command id, in their order (M24.601). */
  | { type: "formatBar"; ids: string[] }
  | { type: "setPlugins"; plugins: PluginSpec[] }
  | { type: "macros"; list: { name: string; commands: string[] }[] }
  | { type: "savedCommands"; list: SavedCommandRow[]; models?: CommandModelRow[] }
  /** `.margin/snippets.json`: its text, or why native could not read it. Neither means the folder has no such file. */
  | { type: "snippets"; text?: string; problem?: string }
  /** The CSS of the folder theme Settings names, empty for none (M24.371). */
  | { type: "ownTheme"; css: string }
  /** `.margin/schema.json`, the same way: its text, or why native could not read it, or neither (M21.3). */
  | { type: "schemaConfig"; text?: string; problem?: string }
  /** `.margin/hooks.json`, the same way, for the commands that run on save and on open (M32.7). */
  | { type: "hooks"; text?: string; problem?: string }
  // M22.5: native asks for the edits that rename a table or a column in the notes it read. The reply is { edits: RenameEdits[] }.
  | { type: "planSchemaRename"; kind: "table" | "column"; table: string; from: string; to: string; notes: { id: NoteId; text: string }[] }
  /** A document native read for import, as HTML. The page answers with its Markdown and what that could not hold (M24.10). */
  | { type: "convertDocument"; html: string }
  /** The user's templates, sent when the page is ready and when the folder's templates change. */
  | { type: "templates"; list: TemplateRow[] }
  | { type: "showAuthorship"; shown: boolean }
  | { type: "agentProposals"; list: AgentProposal[] }
  /** The user's keybindings.json, which the page resolves against the table. The reply is ResolvedKeys. */
  | { type: "bindings"; bindings: Record<string, KeyChordRow[] | null> }
  /** Shows the shortcut sheet. */
  | { type: "showShortcuts" }
  /** Opens the command palette, or closes it when it is open. */
  | { type: "showPalette" }
  /** The panel closed with the palette open. Native has already taken the keyboard back. */
  | { type: "closePalette" }
  | { type: "notesChanged" }
  /** Whether AI commands show. Off shows none. */
  | { type: "setAI"; enabled: boolean; claude?: AIClaudeState; complete?: boolean }
  /** More of a run's reply. */
  | { type: "aiText"; run: number; text: string }
  /** A run ended. */
  | { type: "aiDone"; run: number; finish: AIFinishRow; usage?: AIUsageRow }
  /** A menu-driven editor command. `text` is the query for find and findAndReplace. */
  | { type: "runCommand"; name: string; text?: string };

export type WebToNative =
  | { type: "ready"; bundleHash: string }
  | { type: "save"; id: NoteId; epoch: number; version: number; text: string; authorship?: AuthorshipSpan[] }
  | { type: "openLink"; href: string }
  | { type: "openWikiLink"; target: string; create: boolean }
  | { type: "linkMentions"; id: NoteId; epoch: number; note: NoteId }
  /** Every open task across notes, and opening a note at one of them (M24.24). */
  | { type: "listTasks" }
  | { type: "readAgentFiles" }
  | { type: "showAgentFile"; path: string }
  /** Saved layouts (M24.60): the list, saving the page's part under a name, putting one back, and deleting one. */
  | { type: "listLayouts" }
  | { type: "saveLayout"; name: string; tabs: string[]; current: number; reference?: string }
  | { type: "loadLayout"; name: string }
  | { type: "deleteLayout"; name: string }
  /** Switch Workspace… (M34.3): the list, and a switch to one by its path. */
  | { type: "listWorkspaces" }
  | { type: "switchWorkspace"; path: string }
  /** Run in a code block (M35.3): the run's number, which stopCode names, the runner and the text. */
  | { type: "runCode"; run: number; language: CodeLanguage; text: string }
  | { type: "stopCode"; run: number }
  /** Insert Snippet from Repository… (M36.4): the open workspace's repositories, a file picked in one, and its lines. */
  | { type: "listRepositories" }
  | { type: "listAffected" }
  | { type: "openAffected"; id: NoteId; line: number; text: string }
  | { type: "pickRepoFile"; repository: string }
  | { type: "readRepoLines"; repository: string; path: string; from: number; to: number }
  | { type: "openTask"; id: NoteId; line: number; text: string }
  /** Export Section… (M24.321): the caret's section and its Markdown bundle, named for its heading. */
  | { type: "exportSection"; id: NoteId; text: string; bundle: MarkdownBundle }
  /** The open note's section at the caret, 500 ms after the caret moves to another one, for the Related list (M41.2). */
  | { type: "caretSection"; id: NoteId; text: string }
  /** A chat turn: the open note's text, its protected passages already placeholders, and the question (M41.3). */
  | { type: "chatSend"; chat: string; note?: NoteId; text: string; question: string; adds?: string[]; webSearch?: boolean; passages?: ChatPassageRef[]; count?: boolean; notes?: boolean }
  | { type: "chatToolAnswer"; chat: string; id: string; allow: boolean }
  | { type: "chatClose"; chat: string }
  /** The notes or folders `@` picked, a folder's path ending in a slash, answered with a row each as they would go (M41.4). */
  | { type: "chatAdd"; paths: string[] }
  | { type: "chatFind"; chat: string; question: string; excluding?: string[] }
  /** Save Chat as Note (M41.5): native writes the chat's saved turns as a note. */
  | { type: "chatSave"; chat: string }
  /** Recognize Text (M41.6): the image or PDF the note links at the caret, by the path its link names. */
  | { type: "recognizeText"; id: NoteId; path: string }
  /** Describe Image (M41.7): what the Send bar names for the image the note links at the caret, and its alt text and caption from Claude. */
  | { type: "imageToDescribe"; id: NoteId; path: string }
  /** Complete as I Type (M41.11): the paragraph up to the caret and its section's heading, answered with the rest of the sentence. */
  | { type: "aiComplete"; id: NoteId; text: string; heading: string }
  | { type: "describeImage"; id: NoteId; path: string }
  /** Answered with the newest chats, and one chat's turns. */
  | { type: "chatList" }
  | { type: "chatOpen"; chat: string }
  /** A note's snapshots, and one snapshot's text by a name the list gave (M24.26). */
  | { type: "listSnapshots"; id: NoteId }
  | { type: "readEditorConfigs"; id: NoteId }
  | { type: "readProjectFile"; id: NoteId; path: string }
  | { type: "readValeFiles"; id: NoteId }
  /** The backups, a backup's notes, a restore, and Show in Finder (M24.271). */
  | { type: "listBackups" }
  | { type: "listBackupNotes"; name: string }
  | { type: "restoreFromBackup"; name: string; path: string }
  | { type: "showBackup"; name: string }
  | { type: "readSnapshot"; id: NoteId; name: string }
  | { type: "pasteImage"; mime: string; base64: string }
  /** Asks to rename the heading whose text sits between `from` and `to` in `text`, the open note as the page holds it (M16.8). */
  | { type: "renameHeading"; id: NoteId; epoch: number; text: string; from: number; to: number }
  | { type: "moveSection"; id: NoteId; epoch: number; text: string; from: number; to: number; body: string; headings: string[] }
  /** Asks native to merge the open note into `into`, which it saves, asks about and opens after (M24.181). */
  | { type: "mergeNote"; id: NoteId; epoch: number; into: NoteId }
  // M22.5: a table or a column of the open note gets a new name. The reply is the open note's edits, as renameHeading's is.
  | { type: "renameSchemaName"; id: NoteId; epoch: number; text: string; kind: "table" | "column"; table: string; from: string; to: string }
  | { type: "perf"; name: string; ms: number }
  /** `[[` completion asks for every note when its list opens. */
  | { type: "listNotes" }
  /** What the palette did as it closed. `native` asks native to run the command `id`. */
  | { type: "paletteClosed"; ran: (typeof paletteOutcomes)[number]; id?: string }
  /** Asks native for a run on `text`. `detail` is what the command asked the user. */
  | { type: "aiPrepare" }
  | { type: "aiDependsRead" }
  | { type: "agentDone"; ids: number[] }
  | { type: "aiAskRead"; question: string }
  /** Asks what a note's `connection:` means on this Mac. */
  | { type: "queryTarget"; connection: string }
  | { type: "importSchema"; connection: string }
  | { type: "evaluateBase"; filter: BaseFilter | null; columns: string[] }
  | { type: "openNote"; id: string }
  /** New Note from Template: the template the user chose, by name. Native asks for the title and makes the note. */
  | { type: "newNoteFromTemplate"; template: string }
  /** New Tab (M41.F6): native makes a blank note, as ⌘N then Return does, and opens it in the new tab. */
  | { type: "newBlankNote" }
  /** A base cell's edit to a note the editor does not have open (M28.6). */
  | { type: "readNote"; id: NoteId }
  | { type: "peekNote"; id: NoteId }
  | { type: "peekLink"; wikilink: boolean; target: string }
  | { type: "writeNote"; id: NoteId; digest: string; text: string }
  | { type: "saveMacro"; commands: string[] }
  | { type: "undoNoteWrite"; edit: number; redo: boolean }
  /** Runs SQL. Without `confirmed` native opens the connection read-only, whatever it allows. */
  | { type: "runQuery"; connection: string; sql: string; confirmed: boolean }
  | { type: "cancelQuery"; connection: string }
  /** Asks native to show the editor, the preview or both (M24.3). Native answers with setMode, as its own menu does. */
  | { type: "showMode"; mode: EditorMode }
  | { type: "copyText"; text: string }
  /** Asks for the clipboard's text, for a snippet that prints `$CLIPBOARD`. Answered with a ClipboardResult. */
  | { type: "readClipboard" }
  | { type: "aiAcrossRead"; ids: NoteId[] }
  | { type: "aiAcrossApply"; edits: AcrossEdit[] }
  | { type: "aiAcrossUndo" }
  | { type: "aiRun"; run: number; command: string; scope: (typeof aiScopes)[number]; text: string; detail?: string; note?: NoteId; property?: string }
  | { type: "aiCancel"; run: number };

/** The reply to flush. Null when nothing is open. */
export interface FlushResult {
  id: NoteId;
  epoch: number;
  version: number;
  text: string;
  authorship?: AuthorshipSpan[];
}

/** The reply to save. `reason` says why a save failed or was refused. */
export interface SaveResult {
  outcome: SaveOutcome;
  reason?: string;
}

/**
 * Why the page refused applyExternalText. `unsaved` covers text native has not written and a save
 * native has not answered.
 */
export type ApplyRefusal = "unsaved" | "otherNote";
export const applyRefusals: readonly ApplyRefusal[] = ["unsaved", "otherNote"];

/** The reply to applyExternalText, with the reason when the page refused it. */
export interface ApplyResult {
  applied: boolean;
  reason?: ApplyRefusal;
}

/** The reply to pasteImage. */
export interface PasteImageResult {
  relativePath: string;
}

/** One change to the open note, in UTF-16 offsets of the text the request sent. */
export interface HeadingEdit {
  from: number;
  to: number;
  insert: string;
}

/** What a rename of a table or a column changes (M22.5). */
const renameKinds = ["table", "column"] as const;

/** The reply to renameHeading. No edits when the user cancelled or the request was for another opening. */
export interface HeadingRenamed {
  edits: HeadingEdit[];
}

export class BridgeError extends Error {}

type Fields = Record<string, unknown>;

/** Reads one message object field by field and refuses missing, mistyped and unknown fields. */
class Reader {
  private readonly read = new Set<string>(["type"]);

  constructor(
    private readonly fields: Fields,
    private readonly name: string,
  ) {}

  private take(key: string): unknown {
    this.read.add(key);
    return this.fields[key];
  }

  private fail(message: string): never {
    throw new BridgeError(`${this.name}: ${message}`);
  }

  string(key: string): string {
    const value = this.take(key);
    return typeof value === "string" ? value : this.fail(`${key} must be a string`);
  }

  number(key: string): number {
    const value = this.take(key);
    return typeof value === "number" && Number.isFinite(value) ? value : this.fail(`${key} must be a finite number`);
  }

  wholeNumber(key: string): number {
    const value = this.take(key);
    return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : this.fail(`${key} must be a whole number`);
  }

  boolean(key: string): boolean {
    const value = this.take(key);
    return typeof value === "boolean" ? value : this.fail(`${key} must be true or false`);
  }

  oneOf<T extends string>(key: string, allowed: readonly T[]): T {
    const value = this.take(key);
    return allowed.find((option) => option === value) ?? this.fail(`${key} must be one of ${allowed.join(", ")}`);
  }

  someOf<T extends string>(key: string, allowed: readonly T[]): T[] {
    return this.strings(key).map((item) => allowed.find((option) => option === item) ?? this.fail(`${key} must hold only ${allowed.join(", ")}`));
  }

  /** Rows of text, where a null is a database NULL. */
  grid(key: string): (string | null)[][] {
    const value = this.take(key);
    const fits = Array.isArray(value) && value.every((row) => Array.isArray(row) && row.every((cell) => typeof cell === "string" || cell === null));
    return fits ? (value as (string | null)[][]) : this.fail(`${key} must be rows of text`);
  }

  numbers(key: string): number[] {
    const value = this.take(key);
    return Array.isArray(value) && value.every((item) => Number.isInteger(item) && item >= 0) ? value : this.fail(`${key} must be a list of whole numbers`);
  }

  strings(key: string): string[] {
    const value = this.take(key);
    return Array.isArray(value) && value.every((item) => typeof item === "string") ? value : this.fail(`${key} must be a list of strings`);
  }

  /** A list of objects, each read by `item` and refused when it holds a field `item` did not read. */
  objects<T>(key: string, item: (reader: Reader) => T): T[] {
    const value = this.take(key);
    if (!Array.isArray(value)) return this.fail(`${key} must be a list`);
    return value.map((entry: unknown, index) => {
      if (!isFields(entry)) return this.fail(`${key}[${index}] must be an object`);
      const reader = new Reader(entry, `${this.name}.${key}[${index}]`);
      return reader.done(item(reader));
    });
  }

  /** An object of lists of objects, where null stands for no list. */
  optionalLists<T>(key: string, item: (reader: Reader) => T): Record<string, T[] | null> {
    const value = this.take(key);
    if (!isFields(value)) return this.fail(`${key} must be an object`);
    return Object.fromEntries(Object.entries(value).map(([name, entry]) => [name, entry === null ? null : new Reader({ list: entry }, `${this.name}.${key}.${name}`).objects("list", item)]));
  }

  object(key: string): Reader {
    const value = this.take(key);
    return isFields(value) ? new Reader(value, `${this.name}.${key}`) : this.fail(`${key} must be an object`);
  }

  /** Front matter values by name, as a base row holds them. */
  propertyValues(key: string): Record<string, PropertyValue> {
    const value = this.take(key);
    if (!isFields(value)) return this.fail(`${key} must be an object`);
    return Object.fromEntries(Object.entries(value).map(([name, entry]) => [name, propertyValueOf(entry) ?? this.fail(`${key}.${name} must be a property value`)]));
  }

  /** A base's filter, or null for none. */
  filter(key: string): BaseFilter | null {
    const value = this.take(key);
    if (value === null) return null;
    return baseFilterOf(value) ?? this.fail(`${key} must be a filter`);
  }

  has(key: string): boolean {
    return key in this.fields;
  }

  done<T>(value: T): T {
    const extra = Object.keys(this.fields).find((key) => !this.read.has(key));
    return extra === undefined ? value : this.fail(`unknown field ${extra}`);
  }
}

function isFields(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function propertyValueOf(json: unknown): PropertyValue | undefined {
  if (!isFields(json)) return undefined;
  const [kind, ...extra] = Object.keys(json);
  if (kind === undefined || extra.length > 0) return undefined;
  const value = json[kind];
  if (kind === "text" && typeof value === "string") return { text: value };
  if (kind === "date" && typeof value === "string") return { date: value };
  if (kind === "number" && typeof value === "number" && Number.isFinite(value)) return { number: value };
  if (kind === "bool" && typeof value === "boolean") return { bool: value };
  if (kind === "list" && Array.isArray(value)) {
    const items = value.map(propertyValueOf);
    return items.every((item) => item !== undefined) ? { list: items as PropertyValue[] } : undefined;
  }
  return undefined;
}

function baseFilterOf(json: unknown): BaseFilter | undefined {
  if (!isFields(json)) return undefined;
  const [kind, ...extra] = Object.keys(json);
  if (kind === undefined || extra.length > 0) return undefined;
  const value = json[kind];
  if (kind === "test") return typeof value === "string" ? { test: value } : undefined;
  if ((kind !== "and" && kind !== "or" && kind !== "not") || !Array.isArray(value)) return undefined;
  const items = value.map(baseFilterOf);
  if (!items.every((item) => item !== undefined)) return undefined;
  const list = items as BaseFilter[];
  return kind === "and" ? { and: list } : kind === "or" ? { or: list } : { not: list };
}

function message(json: unknown, direction: string): { type: string; reader: Reader } {
  if (!isFields(json) || typeof json.type !== "string") throw new BridgeError(`${direction} message must be an object with a string type`);
  return { type: json.type, reader: new Reader(json, json.type) };
}

function keyChord(r: Reader): KeyChordRow {
  return { key: r.string("key"), mods: r.someOf("mods", keyMods) };
}

function authorshipSpan(r: Reader): AuthorshipSpan {
  const held = r.object("source");
  const source: AuthorshipSource = { kind: held.oneOf("kind", authorshipKinds) };
  if (held.has("provider")) source.provider = held.string("provider");
  if (held.has("model")) source.model = held.string("model");
  if (held.has("at")) source.at = held.string("at");
  return { from: r.wholeNumber("from"), to: r.wholeNumber("to"), quote: r.string("quote"), source: held.done(source) };
}

function acrossEdit(r: Reader): AcrossEdit {
  const edit: AcrossEdit = { id: r.string("id"), digest: r.string("digest"), text: r.string("text") };
  if (r.has("authorship")) edit.authorship = r.objects("authorship", authorshipSpan);
  return edit;
}

function agentProposal(r: Reader): AgentProposal {
  return { id: r.wholeNumber("id"), client: r.string("client"), why: r.string("why"), path: r.string("path"), base: r.string("base"), digest: r.string("digest"), text: r.string("text") };
}

/** A page on the web from native, by its title and address (M41.20). */
function aiPage(r: Reader): AIPage {
  return r.done({ title: r.string("title"), url: r.string("url") });
}

function savedCommand(r: Reader): SavedCommandRow {
  const row: SavedCommandRow = { id: r.string("id"), title: r.string("title") };
  if (r.has("problem")) row.problem = r.string("problem");
  return row;
}

function pluginSpec(r: Reader): PluginSpec {
  const item = (row: Reader) => ({ id: row.string("id"), title: row.string("title") });
  return { name: r.string("name"), commands: r.objects("commands", item), slash: r.objects("slash", item), blocks: r.strings("blocks") };
}

function nativeCommand(r: Reader): NativeCommand {
  const decoded: NativeCommand = {
    id: r.string("id"),
    title: r.string("title"),
    place: r.oneOf("place", nativePlaces),
    group: r.string("group"),
    defaultKeys: r.objects("defaultKeys", keyChord),
  };
  if (r.has("fixed")) decoded.fixed = r.boolean("fixed");
  return decoded;
}

function region(r: Reader): CalcRegion {
  return r.done({ locale: r.string("locale"), timeZone: r.string("timeZone"), decimal: r.string("decimal"), group: r.string("group") });
}

function settings(r: Reader): EditorSettings {
  const decoded: EditorSettings = {
    profile: r.oneOf("profile", profiles),
    fontFamily: r.oneOf("fontFamily", fontFamilies),
    fontSize: r.number("fontSize"),
    lineNumbers: r.boolean("lineNumbers"),
    spellCheck: r.boolean("spellCheck"),
    remoteImages: r.boolean("remoteImages"),
    hideSyntax: r.boolean("hideSyntax"),
    focusMode: r.boolean("focusMode"),
    typewriter: r.boolean("typewriter"),
    lineHeight: r.number("lineHeight"),
    paragraphSpacing: r.number("paragraphSpacing"),
    sqlDialect: r.string("sqlDialect"),
    region: region(r.object("region")),
    calcNotation: r.boolean("calcNotation"),
  };
  if (r.has("maxLineWidth")) decoded.maxLineWidth = r.wholeNumber("maxLineWidth");
  if (r.has("calcPlaces")) decoded.calcPlaces = r.wholeNumber("calcPlaces");
  if (r.has("editWithoutMarks")) decoded.editWithoutMarks = r.boolean("editWithoutMarks");
  if (r.has("runsCode")) decoded.runsCode = r.boolean("runsCode");
  if (r.has("textDirection")) decoded.textDirection = r.oneOf("textDirection", textDirections);
  if (r.has("theme")) decoded.theme = r.oneOf("theme", themes);
  return r.done(decoded);
}

export function decodeNativeToWeb(json: unknown): NativeToWeb {
  const { type, reader: r } = message(json, "native-to-web");
  switch (type) {
    case "openDocument": {
      const decoded: Extract<NativeToWeb, { type: "openDocument" }> = {
        type,
        id: r.string("id"),
        epoch: r.wholeNumber("epoch"),
        text: r.string("text"),
        profile: r.oneOf("profile", profiles),
      };
      if (r.has("selection")) {
        const s = r.object("selection");
        decoded.selection = s.done({ anchor: s.wholeNumber("anchor"), head: s.wholeNumber("head") });
      }
      if (r.has("scrollTop")) decoded.scrollTop = r.number("scrollTop");
      if (r.has("highlightTerms")) decoded.highlightTerms = r.strings("highlightTerms");
      if (r.has("readOnly")) decoded.readOnly = r.string("readOnly");
      if (r.has("authorship")) decoded.authorship = r.objects("authorship", authorshipSpan);
      if (r.has("holdScripts")) decoded.holdScripts = r.boolean("holdScripts");
      return r.done(decoded);
    }
    case "applyExternalText":
      return r.done({ type, id: r.string("id"), text: r.string("text") });
    case "flush":
      return r.done({ type });
    case "saveReport": {
      const decoded: Extract<NativeToWeb, { type: "saveReport" }> = {
        type,
        epoch: r.wholeNumber("epoch"),
        version: r.wholeNumber("version"),
        outcome: r.oneOf("outcome", saveOutcomes),
      };
      if (r.has("reason")) decoded.reason = r.string("reason");
      return r.done(decoded);
    }
    case "notice":
      return r.done({ type, text: r.string("text") });
    case "markDeleted":
      return r.done({ type, id: r.string("id") });
    case "markRestored":
      return r.done({ type, id: r.string("id") });
    case "closeDocument":
      return r.done({ type, id: r.string("id") });
    case "noteMoved":
      return r.done({ type, from: r.string("from"), to: r.string("to") });
    case "setMode":
      return r.done({ type, mode: r.oneOf("mode", editorModes) });
    case "setSettings":
      return r.done({ type, settings: settings(r.object("settings")) });
    case "renderHTML":
    case "renderDiagram":
    case "markdownBundle":
      return r.done({ type });
    case "insertText":
      return r.done({ type, id: r.string("id"), text: r.string("text") });
    case "chatText":
      return r.done({ type, chat: r.string("chat"), text: r.string("text") });
    case "chatDone": {
      const finish = r.object("finish");
      const row: AIFinishRow = { kind: finish.oneOf("kind", aiFinishes) };
      if (finish.has("reason")) row.reason = finish.string("reason");
      const decoded: Extract<NativeToWeb, { type: "chatDone" }> = { type, chat: r.string("chat"), finish: finish.done(row) };
      if (r.has("leftOut")) decoded.leftOut = r.string("leftOut");
      if (r.has("notes")) decoded.notes = r.strings("notes");
      if (r.has("sources")) decoded.sources = r.objects("sources", aiPage);
      return r.done(decoded);
    }
    case "chatTools":
      return r.done({ type, chat: r.string("chat"), tools: r.objects("tools", (row) => row.done({ server: row.string("server"), name: row.string("name"), readOnly: row.boolean("readOnly") })) });
    case "chatToolAsk":
      return r.done({ type, chat: r.string("chat"), id: r.string("id"), server: r.string("server"), tool: r.string("tool"), arguments: r.string("arguments") });
    case "chatToolCall":
      return r.done({ type, chat: r.string("chat"), id: r.string("id"), server: r.string("server"), tool: r.string("tool"), arguments: r.string("arguments"), result: r.string("result"), state: r.oneOf("state", chatCallStates) });
    case "chatSearch": {
      const decoded: Extract<NativeToWeb, { type: "chatSearch" }> = { type, chat: r.string("chat"), query: r.string("query"), pages: r.objects("pages", aiPage) };
      if (r.has("problem")) decoded.problem = r.string("problem");
      return r.done(decoded);
    }
    case "backlinks":
      return r.done({
        type,
        id: r.string("id"),
        notes: r.objects("notes", (note) => ({ id: note.string("id"), title: note.string("title"), folder: note.string("folder") })),
        mentions: r.objects("mentions", (note) => ({ id: note.string("id"), title: note.string("title"), folder: note.string("folder"), count: note.wholeNumber("count") })),
      });
    case "noteHealth":
      return r.done({
        type,
        id: r.string("id"),
        issues: r.objects("issues", healthIssue),
      });
    case "readBaseFilter":
      return r.done({ type, text: r.string("text") });
    case "renderNote":
      return r.done({ type, id: r.string("id"), text: r.string("text") });
    case "taggedDocument":
      return r.done({ type, id: r.string("id"), text: r.string("text"), css: r.string("css") });
    case "transcript":
      return r.done({ type, id: r.string("id"), path: r.string("path"), markdown: r.string("markdown") });
    case "calcDefinitions":
      return r.done({ type, text: r.string("text") });
    case "commands":
      return r.done({ type, list: r.objects("list", nativeCommand) });
    case "formatBar":
      return r.done({ type, ids: r.strings("ids") });
    case "setPlugins":
      return r.done({ type, plugins: r.objects("plugins", pluginSpec) });
    case "macros":
      return r.done({ type, list: r.objects("list", (row) => ({ name: row.string("name"), commands: row.strings("commands") })) });
    case "savedCommands": {
      const decoded: Extract<NativeToWeb, { type: "savedCommands" }> = { type, list: r.objects("list", savedCommand) };
      if (r.has("models"))
        decoded.models = r.objects("models", (row) => {
          const rates = row.object("rates");
          return { command: row.string("command"), model: row.string("model"), rates: rates.done({ input: rates.number("input"), output: rates.number("output"), cacheRead: rates.number("cacheRead"), cacheWrite: rates.number("cacheWrite") }) };
        });
      return r.done(decoded);
    }
    case "templates":
      return r.done({ type, list: r.objects("list", (row) => ({ name: row.string("name"), text: row.string("text") })) });
    case "planSchemaRename":
      return r.done({ type, kind: r.oneOf("kind", renameKinds), table: r.string("table"), from: r.string("from"), to: r.string("to"), notes: r.objects("notes", (note) => ({ id: note.string("id"), text: note.string("text") })) });
    case "convertDocument":
      return r.done({ type, html: r.string("html") });
    case "ownTheme":
      return r.done({ type, css: r.string("css") });
    case "snippets":
    case "schemaConfig":
    case "hooks": {
      const decoded: Extract<NativeToWeb, { type: "snippets" | "schemaConfig" | "hooks" }> = { type };
      if (r.has("text")) decoded.text = r.string("text");
      if (r.has("problem")) decoded.problem = r.string("problem");
      return r.done(decoded);
    }
    case "showAuthorship":
      return r.done({ type, shown: r.boolean("shown") });
    case "agentProposals":
      return r.done({ type, list: r.objects("list", agentProposal) });
    case "bindings":
      return r.done({ type, bindings: r.optionalLists("bindings", keyChord) });
    case "showShortcuts":
    case "showPalette":
    case "closePalette":
    case "notesChanged":
      return r.done({ type });
    case "setAI": {
      const decoded: Extract<NativeToWeb, { type: "setAI" }> = { type, enabled: r.boolean("enabled") };
      if (r.has("claude")) {
        const claude = r.object("claude");
        const rates = claude.object("rates");
        decoded.claude = claude.done({
          model: claude.string("model"),
          rates: rates.done({ input: rates.number("input"), output: rates.number("output"), cacheRead: rates.number("cacheRead"), cacheWrite: rates.number("cacheWrite") }),
          pricesDate: claude.string("pricesDate"),
          ...(claude.has("promptBytes") ? { promptBytes: claude.wholeNumber("promptBytes") } : {}),
          ...(claude.has("provider") ? { provider: claude.string("provider") } : {}),
        });
      }
      if (r.has("complete")) decoded.complete = r.boolean("complete");
      return r.done(decoded);
    }
    case "aiText":
      return r.done({ type, run: r.wholeNumber("run"), text: r.string("text") });
    case "aiDone": {
      const finish = r.object("finish");
      const row: AIFinishRow = { kind: finish.oneOf("kind", aiFinishes) };
      if (finish.has("reason")) row.reason = finish.string("reason");
      const decoded: Extract<NativeToWeb, { type: "aiDone" }> = { type, run: r.wholeNumber("run"), finish: finish.done(row) };
      if (r.has("usage")) {
        const usage = r.object("usage");
        decoded.usage = usage.done({ input: usage.wholeNumber("input"), output: usage.wholeNumber("output"), cacheRead: usage.wholeNumber("cacheRead"), cacheWrite: usage.wholeNumber("cacheWrite") });
      }
      return r.done(decoded);
    }
    case "runCommand": {
      const decoded: Extract<NativeToWeb, { type: "runCommand" }> = { type, name: r.string("name") };
      if (r.has("text")) decoded.text = r.string("text");
      return r.done(decoded);
    }
    default:
      throw new BridgeError(`unknown native-to-web message type ${type}`);
  }
}

export function decodeWebToNative(json: unknown): WebToNative {
  const { type, reader: r } = message(json, "web-to-native");
  switch (type) {
    case "ready":
      return r.done({ type, bundleHash: r.string("bundleHash") });
    case "save": {
      const decoded: Extract<WebToNative, { type: "save" }> = { type, id: r.string("id"), epoch: r.wholeNumber("epoch"), version: r.wholeNumber("version"), text: r.string("text") };
      if (r.has("authorship")) decoded.authorship = r.objects("authorship", authorshipSpan);
      return r.done(decoded);
    }
    case "openLink":
      return r.done({ type, href: r.string("href") });
    case "openWikiLink":
      return r.done({ type, target: r.string("target"), create: r.boolean("create") });
    case "linkMentions":
      return r.done({ type, id: r.string("id"), epoch: r.wholeNumber("epoch"), note: r.string("note") });
    case "openTask":
      return r.done({ type, id: r.string("id"), line: r.wholeNumber("line"), text: r.string("text") });
    case "caretSection":
      return r.done({ type, id: r.string("id"), text: r.string("text") });
    case "chatSend": {
      const decoded: Extract<WebToNative, { type: "chatSend" }> = { type, chat: r.string("chat"), text: r.string("text"), question: r.string("question") };
      if (r.has("note")) decoded.note = r.string("note");
      if (r.has("adds")) decoded.adds = r.strings("adds");
      if (r.has("webSearch")) decoded.webSearch = r.boolean("webSearch");
      if (r.has("count")) decoded.count = r.boolean("count");
      if (r.has("notes")) decoded.notes = r.boolean("notes");
      if (r.has("passages")) decoded.passages = r.objects("passages", (passage) => passage.done({ note: passage.string("note"), hash: passage.string("hash"), words: passage.wholeNumber("words") }));
      return r.done(decoded);
    }
    case "chatToolAnswer":
      return r.done({ type, chat: r.string("chat"), id: r.string("id"), allow: r.boolean("allow") });
    case "chatClose":
      return r.done({ type, chat: r.string("chat") });
    case "chatAdd":
      return r.done({ type, paths: r.strings("paths") });
    case "chatFind":
      return r.done({ type, chat: r.string("chat"), question: r.string("question"), ...(r.has("excluding") ? { excluding: r.strings("excluding") } : {}) });
    case "chatSave":
      return r.done({ type, chat: r.string("chat") });
    case "aiComplete":
      return r.done({ type, id: r.string("id"), text: r.string("text"), heading: r.string("heading") });
    case "recognizeText":
    case "imageToDescribe":
    case "describeImage":
      return r.done({ type, id: r.string("id"), path: r.string("path") });
    case "chatList":
      return r.done({ type });
    case "chatOpen":
      return r.done({ type, chat: r.string("chat") });
    case "exportSection": {
      const bundle = r.object("bundle");
      const read = bundle.done({ title: bundle.string("title"), text: bundle.string("text"), images: bundle.objects("images", (image) => ({ path: image.string("path"), name: image.string("name") })) });
      return r.done({ type, id: r.string("id"), text: r.string("text"), bundle: read });
    }
    case "listSnapshots":
    case "readEditorConfigs":
      return r.done({ type, id: r.string("id") });
    case "listBackupNotes":
    case "showBackup":
      return r.done({ type, name: r.string("name") });
    case "restoreFromBackup":
      return r.done({ type, name: r.string("name"), path: r.string("path") });
    case "readProjectFile":
      return r.done({ type, id: r.string("id"), path: r.string("path") });
    case "readValeFiles":
      return r.done({ type, id: r.string("id") });
    case "showAgentFile":
      return r.done({ type, path: r.string("path") });
    case "saveLayout":
      return r.done({ type, name: r.string("name"), tabs: r.strings("tabs"), current: r.wholeNumber("current"), ...(r.has("reference") ? { reference: r.string("reference") } : {}) });
    case "loadLayout":
    case "deleteLayout":
      return r.done({ type, name: r.string("name") });
    case "switchWorkspace":
      return r.done({ type, path: r.string("path") });
    case "runCode":
      return r.done({ type, run: r.wholeNumber("run"), language: r.oneOf("language", ["python", "javascript", "zsh", "bash", "swift"] as const), text: r.string("text") });
    case "stopCode":
      return r.done({ type, run: r.wholeNumber("run") });
    case "pickRepoFile":
      return r.done({ type, repository: r.string("repository") });
    case "readRepoLines":
      return r.done({ type, repository: r.string("repository"), path: r.string("path"), from: r.wholeNumber("from"), to: r.wholeNumber("to") });
    case "openAffected":
      return r.done({ type, id: r.string("id"), line: r.wholeNumber("line"), text: r.string("text") });
    case "readSnapshot":
      return r.done({ type, id: r.string("id"), name: r.string("name") });
    case "pasteImage":
      return r.done({ type, mime: r.string("mime"), base64: r.string("base64") });
    case "renameHeading":
      return r.done({ type, id: r.string("id"), epoch: r.wholeNumber("epoch"), text: r.string("text"), from: r.wholeNumber("from"), to: r.wholeNumber("to") });
    case "moveSection":
      return r.done({ type, id: r.string("id"), epoch: r.wholeNumber("epoch"), text: r.string("text"), from: r.wholeNumber("from"), to: r.wholeNumber("to"), body: r.string("body"), headings: r.strings("headings") });
    case "mergeNote":
      return r.done({ type, id: r.string("id"), epoch: r.wholeNumber("epoch"), into: r.string("into") });
    case "renameSchemaName":
      return r.done({ type, id: r.string("id"), epoch: r.wholeNumber("epoch"), text: r.string("text"), kind: r.oneOf("kind", renameKinds), table: r.string("table"), from: r.string("from"), to: r.string("to") });
    case "perf":
      return r.done({ type, name: r.string("name"), ms: r.number("ms") });
    case "listNotes":
    case "listTasks":
    case "readAgentFiles":
    case "listLayouts":
    case "listWorkspaces":
    case "listRepositories":
    case "listAffected":
    case "listBackups":
    case "readClipboard":
    case "aiPrepare":
    case "newBlankNote":
    case "aiAcrossUndo":
    case "aiDependsRead":
      return r.done({ type });
    case "agentDone":
      return r.done({ type, ids: r.numbers("ids") });
    case "aiAskRead":
      return r.done({ type, question: r.string("question") });
    case "evaluateBase":
      return r.done({ type, filter: r.filter("filter"), columns: r.strings("columns") });
    case "openNote":
      return r.done({ type, id: r.string("id") });
    case "newNoteFromTemplate":
      return r.done({ type, template: r.string("template") });
    case "readNote":
    case "peekNote":
      return r.done({ type, id: r.string("id") });
    case "peekLink":
      return r.done({ type, wikilink: r.boolean("wikilink"), target: r.string("target") });
    case "writeNote":
      return r.done({ type, id: r.string("id"), digest: r.string("digest"), text: r.string("text") });
    case "saveMacro":
      return r.done({ type, commands: r.strings("commands") });
    case "undoNoteWrite":
      return r.done({ type, edit: r.wholeNumber("edit"), redo: r.boolean("redo") });
    case "queryTarget":
    case "importSchema":
    case "cancelQuery":
      return r.done({ type, connection: r.string("connection") });
    case "showMode":
      return r.done({ type, mode: r.oneOf("mode", editorModes) });
    case "runQuery":
      return r.done({ type, connection: r.string("connection"), sql: r.string("sql"), confirmed: r.boolean("confirmed") });
    case "copyText":
      return r.done({ type, text: r.string("text") });
    case "aiAcrossRead":
      return r.done({ type, ids: r.strings("ids") });
    case "aiAcrossApply":
      return r.done({ type, edits: r.objects("edits", acrossEdit) });
    case "paletteClosed": {
      const decoded: Extract<WebToNative, { type: "paletteClosed" }> = { type, ran: r.oneOf("ran", paletteOutcomes) };
      if (r.has("id")) decoded.id = r.string("id");
      return r.done(decoded);
    }
    case "aiRun": {
      const decoded: Extract<WebToNative, { type: "aiRun" }> = { type, run: r.wholeNumber("run"), command: r.string("command"), scope: r.oneOf("scope", aiScopes), text: r.string("text") };
      if (r.has("detail")) decoded.detail = r.string("detail");
      if (r.has("note")) decoded.note = r.string("note");
      if (r.has("property")) decoded.property = r.string("property");
      return r.done(decoded);
    }
    case "aiCancel":
      return r.done({ type, run: r.wholeNumber("run") });
    default:
      throw new BridgeError(`unknown web-to-native message type ${type}`);
  }
}

export function decodeFlushResult(json: unknown): FlushResult | null {
  if (json === null) return null;
  if (!isFields(json)) throw new BridgeError("flush reply must be an object or null");
  const r = new Reader(json, "flush reply");
  const decoded: FlushResult = { id: r.string("id"), epoch: r.wholeNumber("epoch"), version: r.wholeNumber("version"), text: r.string("text") };
  if (r.has("authorship")) decoded.authorship = r.objects("authorship", authorshipSpan);
  return r.done(decoded);
}

export function decodeSaveResult(json: unknown): SaveResult {
  if (!isFields(json)) throw new BridgeError("save reply must be an object");
  const r = new Reader(json, "save reply");
  const decoded: SaveResult = { outcome: r.oneOf("outcome", saveOutcomes) };
  if (r.has("reason")) decoded.reason = r.string("reason");
  return r.done(decoded);
}

export function decodeApplyResult(json: unknown): ApplyResult {
  if (!isFields(json)) throw new BridgeError("applyExternalText reply must be an object");
  const r = new Reader(json, "applyExternalText reply");
  const decoded: ApplyResult = { applied: r.boolean("applied") };
  if (r.has("reason")) decoded.reason = r.oneOf("reason", applyRefusals);
  return r.done(decoded);
}

/** The reply to renderHTML. */
export interface RenderedHTML {
  title: string;
  html: string;
  /** The note as plain text with its answers, for Export as Plain Text (M14.16). */
  text: string;
  /** The note for PDF and Print when its conditional sections differ from the HTML's (M24.48). */
  print?: string;
  /** The document Export as HTML writes when it differs from `html`, as a note's HTML blocks make it: each block a sandboxed frame that runs in a browser (M38.4). */
  file?: string;
}

export function decodeRenderedHTML(json: unknown): RenderedHTML {
  if (!isFields(json)) throw new BridgeError("renderHTML reply must be an object");
  const r = new Reader(json, "renderHTML reply");
  const decoded: RenderedHTML = { title: r.string("title"), html: r.string("html"), text: r.string("text") };
  if (r.has("print")) decoded.print = r.string("print");
  return r.done(decoded);
}

/** The reply to renderDiagram (M24.14): one diagram as an SVG that stands alone in a file, its size in points, and a name for the file with no extension. */
export interface RenderedDiagram {
  name: string;
  svg: string;
  width: number;
  height: number;
}

export function decodeRenderedDiagram(json: unknown): RenderedDiagram {
  if (!isFields(json)) throw new BridgeError("renderDiagram reply must be an object");
  const r = new Reader(json, "renderDiagram reply");
  return r.done({ name: r.string("name"), svg: r.string("svg"), width: r.number("width"), height: r.number("height") });
}

/** A link in the open note that leads nowhere, with its 0-based line and its target as written (M16.3). */
export interface HealthIssue {
  readonly kind: "missingNote" | "missingFile" | "missingHeading";
  readonly line: number;
  readonly target: string;
  /** For a missing file, the newest backup that holds a file at its path (M24.51). */
  readonly backup?: HealthBackup;
}

/** A backup that holds a missing file: its name, its time in ISO 8601 UTC, and the file's path from the notes folder (M24.51). */
export interface HealthBackup {
  readonly name: string;
  readonly at: string;
  readonly path: string;
}

/** A note that links to the open one, for the footer's list (M16.2). */
export interface BacklinkNote {
  readonly id: NoteId;
  readonly title: string;
  readonly folder: string;
}

/** A note that names the open one without a link, and how many times (M24.22). */
export interface MentionNote extends BacklinkNote {
  readonly count: number;
}

/** An image the note shows: its path in the notes folder and its file name in the bundle's `attachments/`. */
export interface BundleImage {
  readonly path: string;
  readonly name: string;
}

/** The reply to markdownBundle (M15.3): the note's text with its images pointed at `attachments/`, and the images to copy there. */
export interface MarkdownBundle {
  readonly title: string;
  readonly text: string;
  readonly images: readonly BundleImage[];
}

export function decodeMarkdownBundle(json: unknown): MarkdownBundle {
  if (!isFields(json)) throw new BridgeError("markdownBundle reply must be an object");
  const r = new Reader(json, "markdownBundle reply");
  return r.done({ title: r.string("title"), text: r.string("text"), images: r.objects("images", (image) => ({ path: image.string("path"), name: image.string("name") })) });
}

/** The reply to listNotes: every note in the notes folder, sorted by path. */
export interface NoteListResult {
  ids: NoteId[];
}

export function decodeNoteListResult(json: unknown): NoteListResult {
  if (!isFields(json)) throw new BridgeError("listNotes reply must be an object");
  const r = new Reader(json, "listNotes reply");
  return r.done({ ids: r.strings("ids") });
}

/** One backup (M24.271): its folder's name, when Margin made it in ISO 8601 UTC, and how many files it holds. */
export interface BackupItem {
  name: string;
  at: string;
  files: number;
}

/** The reply to listBackups, newest first. */
export function decodeBackupList(json: unknown): BackupItem[] {
  if (!isFields(json)) throw new BridgeError("listBackups reply must be an object");
  const r = new Reader(json, "listBackups reply");
  return r.done({ backups: r.objects("backups", (item) => ({ name: item.string("name"), at: item.string("at"), files: item.wholeNumber("files") })) }).backups;
}

export const backupNoteStates = ["same", "changed", "gone"] as const;

/** A note a backup holds, by its path, with what it is in the notes folder now. */
export interface BackupNote {
  path: string;
  state: (typeof backupNoteStates)[number];
}

/** The reply to listBackupNotes: the notes, or why there are none. */
export type BackupNotes = { notes: BackupNote[] } | { problem: string };

export function decodeBackupNotes(json: unknown): BackupNotes {
  if (!isFields(json)) throw new BridgeError("listBackupNotes reply must be an object");
  const r = new Reader(json, "listBackupNotes reply");
  if (r.has("problem")) return r.done({ problem: r.string("problem") });
  return r.done({ notes: r.objects("notes", (note) => ({ path: note.string("path"), state: note.oneOf("state", backupNoteStates) })) });
}

function healthIssue(issue: Reader): HealthIssue {
  const read = { kind: issue.oneOf("kind", ["missingNote", "missingFile", "missingHeading"] as const), line: issue.number("line"), target: issue.string("target") };
  if (!issue.has("backup")) return read;
  const held = issue.object("backup");
  return { ...read, backup: held.done({ name: held.string("name"), at: held.string("at"), path: held.string("path") }) };
}

/** What native did with a restore, in words for a notice, and whether it failed (M24.51). */
export interface BackupRestored {
  readonly said: string;
  readonly failed: boolean;
}

/** The reply to restoreFromBackup. */
export function decodeBackupRestored(json: unknown): BackupRestored {
  if (!isFields(json)) throw new BridgeError("restoreFromBackup reply must be an object");
  const r = new Reader(json, "restoreFromBackup reply");
  return r.done({ said: r.string("said"), failed: r.boolean("failed") });
}

/** One snapshot of a note (M24.26): its file's name, and when Margin took it in ISO 8601 UTC. */
export interface SnapshotItem {
  name: string;
  at: string;
}

/** The reply to readEditorConfigs: each .editorconfig from the note's folder upward, nearest first (M24.52). */
/** The reply to readEditorConfigs: each .editorconfig nearest first, and the nearest Prettier config, or null (M24.521). */
export function decodeEditorConfigs(json: unknown): { files: FoundConfig[]; prettier: FoundPrettierConfig | null } {
  if (!isFields(json)) throw new BridgeError("readEditorConfigs reply must be an object");
  const r = new Reader(json, "readEditorConfigs reply");
  const files = r.objects("files", (file) => file.done({ text: file.string("text"), folder: file.string("folder") }));
  if (!r.has("prettier")) return r.done({ files, prettier: null });
  const found = r.object("prettier");
  const prettier: FoundPrettierConfig = { name: found.string("name"), text: found.string("text"), folder: found.string("folder") };
  if (found.has("problem")) prettier.problem = found.string("problem");
  return r.done({ files, prettier: found.done(prettier) });
}

export interface LayoutEntry {
  name: string;
  tabs: number;
  mode: EditorMode;
}

export type PageLayout = { tabs: string[]; current: number; reference: string | null } | { problem: string };

/** The reply to listRepositories: the open workspace's repositories by name. */
export function decodeRepositoryList(json: unknown): string[] {
  if (!isFields(json)) throw new BridgeError("listRepositories reply must be an object");
  const r = new Reader(json, "listRepositories reply");
  return r.done({ repositories: r.objects("repositories", (entry) => entry.string("name")) }).repositories;
}

/** One row of Affected Docs… (M36.5): the note, the line, what happened, the origin or link, and the line's text. */
export interface AffectedRow {
  note: NoteId;
  title: string;
  line: number;
  kind: "changed" | "gone" | "lines" | "link" | "repository";
  origin: string;
  source: string;
}

/** The reply to listAffected, by note and then line. */
export function decodeAffectedDocs(json: unknown): AffectedRow[] {
  if (!isFields(json)) throw new BridgeError("listAffected reply must be an object");
  const r = new Reader(json, "listAffected reply");
  return r.done({
    rows: r.objects("rows", (row) => ({
      note: row.string("note"),
      title: row.string("title"),
      line: row.wholeNumber("line"),
      kind: row.oneOf("kind", ["changed", "gone", "lines", "link", "repository"] as const),
      origin: row.string("origin"),
      source: row.string("source"),
    })),
  }).rows;
}

/** The reply to pickRepoFile: the file's path in the repository, nothing when the panel was cancelled, or why not. */
export function decodeRepoFilePicked(json: unknown): { path?: string; problem?: string } {
  if (!isFields(json)) throw new BridgeError("pickRepoFile reply must be an object");
  const r = new Reader(json, "pickRepoFile reply");
  const path = r.has("path") ? r.string("path") : undefined;
  const problem = r.has("problem") ? r.string("problem") : undefined;
  return r.done({ ...(path === undefined ? {} : { path }), ...(problem === undefined ? {} : { problem }) });
}

/** The reply to readRepoLines: the lines and their hash, or why not. */
export function decodeRepoLines(json: unknown): { text: string; sha: string } | { problem: string } {
  if (!isFields(json)) throw new BridgeError("readRepoLines reply must be an object");
  const r = new Reader(json, "readRepoLines reply");
  if (r.has("problem")) return r.done({ problem: r.string("problem") });
  return r.done({ text: r.string("text"), sha: r.string("sha") });
}

/** The runners a code block may name (M35.3), after the fence's word is read. */
export type CodeLanguage = "python" | "javascript" | "zsh" | "bash" | "swift";

/** The reply to runCode: the program's output with its exit status or how it was stopped, or why it did not run. */
export type CodeReply =
  | { stdout: string; stderr: string; status?: number; stopped?: "user" | "clock"; stdoutCut: boolean; stderrCut: boolean; ms: number }
  | { problem: string };

export function decodeCodeReply(json: unknown): CodeReply {
  if (!isFields(json)) throw new BridgeError("runCode reply must be an object");
  const r = new Reader(json, "runCode reply");
  if (r.has("problem")) return r.done({ problem: r.string("problem") });
  const out = { stdout: r.string("stdout"), stderr: r.string("stderr"), stdoutCut: r.boolean("stdoutCut"), stderrCut: r.boolean("stderrCut"), ms: r.wholeNumber("ms") };
  const status = r.has("status") ? r.wholeNumber("status") : undefined;
  const stopped = r.has("stopped") ? r.oneOf("stopped", ["user", "clock"] as const) : undefined;
  return r.done({ ...out, ...(status === undefined ? {} : { status }), ...(stopped === undefined ? {} : { stopped }) });
}

/** One workspace as Switch Workspace… lists it (M34.3). `place` is the path with the home folder as ~. */
export interface WorkspaceEntry {
  path: string;
  name: string;
  place: string;
  missing: boolean;
  current: boolean;
}

/** The reply to listWorkspaces, newest first. */
export function decodeWorkspaceList(json: unknown): WorkspaceEntry[] {
  if (!isFields(json)) throw new BridgeError("listWorkspaces reply must be an object");
  const r = new Reader(json, "listWorkspaces reply");
  return r.done({
    workspaces: r.objects("workspaces", (entry) => ({ path: entry.string("path"), name: entry.string("name"), place: entry.string("place"), missing: entry.boolean("missing"), current: entry.boolean("current") })),
  }).workspaces;
}

/** The reply to switchWorkspace: why the switch did not happen, or null when it did. */
export function decodeWorkspaceSwitched(json: unknown): string | null {
  if (!isFields(json)) throw new BridgeError("switchWorkspace reply must be an object");
  const r = new Reader(json, "switchWorkspace reply");
  return r.done({ problem: r.has("problem") ? r.string("problem") : null }).problem;
}

/** The reply to listLayouts: the layouts saved for this notes folder, by name (M24.60). */
export function decodeLayoutList(json: unknown): LayoutEntry[] {
  if (!isFields(json)) throw new BridgeError("listLayouts reply must be an object");
  const r = new Reader(json, "listLayouts reply");
  return r.done({ layouts: r.objects("layouts", (entry) => ({ name: entry.string("name"), tabs: entry.wholeNumber("tabs"), mode: entry.oneOf("mode", editorModes) })) }).layouts;
}

/** The reply to saveLayout: whether a layout of that name was there before. */
export function decodeLayoutSaved(json: unknown): { replaced: boolean } {
  if (!isFields(json)) throw new BridgeError("saveLayout reply must be an object");
  const r = new Reader(json, "saveLayout reply");
  return r.done({ replaced: r.boolean("replaced") });
}

/** The reply to loadLayout: the tabs and reference note whose notes are still there, or why there are none. */
export function decodePageLayout(json: unknown): PageLayout {
  if (!isFields(json)) throw new BridgeError("loadLayout reply must be an object");
  const r = new Reader(json, "loadLayout reply");
  if (r.has("problem")) return r.done({ problem: r.string("problem") });
  return r.done({ tabs: r.strings("tabs"), current: r.wholeNumber("current"), reference: r.has("reference") ? r.string("reference") : null });
}

/** The reply to readAgentFiles: the notes folder's agent instruction files by path, and those too big to read (M24.57). */
export function decodeAgentFiles(json: unknown): { files: { path: string; text: string }[]; tooBig: string[] } {
  if (!isFields(json)) throw new BridgeError("readAgentFiles reply must be an object");
  const r = new Reader(json, "readAgentFiles reply");
  return r.done({ files: r.objects("files", (file) => ({ path: file.string("path"), text: file.string("text") })), tooBig: r.strings("tooBig") });
}

/** The reply to readValeFiles: the nearest .vale.ini with the note's path from it and its files, that there is none, or why native did not read it (M24.531). */
export function decodeValeFiles(json: unknown): ValeFiles {
  if (!isFields(json)) throw new BridgeError("readValeFiles reply must be an object");
  const r = new Reader(json, "readValeFiles reply");
  if (r.has("problem")) return r.done({ problem: r.string("problem") });
  if (r.has("missing")) {
    if (!r.boolean("missing")) throw new BridgeError("readValeFiles reply: missing must be true");
    return r.done({ missing: true });
  }
  const ini = r.object("ini");
  return r.done({ ini: ini.done({ text: ini.string("text"), path: ini.string("path") }), files: r.objects("files", (file) => ({ path: file.string("path"), text: file.string("text") })) });
}

/** The reply to readProjectFile: the file's text, that there is none, or why native did not read it (M24.53). */
export function decodeProjectFile(json: unknown): ProjectFile {
  if (!isFields(json)) throw new BridgeError("readProjectFile reply must be an object");
  const r = new Reader(json, "readProjectFile reply");
  if (r.has("problem")) return r.done({ problem: r.string("problem") });
  if (r.has("missing")) {
    if (!r.boolean("missing")) throw new BridgeError("readProjectFile reply: missing must be true");
    return r.done({ missing: true });
  }
  return r.done({ text: r.string("text") });
}

/** The reply to listSnapshots, newest first. */
export function decodeSnapshotList(json: unknown): SnapshotItem[] {
  if (!isFields(json)) throw new BridgeError("listSnapshots reply must be an object");
  const r = new Reader(json, "listSnapshots reply");
  return r.done({ snapshots: r.objects("snapshots", (item) => ({ name: item.string("name"), at: item.string("at") })) }).snapshots;
}

/** One open task (M24.24): its line from 1, its words after the box, and the heading it sits under. */
export interface TaskItem {
  line: number;
  text: string;
  heading?: string;
}

/** A note's open tasks, in line order. */
export interface TaskNote {
  id: NoteId;
  title: string;
  folder: string;
  tasks: TaskItem[];
}

/** The reply to listTasks: each note that holds an open task, newest first, and how many older notes that hold one native did not read. */
export interface TaskList {
  notes: TaskNote[];
  more: number;
}

export function decodeTaskList(json: unknown): TaskList {
  if (!isFields(json)) throw new BridgeError("listTasks reply must be an object");
  const r = new Reader(json, "listTasks reply");
  return r.done({
    notes: r.objects("notes", (note) => ({
      id: note.string("id"),
      title: note.string("title"),
      folder: note.string("folder"),
      tasks: note.objects("tasks", (task) => {
        const item = { line: task.wholeNumber("line"), text: task.string("text") };
        return task.has("heading") ? { ...item, heading: task.string("heading") } : item;
      }),
    })),
    more: r.wholeNumber("more"),
  });
}

/** The reply to readClipboard: the clipboard's plain text, or nothing when it holds none. */
export interface ClipboardResult {
  text: string;
}

export function decodeClipboardResult(json: unknown): ClipboardResult {
  if (!isFields(json)) throw new BridgeError("readClipboard reply must be an object");
  const r = new Reader(json, "readClipboard reply");
  return r.done({ text: r.string("text") });
}

/** What would go with a run besides the note's own text. */
export interface AIContextRow {
  title: string;
  words: number;
  bytes: number;
}

/** The reply to aiPrepare: why the note stays out of AI, or what goes along with it. */
export interface AIPrepared {
  refusal?: string;
  context: AIContextRow[];
}

function contextRow(row: Reader): AIContextRow {
  return { title: row.string("title"), words: row.wholeNumber("words"), bytes: row.wholeNumber("bytes") };
}

export function decodeDependsRows(json: unknown): DependsRow[] {
  if (!isFields(json)) throw new BridgeError("aiDependsRead reply must be an object");
  const r = new Reader(json, "aiDependsRead reply");
  const rows = r.objects("rows", (item) => {
    const row: DependsRow = { id: item.string("id"), target: item.string("target"), state: item.oneOf("state", dependsStates) };
    if (item.has("dependency")) row.dependency = item.string("dependency");
    return row;
  });
  r.done({});
  return rows;
}

const environments = ["development", "test", "production"] as const;

/** The reply to queryTarget. Null means no connection of that name on this Mac. */
/** Why native could not look a connection up, in its own words, as when connections.json is damaged (M27-P3-5). */
export class TargetProblem extends Error {}

export function decodeQueryTarget(json: unknown): QueryTarget | null {
  if (!isFields(json)) throw new BridgeError("queryTarget reply must be an object");
  const r = new Reader(json, "queryTarget reply");
  if (r.has("problem")) {
    const problem = r.string("problem");
    r.done(null);
    throw new TargetProblem(problem);
  }
  if (!r.has("target")) return r.done(null);
  const row = r.object("target");
  return r.done(row.done({ name: row.string("name"), engine: row.string("engine"), environment: row.oneOf("environment", environments), allowWrites: row.boolean("allowWrites") }));
}

/** The page's reply to readBaseFilter: a saved search's filter, none for every note, or why the base does not parse. */
export type BaseFilterReply = { filter?: BaseFilter } | { problem: string };

/** The reply to peekNote (M24.171): a note's text to show, read-only notes too, or why there is none. */
export type NotePeek = { text: string } | { problem: string };

/** The reply to peekLink (M24.23): the note a link names, with the heading it names, or why there is none. */
export type LinkPeek = { id: NoteId; title: string; text: string; heading?: string } | { problem: string };

export function decodeLinkPeek(json: unknown): LinkPeek {
  if (!isFields(json)) throw new BridgeError("peekLink reply must be an object");
  const r = new Reader(json, "peekLink reply");
  if (r.has("problem")) return r.done({ problem: r.string("problem") });
  const note = { id: r.string("id"), title: r.string("title"), text: r.string("text") };
  return r.done(r.has("heading") ? { ...note, heading: r.string("heading") } : note);
}

export function decodeNotePeek(json: unknown): NotePeek {
  if (!isFields(json)) throw new BridgeError("peekNote reply must be an object");
  const r = new Reader(json, "peekNote reply");
  if (r.has("problem")) return r.done({ problem: r.string("problem") });
  return r.done({ text: r.string("text") });
}

/** The reply to readNote: the note's text and the digest of its bytes, or why the page cannot edit it. */
export type NoteRead = { text: string; digest: string } | { problem: string };

/** The reply to saveMacro (M32.6): the name the macro was kept under, why it was not, or that the user cancelled. */
export type MacroSaved = { name: string } | { problem: string } | { cancelled: true };

export function decodeMacroSaved(json: unknown): MacroSaved {
  if (!isFields(json)) throw new BridgeError("saveMacro reply must be an object");
  const r = new Reader(json, "saveMacro reply");
  if (r.has("name")) return r.done({ name: r.string("name") });
  if (r.has("problem")) return r.done({ problem: r.string("problem") });
  return r.done({ cancelled: true });
}

/** The reply to writeNote and undoNoteWrite: the edit's number, which Undo and Redo name, or why nothing changed. */
export type NoteWritten = { edit: number } | { problem: string };

export function decodeNoteRead(json: unknown): NoteRead {
  if (!isFields(json)) throw new BridgeError("readNote reply must be an object");
  const r = new Reader(json, "readNote reply");
  if (r.has("problem")) return r.done({ problem: r.string("problem") });
  return r.done({ text: r.string("text"), digest: r.string("digest") });
}

export function decodeNoteWritten(json: unknown): NoteWritten {
  if (!isFields(json)) throw new BridgeError("writeNote reply must be an object");
  const r = new Reader(json, "writeNote reply");
  if (r.has("problem")) return r.done({ problem: r.string("problem") });
  return r.done({ edit: r.wholeNumber("edit") });
}

/** A base's filter as native evaluates it (M28.3). */
export type BaseFilter = { and: BaseFilter[] } | { or: BaseFilter[] } | { not: BaseFilter[] } | { test: string };

export interface BaseRow {
  id: string;
  values: Record<string, PropertyValue>;
}

export interface BaseRows {
  rows: BaseRow[];
  unreadable: string[];
}

/** The reply to evaluateBase. */
export function decodeBaseRows(json: unknown): BaseRows {
  if (!isFields(json)) throw new BridgeError("evaluateBase reply must be an object");
  const r = new Reader(json, "evaluateBase reply");
  return r.done({ rows: r.objects("rows", (row) => row.done({ id: row.string("id"), values: row.propertyValues("values") })), unreadable: r.strings("unreadable") });
}

export interface SchemaReply {
  sql?: string;
  engine?: string;
  failure?: string;
}

/** The reply to importSchema. */
export function decodeSchemaReply(json: unknown): SchemaReply {
  if (!isFields(json)) throw new BridgeError("importSchema reply must be an object");
  const r = new Reader(json, "importSchema reply");
  const reply: SchemaReply = {};
  if (r.has("sql")) reply.sql = r.string("sql");
  if (r.has("engine")) reply.engine = r.string("engine");
  if (r.has("failure")) reply.failure = r.string("failure");
  return r.done(reply);
}

export interface QueryReply {
  columns: string[];
  rows: (string | null)[][];
  truncated: boolean;
  affected?: number;
  failure?: string;
}

export function decodeQueryReply(json: unknown): QueryReply {
  if (!isFields(json)) throw new BridgeError("runQuery reply must be an object");
  const r = new Reader(json, "runQuery reply");
  const reply: QueryReply = { columns: r.strings("columns"), rows: r.grid("rows"), truncated: r.boolean("truncated") };
  if (r.has("affected")) reply.affected = r.wholeNumber("affected");
  if (r.has("failure")) reply.failure = r.string("failure");
  return r.done(reply);
}

export function decodeAskNotes(json: unknown): AskNotes {
  if (!isFields(json)) throw new BridgeError("aiAskRead reply must be an object");
  const r = new Reader(json, "aiAskRead reply");
  const passages = r.objects("passages", (row) => {
    const passage: AskPassage = { id: row.string("id"), text: row.string("text") };
    if (row.has("heading")) passage.heading = row.string("heading");
    return passage;
  });
  return r.done({ passages, context: r.objects("context", contextRow) });
}

export function decodeAcrossNotes(json: unknown): AcrossNotes {
  if (!isFields(json)) throw new BridgeError("aiAcrossRead reply must be an object");
  const r = new Reader(json, "aiAcrossRead reply");
  const notes = r.objects("notes", (row) => {
    const note: AcrossNote = { id: row.string("id") };
    if (row.has("text")) note.text = row.string("text");
    if (row.has("digest")) note.digest = row.string("digest");
    if (row.has("problem")) note.problem = row.string("problem");
    return note;
  });
  return r.done({ notes, context: r.objects("context", contextRow) });
}

export function decodeAcrossResult(json: unknown): AcrossResult {
  if (!isFields(json)) throw new BridgeError("across reply must be an object");
  const r = new Reader(json, "across reply");
  return r.done({ applied: r.strings("applied"), held: r.objects("held", (row) => ({ id: row.string("id"), reason: row.string("reason") })) });
}

export function decodeAIPrepared(json: unknown): AIPrepared {
  if (!isFields(json)) throw new BridgeError("aiPrepare reply must be an object");
  const r = new Reader(json, "aiPrepare reply");
  const decoded: AIPrepared = { context: r.objects("context", contextRow) };
  if (r.has("refusal")) decoded.refusal = r.string("refusal");
  return r.done(decoded);
}

function decodeEdits(json: unknown, what: string): HeadingRenamed {
  if (!isFields(json)) throw new BridgeError(`${what} must be an object`);
  const r = new Reader(json, what);
  return r.done({ edits: r.objects("edits", (edit) => ({ from: edit.wholeNumber("from"), to: edit.wholeNumber("to"), insert: edit.string("insert") })) });
}

export function decodeHeadingRenamed(json: unknown): HeadingRenamed {
  return decodeEdits(json, "renameHeading reply");
}

/** The reply to moveSection: the open note's edits, in the shape a heading's rename answers (M24.18). */
export function decodeSectionMoved(json: unknown): HeadingRenamed {
  return decodeEdits(json, "moveSection reply");
}

/** The reply to renameSchemaName: the open note's edits, in the shape a heading's rename answers (M22.5). */
export function decodeSchemaNameRenamed(json: unknown): HeadingRenamed {
  return decodeEdits(json, "renameSchemaName reply");
}

export function decodePasteImageResult(json: unknown): PasteImageResult {
  if (!isFields(json)) throw new BridgeError("pasteImage reply must be an object");
  const r = new Reader(json, "pasteImage reply");
  return r.done({ relativePath: r.string("relativePath") });
}

/** The reply to chatList: the newest chats first (M41.3). */
export function decodeChatList(json: unknown): ChatEntry[] {
  if (!isFields(json)) throw new BridgeError("chatList reply must be an object");
  const r = new Reader(json, "chatList reply");
  return r.done({ chats: r.objects("chats", (entry) => entry.done({ id: entry.string("id"), title: entry.string("title") })) }).chats;
}

/** A note or folder on a chat's list as it would go: what the folder's rules let through, how many notes they kept out, and why nothing goes when nothing does (M41.4). */
export interface ChatAddition {
  path: string;
  words: number;
  notes: number;
  keptOut: number;
  problem?: string;
  /** More words than the room, so each question searches the folder (M50.10). */
  searched?: boolean;
}

export function decodeChatAdded(json: unknown): ChatAddition[] {
  if (!isFields(json)) throw new BridgeError("chatAdd reply must be an object");
  const r = new Reader(json, "chatAdd reply");
  return r.done({
    rows: r.objects("rows", (row) =>
      row.done({ path: row.string("path"), words: row.wholeNumber("words"), notes: row.wholeNumber("notes"), keptOut: row.wholeNumber("keptOut"), ...(row.has("problem") ? { problem: row.string("problem") } : {}), ...(row.has("searched") ? { searched: row.boolean("searched") } : {}) }),
    ),
  }).rows;
}

/** A passage Chat's All notes row would send (M50.7): its note, heading, section hash and the words that go. */
export interface ChatPassage {
  note: string;
  heading?: string;
  hash: string;
  words: number;
}

/** A passage a turn sends, which native reads again from the section store. */
export interface ChatPassageRef {
  note: string;
  hash: string;
  words: number;
}

/** The reply to chatFind: the passages, and the count from the index a "how many" question asks for (M50.8). */
/** What a turn may read with Margin's note tools (M50.9). */
export interface ChatReads {
  rounds: number;
  words: number;
}

function readsOf(reads: Reader): ChatReads {
  return reads.done({ rounds: reads.wholeNumber("rounds"), words: reads.wholeNumber("words") });
}

export function decodeChatFound(json: unknown): { passages: ChatPassage[]; count?: string; reads?: ChatReads } {
  if (!isFields(json)) throw new BridgeError("chatFind reply must be an object");
  const r = new Reader(json, "chatFind reply");
  return r.done({
    passages: r.objects("passages", (passage) =>
      passage.done({ note: passage.string("note"), ...(passage.has("heading") ? { heading: passage.string("heading") } : {}), hash: passage.string("hash"), words: passage.wholeNumber("words") }),
    ),
    ...(r.has("count") ? { count: r.string("count") } : {}),
    ...(r.has("reads") ? { reads: readsOf(r.object("reads")) } : {}),
  });
}

/** The reply to chatOpen: the chat's turns, none for a chat native does not have. */
export function decodeChatOpened(json: unknown): ChatTurn[] {
  if (!isFields(json)) throw new BridgeError("chatOpen reply must be an object");
  const r = new Reader(json, "chatOpen reply");
  return r.done({ turns: r.objects("turns", (turn) => turn.done({ role: turn.oneOf("role", chatRoles), text: turn.string("text"), ...(turn.has("notes") ? { notes: turn.strings("notes") } : {}), ...(turn.has("sources") ? { sources: turn.objects("sources", aiPage) } : {}) })) }).turns;
}

/** The reply to recognizeText (M41.6): what it read, as Markdown, or why it read nothing. */
export type TextRecognized = { markdown: string } | { problem: string };

export function decodeTextRecognized(json: unknown): TextRecognized {
  if (!isFields(json)) throw new BridgeError("recognizeText reply must be an object");
  const r = new Reader(json, "recognizeText reply");
  return r.has("problem") ? r.done({ problem: r.string("problem") }) : r.done({ markdown: r.string("markdown") });
}

/** The reply to aiComplete (M41.11): the rest of the sentence, empty when there is none. */
export function decodeAICompletion(json: unknown): string {
  if (!isFields(json)) throw new BridgeError("aiComplete reply must be an object");
  const r = new Reader(json, "aiComplete reply");
  return r.done({ text: r.string("text") }).text;
}

/** The reply to imageToDescribe (M41.7): the image's file, its bytes and the visual tokens Claude reads it as, or why it cannot go. */
export type ImageToDescribe = { name: string; bytes: number; tokens: number } | { problem: string };

export function decodeImageToDescribe(json: unknown): ImageToDescribe {
  if (!isFields(json)) throw new BridgeError("imageToDescribe reply must be an object");
  const r = new Reader(json, "imageToDescribe reply");
  return r.has("problem") ? r.done({ problem: r.string("problem") }) : r.done({ name: r.string("name"), bytes: r.number("bytes"), tokens: r.number("tokens") });
}

/** The reply to describeImage (M41.7): Claude's alt text and caption, or why there are none. */
export type ImageDescribed = { alt: string; caption: string } | { problem: string };

export function decodeImageDescribed(json: unknown): ImageDescribed {
  if (!isFields(json)) throw new BridgeError("describeImage reply must be an object");
  const r = new Reader(json, "describeImage reply");
  return r.has("problem") ? r.done({ problem: r.string("problem") }) : r.done({ alt: r.string("alt"), caption: r.string("caption") });
}

/** The reply to chatSave (M41.5): the note the chat became, or why there is none. */
export type ChatSaved = { title: string } | { problem: string };

export function decodeChatSaved(json: unknown): ChatSaved {
  if (!isFields(json)) throw new BridgeError("chatSave reply must be an object");
  const r = new Reader(json, "chatSave reply");
  return r.has("problem") ? r.done({ problem: r.string("problem") }) : r.done({ title: r.string("title") });
}
