import type { CommandId, CommandSpec, KeyChord, Mod } from "./keys";

/** The sheet's and the palette's groups in reading order, the ones used most first. */
export const groupOrder: readonly string[] = ["Note", "Templates", "View", "Window", "Edit", "Search field", "Format", "Blocks", "Lists", "Tables", "Links", "Find", "AI", "Margin"];

const chord = (key: string, ...mods: Mod[]): KeyChord => ({ key, mods });

function row(id: string, title: string, group: string, keys: readonly KeyChord[], extra: Pick<CommandSpec, "fixed" | "gesture"> = {}): CommandSpec {
  return { id: `editor.${id}` as CommandId, title, place: "editor", owner: "web", group, defaultKeys: keys, ...extra };
}

const fixed = { fixed: true } as const;
const headings = [1, 2, 3, 4, 5, 6].map((level) => row(`heading${level}`, `Heading ${level}`, "Blocks", [chord(String(level), "cmd", "alt")]));

/** Commands over a note's front matter. The palette holds them, with no default key. */
export const noteCommands: readonly CommandSpec[] = [
  { id: "note.properties" as CommandId, title: "Properties", place: "editor", owner: "web", group: "Note", defaultKeys: [] },
  { id: "note.newFromTemplate" as CommandId, title: "New Note from Template…", place: "editor", owner: "web", group: "Note", defaultKeys: [] },
  { id: "note.merge" as CommandId, title: "Merge Note Into…", place: "editor", owner: "web", group: "Note", defaultKeys: [] },
];

/** Record Macro and Stop Recording (M32.6). They have no default key, so they live in the palette. */
export const macroCommands: readonly CommandSpec[] = [
  { id: "macro.record" as CommandId, title: "Record Macro", place: "editor", owner: "web", group: "Edit", defaultKeys: [] },
  { id: "macro.stop" as CommandId, title: "Stop Recording", place: "editor", owner: "web", group: "Edit", defaultKeys: [] },
];

/** Commands over a note's connection. They have no default key, so they live in the palette. */
export const databaseCommands: readonly CommandSpec[] = [
  { id: "database.importSchema" as CommandId, title: "Import Schema", place: "editor", owner: "web", group: "Blocks", defaultKeys: [] },
  { id: "database.compare" as CommandId, title: "Compare with Database", place: "editor", owner: "web", group: "Blocks", defaultKeys: [] },
  { id: "database.readSizes" as CommandId, title: "Read Table Sizes", place: "editor", owner: "web", group: "Blocks", defaultKeys: [] },
  { id: "database.runPlan" as CommandId, title: "Run Plan", place: "editor", owner: "web", group: "Blocks", defaultKeys: [] },
  { id: "database.runPlanAnalyze" as CommandId, title: "Run Plan with ANALYZE", place: "editor", owner: "web", group: "Blocks", defaultKeys: [] },
];

/** Commands over a name in a sql block (M21.2), and Tab's expansion of an abbreviation by name (M21.6). They have no default key, so they live in the palette. */
export const schemaCommands: readonly CommandSpec[] = [
  { id: "schema.goToDefinition" as CommandId, title: "Go to Definition", place: "editor", owner: "web", group: "Blocks", defaultKeys: [] },
  { id: "schema.findReferences" as CommandId, title: "Find References", place: "editor", owner: "web", group: "Blocks", defaultKeys: [] },
  { id: "schema.expandAbbreviation" as CommandId, title: "Expand Abbreviation", place: "editor", owner: "web", group: "Blocks", defaultKeys: [] },
  { id: "schema.copyAsSQLite" as CommandId, title: "Copy as SQLite", place: "editor", owner: "web", group: "Blocks", defaultKeys: [] },
  { id: "schema.copyAsMySQL" as CommandId, title: "Copy as MySQL", place: "editor", owner: "web", group: "Blocks", defaultKeys: [] },
  { id: "schema.copyAsDBML" as CommandId, title: "Copy as DBML", place: "editor", owner: "web", group: "Blocks", defaultKeys: [] },
  { id: "schema.copyAsDictionary" as CommandId, title: "Copy as Data Dictionary", place: "editor", owner: "web", group: "Blocks", defaultKeys: [] },
  { id: "schema.rename" as CommandId, title: "Rename Table or Column…", place: "editor", owner: "web", group: "Blocks", defaultKeys: [] },
  { id: "schema.review" as CommandId, title: "Review SQL", place: "editor", owner: "web", group: "Blocks", defaultKeys: [] },
];

