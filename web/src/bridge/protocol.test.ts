import { describe, expect, test } from "vitest";
import { planSchemaRename } from "../schema/rename";
import {
  decodeApplyResult,
  decodeFlushResult,
  decodeAcrossNotes, decodeAcrossResult, decodeAIPrepared, decodeAskNotes, decodeQueryReply,
  decodeSchemaReply,
  decodeBaseRows, decodeLinkPeek, decodeNotePeek, decodeNoteRead, decodeNoteWritten, decodeQueryTarget, TargetProblem, decodeDependsRows, decodeNoteListResult, decodeTaskList, decodeEditorConfigs, decodeProjectFile, decodeValeFiles, decodeAgentFiles, decodeLayoutList, decodeLayoutSaved, decodeWorkspaceList, decodeWorkspaceSwitched, decodeCodeReply, decodeRepositoryList, decodeRepoFilePicked, decodeRepoLines, decodeAffectedDocs, decodeChatAdded, decodeChatFound, decodeChatList, decodeChatOpened, decodeChatSaved, decodeTextRecognized, decodeAICompletion, decodeImageToDescribe, decodeImageDescribed, decodePageLayout, decodeSnapshotList, decodeBackupList, decodeBackupNotes, decodeBackupRestored, decodeClipboardResult,
  decodeMacroSaved,
  decodeMarkdownBundle,
  decodeRenderedDiagram,
  decodeRenderedHTML,
  decodeNativeToWeb,
  decodeHeadingRenamed,
  decodeSectionMoved,
  decodeSchemaNameRenamed,
  decodePasteImageResult,
  decodeSaveResult,
  decodeWebToNative,
  type NativeToWeb,
  type WebToNative,
} from "./protocol";

const fixtures = import.meta.glob<unknown>("../../../bridge/fixtures/*/*.json", { eager: true, import: "default" });
const prefix = "../../../bridge/fixtures/";

function fixture(path: string): unknown {
  const key = `${prefix}${path}`;
  if (!(key in fixtures)) throw new Error(`missing fixture bridge/fixtures/${path}`);
  return fixtures[key];
}

function fixtureNames(dir: string): string[] {
  return Object.keys(fixtures)
    .filter((key) => key.startsWith(`${prefix}${dir}/`))
    .map((key) => key.slice(`${prefix}${dir}/`.length, -".json".length))
    .sort();
}

const aiSpan = { from: 4, to: 7, quote: "dos", source: { kind: "ai", provider: "claude", model: "claude-opus-5-5", at: "2026-11-06T12:00:00.000Z" } } as const;
const youSpan = { from: 8, to: 12, quote: "TRES", source: { kind: "you" } } as const;

