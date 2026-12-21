import { history, redo, undo } from "@codemirror/commands";
import { plainTypingInCode } from "./editor/code-typing";
import { builtinKeys } from "./editor/builtin-keys";
import { Compartment, EditorSelection, EditorState, StateEffect, type Text, Transaction } from "@codemirror/state";
import { autocompletion } from "@codemirror/autocomplete";
import { EditorView, drawSelection, keymap, lineNumbers, placeholder } from "@codemirror/view";
import { connect, post } from "./bridge/client";
import { type AuthorshipSpan, type RenderedDiagram, decodeMacroSaved, decodeTextRecognized, decodeAICompletion, decodeImageToDescribe, decodeImageDescribed, decodeAcrossNotes, decodeNotePeek, decodeSectionMoved, decodeAcrossResult, type AIPrepared, decodeAIPrepared, decodeAskNotes, decodeQueryReply, decodeQueryTarget, decodeSchemaReply, decodeBaseRows, decodeNoteRead, decodeNoteWritten, type BaseRows, decodeDependsRows, decodeClipboardResult, decodeHeadingRenamed, decodeSchemaNameRenamed, decodeNoteListResult, decodePasteImageResult, decodeSaveResult, type EditorSettings, type NativeToWeb, type Profile, type SaveResult, type TextDirection } from "./bridge/protocol";
import { SaveScheduler } from "./editor/autosave";
import { minimalChange } from "./editor/external";
import { findInNote, openFind } from "./editor/find";
import { followLinks } from "./editor/follow";
import { decodeBackupList, decodeBackupNotes, decodeBackupRestored, decodeEditorConfigs, decodeLinkPeek, decodeProjectFile, decodeValeFiles, decodeAgentFiles, decodeLayoutList, decodeLayoutSaved, decodePageLayout, decodeSnapshotList, decodeTaskList, decodeWorkspaceList, decodeWorkspaceSwitched, decodeCodeReply, decodeRepositoryList, decodeRepoFilePicked, decodeRepoLines, decodeAffectedDocs } from "./bridge/protocol";
import { connectTasks, taskList } from "./editor/task-list";
import { setRunsCode } from "./editor/device";
import { connectSnapshots, snapshotList } from "./editor/restore-section";
import { backupLists, connectBackups } from "./editor/backup-list";
import { codeLanguagePicker, connectCodeLanguages } from "./editor/code-language";
import { addCodeBars, routeCodeCopies } from "./preview/code-bars";
import { hoverPreviews, LinkPreview, previewHovers } from "./editor/link-preview";
import { renderDocument, renderTagged } from "./export";
import { markdownBundle } from "./markdown-bundle";
import { captionImages, playAudio, resolveImages } from "./preview/images";
import { countInSlices } from "./editor/counts";
import { flavorList } from "./editor/flavor-list";
import { connectImageText } from "./editor/image-text";
import { connectRecognize } from "./editor/recognize";
import { connectDescribeImage } from "./editor/describe-image";
import { connectComplete, inlineCompletion, setCompletion } from "./editor/complete";
import { insertAudioLink, landTranscript } from "./editor/audio";
import { lineEnds } from "./editor/line-ends";
import { openOutline, outlineInNote } from "./editor/outline";
import { HeadingPathBar, headingPath } from "./editor/breadcrumbs";
import { TabRow, connectTabs } from "./editor/tabs";
import { ReferencePane } from "./editor/reference";
import { connectSectionMove } from "./editor/move-section";
import { connectSectionLevels } from "./editor/section-levels";
import { connectSectionExport } from "./editor/export-section";
import { connectReference, referencePicker } from "./editor/reference-list";
import { connectMerge, mergePicker } from "./editor/merge-note";
import { connectSchema } from "./editor/import-schema";
import { connectQuery, runSqlBlock } from "./editor/query";
import { connectHeadingRename } from "./editor/heading-rename";
import { connectResults, queryResults } from "./editor/query-results";
import { codeRun, connectCode } from "./editor/code-run";
import { connectCodeResults } from "./editor/code-results";
import { schemaCheck, schemaDefault } from "./editor/schema";
import { schemaSource, snippetTables } from "./editor/schema-complete";
import { namingStated, schemaConfig, schemaConfigFrom, setSchemaConfig, statedNaming } from "./schema/config";
import { connectSchemaNames, schemaNames } from "./editor/schema-names";
import { abbreviations, abbreviationSettingsChanged, connectAbbreviations } from "./editor/abbrev";
import { connectSchemaCopy } from "./editor/schema-copy";
import { connectSchemaRename } from "./editor/schema-rename";
import { defaultDialect, parseDialect } from "./schema/dialects";
import { imageInput } from "./editor/images";
import { urlPaste } from "./editor/paste";
import { pasteMenu } from "./editor/paste-menu";
import { connectRichPaste, richPaste } from "./editor/rich-paste";
import { askInPalette, closePalette, togglePalette } from "./editor/palette";
import { connectMacros, hasEditorCommand, hookCommand, hookStep, keymapFor, runEditorCommand } from "./editor/shortcuts";
import { HookRunner, hooksFrom } from "./editor/hooks";
import { leftOutNote } from "./editor/macros";
import { connectTables } from "./editor/table-convert";
import { connectTemplates } from "./editor/template-commands";
import { parseSnippet } from "./snippets/parse";
import { choiceSource, putSnippet, snippets } from "./editor/snippets";
import { type Snippet, sqlSnippets } from "./snippets/builtin";
import { snippetsFrom } from "./snippets/user";
import { snippetValues } from "./snippets/values";
import { allTemplates, printTemplate, type Template } from "./templates/builtin";
import { acrossDone, acrossText } from "./ai/across";
import { askDone, askText } from "./ai/ask";
import { authorship, authorshipHistory, reanchor, restoreAuthorship, savedAuthorship, showAuthorship } from "./ai/authorship";
import { endProposal, growProposal, openProposal, proposal, staleProposal, stopRun } from "./ai/proposal";
import { reviewInNote } from "./ai/review";
import { comparison } from "./editor/compare-schema";
import { dragHandle } from "./editor/drag-handle";
import { growing } from "./editor/grow";
import { connectPreviewJump } from "./editor/preview-jump";
import { connectReview, review } from "./editor/review";
import { baseViews, setWholeBase } from "./editor/base-widget";
import { hideHTMLBlockLines, htmlBlockFrames, setEditorFrameLook } from "./editor/html-block-widget";
import { connectBases, redrawBases, renderBases } from "./bases/view";
import { type EmbedHost, redrawEmbeds, renderEmbeds } from "./preview/embeds";
import { answerColumn, configureAnswers, footerTotal, sheetFor } from "./editor/answers";
import { BacklinksFooter } from "./editor/backlinks";
import { CaretSectionWatcher, insertAtCaret } from "./editor/related";
import { ChatPane, connectChat } from "./ai/chat-pane";
import { headingFolds } from "./editor/folding";
import { noteHealthPanel, setHealth } from "./editor/note-health";
import { annotateAnswers, previewLineOf, renderWithLines } from "./preview/calc-answers";
import { connectSlides } from "./editor/slides";
import { applyOwnTheme, applyTheme } from "./themes";
import { lineDirections, noteDirection } from "./editor/direction";
import { wideTables } from "./editor/wide-tables";
import { tableColumns } from "./editor/table-columns";
import { markDirections } from "./preview/direction";
import { markLongCells } from "./preview/wide-tables";
import { calcNameSource } from "./editor/calc-names";
import { noteWriteHistory, noteWritten } from "./editor/base-edits";
import { setProperty } from "./bases/front-matter-writer";
import { savedFilter } from "./bases/base";
import { frontMatterOf, type PropertyValue } from "./bases/properties";
import { setCommandModels } from "./ai/command-models";
import { claudeState, connectAI, endRun, estimate, fillProperty, openProposals, runFor, setClaude, setProposals, takeRun } from "./ai/run";
import { aiEnabled, allCommands, resolved, resolvedKeys, setAIEnabled, setMacros, setNativeCommands, setPluginCommands, setSavedCommands, setTemplateNames, setUserBindings } from "./commands/registry";
import { steadyFirstClick } from "./editor/first-click";
import { toggleShortcutSheet } from "./editor/sheet";
import { findTerms, searchTerms, setSearchTerms } from "./editor/highlight";
import { StateCache } from "./editor/state-cache";
import { editorLanguage } from "./editor/syntax";
import { slashKeycaps, slashSource } from "./editor/slash";
import { titleOf, wikilinkSource } from "./editor/wikilinks";
import { profileOf, sqlOf, textDirectionOf } from "./flavors/front-matter";
import { profiles } from "./flavors/names";
import { createMarkdown } from "./flavors/profiles";
import { BlockRenderer, blockLine, isBlockMark, reconcile } from "./preview/blocks";
import { diagramFile } from "./preview/diagram-file";
import { fillFromCache, highlightCode, renderMath, renderMermaid, trimCache } from "./preview/post-render";
import { drawHTMLBlocks, holdScripts, listenToFrames, lookOf } from "./preview/html-blocks";
import { placeInSource, routePreviewClicks, taskToggle } from "./preview/clicks";
import { editorLine, lineAt, offsetAt, previewAnchors, scrollEditorTo, ScrollSync } from "./preview/scroll-sync";
import { tableDefinition } from "./schema/er";
import { convertDocument } from "./import/convert";
import { planSchemaRename } from "./schema/rename";
import { sanitize } from "./preview/sanitize";
import "katex/dist/katex.min.css";
import "./editor/editor.css";
import "./preview/preview.css";
import { headingLines } from "./editor/headings";
import { connectCodeFormat } from "./editor/format-code";
import { connectFrontMatter, frontMatterProblems } from "./editor/frontmatter-check";
import { connectStyleCheck, styleAlerts } from "./editor/style-check";
import { agentFilesList, connectAgentFiles } from "./editor/agent-check";
import { agentContextList, connectAgentContext } from "./editor/agent-context";
import { accessibilityList, connectAccessibility } from "./editor/a11y-check";
import { connectLayouts, layoutPanels } from "./editor/layouts";
import { connectWorkspaces, workspacePanels } from "./editor/workspaces";
import { connectRepoSnippets, repoSnippetPanels } from "./editor/repo-snippet";
import { comparisonPanels, connectCompare } from "./editor/compare-snapshot";
import { inlineImages, remoteImagesOn } from "./editor/inline-images";
import { insertImageLink } from "./editor/insert-image";
import { focusMode } from "./editor/focus";
import { hiddenSyntax } from "./editor/live";
import { withoutMarks } from "./editor/without-marks";
import { emojiSource, emojiTab } from "./editor/emoji";
import { selectionPopover, setFormatBar } from "./editor/popover";
import { sourceMarks } from "./editor/source-marks";
import { typewriter } from "./editor/typewriter";
import { highlighting, theme } from "./editor/theme";
import { domFrame, PluginHost } from "./plugins/host";
import { connectPluginRunner } from "./plugins/commands";
import { drawPluginBlocks, forgetPluginBlocks } from "./plugins/blocks";