/** The answer column's other copies (M14.14). They have no default key, so they live in the palette. */
export const calcCommands: readonly CommandSpec[] = [
  { id: "calc.copyUnformattedAnswer" as CommandId, title: "Copy Unformatted Answer", place: "editor", owner: "web", group: "Edit", defaultKeys: [] },
  { id: "calc.copyWithAnswers" as CommandId, title: "Copy with Answers", place: "editor", owner: "web", group: "Edit", defaultKeys: [] },
  { id: "calc.insertAnswer" as CommandId, title: "Insert Answer", place: "editor", owner: "web", group: "Edit", defaultKeys: [] },
];

const tableRow = (id: string, title: string): CommandSpec => ({ id: `table.${id}` as CommandId, title, place: "editor", owner: "web", group: "Tables", defaultKeys: [] });

/**
 * The table commands (M19.2). They act on the table the caret is in, and have no default key, so they
 * live in the palette. The last two (M19.3) turn a table into CSV and comma-separated or
 * tab-separated lines into a table.
 */
export const tableCommandSpecs: readonly CommandSpec[] = [
  tableRow("insertRowAbove", "Add Table Row Above"),
  tableRow("insertRowBelow", "Add Table Row Below"),
  tableRow("deleteRow", "Delete Table Row"),
  tableRow("duplicateRow", "Duplicate Table Row"),
  tableRow("moveRowUp", "Move Table Row Up"),
  tableRow("moveRowDown", "Move Table Row Down"),
  tableRow("insertColumnLeft", "Add Table Column Before"),
  tableRow("insertColumnRight", "Add Table Column After"),
  tableRow("deleteColumn", "Delete Table Column"),
  tableRow("duplicateColumn", "Duplicate Table Column"),
  tableRow("moveColumnLeft", "Move Table Column Left"),
  tableRow("moveColumnRight", "Move Table Column Right"),
  tableRow("alignLeft", "Align Table Column Left"),
  tableRow("alignCenter", "Align Table Column Center"),
  tableRow("alignRight", "Align Table Column Right"),
  tableRow("alignNone", "Clear Table Column Alignment"),
  tableRow("sortAscending", "Sort Table by Column, Ascending"),
  tableRow("sortDescending", "Sort Table by Column, Descending"),
  // The palette lists every title that holds each word typed, in this order. "Convert CSV or TSV to
  // Table" holds every word of the other title, so it goes second, and each title typed out runs its own command.
  tableRow("toCsv", "Convert Table to CSV"),
  tableRow("fromDelimited", "Convert CSV or TSV to Table"),
];

