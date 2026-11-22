import { unfoldAll, unfoldCode } from "@codemirror/language";
import { deleteMarkupBackward } from "@codemirror/lang-markdown";
import { type Extension, Prec } from "@codemirror/state";
import { type Command, type EditorView, keymap } from "@codemirror/view";
import { aiMenuId } from "../ai/commands";
import { openAIMenu, runAI } from "../ai/run";
import { chordLabel, cmKey, freedChords, type Resolution } from "../commands/keys";
import { allCommands, macroList, resolved } from "../commands/registry";
import { editorCommands } from "../commands/table";
import { copyAnswer, copyUnformattedAnswer, copyWithAnswers, insertAnswer } from "./answers";
import { closeFind, findNext, findPrevious, openFind, togglePattern, useSelection } from "./find";
import { setHeading, toggleFence, toggleInline, toggleLink, toggleList, toggleTaskBox } from "./format";
import { removeHeadingMark } from "./heading-mark";
import { demoteSection, promoteSection } from "./section-levels";
import { continueList } from "./lists";
import { showFlavors } from "./flavor-list";
import { editImageText } from "./image-text";
import { recognizeText } from "./recognize";
import { showLineBreaks } from "./line-ends";
import { closeOutline, openOutline } from "./outline";
import { showCheatSheet } from "./cheat-sheet";
import { frontMatterPlace, removeProperty, setProperty, type TextEdit } from "../bases/front-matter-writer";
import { clearReferences, findReferences, goToDefinition } from "./schema-names";
import { expandAbbreviationOrSay } from "./abbrev";
import { copyAsDBML, copyAsDictionary, copyAsMySQL, copyAsSQLite } from "./schema-copy";
import { renameSchemaName } from "./schema-rename";
import { readTableSizes, reviewSchemaNote, runPlan, runPlanAnalyze } from "./review";
import { foldSection } from "./folding";
import { renameHeading } from "./heading-rename";
import { formatCodeBlocks } from "./format-code";
import { checkFrontMatterCommand } from "./frontmatter-check";
import { checkStyle } from "./style-check";
import { checkAgentFiles } from "./agent-check";
import { agentContext } from "./agent-context";
import { checkAccessibility } from "./a11y-check";
import { layoutList, saveLayout } from "./layouts";
import { workspaceList } from "./workspaces";
import { affectedDocs, insertRepoSnippet, updateSnippet } from "./repo-snippet";
import { formatDocument } from "./format-document";
import { expandSelection, shrinkSelection } from "./grow";
import { showInPreview } from "./preview-jump";
import { moveBlockDown, moveBlockUp, moveSectionDown, moveSectionUp } from "./sections";
import { closePopover } from "./popover";
import { compareWithDatabase } from "./compare-schema";
import { importSchema } from "./import-schema";
import { openPropertiesSheet } from "./properties-sheet";
import { runSqlBlock } from "./query";
import { leaveSnippet } from "./snippets";
import { shiftTab, tab } from "./tab";
import { tableCommands } from "./table-commands";
import { tabCommands } from "./tabs";
import { pinReference, unpinReference } from "./reference-list";
import { mergeNote } from "./merge-note";
import { openTasks } from "./task-list";
import { restoreSection } from "./restore-section";
import { compareWithSnapshot } from "./compare-snapshot";
import { browseBackups } from "./backup-list";
import { setCodeLanguage } from "./code-language";
import { moveSection } from "./move-section";
import { exportSection } from "./export-section";
import { startPresentation } from "./slides";
import { insertHTMLBlock } from "./slash";
import { enterInTable } from "./tables";
import { templateCommand } from "./template-commands";
import { pluginCommandOf, runPluginCommand } from "../plugins/commands";
import { answersLater, leftOutNote, leftOutOfRecording, macroOf, recordRun, runMacro, startRecording, stopRecording } from "./macros";
import type { HookCommand } from "./hooks";

export interface Shortcut {
  /** The CodeMirror key name the keymap binds. Rows without one describe a mouse action or a typed trigger. */
  key?: string;
  /** The keys as the spec's keyboard map and the shortcut sheet write them. */
  keys: string;
  action: string;
  /** The shortcut sheet's group. */
  group: string;
  run?: Command;
  /**
   * Whether the key's default is stopped even when the command declines. Formatting keys stop
   * WebKit's own ⌘B and ⌘I; Enter, Backspace and Esc pass on, so typing and native's Esc still work.
   */
  preventDefault?: boolean;
}