/**
 * An opening of a note. Versions count edits since it opened; native refuses a version it already
 * wrote. `inFlight` counts saves native has not answered, so an outside edit never lands under one.
 */
interface Opening {
  id: string;
  epoch: number;
  version: number;
  savedVersion: number;
  inFlight: number;
}

let current: Opening = { id: "", epoch: 0, version: 0, savedVersion: 0, inFlight: 0 };

/** The version whose save failed, so the banner stays until a save at least that new works. */
let failedVersion: number | undefined;

/** The text the last flush handed native, until native reports what happened to it. */
let flushed: { note: Opening; version: number; before: number } | undefined;

/**
 * Settles a save the page counted as saved when it sent it. The text stays saved when native
 * wrote it or did not need to. Otherwise it is unsaved again, so the next autosave or flush
 * retries it, and the banner says why. A later save in flight carries the same text and settles it.
 */
function settle(note: Opening, version: number, before: number, result: SaveResult): void {
  if (result.outcome === "written" && note === current) deleted.remove();
  if (result.outcome === "written" || result.outcome === "unchanged" || result.outcome === "stale") {
    if (note === current && failedVersion !== undefined && version >= failedVersion) {
      failedVersion = undefined;
      showFailure(undefined);
    }
    return;
  }
  if (note.savedVersion !== version) return;
  note.savedVersion = before;
  if (note === current) {
    failedVersion = version;
    showFailure(result.reason ?? "Margin could not write this note.");
  }
}

/**
 * Puts a template into the open note, which native made a moment ago for New Note from Template
 * (M18.4). The name matches in any case, as a file name on the Mac does.
 */
function insertTemplate(name: string): void {
  const wanted = name.toLowerCase();
  const template = allTemplates(userTemplates).find((each) => each.name.toLowerCase() === wanted);
  if (!template) {
    showToast(`Margin could not find the template ${name}.`);
    return;
  }
  if (view.state.readOnly) return;
  view.focus();
  // At the start and over nothing, so text a note somehow holds already is never replaced.
  putSnippet(view, parseSnippet(template.body), 0, 0);
}

/** ⇧⌘P, or ⌘J with `group` set to AI. */
function showPalette(group?: string): void {
  togglePalette({
    places: new Set(panes.dataset.mode === "preview" ? ["panel", "search"] : ["panel", "search", "editor"]),
    ...(group === undefined ? {} : { group }),
    ...(view.state.readOnly ? { without: "AI" } : {}),
    run: ({ id, owner }) => {
      view.focus();
      if (owner === "web") runEditorCommand(id, view);
      void post(owner === "web" ? { type: "paletteClosed", ran: "page" } : { type: "paletteClosed", ran: "native", id });
    },
    dismiss: () => {
      view.focus();
      void post({ type: "paletteClosed", ran: "nothing" });
    },
  });
}

connectHeadingRename(async (text, from, to) => decodeHeadingRenamed(await post({ type: "renameHeading", id: current.id, epoch: current.epoch, text, from, to })).edits);
connectTemplates({
  pick: () => showPalette("Templates"),
  create: (template) => void post({ type: "newNoteFromTemplate", template }),
});

connectTables({ notice: (text) => showToast(text) });
connectSectionMove({
  move: async (text, section) =>
    decodeSectionMoved(await post({ type: "moveSection", id: current.id, epoch: current.epoch, text, from: section.from, to: section.to, body: section.body, headings: section.headings })).edits,
  notice: (text) => showToast(text),
});
connectSectionExport({
  bundle: (text) => markdownBundle(current.id, text, activeProfile),
  save: (text, bundle) => void post({ type: "exportSection", id: current.id, text, bundle }),
  notice: (text) => showToast(text),
});
connectSlides({
  profile: () => activeProfile,
  direction: () => (activeDirection === "auto" ? undefined : activeDirection),
  render: async (text) => {
    const holder = document.createElement("div");
    renderWithLines(createMarkdown(activeProfile), text, holder);
    resolveImages(holder, current.id);
    captionImages(holder);
    if (activeDirection === "auto") markDirections(holder);
    await Promise.all([renderMath(holder), highlightCode(holder), renderMermaid(holder)]);
    return [...holder.childNodes];
  },
  notice: (text) => showToast(text),
});
connectImageText({ notice: (text) => showToast(text) });
connectRecognize({ read: async (path) => decodeTextRecognized(await post({ type: "recognizeText", id: current.id, path })), notice: (text) => showToast(text) });
connectComplete({ complete: async (text, heading) => decodeAICompletion(await post({ type: "aiComplete", id: current.id, text, heading })) });
connectDescribeImage({
  claude: claudeState,
  plan: async (path) => decodeImageToDescribe(await post({ type: "imageToDescribe", id: current.id, path })),
  describe: async (path) => decodeImageDescribed(await post({ type: "describeImage", id: current.id, path })),
  notice: (text) => showToast(text),
});
connectRichPaste({ notice: (text) => showToast(text) });
connectSectionLevels({ notice: (text) => showToast(text) });
connectSchemaNames({ notice: (text) => showToast(text) });
connectAbbreviations({ notice: (text) => showToast(text) });
connectSchemaCopy({
  copy: (text) => void post({ type: "copyText", text }),
  notice: (text) => showToast(text),
  dialectOf: (note) => sqlOf(note, parseDialect(prefs.sqlDialect) ?? defaultDialect).dialect,
});

connectReview({
  naming: namingStated,
  copy: (text) => void post({ type: "copyText", text }),
  notice: (text) => showToast(text),
  ask: (question, answer, back) =>
    askInPalette(
      question,
      (text) => {
        answer(text);
        back();
      },
      back,
    ),
  ai: aiEnabled,
  drawn: (markdown) => sanitize(createMarkdown("commonmark").render(markdown)).trim(),
  explain: (editor, finding, span, done) => runFor(editor, "ai.explainFinding", finding, span, done),
  propose: (editor, finding, span) => runFor(editor, "ai.proposeFix", finding, span),
  target: async (connection) => decodeQueryTarget(await post({ type: "queryTarget", connection })),
  run: async (connection, sql, confirmed) => decodeQueryReply(await post({ type: "runQuery", connection, sql, confirmed })),
  cancel: (connection) => void post({ type: "cancelQuery", connection }),
  quiet: (text) => {
    if (toast.textContent === text) toast.remove();
  },
  focus: () => view.focus(),
});

connectSchemaRename({
  notice: (text) => showToast(text),
  ask: (question, filled, answer) =>
    askInPalette(
      question,
      (text) => {
        view.focus();
        answer(text);
      },
      () => view.focus(),
      filled,
    ),
  rename: async (request) => decodeSchemaNameRenamed(await post({ type: "renameSchemaName", id: current.id, epoch: current.epoch, ...request })).edits,
});

connectQuery({
  target: async (connection) => decodeQueryTarget(await post({ type: "queryTarget", connection })),
  run: async (connection, sql, confirmed) => decodeQueryReply(await post({ type: "runQuery", connection, sql, confirmed })),
  notice: (text) => showToast(text),
  focus: () => view.focus(),
});
/**
 * The open note's row shows its values from the editor's text, which the index reads only once the
 * note is saved, so a cell just edited, or undone, shows what the note holds now.
 */
function withOpenNote(reply: BaseRows, columns: string[]): BaseRows {
  const own = reply.rows.find((row) => row.id === current.id);
  if (!own) return reply;
  const front = frontMatterOf(view.state.doc.toString());
  const values = { ...own.values };
  for (const column of columns) {
    if (column.startsWith("file.") || column.startsWith("formula.")) continue;
    const value = front.entries.find((entry) => entry.key === (column.startsWith("note.") ? column.slice(5) : column))?.value;
    if (value) values[column] = value;
    else delete values[column];
  }
  return { ...reply, rows: reply.rows.map((row) => (row === own ? { ...own, values } : row)) };
}

