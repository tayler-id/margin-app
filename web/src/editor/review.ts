import { EditorSelection, type EditorState, Prec, StateEffect, StateField } from "@codemirror/state";
import { type Command, EditorView, getPanel, keymap, type Panel, showPanel } from "@codemirror/view";
import { protectedRanges } from "../ai/protect";
import { TargetProblem } from "../bridge/protocol";
import { connectionOf, frontMatterEnd } from "../flavors/front-matter";
import { classify } from "../schema/classify";
import { grammarsLoaded, grammarsWanted, loadGrammars } from "../schema/code/index";
import type { NamingConvention } from "../schema/config";
import { dismissEdit, fixPreview, statementOf } from "../schema/review/dismiss";
import { reviewExamples } from "../schema/review/examples";
import { reviewedNote, type Reviewed } from "../schema/review/index";
import { explainOf, placeOf, planFrom, readSizes, statementAt, type LivePlan, type ObservedSizes, type Rows } from "../schema/review/live";
import { reviewRows, type ReviewRow } from "../schema/review/rows";
import type { ReviewRuleId } from "../schema/review/rule";
import { planRun, type QueryTarget } from "../schema/run-plan";
import { type JumpRow, jumpListPanel } from "./list-panel";
import { askToRun } from "./run-sheet";
import { schemaFallback } from "./schema";

/** What the page gives Review: the names the folder's file states, the clipboard, a line for the user, and a question over the panel. */
export interface ReviewHost {
  naming(): Partial<NamingConvention>;
  copy(text: string): void;
  notice(text: string): void;
  /** Asks, and calls `answer` with what was typed. Either way it calls `back` once the question is gone. */
  ask(question: string, answer: (text: string) => void, back: () => void): void;
  /** Whether AI is on. With it off Review sends nothing and offers nothing that would. */
  ai(): boolean;
  /** A model's Markdown as sanitized HTML, as the preview would draw it (M23.7). */
  drawn(markdown: string): string;
  /** Asks a model about the selected SQL and a finding in it, and calls `done` with its whole answer (M23.7). */
  explain(view: EditorView, finding: string, span: { from: number; to: number }, done: (reply: string) => void): void;
  /** Asks a model to rewrite the selected SQL so a finding no longer holds, as a proposal over it. */
  propose(view: EditorView, finding: string, span: { from: number; to: number }): void;
  /** A connection of this Mac by the name a note gives it, or null when there is none (M23.8). */
  target(connection: string): Promise<QueryTarget | null>;
  /** Runs one statement on a connection. Unconfirmed, the connection is opened read-only. */
  run(connection: string, sql: string, confirmed: boolean): Promise<Rows & { failure?: string }>;
  /** Stops what a connection is running. Its reply still comes, and Review leaves it out. */
  cancel(connection: string): void;
  /** Takes a notice away if it still shows this text. */
  quiet(text: string): void;
  /** Gives the editor the keys back, after a sheet. */
  focus(): void;
}

let host: ReviewHost | undefined;

export function connectReview(to: ReviewHost): void {
  host = to;
}

/** The list is open, with its rows' explanations shown or not, and what a model said of the findings it was asked about. */
interface Reviewing {
  explaining: boolean;
  /** By the finding's rule and place. An edit moves the places, so it empties this. */
  answers: ReadonlyMap<string, string>;
}

// A fetched plan's findings all sit on its statement, so the place alone does not tell two of one rule apart.
const keyOf = ({ finding }: ReviewRow): string => `${finding.rule}@${finding.span.from}:${finding.title}`;
const noAnswers: ReadonlyMap<string, string> = new Map();
/**
 * What a model is told of a finding: its title, and its rule's own words. A title can name a
 * table of another statement, or what a database gave, so in a note that protects any passage the
 * title stays and only the rule's words go with the statement.
 */
const told = (state: EditorState, { finding }: ReviewRow): string => (protectedRanges(state.doc.toString()).length > 0 ? finding.explanation : `${finding.title}. ${finding.explanation}`);

const setReview = StateEffect.define<Reviewing | null>();

const reviewField = StateField.define<Reviewing | null>({
  create: () => null,
  update(value, transaction) {
    let next = value && transaction.docChanged && value.answers.size > 0 ? { ...value, answers: noAnswers } : value;
    for (const effect of transaction.effects) if (effect.is(setReview)) next = effect.value;
    return next;
  },
  provide: (field) => showPanel.from(field, (open) => (open ? createList : null)),
});

