import type { MarkdownIt } from "markdown-it";
import { createMarkdown } from "../flavors/profiles";
import { runners } from "../editor/code-languages";

export type AICheck = "table" | "checklist" | "mermaid" | "meetingNotes" | "testBlock";

type LoadMermaid = () => Promise<{ default: { parse(text: string): Promise<unknown> } }>;

let markdown: MarkdownIt | undefined;

/** A table, with at most headings above it and nothing below. */
function isTable(reply: string): boolean {
  markdown ??= createMarkdown("all");
  const blocks = markdown
    .parse(reply, {})
    .filter(({ level, nesting }) => level === 0 && nesting >= 0)
    .map(({ type }) => type);
  return blocks.at(-1) === "table_open" && blocks.slice(0, -1).every((type) => type === "heading_open");
}

function isChecklist(reply: string): boolean {
  const lines = reply.split("\n").filter((line) => line.trim() !== "");
  return lines.length > 0 && lines.every((line) => /^\s*[-*+] \[[ xX]\] +\S/.test(line));
}

/** Meeting notes (M41.9): the headings Summary, Decisions and Action items at level 2, in that order, and no other. */
function isMeetingNotes(reply: string): boolean {
  markdown ??= createMarkdown("all");
  const tokens = markdown.parse(reply, {});
  const headings = tokens.flatMap((token, index) => (token.type === "heading_open" ? [`${token.tag} ${tokens[index + 1]?.content ?? ""}`] : []));
  return headings.join("|") === "h2 Summary|h2 Decisions|h2 Action items";
}

/** One fenced block in a language Margin runs, with test after the language (M35.4), and nothing else. */
function isTestBlock(reply: string): boolean {
  const fence = /^```([A-Za-z]+)[ \t]+test[ \t]*\n[\s\S]*\n```$/.exec(reply.trim());
  return fence !== null && runners[fence[1]?.toLowerCase() ?? ""] !== undefined && !reply.trim().slice(3, -3).includes("\n```");
}

async function isDiagram(reply: string, load: LoadMermaid): Promise<boolean> {
  const source = /^```mermaid[ \t]*\n([\s\S]*?)\n```$/.exec(reply.trim())?.[1];
  if (source === undefined) return false;
  const { default: mermaid } = await load();
  try {
    await mermaid.parse(source);
    return true;
  } catch {
    return false;
  }
}

/** Whether a reply has the shape its command promised. */
export async function parses(check: AICheck, reply: string, load: LoadMermaid = () => import("mermaid")): Promise<boolean> {
  if (check === "table") return isTable(reply);
  if (check === "meetingNotes") return isMeetingNotes(reply);
  if (check === "testBlock") return isTestBlock(reply);
  return check === "checklist" ? isChecklist(reply) : isDiagram(reply, load);
}