/**
 * A base cell's edit (M28.6). The open note changes in the editor as one undo step. Another note is
 * read from native, set with the same writer, and written over the bytes read, and its undo joins
 * the open note's history.
 */
async function editProperty(id: string, key: string, value: PropertyValue): Promise<string | null> {
  if (id === current.id) {
    if (view.state.readOnly) return "This note is read-only, so Margin left it alone.";
    const change = setProperty(view.state.doc.toString(), key, value);
    if (!change) return "This note's front matter is TOML, so its keys are edited in the source.";
    view.dispatch({ changes: change, userEvent: "input.properties" });
    return null;
  }
  const read = decodeNoteRead(await post({ type: "readNote", id }));
  if ("problem" in read) return read.problem;
  const change = setProperty(read.text, key, value);
  if (!change) return `${id} has TOML front matter, so its keys are edited in the source.`;
  const text = read.text.slice(0, change.from) + change.insert + read.text.slice(change.to);
  const written = decodeNoteWritten(await post({ type: "writeNote", id, digest: read.digest, text }));
  if ("problem" in written) return written.problem;
  view.dispatch({ effects: noteWritten.of(written.edit), userEvent: "input.properties" });
  return null;
}

connectBases({
  evaluate: async (filter, columns) => withOpenNote(decodeBaseRows(await post({ type: "evaluateBase", filter, columns })), columns),
  open: (id) => void post({ type: "openNote", id }),
  edit: editProperty,
  history: (again) => void (again ? redo(view) : undo(view)),
  notice: (text) => showToast(text),
  aiOn: aiEnabled,
  fill: fillProperty,
});

const noteWrites = noteWriteHistory((edit, again) => {
  void post({ type: "undoNoteWrite", edit, redo: again })
    .then((reply) => decodeNoteWritten(reply))
    .catch(() => ({ problem: "Margin could not undo that edit." }))
    .then((reply) => {
      if ("problem" in reply) showToast(reply.problem);
      redrawBases();
    });
});
connectSchema({
  schema: async (connection) => decodeSchemaReply(await post({ type: "importSchema", connection })),
  dialectOf: (note) => sqlOf(note, parseDialect(prefs.sqlDialect) ?? defaultDialect).dialect,
  notice: (text) => showToast(text),
});
connectResults({
  cancel: (connection) => void post({ type: "cancelQuery", connection }),
  copy: (text) => void post({ type: "copyText", text }),
});
configureAnswers({ copy: (text) => void post({ type: "copyText", text }) });

/** The folder's AI rules for a run or a chat turn, read before anything is sent. */
async function prepareAI(): Promise<AIPrepared> {
  try {
    return decodeAIPrepared(await post({ type: "aiPrepare" }));
  } catch {
    return { refusal: "Margin could not check this folder's AI rules.", context: [] };
  }
}

connectAI({
  post: (message) => void post(message),
  prepare: prepareAI,
  openMenu: () => showPalette("AI"),
  notes: listNotes,
  askRead: async (question) => decodeAskNotes(await post({ type: "aiAskRead", question })),
  dependsRead: async () => decodeDependsRows(await post({ type: "aiDependsRead" })),
  showNote: (target) => void post({ type: "openWikiLink", target, create: false }),
  openNote: () => current.id,
  templates: () => {
    const values = snippetValues(titleOf(current.id).title, new Date());
    return allTemplates(userTemplates).map((template) => ({ name: template.name, text: printTemplate(template, values) }));
  },
  readAcross: async (ids) => decodeAcrossNotes(await post({ type: "aiAcrossRead", ids: [...ids] })),
  applyAcross: async (edits) => decodeAcrossResult(await post({ type: "aiAcrossApply", edits: [...edits] })),
  undoAcross: async () => decodeAcrossResult(await post({ type: "aiAcrossUndo" })),
  focus: () => view.focus(),
  ask: (question, answer) =>
    askInPalette(
      question,
      (text) => {
        view.focus();
        answer(text);
      },
      () => view.focus(),
    ),
});

function saveNow(): void {
  if (current.id === "" || current.version === current.savedVersion) return;
  const note = current;
  // M32.7: a plugin's save hook answers later, and the save waits for it. Text typed meanwhile is saved on its own timer.
  const waiting = hooks.beforeSave(view, true);
  if (!waiting) return sendSave(note);
  void waiting.then(() => {
    if (note === current && note.version !== note.savedVersion) sendSave(note);
  });
}

function sendSave(note: Opening): void {
  const { version, savedVersion: before } = note;
  note.savedVersion = version;
  note.inFlight += 1;
  post({ type: "save", id: note.id, epoch: note.epoch, version, text: view.state.doc.toString(), ...record() })
    .then((reply) => decodeSaveResult(reply))
    .catch((error: unknown): SaveResult => ({ outcome: "failed", reason: error instanceof Error ? error.message : String(error) }))
    .then((result) => {
      note.inFlight -= 1;
      settle(note, version, before, result);
    });
}

const scheduler = new SaveScheduler(saveNow);
/** The plugins that are on, each in a sandboxed frame of its own (M32.31). */
const plugins = new PluginHost(domFrame(document), window);
connectPluginRunner({ call: (name, kind, id, text) => plugins.call(name, kind, id, text), toast: (text) => showToast(text) });
const commandTitle = (id: string): string => allCommands().find((command) => command.id === id)?.title ?? id;
connectMacros({
  save: (commands, leftOut) => {
    post({ type: "saveMacro", commands })
      .then(decodeMacroSaved)
      .then((saved) => {
        if ("name" in saved) showToast(`Saved the macro ${saved.name}.${leftOutNote(leftOut)}`);
        else if ("problem" in saved) showToast(saved.problem);
      })
      .catch(() => showToast("Margin could not keep this macro."));
  },
  toast: (text) => showToast(text),
  titleOf: commandTitle,
});
const hooks = new HookRunner({
  find: (id) => hookCommand(id, commandTitle),
  step: hookStep,
  call: (name, id, text) => plugins.call(name, "command", id, text),
  titleOf: commandTitle,
  say: (text) => showToast(text),
});

/** The open hook runs on the note just opened (M32.7). Text it changed went back, so its edits leave nothing to save. */
function runOpenHook(): void {
  const { doc } = view.state;
  const version = current.version;
  hooks.afterOpen(view);
  if (!view.state.doc.eq(doc)) return;
  current.version = version;
  scheduler.cancel();
}
/** The plugin that draws a language in the preview, when one that is on does (M32.5). */
const blockDrawers = { drawer: (language: string) => plugins.list().find(({ blocks }) => blocks.includes(language))?.name, started: (name: string) => plugins.ready(name), call: (name: string, kind: "block", id: string, text: string) => plugins.call(name, kind, id, text) };
const claimedLanguage = (language: string): boolean => blockDrawers.drawer(language) !== undefined;
const drawnLanguages = (): string => plugins.list().flatMap(({ name, blocks }) => blocks.map((language) => `${name} ${language}`)).sort().join("\n");
// A block the preview drew before its plugin started stayed as code, so it is drawn once the plugin starts.
plugins.onReady = () => void drawPluginBlocks(preview, blockDrawers, sanitize);

let authorshipShown = false;

/** The note's record, for a save. A note with none sends nothing, so native writes nothing. */
function record(): { authorship?: AuthorshipSpan[] } {
  const spans = savedAuthorship(view.state);
  return spans ? { authorship: spans } : {};
}

/** Editor states of recently open notes, so undo history survives switching notes. */
// Undo history outlives a note switch for the most recent notes, up to 4 million characters of
// text in all. A kept 10 MB note is hundreds of thousands of line strings that every garbage
// collection walks, which made the next large open miss its budget, so a note over the limit
// keeps no history once the user switches away.
const states = new StateCache<EditorState>(20, (state) => state.doc.length, 4 * 1024 * 1024);

// The footer counts words, characters and reading time for the note, or for the selection. It
// counts after typing pauses, in slices, since counting a long note at once freezes the page.
const counts = document.createElement("footer");
counts.className = "counts";
const countsScope = document.createElement("span");
countsScope.className = "counts-scope";
const countsText = document.createElement("span");
const proposalsButton = document.createElement("button");
proposalsButton.className = "counts-proposals";
proposalsButton.type = "button";
proposalsButton.addEventListener("click", () => openProposals());
// M14.15: the total of the calc scope at the caret, or of the selected lines, which a click copies.
const countsTotal = document.createElement("button");
countsTotal.className = "counts-total";
countsTotal.type = "button";
const totalLabel = document.createElement("span");
totalLabel.className = "counts-total-label";
const totalValue = document.createElement("span");
countsTotal.append(totalLabel, totalValue);
countsTotal.hidden = true;
let totalShown = "";
countsTotal.addEventListener("click", () => {
  if (totalShown === "") return;
  void post({ type: "copyText", text: totalShown });
  totalValue.textContent = "Copied";
  setTimeout(() => {
    totalValue.textContent = totalShown;
  }, 1000);
});
// M16.2: the notes that link to the open one, which native sends when it has any.
const backlinks = new BacklinksFooter(
  (id) => void post({ type: "openNote", id }),
  () => view.focus(),
  (note) => void post({ type: "linkMentions", id: current.id, epoch: current.epoch, note }),
);
// M24.16: the headings that hold the caret, each a button that goes to its heading.
const headingPathBar = new HeadingPathBar((end) => {
  view.dispatch({ selection: EditorSelection.cursor(end), effects: EditorView.scrollIntoView(end, { y: "start", yMargin: 24 }) });
  view.focus();
});
counts.append(headingPathBar.dom, countsScope, countsText, countsTotal, backlinks.button);