/** CodeMirror's Markdown commands skip the read-only check, and a read-only note can take focus to be searched. */
const editing =
  (command: Command): Command =>
  (view) =>
    !view.state.readOnly && command(view);

/** What each command in the table runs. Rows of the table that are not here are gestures. */
/** Writes one front matter key's edit as one step of undo, as the Properties panel does. */
function writeKey(view: EditorView, edit: TextEdit | null): boolean {
  if (edit) view.dispatch({ changes: edit, userEvent: "input.properties" });
  return true;
}

const runs: Readonly<Record<string, Pick<Shortcut, "run" | "preventDefault">>> = {
  // In a table Enter goes down a row, which comes before a list or quote that the table sits in.
  "editor.continueList": { run: editing((view) => enterInTable(view) || continueList(view)), preventDefault: false },
  "editor.removeMark": { run: editing((view) => removeHeadingMark(view) || deleteMarkupBackward(view)), preventDefault: false },
  "editor.nest": { run: tab },
  "editor.unnest": { run: shiftTab },
  "editor.bold": { run: toggleInline("**") },
  "editor.italic": { run: toggleInline("*") },
  "editor.strikethrough": { run: toggleInline("~~") },
  "editor.inlineCode": { run: toggleInline("`") },
  "editor.link": { run: toggleLink },
  ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((level) => [`editor.heading${level}`, { run: setHeading(level) }])),
  "editor.paragraph": { run: setHeading(0) },
  "editor.bulletList": { run: toggleList("bullet") },
  "editor.numberedList": { run: toggleList("ordered") },
  "editor.taskItem": { run: toggleList("task") },
  "editor.toggleCheckbox": { run: toggleTaskBox },
  "editor.fence": { run: toggleFence },
  // Outside a block this declines, so the key stays with whatever else wants it.
  "editor.runQuery": { run: runSqlBlock, preventDefault: false },
  "editor.find": { run: (view) => openFind(view, false) },
  "editor.findReplace": { run: (view) => openFind(view, true) },
  "editor.findNext": { run: findNext },
  "editor.findPrevious": { run: findPrevious },
  "editor.useSelection": { run: useSelection },
  "editor.findPattern": { run: togglePattern },
  "editor.outline": { run: openOutline },
  "editor.cheatSheetSchema": { run: (view) => (showCheatSheet("schema", () => view.focus()), true) },
  "editor.cheatSheetMath": { run: (view) => (showCheatSheet("math", () => view.focus()), true) },
  "editor.cheatSheetEmmet": { run: (view) => (showCheatSheet("emmet", () => view.focus()), true) },
  "editor.cheatSheetMarkdown": { run: (view) => (showCheatSheet("markdown", () => view.focus()), true) },
  "editor.cheatSheetSlash": { run: (view) => (showCheatSheet("slash", () => view.focus()), true) },
  "editor.cheatSheetBases": { run: (view) => (showCheatSheet("bases", () => view.focus()), true) },
  "editor.cheatSheetSearch": { run: (view) => (showCheatSheet("search", () => view.focus()), true) },
  "editor.cheatSheetShortForms": { run: (view) => (showCheatSheet("shortforms", () => view.focus()), true) },
  "editor.addFrontMatter": {
    run: (view) => {
      const place = frontMatterPlace(view.state.doc.toString());
      view.dispatch({ changes: place.edit ?? [], selection: { anchor: place.caret }, scrollIntoView: true, userEvent: "input.properties" });
      view.focus();
      return true;
    },
  },
  "editor.mathOn": { run: (view) => writeKey(view, setProperty(view.state.doc.toString(), "calc", { bool: true })) },
  "editor.mathOff": { run: (view) => writeKey(view, removeProperty(view.state.doc.toString(), "calc")) },
  "editor.newTab": { run: tabCommands.newTab },
  "editor.pinReference": { run: pinReference },
  "editor.openTasks": { run: openTasks },
  "editor.restoreSection": { run: restoreSection },
  "editor.compareWithSnapshot": { run: compareWithSnapshot },
  "editor.browseBackups": { run: browseBackups },
  "editor.setCodeLanguage": { run: setCodeLanguage },
  "editor.moveSection": { run: moveSection },
  "editor.exportSection": { run: exportSection },
  "editor.startPresentation": { run: startPresentation },
  "editor.unpinReference": { run: unpinReference },
  "editor.closeTab": { run: tabCommands.closeTab },
  "editor.nextTab": { run: tabCommands.nextTab },
  "editor.previousTab": { run: tabCommands.previousTab },
  "editor.foldSection": { run: foldSection },
  "editor.expandSelection": { run: expandSelection },
  "editor.shrinkSelection": { run: shrinkSelection },
  "editor.moveSectionUp": { run: moveSectionUp },
  "editor.moveBlockUp": { run: moveBlockUp },
  "editor.moveBlockDown": { run: moveBlockDown },
  "editor.moveSectionDown": { run: moveSectionDown },
  "editor.promoteSection": { run: editing(promoteSection) },
  "editor.demoteSection": { run: editing(demoteSection) },
  "editor.renameHeading": { run: renameHeading },
  "editor.unfoldSection": { run: unfoldCode },
  "editor.unfoldAll": { run: unfoldAll },
  "editor.showInPreview": { run: showInPreview },
  "editor.formatDocument": { run: formatDocument },
  "editor.formatCodeBlocks": { run: editing(formatCodeBlocks) },
  "editor.checkFrontMatter": { run: checkFrontMatterCommand },
  "editor.checkStyle": { run: checkStyle },
  "editor.checkAgentFiles": { run: checkAgentFiles },
  "editor.agentContext": { run: agentContext },
  "editor.checkAccessibility": { run: checkAccessibility },
  "editor.layouts": { run: layoutList },
  "editor.saveLayout": { run: saveLayout },
  "editor.workspaces": { run: workspaceList },
  "editor.insertHTMLBlock": { run: insertHTMLBlock },
  "editor.insertRepoSnippet": { run: insertRepoSnippet },
  "editor.updateSnippet": { run: updateSnippet },
  "editor.affectedDocs": { run: affectedDocs },
  "editor.lineBreaks": { run: showLineBreaks },
  "editor.compareFlavors": { run: showFlavors },
  "editor.imageText": { run: editImageText },
  "editor.recognizeText": { run: recognizeText },
  "editor.closeFind": { run: (view) => leaveSnippet(view) || closeFind(view) || clearReferences(view) || closeOutline(view) || closePopover(view), preventDefault: false },
  "editor.copyAnswer": { run: copyAnswer },
  "calc.copyUnformattedAnswer": { run: copyUnformattedAnswer },
  "calc.copyWithAnswers": { run: copyWithAnswers },
  "calc.insertAnswer": { run: editing(insertAnswer) },
  "database.importSchema": { run: importSchema },
  "database.compare": { run: compareWithDatabase },
  "database.readSizes": { run: readTableSizes },
  "database.runPlan": { run: runPlan },
  "database.runPlanAnalyze": { run: runPlanAnalyze },
  "schema.goToDefinition": { run: goToDefinition },
  "schema.findReferences": { run: findReferences },
  "schema.expandAbbreviation": { run: editing(expandAbbreviationOrSay) },
  "schema.copyAsSQLite": { run: copyAsSQLite },
  "schema.copyAsMySQL": { run: copyAsMySQL },
  "schema.copyAsDBML": { run: copyAsDBML },
  "schema.copyAsDictionary": { run: copyAsDictionary },
  "schema.rename": { run: renameSchemaName },
  "schema.review": { run: reviewSchemaNote },
  "note.properties": { run: openPropertiesSheet },
  "note.merge": { run: mergeNote },
  ...Object.fromEntries(Object.entries(tableCommands).map(([id, run]) => [id, { run: editing(run) }])),
};