const setSizes = StateEffect.define<{ sizes: ObservedSizes; connection: string }>();
const addPlan = StateEffect.define<{ plan: LivePlan; connection: string }>();

/** What the note's connection gave Review (M23.8): its tables' rows, and plans of its statements. It is kept beside the note, outlives the list, and is never written into the file. */
interface FromConnection {
  readonly observed?: ObservedSizes;
  readonly plans: readonly LivePlan[];
  /** The connection the note named when they came, and where its front matter ends, which an edit has to reach to name another. */
  readonly connection?: string;
  readonly head: number;
}

const nothingLive: FromConnection = { plans: [], head: 0 };

const liveField = StateField.define<FromConnection>({
  create: () => nothingLive,
  update(value, transaction) {
    let next = value;
    if (transaction.docChanged && value.connection !== undefined && transaction.changes.touchesRange(0, value.head)) {
      const note = transaction.state.doc.toString();
      // What one connection gave says nothing of another's tables (M23-P3.7).
      next = connectionOf(note) === value.connection ? { ...next, head: frontMatterEnd(note) } : nothingLive;
    }
    if (transaction.docChanged && next.plans.length > 0) {
      // A plan is of its statement as it was sent. It moves with the statement, and goes when the statement's text changes.
      const plans = value.plans.flatMap((plan) => {
        const from = transaction.changes.mapPos(plan.span.from, 1);
        const to = transaction.changes.mapPos(plan.span.to, -1);
        return from < to && transaction.state.sliceDoc(from, to) === plan.sql ? [{ ...plan, span: { from, to } }] : [];
      });
      next = { ...next, plans };
    }
    for (const effect of transaction.effects) {
      if (!effect.is(setSizes) && !effect.is(addPlan)) continue;
      const head = frontMatterEnd(transaction.state.doc.toString());
      if (effect.is(setSizes)) next = { ...next, observed: effect.value.sizes, connection: effect.value.connection, head };
      // A statement has one plan, its newest.
      else next = { ...next, plans: [...next.plans.filter(({ span }) => span.from !== effect.value.plan.span.from), effect.value.plan], connection: effect.value.connection, head };
    }
    return next;
  },
});

/** One object for each note's state. A reply that comes after the user opened another note finds another, and goes nowhere. */
const noteOf = StateField.define<object>({ create: () => ({}), update: (value) => value });

type Row = JumpRow & ReviewRow;

/** A rule's explanation and its example, as the chosen row shows them under itself, and under them what a model said, marked as its. */
function explained({ finding }: ReviewRow, answer: string | undefined): Node {
  const box = document.createElement("div");
  box.className = "cm-review-explain";
  const words = document.createElement("p");
  words.textContent = finding.explanation;
  const example = document.createElement("pre");
  example.textContent = reviewExamples[finding.rule].text;
  box.append(words, example);
  if (answer !== undefined) {
    const said = document.createElement("div");
    said.className = "cm-review-ai";
    const kicker = document.createElement("div");
    kicker.className = "cm-list-kicker";
    kicker.textContent = "AI";
    // A model writes Markdown, so the answer is drawn as the preview would draw it, sanitized (M23.7).
    const text = document.createElement("div");
    text.className = "cm-review-ai-text";
    text.innerHTML = host?.drawn(answer) ?? "";
    said.append(kicker, text);
    box.append(said);
  }
  return box;
}

/** A finding's fix as the lines it touches, before and after it is made (M23.6). */
function fixShown(note: string, { finding }: ReviewRow): Node {
  const box = document.createElement("div");
  box.className = "cm-review-fix";
  const { before, after } = fixPreview(note, finding.fix ?? []);
  for (const [word, text, name] of [
    ["Before", before, "cm-review-before"],
    ["After", after, "cm-review-after"],
  ] as const) {
    const kicker = document.createElement("div");
    kicker.className = "cm-list-kicker";
    kicker.textContent = word;
    const lines = document.createElement("pre");
    lines.className = name;
    lines.textContent = text;
    box.append(kicker, lines);
  }
  return box;
}

/** Tells the open list that a grammar arrived, so it reads the note again with that block's strings. */
const grammarArrived = StateEffect.define<null>();
let redraw: (() => void) | undefined;

/**
 * Loads the grammars the note's code blocks need and have not got (M36.6). Nothing loads for a note
 * without such a block, and the list draws again once they come.
 */