function showTotal(state: EditorState): void {
  const found = footerTotal(state);
  countsTotal.hidden = found === null;
  totalShown = found?.text ?? "";
  totalLabel.textContent = found?.label ?? "";
  totalValue.textContent = totalShown;
}

/** Says how many proposals wait, and leaves the footer alone when none do. */
function showProposalsButton(count: number): void {
  if (count === 0) {
    proposalsButton.remove();
    return;
  }
  proposalsButton.textContent = `Review ${count} proposal${count === 1 ? "" : "s"}`;
  counts.prepend(proposalsButton);
}
let countsTimer: ReturnType<typeof setTimeout> | undefined;
let countsRun = 0;

const plural = (count: number, noun: string) => `${count.toLocaleString()} ${noun}${count === 1 ? "" : "s"}`;

async function renderCounts(): Promise<void> {
  const run = ++countsRun;
  const { from, to, head } = view.state.selection.main;
  headingPathBar.show(headingPath(view.state, head));
  const selected = to > from;
  const text = selected ? view.state.doc.slice(from, to) : view.state.doc;
  const counted = await countInSlices(text.iterLines(), () => new Promise((resume) => setTimeout(resume)), () => run !== countsRun);
  if (!counted) return;
  const { words, characters, readingMinutes } = counted;
  countsScope.textContent = selected ? "Selection" : "";
  countsText.textContent = [plural(words, "word"), plural(characters, "character"), ...(words > 0 ? [`${readingMinutes} min read`] : [])].join(" · ");
}

function showCounts(): void {
  showTotal(view.state);
  clearTimeout(countsTimer);
  countsRun += 1;
  countsTimer = setTimeout(() => void renderCounts(), 150);
}

const countsFollow = EditorView.updateListener.of((update) => {
  if (!update.docChanged && !update.selectionSet) return;
  showCounts();
  caretSections.moved();
});

const caretSections = new CaretSectionWatcher(
  (id, text) => void post({ type: "caretSection", id, text }),
  () => (current.id === "" ? null : { id: current.id, state: view.state }),
);

const countEdits = EditorView.updateListener.of((update) => {
  if (!update.docChanged) return;
  current.version += 1;
  scheduler.change();
  schedulePreview();
});

/** One language per profile, built the first time a note in that profile opens. */
const languages = new Map<Profile, ReturnType<typeof editorLanguage>>();
function languageFor(profile: Profile): ReturnType<typeof editorLanguage> {
  let language = languages.get(profile);
  if (!language) {
    language = editorLanguage(profile);
    languages.set(profile, language);
  }
  return language;
}

/** Line numbers and spell check live in every note's state, so a cached state takes them again on open. */
let prefs: Pick<EditorSettings, "lineNumbers" | "spellCheck" | "hideSyntax" | "editWithoutMarks" | "focusMode" | "typewriter" | "remoteImages" | "sqlDialect" | "textDirection"> = { lineNumbers: false, spellCheck: true, hideSyntax: false, focusMode: false, typewriter: false, remoteImages: false, sqlDialect: "postgresql 17" };
const keySlot = new Compartment();
const gutterSlot = new Compartment();
const spellSlot = new Compartment();
const hideSlot = new Compartment();
const focusSlot = new Compartment();
const typewriterSlot = new Compartment();
const imageSlot = new Compartment();
const sqlSlot = new Compartment();
const gutterFor = () => (prefs.lineNumbers ? lineNumbers() : []);
const spellFor = () => EditorView.contentAttributes.of({ spellcheck: prefs.spellCheck ? "true" : "false" });
// M33.1: Edit Without Marks takes hidden syntax a step further, so it does nothing while hidden syntax is off.
const hideFor = () => (prefs.hideSyntax ? (prefs.editWithoutMarks ? [hiddenSyntax, withoutMarks, hideHTMLBlockLines.of(true)] : [hiddenSyntax, hideHTMLBlockLines.of(true)]) : []);
const focusFor = () => (prefs.focusMode ? focusMode : []);
const typewriterFor = () => (prefs.typewriter ? typewriter : []);
const imagesFor = () => remoteImagesOn.of(prefs.remoteImages);
const sqlFor = () => schemaDefault(parseDialect(prefs.sqlDialect) ?? defaultDialect);

/** The profile native sent for the open note, and the one its front matter picks, which wins. */
let fallbackProfile: Profile = "all";
let activeProfile: Profile = "all";
const languageSlot = new Compartment();

/** The direction the open note's dir property picks, or Settings' Text direction (M24.351). */
let activeDirection: TextDirection = "auto";
const directionSlot = new Compartment();
const directionOfNote = (text: string): TextDirection => textDirectionOf(text.slice(0, 65536), prefs.textDirection ?? "auto");

/** The preview takes the note's direction, and its blocks are drawn again, since each holds the marks of the direction it was drawn in. */
function showDirection(): void {
  if (activeDirection === "auto") preview.removeAttribute("dir");
  else preview.setAttribute("dir", activeDirection);
  preview.replaceChildren();
}

/** Front matter sits at the top, so only an edit there can change the note's flavor or direction. */
const followFlavor = EditorView.updateListener.of((update) => {
  if (!update.docChanged) return;
  let nearTop = false;
  update.changes.iterChangedRanges((from) => {
    if (from < 4096) nearTop = true;
  });
  if (!nearTop) return;
  const top = update.state.doc.sliceString(0, 65536);
  const next = profileOf(top, fallbackProfile);
  const direction = directionOfNote(top);
  if (next === activeProfile && direction === activeDirection) return;
  const flavorChanged = next !== activeProfile;
  const directionChanged = direction !== activeDirection;
  activeProfile = next;
  activeDirection = direction;
  // A listener may not dispatch while its update runs, so the swap waits for the next task.
  setTimeout(() => {
    update.view.dispatch({ effects: [...(flavorChanged ? [languageSlot.reconfigure(languageFor(next))] : []), ...(directionChanged ? [directionSlot.reconfigure(noteDirection.of(direction))] : [])] });
    if (directionChanged) showDirection();
    schedulePreview();
  }, 0);
});

async function listNotes(): Promise<readonly string[]> {
  try {
    return decodeNoteListResult(await post({ type: "listNotes" })).ids;
  } catch {
    return [];
  }
}

/** The files in `.margin/templates/`, as native last sent them. */
let userTemplates: readonly Template[] = [];
/** The snippets of `.margin/snippets.json`, or none while the file is missing or cannot be used. */
let userSnippets: readonly Snippet[] = [];

const completion = autocompletion({
  override: [wikilinkSource(listNotes, () => profiles[activeProfile].includes("wikilinks")), slashSource((name) => profiles[activeProfile].includes(name), () => allTemplates(userTemplates), () => userSnippets, () => plugins.list()), calcNameSource(), choiceSource, schemaSource(), emojiSource(() => profiles[activeProfile].includes("emoji"))],
  icons: false,
  interactionDelay: 0,
  // A list whose source filters its own rows goes stale on each key until the source runs again, so
  // Return typed as fast as the letters picked nothing (M18.3). The sources answer at once.
  activateOnTypingDelay: 0,
  addToOptions: [slashKeycaps],
});
const following = followLinks((link) => void post(link));
// M24.23: a linked note's preview, on ⌘-hover in the editor and on hover in the preview.
const linkPreview = new LinkPreview({ peek: async (link) => decodeLinkPeek(await post({ type: "peekLink", ...link })), fallbackProfile: () => fallbackProfile });
const embedHost: EmbedHost = {
  peek: async (target) => decodeLinkPeek(await post({ type: "peekLink", wikilink: true, target })),
  currentId: () => current.id,
  fallbackProfile: () => fallbackProfile,
};
const hovering = hoverPreviews(linkPreview);
const images = imageInput({
  noteId: () => current.id,
  opening: () => current,
  write: async (image) => decodePasteImageResult(await post({ type: "pasteImage", ...image })),
  fail: (reason) => showToast(`Could not paste the image. ${reason}`),
});

const imagesUnderLines = inlineImages(() => current.id);
const snippetEngine = snippets({
  // The user's come last, so one of theirs takes a trigger a built-in snippet has.
  list: () => [...sqlSnippets(schemaConfig(), snippetTables(view.state)), ...userSnippets],
  values: () => snippetValues(titleOf(current.id).title, new Date()),
  clipboard: async () => decodeClipboardResult(await post({ type: "readClipboard" })).text,
  dropped: () => showToast("Margin did not put the snippet in, because the note changed first."),
});