/** The command table with each row's command, as the shortcut sheet lists it. */
export const editorShortcuts: readonly Shortcut[] = editorCommands.map(({ id, title, group, defaultKeys: [chord], gesture }) => ({
  ...(chord ? { key: cmKey(chord) } : {}),
  keys: gesture ?? (chord ? chordLabel(chord) : ""),
  action: title,
  group,
  ...runs[id],
}));

/** What Record Macro, Stop Recording and a macro need from the page: native to keep the macro, a toast, and a command's title (M32.6). */
export interface MacroHost {
  /** Hands native the commands kept, with the titles of those left out because they answer later. */
  save(commands: string[], leftOut: readonly string[]): void;
  toast(text: string): void;
  titleOf(id: string): string;
}

let macroHost: MacroHost | undefined;

export function connectMacros(next: MacroHost): void {
  macroHost = next;
}

function macroRun(id: string): Pick<Shortcut, "run"> | undefined {
  if (id === "macro.record") {
    return {
      run: () => {
        startRecording();
        macroHost?.toast("Recording a macro. Run Stop Recording to keep it.");
        return true;
      },
    };
  }
  if (id === "macro.stop") {
    return {
      run: () => {
        const kept = stopRecording();
        const leftOut = leftOutOfRecording().map((step) => macroHost?.titleOf(step) ?? step);
        if (kept === undefined) macroHost?.toast("No macro is being recorded.");
        else if (kept.length === 0) macroHost?.toast(`Nothing was recorded.${leftOutNote(leftOut)}`);
        else macroHost?.save(kept, leftOut);
        return true;
      },
    };
  }
  const macro = macroOf(id, macroList());
  if (!macro) return undefined;
  return {
    run: (view) => {
      // A step through runOf is kept when recording. A step naming a macro stops it, so no macro runs itself,
      // and so does one that answers later, since the macro would end before its answer came.
      const stopped = runMacro(view, macro.commands, (step, target) => !step.startsWith("macro.") && !answersLater(step) && (runOf(step)?.run?.(target) ?? false));
      if (stopped !== undefined && answersLater(stopped)) macroHost?.toast(`${macro.name} stopped at ${macroHost.titleOf(stopped)}, which answers later, so no macro runs it.`);
      else if (stopped !== undefined) macroHost?.toast(`${macro.name} stopped at ${macroHost.titleOf(stopped)}, which did nothing here.`);
      return true;
    },
  };
}