function loadWanted(note: string): void {
  const wanted = grammarsWanted(note);
  if (wanted.length === 0) return;
  loadGrammars(wanted).then(
    () => redraw?.(),
    () => host?.notice("Margin could not load what reads SQL in code blocks, so Review left their strings out."),
  );
}

/** The note as Review reads it. The list asks for its rows and for its last line at each drawing, and both come from one reading. */
let read: { state: EditorState; naming: Partial<NamingConvention>; live: FromConnection; grammars: number; reviewed: Reviewed } | undefined;
function reviewedOf(state: EditorState): Reviewed {
  // The folder's naming can change under a note that does not, and the page holds a new object when it does. So does what the connection gave.
  const naming = host?.naming() ?? {};
  const live = state.field(liveField);
  const grammars = grammarsLoaded();
  if (read?.state.doc !== state.doc || read.naming !== naming || read.live !== live || read.grammars !== grammars) {
    const note = state.doc.toString();
    loadWanted(note);
    read = { state, naming, live, grammars, reviewed: reviewedNote(note, schemaFallback(state), naming, live) };
  }
  return read.reviewed;
}

/** The two findings that go by a table's size, which Read Sizes can settle. */
const sizeRules: ReadonlySet<ReviewRuleId> = new Set<ReviewRuleId>(["foreign-key-no-index", "filter-no-index"]);
const nothingRaised = "Review found nothing to raise in this note.";

/** The list's last line: what the note's comments dismiss, and where the table sizes are from when a connection gave them. */
function lastLine(state: EditorState): string {
  const { findings, dismissed, unended } = reviewedOf(state);
  const sizes = state.field(liveField).observed;
  const dismissal = dismissed === 0 ? "" : dismissed === 1 ? "1 finding is dismissed by a comment in this note." : `${dismissed} findings are dismissed by comments in this note.`;
  const without = sizes && sizes.without.length > 0 ? ` It gave none for ${new Intl.ListFormat("en-US").format(sizes.without)}.` : "";
  const from = sizes ? `Table sizes are from ${sizes.source}.${without}` : "";
  // Two statements read as one raise nothing of their own, so the list says why (M23-P3.8).
  const runOn = unended === undefined ? "" : `The statement on line ${unended} runs into the next for want of a semicolon, so Review read the two as one.`;
  const told = [dismissal, from, runOn].filter((part) => part !== "");
  // This line takes the place of the empty list's own sentence, so it says that too when nothing was dismissed.
  return [findings.length === 0 && dismissed === 0 && told.length > 0 ? nothingRaised : "", ...told].filter((part) => part !== "").join(" ");
}

/** The row Run Plan just brought, which the list chooses when it next draws. */
let arrived: { source: string; from: number } | undefined;

/** The note's findings as the list's rows. They are found again from the text each time, so the list follows every edit. */
function rowsOf(state: EditorState): Row[] {
  const note = state.doc.toString();
  const { explaining = false, answers = noAnswers } = state.field(reviewField) ?? {};
  return reviewRows(note, reviewedOf(state).findings).map((row) => {
    const parts = [...(row.finding.fix ? [() => fixShown(note, row)] : []), ...(explaining ? [() => explained(row, answers.get(keyOf(row)))] : [])];
    if (parts.length === 0) return row;
    return {
      ...row,
      below: () => {
        const box = document.createElement("div");
        box.className = "cm-review-below";
        box.append(...parts.map((part) => part()));
        return box;
      },
    };
  });
}

