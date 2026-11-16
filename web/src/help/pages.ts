/** One page of the guide, from a Markdown file in help/pages/ with front matter. */
export interface HelpPage {
  readonly slug: string;
  readonly title: string;
  readonly section: string;
  readonly order: number;
  readonly summary: string;
  readonly body: string;
}

/** The guide's sections, in the order the sidebar lists them. A section not named here comes last. */
export const sections = [
  "Get started",
  "Notes",
  "Writing",
  "Reading and sharing",
  "Organize",
  "Math in notes",
  "AI",
  "Coding agents",
  "SQL and databases",
  "Plugins, macros and hooks",
  "Reference",
] as const;

export function parsePage(slug: string, raw: string): HelpPage {
  const match = /^---\n([\s\S]*?)\n---\n?/.exec(raw);
  if (!match) throw new Error(`${slug} has no front matter`);
  const fields = new Map<string, string>();
  for (const line of (match[1] ?? "").split("\n")) {
    const at = line.indexOf(":");
    if (at > 0) fields.set(line.slice(0, at).trim(), line.slice(at + 1).trim());
  }
  return {
    slug,
    title: fields.get("title") ?? slug,
    section: fields.get("section") ?? "",
    order: Number(fields.get("order") ?? 0),
    summary: fields.get("summary") ?? "",
    body: raw.slice(match[0].length),
  };
}

export function navOf(pages: readonly HelpPage[]): { section: string; pages: HelpPage[] }[] {
  const rank = (section: string): number => {
    const at = (sections as readonly string[]).indexOf(section);
    return at < 0 ? sections.length : at;
  };
  const names = [...new Set(pages.map((page) => page.section))].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  return names.map((section) => ({
    section,
    pages: pages.filter((page) => page.section === section).sort((a, b) => a.order - b.order || a.title.localeCompare(b.title)),
  }));
}

/** A heading's anchor: lowercase, punctuation dropped, spaces as hyphens, as the guide's links write it. */
export function anchorOf(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .trim()
    .replace(/\s+/g, "-");
}

/** The page's H2s outside fenced code, in order. */
export function headingsOf(body: string): { id: string; text: string }[] {
  const found: { id: string; text: string }[] = [];
  let fence = "";
  for (const line of body.split("\n")) {
    const opens = /^(`{3,}|~{3,})/.exec(line);
    if (opens) {
      if (!fence) fence = opens[1] ?? "";
      else if (line.startsWith(fence)) fence = "";
      continue;
    }
    if (fence) continue;
    const heading = /^## +(.+?)\s*#*\s*$/.exec(line);
    if (heading?.[1]) found.push({ id: anchorOf(heading[1]), text: heading[1] });
  }
  return found;
}

/** Plain text of a page's body for search: marks, link targets, fences and list markers left out, and a table row's cells joined by a dot. */
function plain(body: string): string {
  return body
    .replace(/^(`{3,}|~{3,}).*$/gm, "")
    .replace(/^\s*\|(.*)\|\s*$/gm, (_row, cells: string) =>
      cells
        .split("|")
        .map((cell) => cell.trim())
        .filter(Boolean)
        .join(" · "),
    )
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/gm, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`>#|]/g, "")
    .replace(/[ \t]+/g, " ");
}

const fold = (text: string): string => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * The pages that hold every word of `query`, a title's match ranked above a heading's above the
 * text's, each with the heading nearest its first match and the sentence or line around it.
 */
export function searchPages(pages: readonly HelpPage[], query: string): { slug: string; title: string; heading: string; snippet: string }[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const hits: { slug: string; title: string; heading: string; snippet: string; score: number; said: number }[] = [];
  for (const page of pages) {
    const text = plain(page.body);
    const all = fold(`${page.title}\n${page.summary}\n${text}`);
    if (!words.every((word) => all.includes(word))) continue;
    const headings = headingsOf(page.body);
    const titleScore = words.filter((word) => fold(page.title).includes(word)).length * 10;
    const headingScore = words.filter((word) => headings.some((heading) => fold(heading.text).includes(word))).length * 5;
    const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
    const best = lines
      .map((line, at) => ({ line, at, count: words.filter((word) => fold(line).includes(word)).length }))
      .filter(({ line }) => !line.startsWith("---"))
      .sort((a, b) => b.count - a.count || a.at - b.at)[0];
    let heading = "";
    if (best) {
      const before = text.split("\n").map((line) => line.trim()).filter(Boolean).slice(0, best.at + 1);
      for (const line of before) {
        const named = headings.find((one) => one.text === line);
        if (named) heading = named.text;
      }
    }
    const said = words.reduce((sum, word) => sum + fold(text).split(word).length - 1, 0);
    hits.push({ slug: page.slug, title: page.title, heading, snippet: best && best.count > 0 ? best.line.slice(0, 160) : page.summary, score: titleScore + headingScore + (best?.count ?? 0), said });
  }
  return hits
    .sort((a, b) => b.score - a.score || b.said - a.said || a.title.localeCompare(b.title))
    .slice(0, 20)
    .map(({ score: _score, said: _said, ...hit }) => hit);
}

export function routeOf(hash: string): { slug: string; anchor: string } {
  const [slug = "", anchor = ""] = hash.replace(/^#\/?/, "").split("/");
  return { slug: decodeURIComponent(slug), anchor: decodeURIComponent(anchor) };
}