/** A command of the table, kept when Record Macro is on and it ran (M32.6). */
function runOf(id: string): Pick<Shortcut, "run" | "preventDefault"> | undefined {
  const found = findRun(id);
  const inner = found?.run;
  if (!inner) return found;
  return {
    ...found,
    run: (view) => {
      const done = inner(view);
      if (done) recordRun(id);
      return done;
    },
  };
}

/** An AI row runs on the note, and the menu row opens the list. */
function findRun(id: string): Pick<Shortcut, "run" | "preventDefault"> | undefined {
  const macro = macroRun(id);
  if (macro) return macro;
  if (id === aiMenuId) {
    return {
      run: (view) => {
        openAIMenu(view);
        return true;
      },
    };
  }
  const plugin = pluginCommandOf(id);
  if (plugin) {
    return {
      run: (view) => {
        void runPluginCommand(view, plugin.name, plugin.id);
        return true;
      },
    };
  }
  const fromTemplate = templateCommand(id);
  if (fromTemplate) return { run: fromTemplate };
  if (!id.startsWith("ai.")) return runs[id];
  return {
    run: (view) => {
      runAI(view, id);
      return true;
    },
  };
}

/** What a hook names (M32.7): a plugin's command, a macro's commands, or a row of the table as one step. AI rows answer later and the recorder keeps no text, so neither is a hook. */
export function hookCommand(id: string, titleOf: (id: string) => string): HookCommand | { problem: string } {
  const plugin = pluginCommandOf(id);
  if (plugin) return { plugin };
  if (id === aiMenuId || id.startsWith("ai.") || id === "macro.record" || id === "macro.stop") return { problem: `${titleOf(id)} cannot run as a hook.` };
  const macro = macroOf(id, macroList());
  const later = macro?.commands.find(answersLater);
  if (later !== undefined) return { problem: `${titleOf(id)} holds ${titleOf(later)}, which answers later, so it cannot run as a hook.` };
  if (macro) return { steps: macro.commands };
  return findRun(id)?.run ? { steps: [id] } : { problem: `Margin has no command ${id}.` };
}

/** One step of a hook, run as the palette runs it but never kept by Record Macro. A step naming a macro does nothing, so no macro runs itself. */
export function hookStep(id: string, view: EditorView): boolean {
  return !id.startsWith("macro.") && (findRun(id)?.run?.(view) ?? false);
}

/** Runs a row of the table from the palette. */
export function runEditorCommand(id: string, view: EditorView): void {
  runOf(id)?.run?.(view);
}

/** Whether the table holds a row the page can run, so native may name it in runCommand. */
export function hasEditorCommand(id: string): boolean {
  return runOf(id)?.run !== undefined;
}

// Above CodeMirror's defaults, below the completion list's own keys, so Enter picks a completion.
export function keymapFor(resolution: Resolution): Extension {
  const { keys } = resolution;
  return Prec.high(
    keymap.of(
      allCommands().flatMap(({ id }) => {
        const action = runOf(id);
        if (!action?.run) return [];
        const { run, preventDefault = true } = action;
        return (keys.get(id) ?? []).map((chord) => ({ key: cmKey(chord), run, preventDefault }));
      }).concat(freedChords(allCommands(), resolution).map((chord) => ({ key: cmKey(chord), run: () => true, preventDefault: true }))),
    ),
  );
}

export const editorKeymap = keymapFor(resolved());