function createList(view: EditorView): Panel {
  const close = (): void => {
    // Esc in the list stops a read the list is waiting on, as the toast says.
    stopAsking();
    view.dispatch({ effects: setReview.of(null) });
    view.focus();
  };
  redraw = () => {
    if (view.state.field(reviewField, false)) view.dispatch({ effects: grammarArrived.of(null) });
  };
  const panel = jumpListPanel<Row>(view, {
    placeholder: "Filter findings",
    label: "Review",
    rows: rowsOf,
    none: nothingRaised,
    noMatch: "No matching findings",
    // A finding a comment dismisses is not shown, and the list says that there is one.
    note: lastLine,
    choose: (rows) => {
      const wanted = arrived;
      arrived = undefined;
      const at = wanted ? rows.findIndex(({ finding }) => finding.source === wanted.source && finding.span.from === wanted.from) : -1;
      return at < 0 ? undefined : at;
    },
    jump: ({ finding: { span } }) => {
      view.dispatch({ selection: EditorSelection.range(span.from, span.to), effects: [setReview.of(null), EditorView.scrollIntoView(span.from, { y: "center" })] });
      view.focus();
    },
    close,
    // The folder's naming changes under a note that does not, and the list is told by what it last read with.
    stale: (update) =>
      update.startState.field(reviewField) !== update.state.field(reviewField) ||
      update.startState.field(liveField) !== update.state.field(liveField) ||
      (host !== undefined && read !== undefined && read.naming !== host.naming()) ||
      update.transactions.some((transaction) => transaction.effects.some((effect) => effect.is(grammarArrived))),
    actions: [
      {
        label: "Explain",
        keys: "⌥↩",
        pressed: (event) => event.key === "Enter" && event.altKey && !event.metaKey && !event.ctrlKey,
        offered: () => true,
        run: (row) => {
          const { explaining = false, answers = noAnswers } = view.state.field(reviewField) ?? {};
          view.dispatch({ effects: setReview.of({ explaining: !explaining, answers }) });
          // With AI on, opening it asks a model about this finding, once. The statement is selected, since that is what goes.
          // A read-only note has no AI anywhere in Margin, so it has none here.
          const statement = statementOf(reviewedOf(view.state).model, row.finding);
          if (explaining || !host?.ai() || view.state.readOnly || !statement || answers.has(keyOf(row))) return;
          // The run's box hangs under the statement, with its Stop and with Claude's question, so the statement comes into view.
          view.dispatch({ selection: EditorSelection.range(statement.span.from, statement.span.to), effects: EditorView.scrollIntoView(statement.span.to, { y: "center" }) });
          const asked = view.state.doc;
          host.explain(view, told(view.state, row), statement.span, (reply) => {
            const said = reply.trim();
            const now = view.state.field(reviewField);
            // The answer is about the statement as it was sent, and its row is found by where the finding was.
            const moved = view.state.doc !== asked;
            if (said === "") host?.notice("The model gave no answer.");
            else if (moved) host?.notice("The note changed meanwhile, so the answer was left out. Run Explain again.");
            if (said === "" || moved || !now) return;
            view.dispatch({ effects: setReview.of({ ...now, answers: new Map([...now.answers, [keyOf(row), said]]) }) });
            // The rule's words and example can fill the list, and the answer comes after them.
            view.dom.querySelector(".cm-review-ai")?.scrollIntoView({ block: "nearest" });
          });
        },
      },
      {
        label: "Copy Check",
        keys: "⇧⌘C",
        pressed: (event) => event.key.toLowerCase() === "c" && event.metaKey && event.shiftKey && !event.altKey,
        offered: ({ finding }) => finding.check !== undefined,
        run: ({ finding }) => {
          if (finding.check === undefined || !host) return;
          host.copy(finding.check);
          host.notice("Copied the check query.");
        },
      },
      {
        label: "Apply Fix",
        keys: "\u2318\u21a9",
        pressed: (event) => event.key === "Enter" && event.metaKey && !event.altKey && !event.shiftKey,
        offered: ({ finding }) => finding.fix !== undefined && !view.state.readOnly,
        // One transaction, so one \u2318Z takes the whole fix back.
        run: ({ finding }) => view.dispatch({ changes: (finding.fix ?? []).map(({ from, to, insert }) => ({ from, to, insert })), userEvent: "input.review" }),
      },
      {
        label: "Dismiss",
        keys: "\u2318D",
        pressed: (event) => event.key.toLowerCase() === "d" && event.metaKey && !event.altKey && !event.shiftKey,
        // A finding in a plan pasted into the note is in no statement, and a SQL comment has no place in json.
        offered: ({ finding }) => !view.state.readOnly && finding.outsideSql !== true && statementOf(reviewedOf(view.state).model, finding) !== undefined,
        run: ({ finding }) => {
          const asked = view.state;
          const back = (): void => panel.dom.querySelector("input")?.focus();
          host?.ask(
            "Why is this finding fine here?",
            (reason) => {
              // The note is the one the question was asked about, or the finding may sit elsewhere by now.
              const edit = view.state.doc === asked.doc ? dismissEdit(asked.doc.toString(), reviewedOf(asked).model, finding, reason) : undefined;
              if (edit) view.dispatch({ changes: edit, userEvent: "input.review" });
            },
            back,
          );
        },
      },
      {
        label: "Read Sizes",
        keys: "⌥⌘S",
        // Option changes the letter a key types, so the key is known by its place.
        pressed: (event) => event.code === "KeyS" && event.altKey && event.metaKey && !event.shiftKey,
        // For a finding that goes by its table's size, in a note that names where to ask.
        offered: ({ finding }) => sizeRules.has(finding.rule) && connectionOf(view.state.doc.toString()) !== undefined,
        run: () => void sizesFor(view),
      },
      {
        label: "Propose Fix",
        keys: "⇧⌘↩",
        pressed: (event) => event.key === "Enter" && event.metaKey && event.shiftKey && !event.altKey,
        // A model rewrites a statement, so there must be one, and AI must be on.
        offered: ({ finding }) => (host?.ai() ?? false) && !view.state.readOnly && finding.outsideSql !== true && statementOf(reviewedOf(view.state).model, finding) !== undefined,
        run: (row) => {
          const statement = statementOf(reviewedOf(view.state).model, row.finding);
          if (!statement || !host) return;
          // The proposal is M25's, over the statement in the note, so the list gives way to it.
          view.dispatch({ selection: EditorSelection.range(statement.span.from, statement.span.to), effects: [setReview.of(null), EditorView.scrollIntoView(statement.span.from, { y: "center" })] });
          view.focus();
          host.propose(view, told(view.state, row), statement.span);
        },
      },
    ],
  });
  // A finding takes two lines, so this list is given room for more of them than a list of headings.
  panel.dom.classList.add("cm-review");
  return panel;
}