const nativeToWeb: { [T in NativeToWeb["type"]]: Extract<NativeToWeb, { type: T }> } = {
  openDocument: {
    type: "openDocument",
    id: "Journal/Café.md",
    epoch: 3,
    text: "# Café\n\nShip the panel.\n",
    profile: "github",
    selection: { anchor: 2, head: 6 },
    scrollTop: 120,
    highlightTerms: ["cafe", "panel"],
    readOnly: "Margin can only edit UTF-8 and UTF-16 files, so this one is open read-only.",
    authorship: [{ ...aiSpan }],
  },
  applyExternalText: { type: "applyExternalText", id: "Journal/Café.md", text: "Edited in vim\n" },
  flush: { type: "flush" },
  saveReport: { type: "saveReport", epoch: 3, version: 7, outcome: "failed", reason: "The disk is full." },
  notice: { type: "notice", text: "Kept the disk version as Groceries (conflict 2026-10-26 1716).md" },
  markDeleted: { type: "markDeleted", id: "Journal/Café.md" },
  markRestored: { type: "markRestored", id: "Journal/Café.md" },
  closeDocument: { type: "closeDocument", id: "Journal/Café.md" },
  noteMoved: { type: "noteMoved", from: "Journal/Café.md", to: "Archive/Café.md" },
  setMode: { type: "setMode", mode: "split" },
  setSettings: {
    type: "setSettings",
    settings: { profile: "github", fontFamily: "monospaced", fontSize: 15, maxLineWidth: 72, lineNumbers: false, spellCheck: true, remoteImages: true, hideSyntax: true, editWithoutMarks: true, focusMode: true, typewriter: true, lineHeight: 1.8, paragraphSpacing: 0.5, sqlDialect: "postgresql 16", region: { locale: "de-DE", timeZone: "Europe/Berlin", decimal: ",", group: "." }, calcNotation: false, calcPlaces: 2, textDirection: "rtl", theme: "sepia" },
  },
  runCommand: { type: "runCommand", name: "toggleBold" },
  renderHTML: { type: "renderHTML" },
  renderDiagram: { type: "renderDiagram" },
  markdownBundle: { type: "markdownBundle" },
  noteHealth: { type: "noteHealth", id: "Journal/Café.md", issues: [{ kind: "missingNote", line: 3, target: "Ghost" }, { kind: "missingFile", line: 5, target: "attachments/gone.png", backup: { name: "2026-11-14 10.30.00", at: "2026-11-14T10:30:00Z", path: "attachments/gone.png" } }, { kind: "missingHeading", line: 8, target: "Plan#Pricing" }] },
  insertText: { type: "insertText", id: "Journal/Café.md", text: "[[Trip#Packing list]]" },
  chatText: { type: "chatText", chat: "6F1C2A8E-0B5B-4C55-9A3E-7D2C1B0A9F11", text: "Four metres" },
  chatTools: { type: "chatTools", chat: "6F1C2A8E-0B5B-4C55-9A3E-7D2C1B0A9F11", tools: [{ server: "fixture", name: "read_tide", readOnly: true }, { server: "fixture", name: "log_visit", readOnly: false }] },
  chatToolAsk: { type: "chatToolAsk", chat: "6F1C2A8E-0B5B-4C55-9A3E-7D2C1B0A9F11", id: "toolu_2", server: "fixture", tool: "log_visit", arguments: '{"note": "North pier"}' },
  chatToolCall: { type: "chatToolCall", chat: "6F1C2A8E-0B5B-4C55-9A3E-7D2C1B0A9F11", id: "toolu_1", server: "fixture", tool: "read_tide", arguments: '{"pier": "North"}', result: "High tide at North is 14:02.", state: "ran" },
  chatSearch: { type: "chatSearch", chat: "6F1C2A8E-0B5B-4C55-9A3E-7D2C1B0A9F11", query: "pier length", pages: [{ title: "Pier - Wikipedia", url: "https://en.wikipedia.org/wiki/Pier" }], problem: "Claude made the five searches a turn allows." },
  chatDone: { type: "chatDone", chat: "6F1C2A8E-0B5B-4C55-9A3E-7D2C1B0A9F11", finish: { kind: "done" }, leftOut: "2 earlier turns did not fit on this Mac and were left out.", notes: ["Harbour/Pier.md", "Tides.md"], sources: [{ title: "Pier - Wikipedia", url: "https://en.wikipedia.org/wiki/Pier" }] },
  backlinks: {
    type: "backlinks",
    id: "Journal/Café.md",
    notes: [
      { id: "Plan.md", title: "Plan", folder: "" },
      { id: "Projects/Trip.md", title: "Trip", folder: "Projects" },
    ],
    mentions: [{ id: "Notes/Draft.md", title: "Draft", folder: "Notes", count: 2 }],
  },
  calcDefinitions: { type: "calcDefinitions", text: "discount = 10%\n1 watermelon = 20 lb\nEUR = 1.09 USD\n" },
  readBaseFilter: { type: "readBaseFilter", text: 'filters:\n  and:\n    - file.hasTag("work")\n' },
  renderNote: { type: "renderNote", id: "Projects/Plan.md", text: "# Plan\n\nSee [[Draft]].\n" },
  taggedDocument: { type: "taggedDocument", id: "Projects/Plan.md", text: "# Plan\n", css: "h1 { color: #123456; }" },
  transcript: { type: "transcript", id: "Trip/Pier.md", path: "attachments/2026-11-14 12.00.00.m4a", markdown: "[00:00] Check the lamps at dusk." },
  formatBar: { type: "formatBar", ids: ["editor.heading2", "editor.bold"] },
  macros: { type: "macros", list: [{ name: "Tidy", commands: ["editor.taskItem", "editor.toggleCheckbox"] }] },
  setPlugins: {
    type: "setPlugins",
    plugins: [
      { name: "wordcount", commands: [{ id: "count", title: "Count Words" }], slash: [{ id: "stamp", title: "Word Stamp" }], blocks: ["chart"] },
      { name: "quiet", commands: [], slash: [], blocks: [] },
    ],
  },
  commands: {
    type: "commands",
    list: [
      { id: "native.focusSearch", title: "Find Notes", place: "panel", group: "Note", defaultKeys: [{ key: "l", mods: ["cmd"] }] },
      { id: "native.exportNote", title: "Export…", place: "panel", group: "Note", defaultKeys: [] },
      { id: "search.next", title: "Select the next note", place: "search", group: "Search field", defaultKeys: [{ key: "ArrowDown", mods: [] }], fixed: true },
    ],
  },
  bindings: { type: "bindings", bindings: { "editor.bold": [{ key: "j", mods: ["cmd"] }], "native.newNote": null } },
  showShortcuts: { type: "showShortcuts" },
  showPalette: { type: "showPalette" },
  closePalette: { type: "closePalette" },
  notesChanged: { type: "notesChanged" },
  showAuthorship: { type: "showAuthorship", shown: true },
  agentProposals: { type: "agentProposals", list: [{ id: 1, client: "codex", why: "The date moved", path: "Plan.md", base: "Ship in May.\n", digest: "dp", text: "Ship in June.\n" }] },
  savedCommands: { type: "savedCommands", list: [{ id: "ai.saved.Haiku.md", title: "Make a Haiku" }, { id: "ai.saved.Bad.md", title: "Bad.md (broken)", problem: "Bad.md has no prompt under its title." }] },
  ownTheme: { type: "ownTheme", css: ":root { --surface: rgb(1, 2, 3); }\n" },
  snippets: { type: "snippets", text: '{"version": 1, "snippets": [{"name": "Signature", "trigger": "sig", "body": "Best"}]}\n' },
  schemaConfig: { type: "schemaConfig", text: '{"version": 1, "naming": {"pk": "{table}_pkey"}}\n' },
  hooks: { type: "hooks", text: '{"save": "editor.formatDocument", "open": "editor.unfoldAll"}\n' },
  convertDocument: { type: "convertDocument", html: "<h1>Trip</h1>\n<p><u>Bring</u> the map.</p>\n" },
  planSchemaRename: {
    type: "planSchemaRename",
    kind: "column",
    table: "users",
    from: "id",
    to: "user_key",
    notes: [
      { id: "Journal/Café.md", text: "```sql\nCREATE TABLE users (id uuid);\n```\n" },
      { id: "Orders.md", text: "```sql\nCREATE TABLE orders (user_id uuid REFERENCES users (id));\n```\n" },
    ],
  },
  templates: { type: "templates", list: [{ name: "Retro", text: "# $TITLE\n\n${1:What went well}\n" }, { name: "Empty", text: "" }] },
  setAI: { type: "setAI", enabled: true, claude: { model: "claude-opus-5-5", rates: { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 }, pricesDate: "2026-10-06", promptBytes: 531 } },
  aiText: { type: "aiText", run: 7, text: "The " },
  aiDone: { type: "aiDone", run: 7, finish: { kind: "refused", reason: "Claude declined this text." }, usage: { input: 120, output: 7, cacheRead: 40, cacheWrite: 900 } },
};

