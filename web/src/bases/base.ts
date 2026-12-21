import { load } from "js-yaml";
import type { BaseFilter, BaseFilterReply } from "../bridge/protocol";

export interface BaseView {
  type: "table" | "board";
  name: string;
  order: string[];
  groupBy?: string;
  limit?: number;
  /** The base's filter joined with the view's own. */
  filter: BaseFilter | null;
}

export interface Base {
  filter: BaseFilter | null;
  properties: Record<string, { displayName?: string }>;
  views: BaseView[];
  /** What the base holds that Margin keeps without reading, as the view names it. */
  unsupported: string[];
}

class Unreadable extends Error {}

const isMap = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** A filter as YAML writes it: a test string, or a one-key map of and, or or not to a list. */
function filterOf(raw: unknown): BaseFilter {
  if (typeof raw === "string") return { test: raw };
  if (isMap(raw)) {
    const [kind, ...extra] = Object.keys(raw);
    const list = kind === undefined ? undefined : raw[kind];
    if (extra.length === 0 && Array.isArray(list) && (kind === "and" || kind === "or" || kind === "not")) {
      const items = list.map(filterOf);
      return kind === "and" ? { and: items } : kind === "or" ? { or: items } : { not: items };
    }
  }
  throw new Unreadable("A filter is a test, or an and, or or not list of them.");
}

const joined = (base: BaseFilter | null, view: BaseFilter | null): BaseFilter | null => (base && view ? { and: [base, view] } : (base ?? view));

/**
 * A ` ```base ` block or `.base` file, in the subset of Obsidian's Bases syntax docs/bases.md lists
 * (D30). What Margin keeps without reading stays in the text and is named in `unsupported`.
 */
export function parseBase(yaml: string): { base: Base } | { problem: string } {
  let data: unknown;
  try {
    // js-yaml 5 refuses an empty document, and an empty base is a table of every note.
    data = yaml.trim() === "" ? {} : load(yaml);
  } catch (error) {
    return { problem: `This base does not parse: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}` };
  }
  if (data === null || data === undefined) data = {};
  if (!isMap(data)) return { problem: "A base is a map of filters, properties and views." };
  try {
    const filter = data.filters === undefined || data.filters === null ? null : filterOf(data.filters);
    const properties: Base["properties"] = {};
    if (isMap(data.properties)) {
      for (const [key, raw] of Object.entries(data.properties)) {
        properties[key] = isMap(raw) && typeof raw.displayName === "string" ? { displayName: raw.displayName } : {};
      }
    }
    const unsupported = ["formulas", "summaries"].filter((key) => data[key] !== undefined);
    const views: BaseView[] = [];
    for (const raw of Array.isArray(data.views) ? data.views : []) {
      if (!isMap(raw)) continue;
      const type = raw.type;
      const name = typeof raw.name === "string" ? raw.name : type === "board" ? "Board" : "Table";
      if (type !== "table" && type !== "board") {
        unsupported.push(`the ${typeof type === "string" ? type : "unnamed"} view ${name}`);
        continue;
      }
      const view: BaseView = { type, name, order: Array.isArray(raw.order) ? raw.order.filter((column): column is string => typeof column === "string") : ["file.name"], filter: joined(filter, raw.filters === undefined || raw.filters === null ? null : filterOf(raw.filters)) };
      const group = isMap(raw.groupBy) ? raw.groupBy.property : raw.groupBy;
      if (typeof group === "string") view.groupBy = group;
      if (typeof raw.limit === "number" && Number.isInteger(raw.limit) && raw.limit > 0) view.limit = raw.limit;
      views.push(view);
    }
    if (views.length === 0) views.push({ type: "table", name: "Table", order: ["file.name"], filter });
    return { base: { filter, properties, views, unsupported } };
  } catch (error) {
    if (error instanceof Unreadable) return { problem: error.message };
    throw error;
  }
}

/**
 * A base as a saved search (M28.8): the filter its first view shows, joined with the base's, none
 * when it shows every note, or why it does not parse. Native asks for this, as the page holds Margin's
 * one reading of a base.
 */
export function savedFilter(yaml: string): BaseFilterReply {
  const read = parseBase(yaml);
  if ("problem" in read) return { problem: read.problem };
  const filter = read.base.views[0]?.filter ?? read.base.filter;
  return filter ? { filter } : {};
}