function stateFor(text: string, selection?: { anchor: number; head: number }, readOnly = false, profile: Profile = "all"): EditorState {
  const clamp = (n: number) => Math.min(Math.max(n, 0), text.length);
  return EditorState.create({
    doc: text,
    ...(selection ? { selection: EditorSelection.single(clamp(selection.anchor), clamp(selection.head)) } : {}),
    extensions: [
      history(),
      drawSelection(),
      keySlot.of(keymapFor(resolved())),
      steadyFirstClick,
      proposal,
      authorship,
      authorshipHistory,
      reviewInNote,
      comparison,
      review,
      growing,
      dragHandle,
      baseViews,
      htmlBlockFrames,
      noteWrites,
      // An image on the clipboard wins over a URL that came with it.
      images,
      urlPaste,
      completion,
      inlineCompletion,
      emojiTab,
      snippetEngine,
      following,
      hovering,
      richPaste,
      pasteMenu,
      headingFolds,
      noteHealthPanel(
        (target) => void post({ type: "openWikiLink", target, create: true }),
        async (backup) => {
          try {
            const reply = decodeBackupRestored(await post({ type: "restoreFromBackup", name: backup.name, path: backup.path }));
            showToast(reply.said);
            if (!reply.failed) retryPreviewImages();
            return !reply.failed;
          } catch {
            showToast("Margin could not restore that file.");
            return false;
          }
        },
      ),
      findInNote,
      outlineInNote,
      referencePicker,
      mergePicker,
      taskList,
      snapshotList,
      backupLists,
      frontMatterProblems,
      styleAlerts,
      comparisonPanels,
      agentFilesList,
      agentContextList,
      accessibilityList,
      layoutPanels,
      workspacePanels,
      repoSnippetPanels,
      codeLanguagePicker,
      lineEnds(() => profiles[activeProfile].includes("breaks")),
      flavorList(() => activeProfile),
      selectionPopover,
      countsFollow,
      keymap.of(builtinKeys),
      languageSlot.of(languageFor(profile)),
      followFlavor,
      EditorView.lineWrapping,
      wideTables,
      tableColumns,
      lineDirections,
      directionSlot.of(noteDirection.of(activeDirection)),
      EditorView.contentAttributes.of({ autocorrect: "on", autocapitalize: "sentences", "aria-label": "Note" }),
      plainTypingInCode,
      gutterSlot.of(gutterFor()),
      spellSlot.of(spellFor()),
      imageSlot.of(imagesFor()),
      sqlSlot.of(sqlFor()),
      schemaCheck,
      schemaNames,
      abbreviations,
      queryResults,
      codeRun,
      answerColumn,
      imagesUnderLines,
      hideSlot.of(hideFor()),
      focusSlot.of(focusFor()),
      typewriterSlot.of(typewriterFor()),
      theme,
      highlighting,
      headingLines,
      sourceMarks,
      countEdits,
      searchTerms,
      EditorState.readOnly.of(readOnly),
      EditorView.editable.of(!readOnly),
      readOnly ? [] : placeholder("Start writing, or type / to insert a block"),
      // A read-only note still takes focus, so its text can be selected and searched.
      readOnly ? EditorView.contentAttributes.of({ tabindex: "0" }) : [],
    ],
  });
}

// The editor and the preview share one row, or one column when the editor area is narrow; the
// mode that setMode sets decides which of the two show.
const panes = document.createElement("div");
panes.className = "panes";
panes.dataset.mode = "edit";
document.body.append(panes);
// M24.17: the tabs, above the editor and above any banner about the open note.
const tabRow = new TabRow({ open: (id) => void post({ type: "openNote", id }), title: (id) => titleOf(id).title, blank: () => void post({ type: "newBlankNote" }) });
connectTabs(tabRow);
document.body.prepend(tabRow.dom);
/** The editor before native opens a note. It is read-only, so text typed there is never dropped. */
function noNoteState(): EditorState {
  const hint = placeholder("Type a title in the search field and press Enter to create a note.");
  return stateFor("", undefined, true).update({ effects: StateEffect.appendConfig.of(hint) }).state;
}

const view = new EditorView({ state: noNoteState(), parent: panes });
const preview = document.createElement("article");
preview.className = "preview";
preview.setAttribute("aria-label", "Preview");
panes.append(preview);
// M24.171: a note pinned beside the draft in edit mode.
const referencePane = new ReferencePane({
  peek: async (id) => decodeNotePeek(await post({ type: "peekNote", id })),
  listNotes,
  currentId: () => current.id,
  fallbackProfile: () => fallbackProfile,
  name: titleOf,
  openLink: (href) => void post({ type: "openLink", href }),
  openWikiLink: (target, create) => void post({ type: "openWikiLink", target, create }),
  // The pane is in the page only while a note is pinned.
  shown: (pinned) => {
    if (pinned) {
      panes.dataset.reference = "";
      panes.append(referencePane.dom);
    } else {
      delete panes.dataset.reference;
      referencePane.dom.remove();
    }
  },
  focus: () => view.focus(),
});
connectReference(referencePane);
/** Puts a finished change in the note as a proposal to review, or says why it could not. */
function proposeChange(from: number, to: number, text: string, fromRepository?: string): string | null {
  if (current.id === "") return "Open a note to apply a change to it.";
  if (view.state.readOnly) return "This note is read-only, so Margin left it alone.";
  const run = takeRun();
  // Lines read from a repository are the file's own, so the check for details an AI made up stays off.
  view.dispatch({ effects: [openProposal.of({ run, from, to, ...(fromRepository === undefined ? {} : { fromRepository, flagsOf: () => [] }) }), growProposal.of({ run, text }), endProposal.of({ run, finish: { kind: "done" } })] });
  view.focus();
  return null;
}
// M41.3: the chat pane, in the page only while it is open.
const chatPane = new ChatPane({
  post,
  note: () => ({ id: current.id, text: current.id === "" ? "" : view.state.doc.toString() }),
  focusEditor: () => view.focus(),
  prepare: prepareAI,
  claude: claudeState,
  estimate,
  peek: async (id) => {
    const peeked = decodeNotePeek(await post({ type: "peekNote", id }));
    return "text" in peeked ? peeked.text : null;
  },
  openLink: (target) => void post({ type: "openWikiLink", target, create: false }),
  openWeb: (href) => void post({ type: "openLink", href }),
  propose: (from, to, text) => proposeChange(from, to, text),
  shown: (open) => {
    if (open) {
      panes.dataset.chat = "";
      panes.append(chatPane.dom);
    } else {
      delete panes.dataset.chat;
      chatPane.dom.remove();
    }
  },
});
connectChat(chatPane);
connectMerge({
  rows: () => referencePane.rows(),
  merge: (into) => void post({ type: "mergeNote", id: current.id, epoch: current.epoch, into }),
});
connectTasks({
  tasks: async () => decodeTaskList(await post({ type: "listTasks" })),
  open: (id, line, text) => void post({ type: "openTask", id, line, text }),
});
connectAgentContext({
  read: async (path) => decodeProjectFile(await post({ type: "readProjectFile", id: current.id, path })),
  show: (path) => void post({ type: "showAgentFile", path }),
  noteId: () => current.id,
  notice: (text) => showToast(text),
});
connectCode({
  run: async (run, language, text) => decodeCodeReply(await post({ type: "runCode", run, language, text })),
  noteId: () => current.id,
  focus: () => view.focus(),
});
connectCodeResults((run) => void post({ type: "stopCode", run }));
connectRepoSnippets({
  list: async () => decodeRepositoryList(await post({ type: "listRepositories" })),
  pick: async (repository) => decodeRepoFilePicked(await post({ type: "pickRepoFile", repository })),
  read: async (repository, path, from, to) => decodeRepoLines(await post({ type: "readRepoLines", repository, path, from, to })),
  ask: (question, answer) =>
    askInPalette(
      question,
      (text) => {
        view.focus();
        answer(text);
      },
      () => view.focus(),
    ),
  notice: (text) => showToast(text),
  affected: async () => decodeAffectedDocs(await post({ type: "listAffected" })),
  openAffected: (id, line, text) => void post({ type: "openAffected", id, line, text }),
  propose: (from, to, text, origin) => proposeChange(from, to, text, origin),
});
connectWorkspaces({
  list: async () => decodeWorkspaceList(await post({ type: "listWorkspaces" })),
  switchTo: async (path) => decodeWorkspaceSwitched(await post({ type: "switchWorkspace", path })),
  notice: (text) => showToast(text),
});
connectLayouts({
  list: async () => decodeLayoutList(await post({ type: "listLayouts" })),
  save: async (name, part) => decodeLayoutSaved(await post({ type: "saveLayout", name, tabs: part.tabs, current: part.current, ...(part.reference === null ? {} : { reference: part.reference }) })),
  load: async (name) => decodePageLayout(await post({ type: "loadLayout", name })),
  remove: async (name) => void (await post({ type: "deleteLayout", name })),
  page: () => ({ tabs: [...tabRow.state.ids], current: tabRow.state.current, reference: referencePane.pinnedId() }),
  restore: (part) => {
    tabRow.restore({ ids: part.tabs, current: part.current });
    if (part.reference === null) referencePane.unpin();
    else referencePane.pin(part.reference);
  },
  ask: (question, answer) =>
    askInPalette(
      question,
      (text) => {
        view.focus();
        answer(text);
      },
      () => view.focus(),
    ),
  notice: (text) => showToast(text),
});
connectAccessibility({
  fallbackLanguage: () => navigator.language || "en",
  notice: (text) => showToast(text),
});
connectAgentFiles({
  files: async () => decodeAgentFiles(await post({ type: "readAgentFiles" })),
  show: (path) => void post({ type: "showAgentFile", path }),
  notice: (text) => showToast(text),
});
connectStyleCheck({
  files: async () => decodeValeFiles(await post({ type: "readValeFiles", id: current.id })),
  notice: (text) => showToast(text),
});
connectFrontMatter({
  readFile: async (path) => decodeProjectFile(await post({ type: "readProjectFile", id: current.id, path })),
  noteId: () => current.id,
  notice: (text) => showToast(text),
});
connectCodeFormat({
  configs: async () => decodeEditorConfigs(await post({ type: "readEditorConfigs", id: current.id })),
  notice: (text) => showToast(text),
});
connectCodeLanguages({
  languages: async () => (await import("shiki")).bundledLanguagesInfo,
  notice: (text) => showToast(text),
});
connectBackups({
  list: async () => decodeBackupList(await post({ type: "listBackups" })),
  notes: async (name) => decodeBackupNotes(await post({ type: "listBackupNotes", name })),
  restore: async (name, path) => decodeBackupRestored(await post({ type: "restoreFromBackup", name, path })),
  show: (name) => void post({ type: "showBackup", name }),
  notice: (text) => showToast(text),
});
connectCompare({
  list: async (id) => decodeSnapshotList(await post({ type: "listSnapshots", id })),
  read: async (id, name) => decodeNotePeek(await post({ type: "readSnapshot", id, name })),
  currentId: () => current.id,
  notice: (text) => showToast(text),
});
connectSnapshots({
  list: async (id) => decodeSnapshotList(await post({ type: "listSnapshots", id })),
  read: async (id, name) => decodeNotePeek(await post({ type: "readSnapshot", id, name })),
  currentId: () => current.id,
  notice: (text) => showToast(text),
});
document.body.append(counts);
const scrollSync = new ScrollSync(view, preview, () => panes.dataset.mode === "split");

