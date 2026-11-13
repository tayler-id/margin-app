import { fencedBlocks } from "../blocks";
import type { Span } from "../model";
import type { LivePlan, ReviewFinding, ReviewRule, ReviewRuleId } from "./rule";
import { count } from "./walk";

type Fields = Record<string, unknown>;

/** One node of a plan, with where its type is written in the note, or its statement's place and its connection for a plan Margin fetched. */
interface PlanNode {
  readonly fields: Fields;
  readonly span: Span;
  readonly source?: string;
}

const isFields = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value);
const number = (value: unknown): number | undefined => (typeof value === "number" && Number.isFinite(value) ? value : undefined);
const string = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);
const rows = (value: number): string => `${count(value)} ${Math.round(value) === 1 ? "row" : "rows"}`;

/**
 * Every node of each plan pasted into a `json` block of the note (M23.3). A plan is known by its
 * shape, as `EXPLAIN (FORMAT JSON)` prints it: a list whose member holds a `Plan` with a
 * `Node Type`. Any other JSON is left alone.
 */
export function planNodes(note: string): PlanNode[] {
  return fencedBlocks(note, "json").flatMap(({ from, to }) => {
    const text = note.slice(from, to);
    const nodes = nodesIn(text);
    // PostgreSQL writes a node's type first and its children after it, so the nth type in the text is the nth node.
    const places = [...text.matchAll(/"Node Type"\s*:\s*"(?:[^"\\]|\\.)*"/g)];
    const firstLine = { from, to: from + (text.indexOf("\n") < 0 ? text.length : text.indexOf("\n")) };
    return nodes.map((fields, at) => {
      const place = places.length === nodes.length ? places[at] : undefined;
      return { fields, span: place ? { from: from + place.index, to: from + place.index + place[0].length } : firstLine };
    });
  });
}

/** Every node of the plans in a text, parent before child, or none when the text is no JSON or holds no plan. */
export function nodesIn(text: string): Fields[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return [];
  }
  const nodes: Fields[] = [];
  const walk = (node: Fields): void => {
    nodes.push(node);
    if (Array.isArray(node.Plans)) for (const child of node.Plans) if (isFields(child)) walk(child);
  };
  for (const top of Array.isArray(parsed) ? parsed : [parsed]) if (isFields(top) && isFields(top.Plan) && string(top.Plan["Node Type"]) !== undefined) walk(top.Plan);
  return nodes;
}

/** Every node of each plan a connection gave (M23.8). The plan is not in the note, so each node's place is the statement the plan is of. */
function liveNodes(plans: readonly LivePlan[] = []): PlanNode[] {
  return plans.flatMap(({ text, span, source }) => nodesIn(text).map((fields) => ({ fields, span, source })));
}

type Made = Pick<ReviewFinding, "severity" | "title">;

function planRule(id: ReviewRuleId, about: string, explanation: string, find: (fields: Fields, named: string) => Made | undefined): ReviewRule {
  return {
    id,
    category: "plans",
    evidence: "observed",
    about,
    explanation,
    run: ({ note, plans }) =>
      [...planNodes(note), ...liveNodes(plans)].flatMap(({ fields, span, source }) => {
        const relation = string(fields["Relation Name"]);
        const made = find(fields, `${string(fields["Node Type"]) ?? "A node"}${relation === undefined ? "" : ` on ${relation}`}`);
        return made ? [{ rule: id, category: "plans" as const, evidence: "observed" as const, explanation, span, ...(source === undefined ? {} : { source }), ...made }] : [];
      }),
  };
}

/** How far apart the planned and the real number of rows must be before the rule speaks. */
const farApart = 10;

export const planRowEstimate = planRule(
  "plan-row-estimate",
  "A node of a plan whose real number of rows is ten times the planned one or more, either way.",
  "The planner chose this plan for the number of rows it expected. When the real number is ten times off or more, the plan may be the wrong one for what happened. Two usual causes: the table's statistics are out of date, which ANALYZE renews, and two columns that move together are taken as if they did not, which CREATE STATISTICS tells the planner about.",
  (fields, named) => {
    const planned = number(fields["Plan Rows"]);
    const real = number(fields["Actual Rows"]);
    const loops = number(fields["Actual Loops"]);
    // A node the run never reached has no real number to compare.
    if (planned === undefined || real === undefined || loops === 0) return undefined;
    if (Math.max(planned, real) / Math.max(Math.min(planned, real), 1) < farApart) return undefined;
    return { severity: "warning", title: `${named} was planned for ${rows(planned)} and gave ${count(real)}${loops !== undefined && loops > 1 ? `, in each of ${count(loops)} loops` : ""}` };
  },
);

export const planSeqScanFilter = planRule(
  "plan-seq-scan-filter",
  "A sequential scan that filters the rows it reads.",
  "A sequential scan reads every row of the table, and its filter then drops the rows the query did not ask for. When it keeps few of many, an index on what the filter compares lets the database go to those rows. When it keeps most of them, the scan is the right plan and nothing needs to change.",
  (fields, named) => {
    const filter = string(fields.Filter);
    if (string(fields["Node Type"]) !== "Seq Scan" || filter === undefined) return undefined;
    const kept = number(fields["Actual Rows"]);
    const dropped = number(fields["Rows Removed by Filter"]);
    // A plan with no ANALYZE holds what was planned, so no row is counted.
    if (kept === undefined || dropped === undefined) return { severity: "info", title: `${named} reads every row and keeps those where ${filter}` };
    return { severity: "info", title: `${named} read ${rows(kept + dropped)} to keep ${count(kept)}` };
  },
);

export const planSortDisk = planRule(
  "plan-sort-disk",
  "A sort that did not fit in memory.",
  "A sort that does not fit in work_mem is written to temporary files and merged from them. Give the query fewer rows or narrower rows to sort, or give the session more work_mem for this query.",
  (fields, named) => {
    if (string(fields["Sort Space Type"]) !== "Disk") return undefined;
    const used = number(fields["Sort Space Used"]);
    return { severity: "warning", title: `${named} did not fit in memory and wrote ${used === undefined ? "its rows" : `${count(used)} kB`} to disk` };
  },
);