/** The read Review is waiting on, which Esc stops (M23.8). */
let asking: { connection: string; stopped: boolean } | undefined;

/** What a read gave is of its connection's tables, and is left out when the note names another by the time it comes. */
const changedConnection = (source: string): string => `The note's connection changed meanwhile, so what ${source} gave was left out.`;

/** Sends a read and says so. Undefined when Esc stopped it, since its reply is then left out. */
async function asked<T>(on: ReviewHost, connection: string, said: string, read: (stopped: () => boolean) => Promise<T>): Promise<T | undefined> {
  const ask = { connection, stopped: false };
  asking = ask;
  on.notice(said);
  try {
    const reply = await read(() => ask.stopped);
    return ask.stopped ? undefined : reply;
  } finally {
    if (asking === ask) asking = undefined;
    if (!ask.stopped) on.quiet(said);
  }
}

function stopAsking(): boolean {
  if (!asking || !host) return false;
  asking.stopped = true;
  host.cancel(asking.connection);
  asking = undefined;
  host.notice("Stopped.");
  return true;
}

export const review = [reviewField, liveField, noteOf, Prec.highest(keymap.of([{ key: "Escape", run: stopAsking }]))];

function openList(view: EditorView): void {
  if (!view.state.field(reviewField)) view.dispatch({ effects: setReview.of({ explaining: false, answers: noAnswers }) });
  getPanel(view, createList)?.dom.querySelector("input")?.focus();
}

/** Review (M23.5): opens the list of what the review rules find in this note, or closes it when it is open. */
export const reviewSchemaNote: Command = (view) => {
  const open = view.state.field(reviewField, false);
  if (open === undefined) return false;
  view.dispatch({ effects: setReview.of(open ? null : { explaining: false, answers: noAnswers }) });
  if (open) view.focus();
  else getPanel(view, createList)?.dom.querySelector("input")?.focus();
  return true;
};

const unread: Rows & { failure: string } = { columns: [], rows: [], failure: "Margin could not read from this connection." };
const engines: Readonly<Record<string, string>> = { sqlite: "SQLite", postgresql: "PostgreSQL", mysql: "MySQL" };

/** The connection the note names, as this Mac holds it, or a line for the user that says what is missing. */
async function reach(note: string, on: ReviewHost): Promise<{ connection: string; target: QueryTarget } | undefined> {
  const connection = connectionOf(note);
  if (!connection) {
    on.notice("Name a connection with connection: in this note's front matter.");
    return undefined;
  }
  let target: QueryTarget | null;
  try {
    target = await on.target(connection);
  } catch (error) {
    on.notice(error instanceof TargetProblem ? error.message : unread.failure);
    return undefined;
  }
  if (!target) {
    on.notice(`No connection named ${connection} on this Mac.`);
    return undefined;
  }
  return { connection, target };
}