const renderers = new Map<Profile, BlockRenderer>();
let previewFrame = 0;
/** The note as the preview last drew it. A click on a box drawn from an older one would land on whatever line moved under it (M6-P2-5). */
let previewDoc: Text | undefined;

/**
 * A changed preview block, sanitized, parsed, and filled with math, code and diagrams already
 * drawn for the same source. Its task checkboxes are enabled, since clicking one toggles the task
 * in the source. The renderer writes them disabled for exported HTML.
 */
function buildBlock(html: string): Node[] {
  const holder = document.createElement("div");
  holder.innerHTML = sanitize(html);
  addCodeBars(holder);
  resolveImages(holder, current.id);
  playAudio(holder);
  captionImages(holder);
  if (activeDirection === "auto") markDirections(holder);
  markLongCells(holder);
  fillFromCache(holder, claimedLanguage);
  for (const box of holder.querySelectorAll("input[type=checkbox][disabled]")) box.removeAttribute("disabled");
  return [...holder.childNodes];
}

/** The page asked native for the editor, and the caret is to be shown and given the keys when it comes. */
let revealCaret = false;
/** The page asked native for the preview, and it is to be at this line once it has drawn. */
let revealLine: number | undefined;
/** The line the pane that showed was at when the mode changed, which the preview goes to once it has drawn (M24.4). */
let keptLine: number | undefined;
/** Whether the editor had the keys when the preview alone took its place, so it gets them back when it shows again. */
let editorHadKeys = false;

function scrollPreviewTo(line: number): void {
  const top = offsetAt(previewAnchors(preview), line);
  if (top !== undefined) preview.scrollTop = top;
}

connectPreviewJump({
  show: () => {
    const line = view.state.doc.lineAt(view.state.selection.main.head).number - 1;
    if (panes.dataset.mode !== "edit") return scrollPreviewTo(line);
    revealLine = line;
    void post({ type: "showMode", mode: "preview" }).catch((error: unknown) => console.error("showMode failed", error));
  },
});

previewHovers(preview, linkPreview);
routeCodeCopies(preview, (text) => void post({ type: "copyText", text }));
// M38.2: a link the user clicks in an HTML block's frame opens as a preview link does.
// M38.3: the editor's frames take the preview's look too.
setEditorFrameLook(() => lookOf(preview));
listenToFrames(window, (href) => void post({ type: "openLink", href }).catch((error: unknown) => console.error("openLink failed", error)));
routePreviewClicks(preview, {
  // M24.3: the caret goes to the word in the source. In split mode the editor is there to take it,
  // and in preview mode native is asked for the editor, which shows the caret when it comes.
  openSource(line, word, nth) {
    const end = previewAnchors(preview).find((anchor) => anchor.line > line)?.line;
    view.dispatch({ selection: { anchor: placeInSource(view.state.doc.toString(), line, end, word, nth) }, scrollIntoView: true, userEvent: "select" });
    if (panes.dataset.mode !== "preview") return view.focus();
    revealCaret = true;
    void post({ type: "showMode", mode: "edit" }).catch((error: unknown) => console.error("showMode failed", error));
  },
  toggleTask(line) {
    const { doc, readOnly } = view.state;
    if (readOnly || doc !== previewDoc || line < 0 || line >= doc.lines) return;
    const text = doc.line(line + 1);
    const toggle = taskToggle(text.text);
    if (!toggle) return;
    const at = text.from + toggle.at;
    view.dispatch({ changes: { from: at, to: at + 1, insert: toggle.insert }, userEvent: "input.toggle" });
  },
  // M22.2: the caret goes to the table's name where it is defined. In split mode the editor shows
  // it and the preview follows. In preview mode the editor is hidden, so the preview goes to the line itself.
  openEntity(name, line) {
    const at = tableDefinition(view.state.doc.toString(), name, line);
    if (at === null) return;
    view.dispatch({ selection: { anchor: at }, scrollIntoView: true, userEvent: "select" });
    if (panes.dataset.mode !== "preview") {
      view.focus();
      return;
    }
    const top = offsetAt(previewAnchors(preview), view.state.doc.lineAt(at).number - 1);
    if (top !== undefined) preview.scrollTop = top;
  },
  openLink: (href) => void post({ type: "openLink", href }).catch((error: unknown) => console.error("openLink failed", error)),
  openWikiLink: (target, create) => void post({ type: "openWikiLink", target, create }).catch((error: unknown) => console.error("openWikiLink failed", error)),
});

/** Loads each picture in the preview that would not load again, as when Restore puts its file back (M24.51). */
function retryPreviewImages(): void {
  for (const image of preview.querySelectorAll("img")) {
    if (image.complete && image.naturalWidth === 0) image.src = image.src;
  }
}

/**
 * Renders the note into the preview on the next animation frame, once a frame however many edits
 * arrive, and never in edit mode. Only changed blocks are built and morphed, so rendered math and
 * diagrams and the reader's text selection survive an edit elsewhere. Each update posts a
 * `preview-update` measure for the perf probe and clears it, so measures never pile up.
 */
function schedulePreview(): void {
  if (panes.dataset.mode === "edit" || previewFrame !== 0) return;
  previewFrame = requestAnimationFrame(() => {
    previewFrame = 0;
    const start = performance.now();
    let renderer = renderers.get(activeProfile);
    if (!renderer) {
      renderer = new BlockRenderer(createMarkdown(activeProfile));
      renderers.set(activeProfile, renderer);
    }
    previewDoc = view.state.doc;
    const text = previewDoc.toString();
    // A .base file is one base, so the preview draws its view rather than its YAML as prose.
    reconcile(preview, renderer.render(current.id.toLowerCase().endsWith(".base") ? `\`\`\`base\n${text}\n\`\`\`\n` : text), buildBlock);
    renderBases(preview);
    renderEmbeds(preview, embedHost);
    drawHTMLBlocks(preview, () => lookOf(preview));
    // M14.16: answers beside a calc scope's lines, brought up to date on every render, as an edit anywhere can change them.
    const answers = sheetFor(text);
    if (answers.scopes.length > 0) annotateAnswers(preview, answers, previewLineOf(preview, isBlockMark, blockLine));
    trimCache(preview);
    performance.measure("preview-update", { start });
    performance.clearMeasures("preview-update");
    scrollSync.rendered();
    // Show in preview names its own line, which goes before the place the mode's change kept.
    const place = revealLine ?? keptLine;
    if (place !== undefined) scrollPreviewTo(place);
    revealLine = undefined;
    keptLine = undefined;
    Promise.all([renderMath(preview), highlightCode(preview, undefined, claimedLanguage), renderMermaid(preview), drawPluginBlocks(preview, blockDrawers, sanitize)])
      .then(() => scrollSync.rendered())
      .catch((error: unknown) => console.error("post-render failed", error));
  });
}
const banner = document.createElement("div");
banner.className = "banner";
banner.setAttribute("role", "status");

function showBanner(reason: string | undefined): void {
  if (reason === undefined) {
    banner.remove();
    return;
  }
  banner.textContent = reason;
  tabRow.dom.after(banner);
}

const failure = document.createElement("div");
failure.className = "banner failed";
failure.setAttribute("role", "alert");

const deleted = document.createElement("div");
deleted.className = "banner deleted";
deleted.setAttribute("role", "status");
deleted.textContent = "Margin writes the note again on your next edit.";

const toast = document.createElement("div");
toast.className = "toast";
toast.setAttribute("role", "status");
let toastTimer: ReturnType<typeof setTimeout> | undefined;

/** The diagram at the caret for Export Diagram… (M24.14). With none to give, the user is told why and native gets nothing to save. */
async function exportedDiagram(): Promise<RenderedDiagram | null> {
  const file = await diagramFile(view.state, titleOf(current.id).title);
  if ("problem" in file) {
    showToast(file.problem);
    return null;
  }
  return file;
}