/** M16's commands with no default key, which live in the palette. */
export const structureCommands: readonly CommandSpec[] = [
  { id: "editor.unfoldAll" as CommandId, title: "Unfold all sections", place: "editor", owner: "web", group: "View", defaultKeys: [] },
  { id: "editor.showInPreview" as CommandId, title: "Show in preview", place: "editor", owner: "web", group: "View", defaultKeys: [] },
  { id: "editor.formatDocument" as CommandId, title: "Format document", place: "editor", owner: "web", group: "Edit", defaultKeys: [] },
  { id: "editor.formatCodeBlocks" as CommandId, title: "Format Code Blocks", place: "editor", owner: "web", group: "Edit", defaultKeys: [] },
  { id: "editor.checkFrontMatter" as CommandId, title: "Check Front Matter", place: "editor", owner: "web", group: "Edit", defaultKeys: [] },
  { id: "editor.checkStyle" as CommandId, title: "Check Style", place: "editor", owner: "web", group: "Edit", defaultKeys: [] },
  { id: "editor.checkAgentFiles" as CommandId, title: "Check Agent Files", place: "editor", owner: "web", group: "Edit", defaultKeys: [] },
  { id: "editor.agentContext" as CommandId, title: "Agent Context", place: "editor", owner: "web", group: "Edit", defaultKeys: [] },
  { id: "editor.checkAccessibility" as CommandId, title: "Check Accessibility", place: "editor", owner: "web", group: "Edit", defaultKeys: [] },
  { id: "editor.lineBreaks" as CommandId, title: "Line breaks", place: "editor", owner: "web", group: "View", defaultKeys: [] },
  { id: "editor.compareFlavors" as CommandId, title: "Compare flavors", place: "editor", owner: "web", group: "View", defaultKeys: [] },
  { id: "editor.startPresentation" as CommandId, title: "Start Presentation", place: "editor", owner: "web", group: "View", defaultKeys: [] },
  { id: "editor.imageText" as CommandId, title: "Alt text and caption…", place: "editor", owner: "web", group: "Blocks", defaultKeys: [] },
  { id: "editor.recognizeText" as CommandId, title: "Recognize Text", place: "editor", owner: "web", group: "Blocks", defaultKeys: [] },
  { id: "editor.renameHeading" as CommandId, title: "Rename heading…", place: "editor", owner: "web", group: "Blocks", defaultKeys: [] },
  { id: "editor.moveSection" as CommandId, title: "Move Section to New Note…", place: "editor", owner: "web", group: "Blocks", defaultKeys: [] },
  { id: "editor.promoteSection" as CommandId, title: "Promote Section", place: "editor", owner: "web", group: "Blocks", defaultKeys: [] },
  { id: "editor.demoteSection" as CommandId, title: "Demote Section", place: "editor", owner: "web", group: "Blocks", defaultKeys: [] },
  { id: "editor.setCodeLanguage" as CommandId, title: "Set Code Language…", place: "editor", owner: "web", group: "Blocks", defaultKeys: [] },
  { id: "editor.exportSection" as CommandId, title: "Export Section…", place: "editor", owner: "web", group: "Blocks", defaultKeys: [] },
  { id: "editor.insertHTMLBlock" as CommandId, title: "Insert HTML Block", place: "editor", owner: "web", group: "Blocks", defaultKeys: [] },
  { id: "editor.insertRepoSnippet" as CommandId, title: "Insert Snippet from Repository…", place: "editor", owner: "web", group: "Blocks", defaultKeys: [] },
  { id: "editor.updateSnippet" as CommandId, title: "Update Snippet", place: "editor", owner: "web", group: "Blocks", defaultKeys: [] },
  { id: "editor.affectedDocs" as CommandId, title: "Affected Docs…", place: "editor", owner: "web", group: "Blocks", defaultKeys: [] },
  { id: "editor.restoreSection" as CommandId, title: "Restore Section from Snapshot…", place: "editor", owner: "web", group: "Blocks", defaultKeys: [] },
  { id: "editor.compareWithSnapshot" as CommandId, title: "Compare with Snapshot…", place: "editor", owner: "web", group: "Blocks", defaultKeys: [] },
  { id: "editor.pinReference" as CommandId, title: "Pin Reference Note…", place: "editor", owner: "web", group: "View", defaultKeys: [] },
  { id: "editor.unpinReference" as CommandId, title: "Unpin Reference Note", place: "editor", owner: "web", group: "View", defaultKeys: [] },
  { id: "editor.layouts" as CommandId, title: "Layouts…", place: "editor", owner: "web", group: "View", defaultKeys: [] },
  { id: "editor.saveLayout" as CommandId, title: "Save Layout…", place: "editor", owner: "web", group: "View", defaultKeys: [] },
  { id: "editor.workspaces" as CommandId, title: "Switch Workspace…", place: "editor", owner: "web", group: "View", defaultKeys: [] },
  { id: "editor.browseBackups" as CommandId, title: "Browse Backups…", place: "editor", owner: "web", group: "View", defaultKeys: [] },
  { id: "editor.openTasks" as CommandId, title: "Open Tasks…", place: "editor", owner: "web", group: "View", defaultKeys: [] },
  { id: "editor.cheatSheetSchema" as CommandId, title: "Schema Abbreviations Cheat Sheet", place: "editor", owner: "web", group: "View", defaultKeys: [] },
  { id: "editor.cheatSheetMath" as CommandId, title: "Math Cheat Sheet", place: "editor", owner: "web", group: "View", defaultKeys: [] },
  { id: "editor.cheatSheetEmmet" as CommandId, title: "HTML and CSS Abbreviations Cheat Sheet", place: "editor", owner: "web", group: "View", defaultKeys: [] },
  { id: "editor.cheatSheetMarkdown" as CommandId, title: "Markdown Cheat Sheet", place: "editor", owner: "web", group: "View", defaultKeys: [] },
  { id: "editor.cheatSheetSlash" as CommandId, title: "Slash Menu Cheat Sheet", place: "editor", owner: "web", group: "View", defaultKeys: [] },
  { id: "editor.cheatSheetBases" as CommandId, title: "Bases Cheat Sheet", place: "editor", owner: "web", group: "View", defaultKeys: [] },
  { id: "editor.cheatSheetSearch" as CommandId, title: "Search Filters Cheat Sheet", place: "editor", owner: "web", group: "View", defaultKeys: [] },
  { id: "editor.cheatSheetShortForms" as CommandId, title: "Short Forms Cheat Sheet", place: "editor", owner: "web", group: "View", defaultKeys: [] },
  { id: "editor.addFrontMatter" as CommandId, title: "Add Front Matter", place: "editor", owner: "web", group: "Note", defaultKeys: [] },
  { id: "editor.mathOn" as CommandId, title: "Turn On Math for This Note", place: "editor", owner: "web", group: "Note", defaultKeys: [] },
  { id: "editor.mathOff" as CommandId, title: "Turn Off Math for This Note", place: "editor", owner: "web", group: "Note", defaultKeys: [] },
];