async function sizesFor(view: EditorView): Promise<void> {
  const on = host;
  if (!on) return;
  const state = view.state;
  const note = state.doc.toString();
  const reached = await reach(note, on);
  if (!reached) return;
  const { connection, target } = reached;
  // Each statement goes unconfirmed, so the connection is opened read-only whatever it allows.
  // SQLite's sizes take two statements, and a stopped read sends no second.
  const sizes = await asked(on, connection, `Reading table sizes from ${target.name}. Esc stops it.`, (stopped) =>
    readSizes(target.engine, note, [...reviewedOf(state).model.tables.values()], target.name, (sql) => (stopped() ? Promise.resolve(unread) : on.run(connection, sql, false).catch(() => unread))),
  );
  if (sizes === undefined || view.state.field(noteOf, false) !== state.field(noteOf)) return;
  if ("problem" in sizes) return on.notice(sizes.problem);
  if (connectionOf(view.state.doc.toString()) !== connection) return on.notice(changedConnection(target.name));
  view.dispatch({ effects: setSizes.of({ sizes, connection }) });
  openList(view);
}

/**
 * Read Table Sizes (M23.8): asks the note's connection for the rows of the note's tables, and
 * Review then goes by those in place of the note's `workload:`. Nothing asks before this runs.
 */
export const readTableSizes: Command = (view) => {
  if (!host || view.state.field(reviewField, false) === undefined) return false;
  void sizesFor(view);
  return true;
};

async function planFor(view: EditorView, analyze: boolean): Promise<void> {
  const on = host;
  if (!on) return;
  const state = view.state;
  const note = state.doc.toString();
  const { from, to } = state.selection.main;
  const found = statementAt(note, schemaFallback(state), from, to);
  if ("problem" in found) return on.notice(found.problem);
  const reached = await reach(note, on);
  if (!reached) return;
  const { connection, target } = reached;
  if (target.engine !== "postgresql") return on.notice(`Run Plan reads PostgreSQL's plans, and ${target.name} is ${engines[target.engine] ?? target.engine}.`);
  const sql = note.slice(found.span.from, found.span.to);
  const explain = explainOf(sql, analyze);
  // A plain EXPLAIN runs nothing. EXPLAIN ANALYZE runs the statement, so it asks as the statement itself would (SPEC "Databases").
  const run = planRun(classify(explain), target);
  if (run.kind === "refused") return on.notice(run.reason);
  if (run.kind === "ask" && !(await askToRun(target, run, on.focus))) return;
  const reply = await asked(on, connection, `Asking ${target.name} for the plan. Esc stops it.`, () => on.run(connection, explain, run.kind === "ask").catch(() => unread));
  if (reply === undefined || view.state.field(noteOf, false) !== state.field(noteOf)) return;
  if (reply.failure !== undefined) return on.notice(reply.failure);
  const text = planFrom(reply);
  if (text === undefined) return on.notice(`${target.name} gave no plan for this statement.`);
  const now = view.state.doc.toString();
  if (connectionOf(now) !== connection) return on.notice(changedConnection(target.name));
  // The plan is of the statement as it was sent. An edit elsewhere moves it, and an edit in it leaves the plan of text that is gone (M23-P3.7).
  const span = placeOf(now, sql, found.span.from);
  if (span === undefined) return on.notice("The statement changed meanwhile, so the plan was left out. Run Plan again.");
  arrived = { source: target.name, from: span.from };
  view.dispatch({ effects: addPlan.of({ plan: { text, sql, span, source: target.name }, connection }) });
  if (!reviewedOf(view.state).findings.some(({ source, span: at }) => source === target.name && at.from === span.from)) {
    arrived = undefined;
    return on.notice(`The plan from ${target.name} raised nothing.`);
  }
  openList(view);
}

/**
 * Run Plan (M23.8): asks the note's PostgreSQL connection for the plan of the statement at the
 * caret, and the plan rules read it. The plan is kept with its statement and not written into the note.
 */
export const runPlan: Command = (view) => {
  if (!host || view.state.field(reviewField, false) === undefined) return false;
  void planFor(view, false);
  return true;
};

/** Run Plan with ANALYZE: the same, with the statement run so the plan holds what happened. */
export const runPlanAnalyze: Command = (view) => {
  if (!host || view.state.field(reviewField, false) === undefined) return false;
  void planFor(view, true);
  return true;
};
