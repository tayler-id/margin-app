/** A task's priority, in the Obsidian Tasks plugin's five steps (M24.50). */
export type Priority = "highest" | "high" | "medium" | "low" | "lowest";

/** What a task's line says beside its words, in the Tasks plugin's emoji or Dataview form. */
export interface TaskFields {
  words: string;
  due?: string;
  priority?: Priority;
  owner?: string;
}

const emojiPriorities: readonly [string, Priority][] = [
  ["🔺", "highest"],
  ["⏫", "high"],
  ["🔼", "medium"],
  ["🔽", "low"],
  ["⏬", "lowest"],
];
const priorities = new Set<string>(["highest", "high", "medium", "low", "lowest"]);

/** Whether `date`, written YYYY-MM-DD, is a day of the calendar. */
function isDay(date: string): boolean {
  const [year = 0, month = 0, day = 0] = date.split("-").map(Number);
  const at = new Date(Date.UTC(year, month - 1, day));
  return at.getUTCFullYear() === year && at.getUTCMonth() === month - 1 && at.getUTCDate() === day;
}

/**
 * The task's due date, priority and owner, and its words without them. The Tasks plugin writes a
 * due date as `📅 2026-11-20` and a priority as one of its five emoji, and its Dataview form as
 * `[due:: 2026-11-20]` and `[priority:: high]`, in square or round brackets. An owner is
 * `[owner:: Ada]`, a Dataview field of Margin's. A date that is no day of the calendar stays in
 * the words.
 */
export function taskFields(text: string): TaskFields {
  const fields: TaskFields = { words: text };
  let words = text;
  const take = (pattern: RegExp, use: (value: string) => boolean) => {
    words = words.replace(pattern, (whole, value: string) => (use(value.trim()) ? " " : whole));
  };
  const due = (date: string) => {
    if (!isDay(date)) return false;
    fields.due = date;
    return true;
  };
  const priority = (value: string) => {
    const named = value.toLowerCase();
    if (!priorities.has(named)) return false;
    fields.priority = named as Priority;
    return true;
  };
  take(/📅\s*(\d{4}-\d{2}-\d{2})/gu, due);
  take(/[[(]due::\s*(\d{4}-\d{2}-\d{2})\s*[\])]/g, due);
  take(/[[(]priority::\s*([a-z]+)\s*[\])]/gi, priority);
  take(/[[(]owner::\s*([^\])]+?)\s*[\])]/g, (owner) => {
    fields.owner = owner;
    return true;
  });
  for (const [emoji, named] of emojiPriorities) take(new RegExp(`(${emoji})\\uFE0F?`, "gu"), () => priority(named));
  fields.words = words.replace(/\s+/g, " ").trim();
  return fields;
}

/** Whether the task was due before `today`, written YYYY-MM-DD. A task due today is not late yet. */
export function isOverdue(fields: TaskFields, today: string): boolean {
  return fields.due !== undefined && fields.due < today;
}

/** The line under a task: its heading, then its due date, priority and owner, each when it has one. */
export function fieldSummary(fields: TaskFields, heading?: string): string {
  return [heading, fields.due && `due ${fields.due}`, fields.priority && `${fields.priority} priority`, fields.owner].filter((part) => part !== undefined && part !== "").join(" · ");
}

/**
 * Whether the filter's words pick this task by its fields: `overdue` keeps the tasks due before
 * today, and `owner:ada` those whose owner starts with ada, ignoring case. Undefined for any other
 * words, which the list matches against the task's words.
 */
export function taskMatches(fields: TaskFields, query: string, today: string): boolean | undefined {
  const asked = query.trim().toLowerCase();
  if (asked === "overdue") return isOverdue(fields, today);
  const owner = /^owner:\s*(.+)$/.exec(asked)?.[1];
  if (owner !== undefined) return fields.owner?.toLowerCase().startsWith(owner) ?? false;
  return undefined;
}

/** Today's date where the Mac is, written YYYY-MM-DD. */
export function today(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
