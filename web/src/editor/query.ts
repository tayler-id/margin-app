import type { Command, EditorView } from "@codemirror/view";
import type { QueryReply } from "../bridge/protocol";
import { connectionOf } from "../flavors/front-matter";
import { classify } from "../schema/classify";
import { planRun, sqlToRun, type QueryTarget } from "../schema/run-plan";
import { askToRun } from "./run-sheet";

export interface QueryHost {
  target(connection: string): Promise<QueryTarget | null>;
  run(connection: string, sql: string, confirmed: boolean): Promise<QueryReply>;
  notice(text: string): void;
  show(reply: QueryReply): void;
  focus(): void;
}

let host: QueryHost | undefined;

export function connectQuery(next: QueryHost): void {
  host = next;
}

async function runSql(note: string, sql: string, on: QueryHost): Promise<void> {
  const connection = connectionOf(note);
  if (!connection) return on.notice("Name a connection with connection: in this note's front matter.");
  const target = await on.target(connection);
  if (!target) return on.notice(`No connection named ${connection} on this Mac.`);
  const plan = planRun(classify(sql), target);
  if (plan.kind === "refused") return on.notice(plan.reason);
  const confirmed = plan.kind === "ask";
  if (plan.kind === "ask" && !(await askToRun(target, plan, on.focus))) return;
  on.show(await on.run(connection, sql, confirmed));
}

/**
 * ⌘⇧↩ in a ` ```sql ` block, and the block's Run button. The one place a statement starts, so
 * nothing runs on open, from the preview, or from an AI reply.
 */
export const runSqlBlock: Command = (view: EditorView) => {
  if (!host) return false;
  const { from, to } = view.state.selection.main;
  const note = view.state.doc.toString();
  const sql = sqlToRun(note, from, to);
  if (sql === undefined) return false;
  void runSql(note, sql, host);
  return true;
};