const webToNative: { [T in WebToNative["type"]]: Extract<WebToNative, { type: T }> } = {
  ready: { type: "ready", bundleHash: "a9b6ca1120bb76954ad5bcf7a1d78f6aec728a807dfcfbe656a728b728faafb1" },
  save: { type: "save", id: "Journal/Café.md", epoch: 3, version: 7, text: "Edited in Margin 📝\n", authorship: [{ ...aiSpan }, { ...youSpan }] },
  openLink: { type: "openLink", href: "https://commonmark.org/help/" },
  linkMentions: { type: "linkMentions", id: "Plan.md", epoch: 3, note: "Notes/Draft.md" },
  openWikiLink: { type: "openWikiLink", target: "Groceries", create: true },
  pasteImage: { type: "pasteImage", mime: "image/png", base64: "iVBORw0KGgo=" },
  renameHeading: { type: "renameHeading", id: "Journal/Café.md", epoch: 3, text: "# Goals 📝\nsee [[#Goals 📝]]\n", from: 2, to: 10 },
  mergeNote: { type: "mergeNote", id: "Notes/Harbour.md", epoch: 3, into: "Plan.md" },
  moveSection: { type: "moveSection", id: "Notes/Harbour.md", epoch: 3, text: "# Harbour\n\n## Sizes\n\nForty.\n", from: 11, to: 28, body: "# Sizes\n\nForty.\n", headings: ["Sizes"] },
  perf: { type: "perf", name: "keystroke", ms: 3.25 },
  listNotes: { type: "listNotes" },
  listTasks: { type: "listTasks" },
  readAgentFiles: { type: "readAgentFiles" },
  showAgentFile: { type: "showAgentFile", path: ".claude/agents/reviewer.md" },
  listLayouts: { type: "listLayouts" },
  listWorkspaces: { type: "listWorkspaces" },
  runCode: { type: "runCode", run: 3, language: "python", text: "print(6 * 7)\n" },
  listRepositories: { type: "listRepositories" },
  listAffected: { type: "listAffected" },
  openAffected: { type: "openAffected", id: "Plan.md", line: 4, text: "```ts origin=api/src/gone.ts#L1-L2 sha=6c516cfc306e" },
  pickRepoFile: { type: "pickRepoFile", repository: "api" },
  readRepoLines: { type: "readRepoLines", repository: "api", path: "src/user.ts", from: 2, to: 3 },
  stopCode: { type: "stopCode", run: 3 },
  switchWorkspace: { type: "switchWorkspace", path: "/Users/someone/Work" },
  saveLayout: { type: "saveLayout", name: "Writing", tabs: ["Pier.md", "Trip/Plan.md"], current: 1, reference: "Draft.md" },
  loadLayout: { type: "loadLayout", name: "Writing" },
  deleteLayout: { type: "deleteLayout", name: "Writing" },
  listSnapshots: { type: "listSnapshots", id: "Projects/Plan.md" },
  readEditorConfigs: { type: "readEditorConfigs", id: "Trip/Code.md" },
  readProjectFile: { type: "readProjectFile", id: "Trip/Pier.md", path: "./post.schema.yaml" },
  readValeFiles: { type: "readValeFiles", id: "Trip/Pier.md" },
  listBackups: { type: "listBackups" },
  listBackupNotes: { type: "listBackupNotes", name: "2026-11-14 10.30.00" },
  restoreFromBackup: { type: "restoreFromBackup", name: "2026-11-14 10.30.00", path: "Projects/Plan.md" },
  showBackup: { type: "showBackup", name: "2026-11-14 10.30.00" },
  readSnapshot: { type: "readSnapshot", id: "Projects/Plan.md", name: "2026-11-13 10.42.00.md" },
  openTask: { type: "openTask", id: "Projects/Plan.md", line: 12, text: "Call the pier office" },
  chatToolAnswer: { type: "chatToolAnswer", chat: "6F1C2A8E-0B5B-4C55-9A3E-7D2C1B0A9F11", id: "toolu_2", allow: true },
  chatClose: { type: "chatClose", chat: "6F1C2A8E-0B5B-4C55-9A3E-7D2C1B0A9F11" },
  chatSend: { type: "chatSend", chat: "6F1C2A8E-0B5B-4C55-9A3E-7D2C1B0A9F11", note: "Journal/Café.md", text: "Forty metres from the wall to the last post.\n", question: "How deep is the harbour?", adds: ["Harbour/", "Journal/Tides.md"], webSearch: true, passages: [{ note: "Harbour/Pier.md", hash: "a538a10fe2b4d57613d631cd29e7f278a0c4389541d1e508afe29a8a1177ab11", words: 9 }], count: true, notes: true },
  chatAdd: { type: "chatAdd", paths: ["Harbour/", "Journal/Private.md"] },
  chatFind: { type: "chatFind", chat: "6F1C2A8E-0B5B-4C55-9A3E-7D2C1B0A9F11", question: "And when was it built?", excluding: ["Harbour/Pier.md"] },
  chatList: { type: "chatList" },
  chatOpen: { type: "chatOpen", chat: "6F1C2A8E-0B5B-4C55-9A3E-7D2C1B0A9F11" },
  chatSave: { type: "chatSave", chat: "6F1C2A8E-0B5B-4C55-9A3E-7D2C1B0A9F11" },
  recognizeText: { type: "recognizeText", id: "Trip/Pier.md", path: "attachments/Pier%20scan.png" },
  imageToDescribe: { type: "imageToDescribe", id: "Trip/Pier.md", path: "attachments/lamp.png" },
  aiComplete: { type: "aiComplete", id: "Pier.md", text: "The pier runs forty", heading: "Pier" },
  describeImage: { type: "describeImage", id: "Trip/Pier.md", path: "attachments/lamp.png" },
  caretSection: { type: "caretSection", id: "Journal/Café.md", text: "## Packing\n\nTwo bags and the map from the café.\n" },
  exportSection: { type: "exportSection", id: "Plan.md", text: "# Light\n\nBright ![](img/p.png).\n", bundle: { title: "Light", text: "# Light\n\nBright ![](attachments/p.png).\n", images: [{ path: "img/p.png", name: "p.png" }] } },
  readClipboard: { type: "readClipboard" },
  renameSchemaName: { type: "renameSchemaName", id: "Journal/Café.md", epoch: 3, text: "```sql\nCREATE TABLE users (id uuid);\n```\n", kind: "table", table: "users", from: "users", to: "people" },
  aiPrepare: { type: "aiPrepare" },
  paletteClosed: { type: "paletteClosed", ran: "native", id: "native.newNote" },
  aiRun: { type: "aiRun", run: 7, command: "ai.translate", scope: "selection", text: "teh note", detail: "French", note: "A.md" },
  aiDependsRead: { type: "aiDependsRead" },
  agentDone: { type: "agentDone", ids: [1, 2] },
  aiAskRead: { type: "aiAskRead", question: "What are the tiers?" },
  queryTarget: { type: "queryTarget", connection: "staging" },
  importSchema: { type: "importSchema", connection: "staging" },
  evaluateBase: { type: "evaluateBase", filter: { and: [{ test: 'file.hasTag("work")' }, { not: [{ test: 'status == "done"' }] }] }, columns: ["file.name", "status"] },
  openNote: { type: "openNote", id: "Projects/Plan.md" },
  newNoteFromTemplate: { type: "newNoteFromTemplate", template: "Meeting notes" },
  newBlankNote: { type: "newBlankNote" },
  readNote: { type: "readNote", id: "Projects/Plan.md" },
  peekNote: { type: "peekNote", id: "Projects/Plan.md" },
  peekLink: { type: "peekLink", wikilink: true, target: "Plan#Light" },
  writeNote: { type: "writeNote", id: "Projects/Plan.md", digest: "abc123", text: "---\nstatus: done\n---\n" },
  saveMacro: { type: "saveMacro", commands: ["editor.taskItem", "editor.toggleCheckbox", "editor.moveBlockDown"] },
  undoNoteWrite: { type: "undoNoteWrite", edit: 7, redo: false },
  runQuery: { type: "runQuery", connection: "staging", sql: "SELECT 1", confirmed: false },
  cancelQuery: { type: "cancelQuery", connection: "staging" },
  showMode: { type: "showMode", mode: "edit" },
  copyText: { type: "copyText", text: "a,b\r\n" },
  aiAcrossRead: { type: "aiAcrossRead", ids: ["A.md", "Journal/Café.md"] },
  aiAcrossApply: { type: "aiAcrossApply", edits: [{ id: "A.md", digest: "abc123", text: "Apex ships\n", authorship: [{ from: 0, to: 4, quote: "Apex", source: { kind: "ai", provider: "onDevice", model: "SystemLanguageModel", at: "2026-11-06T12:00:00.000Z" } }] }] },
  aiAcrossUndo: { type: "aiAcrossUndo" },
  aiCancel: { type: "aiCancel", run: 7 },
};

