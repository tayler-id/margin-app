import { load } from "js-yaml";
import type { MarkdownIt, StateBlock } from "markdown-it";
import { profileNames, type ProfileName } from "./names";
import { dialectName, parseDialect, type Dialect } from "../schema/dialects";
import type { TextDirection } from "../bridge/protocol";

const fence = /^(---|\+\+\+)[ \t]*\r?\n([\s\S]*?)\r?\n\1[ \t]*(?:\r?\n|$)/;

/** The front matter at the very top of a note: YAML between `---` lines or TOML between `+++` lines. */
function split(text: string): { kind: "yaml" | "toml"; body: string } | null {
  const match = fence.exec(text);
  if (!match) return null;
  return { kind: match[1] === "---" ? "yaml" : "toml", body: match[2] ?? "" };
}

/** A note's front matter as written, for a reader of one of its keys that lives elsewhere. */
export function frontMatterOf(text: string): { kind: "yaml" | "toml"; body: string } | null {
  return split(text);
}

/** Where the front matter at the top of a note ends, or 0 when it has none. */
export function frontMatterEnd(text: string): number {
  return fence.exec(text)?.[0].length ?? 0;
}

/** The profile a note's front matter names with `flavor:`, or `fallback` when it names none Margin knows. */
export function profileOf(text: string, fallback: ProfileName): ProfileName {
  const front = split(text);
  if (!front) return fallback;
  let flavor: unknown;
  if (front.kind === "yaml") {
    try {
      const data = load(front.body);
      flavor = typeof data === "object" && data !== null ? (data as Record<string, unknown>).flavor : undefined;
    } catch {
      return fallback;
    }
  } else {
    flavor = /^flavor[ \t]*=[ \t]*["']?([A-Za-z]+)["']?[ \t]*$/m.exec(front.body)?.[1];
  }
  const name = typeof flavor === "string" ? flavor.toLowerCase() : "";
  return (profileNames as readonly string[]).includes(name) ? (name as ProfileName) : fallback;
}

/** The note's SQL dialect, from `sql: postgresql 16`. */
export function sqlOf(text: string, fallback: Dialect): { dialect: Dialect; problem?: string } {
  const front = split(text);
  if (!front) return { dialect: fallback };
  let value: unknown;
  if (front.kind === "yaml") {
    try {
      const data = load(front.body);
      value = typeof data === "object" && data !== null ? (data as Record<string, unknown>).sql : undefined;
    } catch {
      return { dialect: fallback };
    }
  } else {
    value = /^sql[ \t]*=[ \t]*["']?([^"'\n]+?)["']?[ \t]*$/m.exec(front.body)?.[1];
  }
  if (value === undefined || value === null) return { dialect: fallback };
  const found = typeof value === "string" ? parseDialect(value) : undefined;
  if (found) return { dialect: found };
  return { dialect: fallback, problem: `Margin does not know the SQL dialect "${String(value)}", so it checks this note as ${dialectName(fallback)}.` };
}

/** The connection a note names with `connection: staging`, which means something only on this Mac. */
export function connectionOf(text: string): string | undefined {
  const front = split(text);
  if (!front) return undefined;
  if (front.kind === "toml") return /^connection[ \t]*=[ \t]*["']([^"'\n]+)["'][ \t]*$/m.exec(front.body)?.[1];
  try {
    const data = load(front.body);
    const value = typeof data === "object" && data !== null ? (data as Record<string, unknown>).connection : undefined;
    return typeof value === "string" ? value : undefined;
  } catch {
    return undefined;
  }
}

/** Whether the note's front matter says `calc: true`, which makes the whole note a calculation sheet. */
export function calcOf(text: string): boolean {
  const front = split(text);
  if (!front) return false;
  if (front.kind === "toml") return /^calc[ \t]*=[ \t]*true[ \t]*$/m.test(front.body);
  try {
    const data = load(front.body);
    return typeof data === "object" && data !== null && (data as Record<string, unknown>).calc === true;
  } catch {
    return false;
  }
}

/** The heading level a note's `headingDivider` names for Start Presentation (M24.34), as Marpit writes that directive. */
export function headingDividerOf(text: string): number | undefined {
  const front = split(text);
  if (!front) return undefined;
  let value: unknown;
  if (front.kind === "toml") {
    value = Number(/^headingDivider[ \t]*=[ \t]*(\d+)[ \t]*$/m.exec(front.body)?.[1]);
  } else {
    try {
      const data = load(front.body);
      value = typeof data === "object" && data !== null ? (data as Record<string, unknown>).headingDivider : undefined;
    } catch {
      return undefined;
    }
  }
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 6 ? value : undefined;
}

/** The direction a note's `dir` property names, auto, ltr or rtl, or `fallback` (M24.351). */
export function textDirectionOf(text: string, fallback: TextDirection): TextDirection {
  const front = split(text);
  if (!front) return fallback;
  let value: unknown;
  if (front.kind === "toml") {
    value = /^dir[ \t]*=[ \t]*["']([^"'\n]+)["'][ \t]*$/m.exec(front.body)?.[1];
  } else {
    try {
      const data = load(front.body);
      value = typeof data === "object" && data !== null ? (data as Record<string, unknown>).dir : undefined;
    } catch {
      return fallback;
    }
  }
  const named = typeof value === "string" ? value.trim().toLowerCase() : "";
  return named === "auto" || named === "ltr" || named === "rtl" ? named : fallback;
}

/** Front matter on the first line renders nothing. */
function frontMatterBlock(state: StateBlock, start: number, end: number, silent: boolean): boolean {
  if (start !== 0 || state.blkIndent !== 0) return false;
  const first = state.src.slice(state.bMarks[0]!, state.eMarks[0]!).trimEnd();
  if (first !== "---" && first !== "+++") return false;
  for (let line = 1; line < end; line += 1) {
    if (state.src.slice(state.bMarks[line]!, state.eMarks[line]!).trimEnd() !== first) continue;
    if (!silent) state.line = line + 1;
    return true;
  }
  return false;
}

export function frontMatter(md: MarkdownIt): void {
  md.block.ruler.before("table", "front_matter", frontMatterBlock);
}
