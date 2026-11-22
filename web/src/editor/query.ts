import type { Command, EditorView } from "@codemirror/view";
import { TargetProblem, type QueryReply } from "../bridge/protocol";
import { sqlBlocks } from "../schema/blocks";
import { connectionOf } from "../flavors/front-matter";
import { classify } from "../schema/classify";
import { planRun, sqlToRun, type QueryTarget } from "../schema/run-plan";
import { finishResult, startResult } from "./query-results";
import { askToRun } from "./run-sheet";
import { runCodeBlock } from "./code-run";
import { runsCode } from "./device";

export interface QueryHost {
  target(connection: string): Promise<QueryTarget | null>;
  run(connection: string, sql: string, confirmed: boolean): Promise<QueryReply>;
  notice(text: string): void;
  focus(): void;
}

let host: QueryHost | undefined;

export function connectQuery(next: QueryHost): void {
  host = next;
}

const couldNot = "Margin could not run this.";

async function runSql(view: EditorView, note: string, sql: string, caret: number, on: QueryHost): Promise<void> {
  const connection = connectionOf(note);
  if (!connection) return on.notice("Name a connection with connection: in this note's front matter.");
  let target: QueryTarget | null;
  try {
    target = await on.target(connection);
  } catch (error) {
    return on.notice(error instanceof TargetProblem ? error.message : couldNot);
  }
  if (!target) return on.notice(`No connection named ${connection} on this Mac.`);
  const plan = planRun(classify(sql), target);
  if (plan.kind === "refused") return on.notice(plan.reason);
  const confirmed = plan.kind === "ask";
  if (plan.kind === "ask" && !(await askToRun(target, plan, on.focus))) return;
  const block = sqlBlocks(note).find(({ from, to }) => from <= caret && caret <= to);
  if (!block) return;
  // Under the closing fence, or at the end of a note whose block never closes.
  const id = startResult(view, view.state.doc.lineAt(Math.min(block.to, view.state.doc.length)).to, block.from, connection);
  // A dropped bridge or a reply that fails to decode would otherwise leave the widget on Running.
  finishResult(view, id, await on.run(connection, sql, confirmed).catch((): QueryReply => ({ columns: [], rows: [], truncated: false, failure: couldNot })));
}

/**
 * ⌘⇧↩ in a ` ```sql ` block, and the block's Run button. The one place a statement starts, so
 * nothing runs on open, from the preview, or from an AI reply. In a code block it runs the code.
 */
export const runSqlBlock: Command = (view: EditorView) => {
  if (!host || !runsCode()) return false;
  const { from, to } = view.state.selection.main;
  const note = view.state.doc.toString();
  const sql = sqlToRun(note, from, to);
  // One key runs either kind of block (M35.3).
  if (sql === undefined) return runCodeBlock(view);
  void runSql(view, note, sql, from, host);
  return true;
};