describe("bridge fixtures", () => {
  test("every native-to-web message type has exactly one fixture", () => {
    expect(fixtureNames("native-to-web")).toEqual(Object.keys(nativeToWeb).sort());
  });

  test.each(Object.entries(nativeToWeb))("native-to-web/%s.json decodes to its literal value", (name, expected) => {
    expect(decodeNativeToWeb(fixture(`native-to-web/${name}.json`))).toEqual(expected);
  });

  test("every web-to-native message type has exactly one fixture", () => {
    expect(fixtureNames("web-to-native")).toEqual(Object.keys(webToNative).sort());
  });

  test.each(Object.entries(webToNative))("web-to-native/%s.json decodes to its literal value", (name, expected) => {
    expect(decodeWebToNative(fixture(`web-to-native/${name}.json`))).toEqual(expected);
  });

  test("replies decode to their literal values", () => {
    expect(decodeFlushResult(fixture("replies/flush.json"))).toEqual({ id: "Journal/Café.md", epoch: 3, version: 7, text: "Edited in Margin 📝\n", authorship: [aiSpan] });
    expect(decodeFlushResult(fixture("replies/flush-empty.json"))).toBeNull();
    expect(decodePasteImageResult(fixture("replies/pasteImage.json"))).toEqual({ relativePath: "attachments/2026-10-25 14.20.03.png" });
    expect(decodeSectionMoved(fixture("replies/moveSection.json"))).toEqual({ edits: [{ from: 11, to: 28, insert: "[[Sizes]]\n" }] });
    expect(decodeHeadingRenamed(fixture("replies/renameHeading.json"))).toEqual({ edits: [{ from: 2, to: 10, insert: "Aims" }, { from: 18, to: 26, insert: "Aims" }] });
    // M22.5: the open note's edits for a renamed table or column come back in the same shape.
    expect(decodeSchemaNameRenamed(fixture("replies/renameSchemaName.json"))).toEqual({ edits: [{ from: 20, to: 25, insert: "people" }] });
    expect(() => decodeSchemaNameRenamed({ edits: [{ from: 20, to: 25 }] })).toThrow("renameSchemaName reply.edits[0]: insert must be a string");
    expect(() => decodeSchemaNameRenamed(null)).toThrow("renameSchemaName reply must be an object");
    expect(decodeSaveResult(fixture("replies/save.json"))).toEqual({ outcome: "written" });
    expect(decodeSaveResult(fixture("replies/save-failed.json"))).toEqual({ outcome: "failed", reason: "The disk is full." });
    expect(decodeApplyResult(fixture("replies/applyExternalText.json"))).toEqual({ applied: true });
    expect(decodeApplyResult(fixture("replies/applyExternalText-refused.json"))).toEqual({ applied: false, reason: "unsaved" });
    expect(decodeNoteListResult(fixture("replies/listNotes.json"))).toEqual({ ids: ["Groceries.md", "Journal/Café.md"] });
    expect(decodeBackupList(fixture("replies/listBackups.json"))).toEqual([{ name: "2026-11-14 10.30.00", at: "2026-11-14T10:30:00Z", files: 412 }]);
    expect(decodeBackupNotes(fixture("replies/listBackupNotes.json"))).toEqual({ notes: [{ path: "Projects/Plan.md", state: "changed" }, { path: "Gone.md", state: "gone" }] });
    expect(decodeBackupNotes(fixture("replies/listBackupNotes-unknown.json"))).toEqual({ problem: "Margin has no such backup." });
    expect(decodeBackupRestored(fixture("replies/restoreFromBackup.json"))).toEqual({ said: "Restored Gone.md.", failed: false });
    expect(decodeBackupRestored(fixture("replies/restoreFromBackup-failed.json"))).toEqual({ said: "Margin has no such backup.", failed: true });
    expect(decodeLayoutList(fixture("replies/listLayouts.json"))).toEqual([{ name: "Reading", tabs: 1, mode: "preview" }, { name: "Writing", tabs: 2, mode: "split" }]);
    expect(decodeLayoutSaved(fixture("replies/saveLayout.json"))).toEqual({ replaced: true });
    expect(decodeWorkspaceList(fixture("replies/listWorkspaces.json"))).toEqual([
      { path: "/Users/someone/Notes", name: "Notes", place: "~/Notes", missing: false, current: true },
      { path: "/Volumes/Stick/Notes", name: "Stick", place: "/Volumes/Stick/Notes", missing: true, current: false },
    ]);
    expect(decodeWorkspaceSwitched(fixture("replies/switchWorkspace.json"))).toBeNull();
    expect(decodeRepositoryList(fixture("replies/listRepositories.json"))).toEqual(["api", "web"]);
    expect(decodeAffectedDocs(fixture("replies/listAffected.json"))).toEqual([
      { note: "Docs/API.md", title: "API", line: 3, kind: "changed", origin: "api/src/user.ts#L2-L3", source: "```ts origin=api/src/user.ts#L2-L3 sha=6c516cfc306e" },
      { note: "Plan.md", title: "Plan", line: 9, kind: "link", origin: "api/src/old.ts", source: "See [old](repo:api/src/old.ts)." },
    ]);
    expect(decodeRepoFilePicked(fixture("replies/pickRepoFile.json"))).toEqual({ path: "src/user.ts" });
    expect(decodeRepoFilePicked(fixture("replies/pickRepoFile-cancelled.json"))).toEqual({});
    expect(decodeRepoLines(fixture("replies/readRepoLines.json"))).toEqual({ text: "b\nc", sha: "6c516cfc306e" });
    expect(decodeRepoLines(fixture("replies/readRepoLines-problem.json"))).toEqual({ problem: "src/user.ts has 4 lines." });
    expect(decodeCodeReply(fixture("replies/runCode.json"))).toEqual({ stdout: "42\n", stderr: "", status: 0, stdoutCut: false, stderrCut: false, ms: 84 });
    expect(decodeCodeReply(fixture("replies/runCode-stopped.json"))).toEqual({ stdout: "", stderr: "", stopped: "clock", stdoutCut: false, stderrCut: false, ms: 10012 });
    expect(decodeCodeReply(fixture("replies/runCode-problem.json"))).toEqual({ problem: "Python needs the Command Line Tools. Run xcode-select --install in Terminal." });
    expect(decodeWorkspaceSwitched(fixture("replies/switchWorkspace-problem.json"))).toBe("Margin can't find Stick. Connect its drive, or remove it in Settings.");
    expect(decodeChatFound(fixture("replies/chatFind.json"))).toEqual({
      passages: [
        { note: "Harbour/Pier.md", heading: "Pier", hash: "a538a10fe2b4d57613d631cd29e7f278a0c4389541d1e508afe29a8a1177ab11", words: 9 },
        { note: "Harbour.md", hash: "92c411a317272a4cede969cc1f395c19f64cb2f83225f9a27ef58fbff60d6741", words: 7 },
      ],
      count: "Counted from the index: 2 notes AI may read match recipes and tested.",
      reads: { rounds: 5, words: 8000 },
    });
    expect(decodeChatAdded(fixture("replies/chatAdd.json"))).toEqual([
      { path: "Harbour/", words: 412, notes: 3, keptOut: 1 },
      { path: "Journal/Private.md", words: 0, notes: 0, keptOut: 1, problem: "This note says ai: false, so it stays out of AI." },
      { path: "Journal/", words: 6000, notes: 140, keptOut: 0, searched: true },
    ]);
    expect(decodeChatList(fixture("replies/chatList.json"))).toEqual([{ id: "6F1C2A8E-0B5B-4C55-9A3E-7D2C1B0A9F11", title: "How deep is the harbour?" }]);
    expect(decodeChatOpened(fixture("replies/chatOpen.json"))).toEqual([{ role: "user", text: "How deep is the harbour?" }, { role: "assistant", text: "Four metres.", notes: ["Harbour/Pier.md"], sources: [{ title: "Pier - Wikipedia", url: "https://en.wikipedia.org/wiki/Pier" }] }]);
    expect(decodeChatSaved(fixture("replies/chatSave.json"))).toEqual({ title: "How deep is the harbour?" });
    expect(decodeTextRecognized(fixture("replies/recognizeText.json"))).toEqual({ markdown: "**Harbour notes**\n\n- Check the lamps\n- Count the posts" });
    expect(decodeTextRecognized(fixture("replies/recognizeText-problem.json"))).toEqual({ problem: "Recognize Text reads images and PDFs." });
    expect(decodeImageToDescribe(fixture("replies/imageToDescribe.json"))).toEqual({ name: "lamp.png", bytes: 48213, tokens: 20 });
    expect(decodeAICompletion(fixture("replies/aiComplete.json"))).toBe(" metres from the wall.");
    expect(decodeImageToDescribe(fixture("replies/imageToDescribe-problem.json"))).toEqual({ problem: "Describe Image needs Claude. Choose Claude in Settings, AI." });
    expect(decodeImageDescribed(fixture("replies/describeImage.json"))).toEqual({ alt: "A brass lamp on the north pier", caption: "The north lamp at dusk" });
    expect(decodeImageDescribed(fixture("replies/describeImage-problem.json"))).toEqual({ problem: "Claude is busy. Try again soon." });
    expect(decodeChatSaved(fixture("replies/chatSave-problem.json"))).toEqual({ problem: "This chat has no turns to save yet." });
    expect(decodePageLayout(fixture("replies/loadLayout.json"))).toEqual({ tabs: ["Pier.md", "Trip/Plan.md"], current: 1, reference: "Draft.md" });
    expect(decodePageLayout(fixture("replies/loadLayout-problem.json"))).toEqual({ problem: "No layout is saved as Writing." });
    expect(decodeAgentFiles(fixture("replies/readAgentFiles.json"))).toEqual({ files: [{ path: ".claude/rules/api.md", text: "---\npaths: src/**\n---\n" }], tooBig: ["big/AGENTS.md"] });
    expect(decodeValeFiles(fixture("replies/readValeFiles.json"))).toEqual({ ini: { text: "StylesPath = styles\n[*.md]\nBasedOnStyles = House\n", path: "Trip/Pier.md" }, files: [{ path: "House/Hedges.yml", text: "extends: existence\n" }] });
    expect(decodeValeFiles(fixture("replies/readValeFiles-missing.json"))).toEqual({ missing: true });
    expect(decodeProjectFile(fixture("replies/readProjectFile.json"))).toEqual({ text: "type: object\nrequired: [title]\n" });
    expect(decodeProjectFile(fixture("replies/readProjectFile-missing.json"))).toEqual({ missing: true });
    expect(decodeProjectFile(fixture("replies/readProjectFile-refused.json"))).toEqual({ problem: "Margin reads only files inside the notes folder." });
    expect(decodeEditorConfigs(fixture("replies/readEditorConfigs.json"))).toEqual({
      files: [
      { text: "[*.go]\nindent_style = tab\n", folder: "" },
      { text: "root = true\n[*]\nindent_size = 2\n", folder: "Notes/Trip" },
    ],
      prettier: { name: ".prettierrc", text: "semi: false\n", folder: "Trip" },
    });
    expect(decodeSnapshotList(fixture("replies/listSnapshots.json"))).toEqual([
      { name: "2026-11-13 10.42.00.md", at: "2026-11-13T10:42:00Z" },
      { name: "2026-11-12 18.03.00.md", at: "2026-11-12T18:03:00Z" },
    ]);
    expect(decodeTaskList(fixture("replies/listTasks.json"))).toEqual({
      notes: [{ id: "Projects/Plan.md", title: "Plan", folder: "Projects", tasks: [{ line: 5, text: "Call the pier office", heading: "This week" }, { line: 9, text: "Book the hall" }] }],
      more: 2,
    });
    expect(decodeClipboardResult(fixture("replies/readClipboard.json"))).toEqual({ text: "copied in Safari\n" });
    expect(decodeQueryTarget(fixture("replies/queryTarget.json"))).toEqual({ name: "staging", engine: "sqlite", environment: "production", allowWrites: true });
    expect(decodeQueryTarget(fixture("replies/queryTarget-missing.json"))).toBeNull();
    expect(() => decodeQueryTarget(fixture("replies/queryTarget-problem.json"))).toThrow(new TargetProblem("Margin cannot read connections.json, so it does not know staging. Settings, under Databases, says why."));
    expect(decodeQueryReply(fixture("replies/runQuery.json"))).toEqual({ columns: ["id", "title"], rows: [["1", "First"], ["2", null]], truncated: false });
    expect(decodeQueryReply(fixture("replies/runQuery-failed.json"))).toEqual({ columns: [], rows: [], truncated: false, failure: "no such table: nowhere" });
    expect(decodeSchemaReply(fixture("replies/importSchema.json"))).toEqual({ sql: "CREATE TABLE notes (id INTEGER PRIMARY KEY, title TEXT);\n", engine: "sqlite" });
    expect(decodeSchemaReply(fixture("replies/importSchema-failed.json"))).toEqual({ failure: "No connection named staging on this Mac." });
    expect(decodeBaseRows(fixture("replies/evaluateBase.json"))).toEqual({ rows: [{ id: "Projects/Plan.md", values: { "file.name": { text: "Plan" }, priority: { number: 2 } } }], unreadable: [] });
    expect(decodeBaseRows(fixture("replies/evaluateBase-unreadable.json"))).toEqual({ rows: [], unreadable: ["now() > 1"] });
    expect(decodeNoteRead(fixture("replies/readNote.json"))).toEqual({ text: "---\nstatus: draft\n---\n", digest: "abc123" });
    expect(decodeNoteRead(fixture("replies/readNote-refused.json"))).toEqual({ problem: "Margin could not read Projects/Plan.md." });
    expect(decodeNotePeek(fixture("replies/peekNote.json"))).toEqual({ text: "# Plan\n\nShip the pier.\n" });
    expect(decodeNotePeek(fixture("replies/peekNote-gone.json"))).toEqual({ problem: "Projects/Plan.md is no longer in the notes folder." });
    expect(decodeLinkPeek(fixture("replies/peekLink.json"))).toEqual({ id: "Plan.md", title: "Plan", text: "# Plan\n\n## Light\n\nBright.\n", heading: "Light" });
    expect(decodeLinkPeek(fixture("replies/peekLink-missing.json"))).toEqual({ problem: "No note is named Gone." });
    expect(() => decodeNotePeek({ text: "x", digest: "y" })).toThrow();
    expect(decodeNoteWritten(fixture("replies/writeNote.json"))).toEqual({ edit: 7 });
    expect(decodeMacroSaved(fixture("replies/saveMacro.json"))).toEqual({ name: "Tidy" });
    expect(decodeMacroSaved(fixture("replies/saveMacro-refused.json"))).toEqual({ problem: "A macro named Tidy is already in this notes folder." });
    expect(decodeMacroSaved(fixture("replies/saveMacro-cancelled.json"))).toEqual({ cancelled: true });
    expect(decodeNoteWritten(fixture("replies/writeNote-refused.json"))).toEqual({ problem: "Projects/Plan.md changed on disk, so Margin left it alone." });
    expect(decodeDependsRows(fixture("replies/aiDependsRead.json"))).toEqual([{ id: "Plan.md", target: "Spec", dependency: "Spec.md", state: "changed" }, { id: "Old.md", target: "Gone", state: "missing" }]);
    expect(decodeAskNotes(fixture("replies/aiAskRead.json"))).toEqual({ passages: [{ id: "Plan.md", heading: "Pricing", text: "## Pricing\n\nTiers start at 9." }, { id: "Team.md", text: "Ada writes." }], context: [{ title: "Project instructions", words: 3, bytes: 21 }] });
    expect(decodeAcrossNotes(fixture("replies/aiAcrossRead.json"))).toEqual({ notes: [{ id: "A.md", text: "Acme\n", digest: "abc123" }, { id: "Private/B.md", problem: "Private is kept out of AI by .margin/ai.json." }], context: [{ title: "Project instructions", words: 3, bytes: 21 }] });
    expect(decodeAcrossResult(fixture("replies/aiAcrossResult.json"))).toEqual({ applied: ["A.md"], held: [{ id: "B.md", reason: "B.md changed on disk, so Margin left it alone." }] });
    expect(decodeAIPrepared(fixture("replies/aiPrepare.json"))).toEqual({ context: [{ title: "Project instructions", words: 40, bytes: 240 }] });
    expect(decodeAIPrepared(fixture("replies/aiPrepare-refused.json"))).toEqual({ refusal: "Private is kept out of AI by .margin/ai.json.", context: [] });
    expect(decodeRenderedHTML(fixture("replies/renderHTML.json"))).toEqual({
      title: "Café",
      html: '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Café</title></head><body><article class="preview"><h1>Café</h1></article></body></html>',
      text: "# Café\n\n```calc\nrent = $1,850\nrent * 2 | $3,700.00\n```\n",
    });
    expect(decodeRenderedDiagram(fixture("replies/renderDiagram.json"))).toEqual({ name: "Café diagram", svg: "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"120.5\" height=\"80\" viewBox=\"0 0 120.5 80\"><rect width=\"120.5\" height=\"80\" fill=\"#eee\"/></svg>", width: 120.5, height: 80 });
    expect(() => decodeRenderedDiagram({ name: "Café diagram", svg: "<svg/>", width: "120", height: 80 })).toThrow();
    expect(decodeMarkdownBundle(fixture("replies/markdownBundle.json"))).toEqual({
      title: "Trip",
      text: "# Trip\n\n![map](attachments/map.png)\n![[attachments/beach day.png|300]]\n",
      images: [
        { path: "Journal/map.png", name: "map.png" },
        { path: "photos/beach day.png", name: "beach day.png" },
      ],
    });
    expect(() => decodeMarkdownBundle({ title: "Trip", text: "", images: [{ path: "a.png" }] })).toThrow();
    expect(fixtureNames("replies")).toEqual(["aiAcrossRead", "aiAcrossResult", "aiAskRead", "aiComplete", "aiDependsRead", "aiPrepare", "aiPrepare-refused", "applyExternalText", "applyExternalText-refused", "bindings", "chatAdd", "chatFind", "chatList", "chatOpen", "chatSave", "chatSave-problem", "convertDocument", "describeImage", "describeImage-problem", "evaluateBase", "evaluateBase-unreadable", "flush", "flush-empty", "imageToDescribe", "imageToDescribe-problem", "importSchema", "importSchema-failed", "listAffected", "listBackupNotes", "listBackupNotes-unknown", "listBackups", "listLayouts", "listNotes", "listRepositories", "listSnapshots", "listTasks", "listWorkspaces", "loadLayout", "loadLayout-problem", "markdownBundle", "moveSection", "pasteImage", "peekLink", "peekLink-missing", "peekNote", "peekNote-gone", "pickRepoFile", "pickRepoFile-cancelled", "planSchemaRename", "queryTarget", "queryTarget-missing", "queryTarget-problem", "readAgentFiles", "readBaseFilter", "readBaseFilter-every", "readBaseFilter-problem", "readClipboard", "readEditorConfigs", "readNote", "readNote-refused", "readProjectFile", "readProjectFile-missing", "readProjectFile-refused", "readRepoLines", "readRepoLines-problem", "readValeFiles", "readValeFiles-missing", "recognizeText", "recognizeText-problem", "renameHeading", "renameSchemaName", "renderDiagram", "renderHTML", "restoreFromBackup", "restoreFromBackup-failed", "runCode", "runCode-problem", "runCode-stopped", "runQuery", "runQuery-failed", "save", "save-failed", "saveLayout", "saveMacro", "saveMacro-cancelled", "saveMacro-refused", "switchWorkspace", "switchWorkspace-problem", "taggedDocument", "writeNote", "writeNote-refused"]);
  });
});