function showToast(text: string): void {
  toast.textContent = text;
  document.body.append(toast);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.remove(), 6000);
}

function showFailure(reason: string | undefined): void {
  if (reason === undefined) {
    failure.remove();
    return;
  }
  failure.textContent = reason;
  tabRow.dom.after(failure);
}

connect((message: NativeToWeb) => {
  switch (message.type) {
    case "openDocument": {
      stopRun(view);
      scheduler.cancel();
      // Text typed since native's last flush is still the note before's, so it goes back for native to write (M10-P2-2).
      const leaving = current.id !== "" && current.id !== message.id && current.version !== current.savedVersion;
      if (leaving) hooks.beforeSave(view, false);
      const left = leaving ? { id: current.id, epoch: current.epoch, version: current.version, text: view.state.doc.toString(), ...record() } : null;
      if (current.id !== "") states.set(current.id, view.state);
      current = { id: message.id, epoch: message.epoch, version: 0, savedVersion: 0, inFlight: 0 };
      tabRow.opened(message.id);
      backlinks.clear();
      setWholeBase(message.id.toLowerCase().endsWith(".base"));
      fallbackProfile = message.profile;
      // M38.F1: a note whose HTML block stopped the page answering draws its blocks without their scripts.
      holdScripts(message.holdScripts === true, sanitize);
      activeProfile = profileOf(message.text, message.profile);
      activeDirection = directionOfNote(message.text);
      failedVersion = undefined;
      showFailure(undefined);
      deleted.remove();
      const readOnly = message.readOnly !== undefined;
      const cached = states.get(message.id);
      if (cached && cached.readOnly === readOnly && cached.doc.length === message.text.length && cached.doc.toString() === message.text) {
        view.setState(cached);
        view.dispatch({ effects: [keySlot.reconfigure(keymapFor(resolved())), gutterSlot.reconfigure(gutterFor()), spellSlot.reconfigure(spellFor()), hideSlot.reconfigure(hideFor()), focusSlot.reconfigure(focusFor()), typewriterSlot.reconfigure(typewriterFor()), imageSlot.reconfigure(imagesFor()), sqlSlot.reconfigure(sqlFor()), languageSlot.reconfigure(languageFor(activeProfile)), directionSlot.reconfigure(noteDirection.of(activeDirection))] });
        if (message.selection) view.dispatch({ selection: EditorSelection.single(message.selection.anchor, message.selection.head) });
      } else {
        view.setState(stateFor(message.text, message.selection, readOnly, activeProfile));
      }
      view.dispatch({ effects: [showAuthorship.of(authorshipShown), ...(message.authorship ? [restoreAuthorship.of(reanchor(message.authorship, message.text))] : [])] });
      showBanner(message.readOnly);
      showCounts();
      // Blocks are kept by their HTML, and an image's path depends on the note's folder.
      showDirection();
      const terms = findTerms(view.state.doc.toString(), message.highlightTerms ?? []);
      const first = terms[0];
      const head = first && !message.selection ? first.from : view.state.selection.main.head;
      view.dispatch({
        effects: [setSearchTerms.of(terms), EditorView.scrollIntoView(head, { y: "center" })],
        ...(first && !message.selection ? { selection: EditorSelection.cursor(head) } : {}),
      });
      runOpenHook();
      scrollSync.alignAfterRender();
      schedulePreview();
      caretSections.opened();
      chatPane.noteChanged();
      return left;
    }
    case "flush": {
      scheduler.cancel();
      if (current.id === "" || current.version === current.savedVersion) return null;
      hooks.beforeSave(view, false);
      // A report for the flush this one replaces would be ignored, so it no longer counts.
      if (flushed) flushed.note.inFlight -= 1;
      flushed = { note: current, version: current.version, before: current.savedVersion };
      current.savedVersion = current.version;
      current.inFlight += 1;
      return { id: current.id, epoch: current.epoch, version: current.version, text: view.state.doc.toString(), ...record() };
    }
    case "notice":
      showToast(message.text);
      return null;
    case "markDeleted":
      if (message.id === current.id) tabRow.dom.after(deleted);
      return null;
    case "markRestored":
      if (message.id === current.id) deleted.remove();
      return null;
    case "closeDocument": {
      if (message.id !== current.id) return null;
      scheduler.cancel();
      // Text typed since the last save goes back with the reply, so native can write it before the note leaves.
      if (current.version !== current.savedVersion) hooks.beforeSave(view, false);
      const unsaved = current.version === current.savedVersion ? null : { id: current.id, epoch: current.epoch, version: current.version, text: view.state.doc.toString(), ...record() };
      // Undo brings the note back from the Trash with the same text, so its undo history waits here.
      states.set(current.id, view.state);
      current = { id: "", epoch: current.epoch, version: 0, savedVersion: 0, inFlight: 0 };
      view.setState(noNoteState());
      deleted.remove();
      showBanner(undefined);
      showCounts();
      preview.replaceChildren();
      schedulePreview();
      chatPane.noteChanged();
      return unsaved;
    }
    case "noteMoved":
      tabRow.moved(message.from, message.to);
      referencePane.moved(message.from, message.to);
      if (message.from !== current.id) return null;
      current.id = message.to;
      // Image paths follow the note's folder, and blocks are kept by their HTML.
      preview.replaceChildren();
      schedulePreview();
      return null;
    case "applyExternalText": {
      if (message.id !== current.id) return { applied: false, reason: "otherNote" };
      if (current.version !== current.savedVersion || current.inFlight > 0) return { applied: false, reason: "unsaved" };
      const change = minimalChange(view.state.doc.toString(), message.text);
      deleted.remove();
      if (change) {
        // Kept out of undo, or ⌘Z would bring back the old text and autosave it over the outside edit.
        const spans = savedAuthorship(view.state);
        view.dispatch({ changes: change, effects: [staleProposal.of(null), ...(spans ? [restoreAuthorship.of(reanchor(spans, message.text))] : [])], annotations: Transaction.addToHistory.of(false) });
        current.savedVersion = current.version;
        scheduler.cancel();
      }
      return { applied: true };
    }
    case "setMode": {
      // M24.4: the place in the note is kept across the change. It is read from the pane that shows now, the editor's when both do.
      const before = panes.dataset.mode;
      const line = before === "preview" ? lineAt(previewAnchors(preview), preview.scrollTop) : editorLine(view);
      if (before !== "preview" && message.mode === "preview") editorHadKeys = view.hasFocus;
      panes.dataset.mode = message.mode;
      if (message.mode === "split") scrollSync.alignAfterRender();
      // The preview alone has no editor to follow, so it is put at the line once it has drawn.
      if (before === "edit" && message.mode === "preview") keptLine = line;
      schedulePreview();
      if (before === "preview" && message.mode !== "preview") {
        const shown = revealCaret;
        const keys = revealCaret || editorHadKeys;
        revealCaret = false;
        // The editor was hidden, so it has to be laid out before it can be scrolled.
        requestAnimationFrame(() => {
          // A double-click in the preview asked for the caret. Any other way back shows where the preview was.
          if (shown) view.dispatch({ effects: EditorView.scrollIntoView(view.state.selection.main.head, { y: "center" }) });
          else if (line !== undefined) scrollEditorTo(view, line);
          if (keys) view.focus();
        });
      }
      return null;
    }
    case "runCommand":
      if (message.name === "outline") {
        openOutline(view);
        return null;
      }
      if (message.name === "find" || message.name === "findAndReplace") {
        openFind(view, message.name === "findAndReplace", message.text);
        return null;
      }
      if (message.name === "runQuery") {
        // With text, the block holding it, as native's memory probe asks. Without, the block at the caret.
        const at = message.text === undefined ? -1 : view.state.doc.toString().indexOf(message.text);
        if (at >= 0) view.dispatch({ selection: { anchor: at } });
        runSqlBlock(view);
        return null;
      }
      if (message.name === "insertTemplate") {
        insertTemplate(message.text ?? "");
        return null;
      }
      if (message.name === "insertAudio") {
        if (view.state.readOnly) throw new Error("runCommand insertAudio: the note is read-only");
        view.dispatch(insertAudioLink(view.state, current.id, message.text ?? ""));
        view.focus();
        return null;
      }
      if (message.name === "insertImage") {
        if (view.state.readOnly) throw new Error("runCommand insertImage: the note is read-only");
        view.dispatch(insertImageLink(view.state, current.id, message.text ?? ""));
        view.focus();
        return null;
      }
      if (message.name === "caret") {
        // The caret after the first place the text is written, as make shot CARET=<text> asks. A text the note lacks is an error and not a shot of the wrong place.
        const at = message.text === undefined || message.text === "" ? -1 : view.state.doc.toString().indexOf(message.text);
        if (at < 0) throw new Error(`runCommand caret: the note does not hold ${JSON.stringify(message.text ?? "")}`);
        view.dispatch({ selection: { anchor: at + (message.text ?? "").length }, scrollIntoView: true });
        return null;
      }
      if (hasEditorCommand(message.name)) {
        runEditorCommand(message.name, view);
        return null;
      }
      if (message.name !== "focus") throw new Error(`runCommand ${message.name} is not handled yet`);
      view.focus();
      return null;
    case "renderHTML":
      return renderDocument(current.id, view.state.doc.toString(), activeProfile, activeDirection);
    case "renderNote":
      // M24.281: another note of the folder, drawn in its own flavor, without touching the open one.
      // A section of the open note (M24.321) has no front matter, so it takes the open note's flavor.
      return renderDocument(message.id, message.text, profileOf(message.text, message.id === current.id ? activeProfile : fallbackProfile), message.id === current.id ? activeDirection : directionOfNote(message.text));
    case "transcript": {
      // The note the recording was linked in may have closed while it was read.
      const problem = message.id === current.id ? landTranscript(view, current.id, message.path, message.markdown) : "The transcript did not land, since another note is open now.";
      if (problem !== null) showToast(problem);
      return null;
    }
    case "taggedDocument":
      return renderTagged(message.id, message.text, profileOf(message.text, message.id === current.id ? activeProfile : fallbackProfile), message.css);
    case "renderDiagram":
      return exportedDiagram();
    case "markdownBundle":
      return markdownBundle(current.id, view.state.doc.toString(), activeProfile);
    case "backlinks":
      backlinks.set(message.id, current.id, message.notes, message.mentions);
      return null;
    case "insertText":
      if (message.id === current.id && !view.state.readOnly) view.dispatch(insertAtCaret(view.state, message.text));
      return null;
    case "chatText":
      chatPane.text(message.chat, message.text);
      return null;
    case "chatDone":
      chatPane.done(message.chat, message.finish, message.leftOut, message.notes, message.sources);
      return null;
    case "chatTools":
      chatPane.toolsFor(message.chat, message.tools);
      return null;
    case "chatToolAsk":
      chatPane.call(message.chat, { id: message.id, server: message.server, tool: message.tool, arguments: message.arguments, state: "asked" });
      return null;
    case "chatToolCall":
      chatPane.call(message.chat, { id: message.id, server: message.server, tool: message.tool, arguments: message.arguments, state: message.state, result: message.result });
      return null;
    case "chatSearch":
      chatPane.search(message.chat, { query: message.query, pages: message.pages, ...(message.problem === undefined ? {} : { problem: message.problem }) });
      return null;
    case "noteHealth":
      if (message.id === current.id) view.dispatch({ effects: setHealth.of({ id: message.id, issues: message.issues }) });
      return null;
    case "readBaseFilter":
      return savedFilter(message.text);
    case "calcDefinitions":
      configureAnswers({ definitions: message.text }, view);
      return null;
    case "formatBar":
      setFormatBar(view, message.ids);
      return null;
    case "macros":
      setMacros(message.list);
      return null;
    case "hooks":
      hooks.set(hooksFrom(message));
      return null;
    case "setPlugins": {
      const drawnBefore = drawnLanguages();
      plugins.set(message.plugins);
      setPluginCommands(message.plugins);
      forgetPluginBlocks();
      // A block keeps what it was drawn as while its text stays, so a change in what plugins draw draws the preview again.
      if (drawnLanguages() !== drawnBefore) {
        preview.replaceChildren();
        schedulePreview();
      }
      return null;
    }
    case "commands":
      setNativeCommands(message.list);
      view.dispatch({ effects: keySlot.reconfigure(keymapFor(resolved())) });
      return null;
    case "agentProposals":
      setProposals(message.list);
      showProposalsButton(message.list.length);
      return null;
    case "showAuthorship":
      authorshipShown = message.shown;
      view.dispatch({ effects: showAuthorship.of(message.shown) });
      return null;
    case "ownTheme":
      applyOwnTheme(message.css);
      return null;
    case "snippets": {
      const { snippets, notice } = snippetsFrom(message);
      userSnippets = snippets;
      if (notice !== undefined) showToast(notice);
      return null;
    }
    case "planSchemaRename":
      return { edits: planSchemaRename(message) };
    case "convertDocument":
      return convertDocument(message.html);
    case "schemaConfig": {
      const { config, notice } = schemaConfigFrom(message);
      setSchemaConfig(config, statedNaming(message.problem === undefined ? message.text : undefined));
      view.dispatch({ effects: abbreviationSettingsChanged.of(null) });
      if (notice !== undefined) showToast(notice);
      return null;
    }
    case "templates":
      userTemplates = message.list.map(({ name, text }) => ({ name, body: text }));
      setTemplateNames(allTemplates(userTemplates).map(({ name }) => name));
      view.dispatch({ effects: keySlot.reconfigure(keymapFor(resolved())) });
      return null;
    case "savedCommands":
      setSavedCommands(message.list);
      setCommandModels(message.models ?? []);
      view.dispatch({ effects: keySlot.reconfigure(keymapFor(resolved())) });
      return null;
    case "bindings":
      setUserBindings({ version: 1, bindings: message.bindings });
      view.dispatch({ effects: keySlot.reconfigure(keymapFor(resolved())) });
      return resolvedKeys();
    case "showShortcuts":
      toggleShortcutSheet(() => view.focus());
      return null;
    case "notesChanged":
      redrawBases();
      redrawEmbeds(preview, embedHost);
      void listNotes().then((ids) => tabRow.kept(new Set(ids)));
      referencePane.refresh();
      return null;
    case "closePalette":
      closePalette();
      return null;
    case "showPalette":
      showPalette();
      return null;
    case "setAI": {
      // A base's column menus show only with AI on, so they draw again when that changes (M41.12).
      const turned = aiEnabled() !== message.enabled;
      setAIEnabled(message.enabled);
      if (turned) redrawBases();
      setClaude(message.claude);
      chatPane.aiChanged();
      setCompletion(message.enabled && message.complete === true);
      view.dispatch({ effects: keySlot.reconfigure(keymapFor(resolved())) });
      return null;
    }
    case "aiText":
      if (!acrossText(message.run, message.text) && !askText(message.run, message.text)) view.dispatch({ effects: growProposal.of({ run: message.run, text: message.text }) });
      return null;
    case "aiDone":
      if (acrossDone(message.run, message.finish) || askDone(message.run, message.finish)) return null;
      void endRun(view, { run: message.run, finish: message.finish, ...(message.usage ? { usage: message.usage } : {}) });
      return null;
    case "setSettings": {
      const { settings } = message;
      setRunsCode(settings.runsCode ?? true);
      const root = document.documentElement;
      root.style.setProperty("--text-size", `${settings.fontSize}px`);
      if (settings.fontFamily === "system") delete root.dataset.font;
      else root.dataset.font = settings.fontFamily;
      if (settings.maxLineWidth === undefined) {
        delete root.dataset.lineWidth;
      } else {
        root.dataset.lineWidth = "";
        root.style.setProperty("--line-width", `${settings.maxLineWidth}ch`);
      }
      // Line height and paragraph spacing reach the editor and the preview as two custom properties (M17.3).
      root.style.setProperty("--line-height", String(settings.lineHeight));
      root.style.setProperty("--paragraph-space", String(settings.paragraphSpacing));
      const centre = settings.typewriter && !prefs.typewriter;
      prefs = { lineNumbers: settings.lineNumbers, spellCheck: settings.spellCheck, hideSyntax: settings.hideSyntax, editWithoutMarks: settings.editWithoutMarks ?? false, focusMode: settings.focusMode, typewriter: settings.typewriter, remoteImages: settings.remoteImages, sqlDialect: settings.sqlDialect, textDirection: settings.textDirection ?? "auto" };
      applyTheme(settings.theme ?? "standard");
      // Typewriter scrolling needs half the editor's height above the first line and below the last, by a rule in editor.css (M17.2).
      if (settings.typewriter) root.dataset.typewriter = "";
      else delete root.dataset.typewriter;
      // The footer goes with the dimmed lines, by a rule in editor.css (M17.1).
      if (settings.focusMode) root.dataset.focus = "";
      else delete root.dataset.focus;
      configureAnswers({ settings: { region: settings.region, format: { notation: settings.calcNotation, ...(settings.calcPlaces === undefined ? {} : { places: settings.calcPlaces }) } } }, view);
      const effects = [gutterSlot.reconfigure(gutterFor()), spellSlot.reconfigure(spellFor()), hideSlot.reconfigure(hideFor()), focusSlot.reconfigure(focusFor()), typewriterSlot.reconfigure(typewriterFor()), imageSlot.reconfigure(imagesFor()), sqlSlot.reconfigure(sqlFor())];
      fallbackProfile = settings.profile;
      const next = profileOf(view.state.doc.sliceString(0, 65536), fallbackProfile);
      if (next !== activeProfile) {
        activeProfile = next;
        effects.push(languageSlot.reconfigure(languageFor(next)));
      }
      const direction = directionOfNote(view.state.doc.toString());
      if (direction !== activeDirection) {
        activeDirection = direction;
        effects.push(directionSlot.reconfigure(noteDirection.of(direction)));
        showDirection();
      }
      // Turning it on puts the caret's line at the middle at once, without waiting for a key.
      if (centre) effects.push(EditorView.scrollIntoView(view.state.selection.main.head, { y: "center" }));
      view.dispatch({ effects });
      schedulePreview();
      view.requestMeasure();
      return null;
    }
    case "saveReport":
      if (flushed?.note.epoch === message.epoch && flushed.version === message.version) {
        flushed.note.inFlight -= 1;
        settle(flushed.note, flushed.version, flushed.before, message);
        flushed = undefined;
      }
      return null;
    default: {
      // Every message type has a case, so a new one fails the typecheck here.
      const unhandled: never = message;
      throw new Error(`${(unhandled as { type: string }).type} is not handled`);
    }
  }
});