/** Every command the editor runs, in the order the shortcut sheet lists each group. */
export const editorCommands: readonly CommandSpec[] = [
  row("continueList", "Continue a list or quote", "Lists", [chord("Enter")], fixed),
  row("removeMark", "Remove a list, quote or heading mark", "Lists", [chord("Backspace")], fixed),
  row("nest", "Nest a list item", "Lists", [chord("Tab")], fixed),
  row("unnest", "Unnest a list item", "Lists", [chord("Tab", "shift")], fixed),
  row("bold", "Bold", "Format", [chord("b", "cmd")]),
  row("italic", "Italic", "Format", [chord("i", "cmd")]),
  row("strikethrough", "Strikethrough", "Format", [chord("x", "cmd", "shift")]),
  row("inlineCode", "Inline code", "Format", [chord("c", "cmd", "shift")]),
  row("link", "Link", "Links", [chord("k", "cmd")]),
  ...headings,
  row("paragraph", "Paragraph", "Blocks", [chord("0", "cmd", "alt")]),
  row("bulletList", "Bullet list", "Blocks", [chord("8", "cmd", "shift")]),
  row("numberedList", "Numbered list", "Blocks", [chord("7", "cmd", "shift")]),
  row("taskItem", "Task item", "Blocks", [chord("t", "cmd", "shift")]),
  row("toggleCheckbox", "Toggle the checkbox", "Blocks", [chord("l", "cmd", "shift")]),
  row("fence", "Fenced code block", "Blocks", [chord("k", "cmd", "shift")]),
  row("moveSectionUp", "Move section up", "Blocks", [chord("ArrowUp", "cmd", "alt")]),
  row("moveSectionDown", "Move section down", "Blocks", [chord("ArrowDown", "cmd", "alt")]),
  row("moveBlockUp", "Move block up", "Blocks", [chord("ArrowUp", "ctrl", "shift", "cmd")]),
  row("moveBlockDown", "Move block down", "Blocks", [chord("ArrowDown", "ctrl", "shift", "cmd")]),
  row("runQuery", "Run block", "Blocks", [chord("Enter", "cmd", "shift")]),
  row("find", "Find", "Find", [chord("f", "cmd")]),
  row("findReplace", "Find and replace", "Find", [chord("f", "cmd", "alt")]),
  row("findNext", "Find next", "Find", [chord("g", "cmd")]),
  row("findPrevious", "Find previous", "Find", [chord("g", "cmd", "shift")]),
  row("useSelection", "Use selection for find", "Find", [chord("e", "cmd")]),
  row("findPattern", "Regular expressions in find", "Find", [chord("r", "cmd", "alt")]),
  row("outline", "Outline", "Find", [chord("o", "cmd", "shift")]),
  row("newTab", "New Tab", "Window", [chord("t", "cmd")]),
  row("closeTab", "Close Tab", "Window", [chord("w", "shift", "cmd")]),
  row("nextTab", "Next Tab", "Window", [chord("]", "shift", "cmd")]),
  row("previousTab", "Previous Tab", "Window", [chord("[", "shift", "cmd")]),
  row("foldSection", "Fold section", "View", [chord("[", "cmd", "alt")]),
  row("unfoldSection", "Unfold section", "View", [chord("]", "cmd", "alt")]),
  row("closeFind", "Close find or outline", "Find", [chord("Escape")], fixed),
  row("copyAnswer", "Copy Answer", "Edit", [chord("c", "cmd", "alt", "shift")]),
  row("expandSelection", "Expand selection", "Edit", [chord("ArrowRight", "ctrl", "shift", "cmd")]),
  row("shrinkSelection", "Shrink selection", "Edit", [chord("ArrowLeft", "ctrl", "shift", "cmd")]),
  row("openLink", "Open a link", "Links", [], { fixed: true, gesture: "⌘-click" }),
  row("wikilink", "Link to a note", "Links", [], { fixed: true, gesture: "[[" }),
];