const row = { id: "native.focusSearch", title: "Find Notes", place: "panel", group: "Note", defaultKeys: [{ key: "l", mods: ["cmd"] }] };

test("a hooks message holds the file's text, why native could not read it, or neither when there is no file", () => {
  expect(decodeNativeToWeb({ type: "hooks" })).toEqual({ type: "hooks" });
  expect(decodeNativeToWeb({ type: "hooks", problem: "It is larger than 1 MB." })).toEqual({ type: "hooks", problem: "It is larger than 1 MB." });
  expect(() => decodeNativeToWeb({ type: "hooks", text: 5 })).toThrow("text must be a string");
  expect(() => decodeNativeToWeb({ type: "hooks", extra: 1 })).toThrow();
});

test("a schemaConfig message holds the file's text, why native could not read it, or neither when there is no file", () => {
  expect(decodeNativeToWeb({ type: "schemaConfig" })).toEqual({ type: "schemaConfig" });
  expect(decodeNativeToWeb({ type: "schemaConfig", problem: "It is a folder, not a file." })).toEqual({ type: "schemaConfig", problem: "It is a folder, not a file." });
  expect(() => decodeNativeToWeb({ type: "schemaConfig", text: 5 })).toThrow("text must be a string");
  expect(() => decodeNativeToWeb({ type: "schemaConfig", extra: 1 })).toThrow();
});

test("a snippets message holds the file's text, why native could not read it, or neither when there is no file", () => {
  expect(decodeNativeToWeb({ type: "snippets" })).toEqual({ type: "snippets" });
  expect(decodeNativeToWeb({ type: "snippets", problem: "It is not UTF-8 text." })).toEqual({ type: "snippets", problem: "It is not UTF-8 text." });
  expect(() => decodeNativeToWeb({ type: "snippets", text: 5 })).toThrow("text must be a string");
});

test("bindings with a bad chord are refused, and null is an unbind", () => {
  expect(() => decodeNativeToWeb({ type: "bindings", bindings: { "editor.bold": [{ key: "b", mods: ["hyper"] }] } })).toThrow("mods must hold only");
  expect(() => decodeNativeToWeb({ type: "bindings", bindings: { "editor.bold": "cmd+b" } })).toThrow("list must be a list");
  expect(decodeNativeToWeb({ type: "bindings", bindings: { "editor.bold": null } })).toEqual({ type: "bindings", bindings: { "editor.bold": null } });
});

test("a command with a field native does not send is refused", () => {
  expect(() => decodeNativeToWeb({ type: "commands", list: [{ ...row, color: "red" }] })).toThrow("commands.list[0]: unknown field color");
});

test("a command with a place or a modifier the table does not know is refused", () => {
  expect(() => decodeNativeToWeb({ type: "commands", list: [{ ...row, place: "editor" }] })).toThrow("commands.list[0]: place must be one of panel, search");
  expect(() => decodeNativeToWeb({ type: "commands", list: [{ ...row, defaultKeys: [{ key: "l", mods: ["hyper"] }] }] })).toThrow("mods must hold only cmd, shift, alt, ctrl, fn");
});

test("runCommand carries a find query when native gives one", () => {
  expect(decodeNativeToWeb({ type: "runCommand", name: "find", text: "two words" })).toEqual({ type: "runCommand", name: "find", text: "two words" });
  expect(() => decodeNativeToWeb({ type: "runCommand", name: "find", text: 3 })).toThrow("runCommand: text must be a string");
});

describe("decoders reject drift", () => {
  test("an unknown type", () => {
    expect(() => decodeWebToNative({ type: "launch" })).toThrow("unknown web-to-native message type launch");
  });

  test("a missing field", () => {
    expect(() => decodeWebToNative({ type: "ready", bundle_hash: "abc" })).toThrow("ready: bundleHash must be a string");
  });

  test("an extra field", () => {
    expect(() => decodeNativeToWeb({ type: "setMode", mode: "edit", animated: true })).toThrow("setMode: unknown field animated");
  });

  test("a value outside an enum", () => {
    expect(() => decodeNativeToWeb({ type: "setMode", mode: "wysiwyg" })).toThrow("setMode: mode must be one of edit, split, preview");
  });

  test("a version that is not a whole number", () => {
    expect(() => decodeWebToNative({ type: "save", id: "a.md", epoch: 1, version: 1.5, text: "" })).toThrow("save: version must be a whole number");
  });

  test("a save reply outside the outcomes", () => {
    expect(() => decodeSaveResult({ outcome: "saved" })).toThrow("save reply: outcome must be one of written, unchanged, stale, readOnly, failed");
  });

  test("a null save reply", () => {
    expect(() => decodeSaveResult(null)).toThrow("save reply must be an object");
  });
});

test("a planSchemaRename message carries the notes to plan over, and refuses a kind that is neither a table nor a column (M22.5)", () => {
  const message = { type: "planSchemaRename", kind: "table", table: "users", from: "users", to: "people", notes: [{ id: "A.md", text: "x" }] };
  expect(decodeNativeToWeb(message)).toEqual(message);
  expect(() => decodeNativeToWeb({ ...message, kind: "index" })).toThrow("planSchemaRename: kind must be one of table, column");
  expect(() => decodeNativeToWeb({ ...message, notes: [{ id: "A.md" }] })).toThrow();
  expect(() => decodeWebToNative({ type: "renameSchemaName", id: "A.md", epoch: 1, text: "", kind: "view", table: "t", from: "t", to: "u" })).toThrow("renameSchemaName: kind must be one of table, column");
});

test("the reply fixture for planSchemaRename is what the planner gives for the request fixture's notes (M22.5)", () => {
  const request = decodeNativeToWeb(fixture("native-to-web/planSchemaRename.json"));
  if (request.type !== "planSchemaRename") throw new Error("the fixture is another message");
  expect({ edits: planSchemaRename(request) }).toEqual(fixture("replies/planSchemaRename.json"));
});
