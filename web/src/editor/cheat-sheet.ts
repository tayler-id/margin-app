import { baseSyntax } from "../bases/syntax";
import { calcTopics, type CalcExample, expected } from "../calc/fixtures";
import { emmetFixtures, type EmmetFixture } from "../emmet/fixtures";
import { chordCaps } from "../commands/keys";
import { editorCommands } from "../commands/table";
import { abbrevFixtures } from "../schema/abbrev-fixtures";
import searchFilters from "../../../bridge/search-filters.json";
import { markdownSections } from "./markdown-cheat";
import { slashItems } from "./slash";
import { expandSnippet } from "../snippets/expand";
import { shortFormAt, shortFormSections } from "../snippets/prose";
import { snippetValues } from "../snippets/values";

/** One line of a cheat sheet: what is typed, what Margin gives, and a word about it. */
export interface CheatRow {
  readonly said: string;
  readonly gives: string;
  readonly note?: string;
}

export interface CheatSection {
  readonly title: string;
  readonly rows: readonly CheatRow[];
}

const plainText = (text: string): string => text.replaceAll("`", "");

/** Why a line's answer is left off the sheet, when it would differ on the reader's Mac. */
function varies(example: CalcExample): string | undefined {
  if (example.now !== undefined || example.zone !== undefined) return "The answer depends on the date and time.";
  if (example.rates !== undefined) return "The answer depends on the exchange rates.";
  if (example.draw !== undefined) return "The answer is random.";
  return undefined;
}

export type CheatKind = "schema" | "math" | "emmet" | "markdown" | "slash" | "bases" | "search" | "shortforms";

const emmetSections: Readonly<Record<EmmetFixture["fence"], string>> = { html: "HTML", jsx: "JSX and TSX", css: "CSS" };

/**
 * The owner's cheat sheets (2026-11-15), built from the fixtures the tests assert: every
 * abbreviation rule with its SQL, every Emmet example with the text Tab gives, and every math
 * line the reference apps publish with Margin's answer, so a sheet shows only what Margin does.
 */
export function cheatSections(kind: CheatKind, now = new Date()): CheatSection[] {
  if (kind === "shortforms") {
    const values = snippetValues("", now);
    return shortFormSections.map(({ title, rows }) => ({
      title,
      rows: rows.map(({ said, note }) => {
        const form = shortFormAt(said, true);
        if (!form) throw new Error(`${said} is not a short form`);
        return { said, gives: expandSnippet(form.parts, values).text, note };
      }),
    }));
  }
  if (kind === "schema") {
    return [{ title: "Abbreviations", rows: abbrevFixtures.map(({ rule, abbreviation, sql }) => ({ said: abbreviation, gives: sql, note: plainText(rule) })) }];
  }
  if (kind === "search") {
    const titles = [...new Set(searchFilters.rows.map(({ section }) => section))];
    return titles.map((title) => ({ title, rows: searchFilters.rows.filter(({ section }) => section === title).map(({ said, gives }) => ({ said, gives })) }));
  }
  if (kind === "bases") {
    const places = { Base: "In a base", View: "In a view", Test: "In a filter", Note: "In a note" } as const;
    return (Object.keys(places) as (keyof typeof places)[]).map((where) => ({
      title: places[where],
      rows: baseSyntax
        .filter((row) => row.where === where)
        .map(({ syntax, effect, margin }): CheatRow => {
          const row = { said: plainText(syntax), gives: plainText(effect) };
          return margin === "keeps" ? { ...row, note: "Margin keeps this as written and does not read it." } : row;
        }),
    }));
  }
  if (kind === "slash") {
    const reads: Readonly<Record<string, string>> = { mermaid: "Mermaid", callouts: "callouts", githubAlerts: "callouts" };
    const rows = slashItems
      .filter(({ ai }) => !ai)
      .map(({ title, body, before, after, needs, keys }): CheatRow => {
        const gives = body !== undefined ? body.replaceAll("$0", "…") : `${before ?? ""}${after === undefined ? "" : `…${after}`}`;
        const notes = [needs ? `In flavors that read ${reads[needs[0] ?? ""] ?? needs[0]}` : undefined, keys ? `Also ${keys}` : undefined].filter((note) => note !== undefined);
        return notes.length > 0 ? { said: `/${title.toLowerCase()}`, gives, note: notes.join(". ") } : { said: `/${title.toLowerCase()}`, gives };
      });
    return [{ title: "Type / at the start of a line, then", rows }];
  }
  if (kind === "markdown") {
    const keys = new Map(editorCommands.map(({ id, defaultKeys: [chord] }) => [id as string, chord]));
    return markdownSections.map(({ title, rows }) => ({
      title,
      rows: rows.map(({ said, gives, command }) => {
        const chord = command === undefined ? undefined : keys.get(command);
        return { said, gives: chord ? `${gives}, also ${chordCaps(chord).join("")}` : gives };
      }),
    }));
  }
  if (kind === "emmet") {
    return Object.entries(emmetSections).map(([fence, title]) => ({
      title,
      rows: emmetFixtures.filter((fixture) => fixture.fence === fence).map(({ abbreviation, gives, note }) => ({ said: abbreviation, gives, note })),
    }));
  }
  return calcTopics
    .map(({ topic, examples }) => ({
      title: topic,
      rows: examples.flatMap((example) => {
        const why = varies(example);
        const region = example.locale !== undefined && example.locale !== "en_US" ? `Written for the ${example.locale.replace("_", " ")} region.` : undefined;
        return example.lines.map((row): CheatRow => {
          const note = why ?? region;
          return note === undefined ? { said: row[0], gives: expected(row) } : { said: row[0], gives: why ? "" : expected(row), note };
        });
      }),
    }))
    .filter((section) => section.rows.length > 0);
}

const fold = (text: string): string => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

/** The rows that hold every word of `query` in what is typed, what it gives or its note. */
export function filterCheat(sections: readonly CheatSection[], query: string): CheatSection[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...sections];
  return sections
    .map((section) => ({ title: section.title, rows: section.rows.filter((row) => words.every((word) => fold(`${section.title} ${row.said} ${row.gives} ${row.note ?? ""}`).includes(word))) }))
    .filter((section) => section.rows.length > 0);
}

let open: { close(): void } | undefined;

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const titles = { schema: "Schema Abbreviations", math: "Math", emmet: "HTML and CSS Abbreviations", markdown: "Markdown", slash: "Slash Menu", bases: "Bases", search: "Search Filters", shortforms: "Short Forms" } as const;
const hints = {
  schema: "Nothing needs setting up. Type one on a line of a ```sql block and press Tab, and ⌘Z brings the abbreviation back.",
  math: "Type one line at a time in a ```calc block or a note with calc: true. The answer shows at the right.",
  emmet: "Type one in a ```html or ```css block and press Tab. Tab then steps through the empty places, and ⌘Z brings the abbreviation back.",
  markdown: "Type these anywhere in a note. The preview, ⌘2 or ⌘3, shows what they make.",
  slash: "Type / and part of a name, then press Return. Your own snippets show in the menu too, under Snippets.",
  bases: "Write a base in a ```base block or a .base file. Its views read the front matter of your notes.",
  search: "Type these in the search field above the note list. Put several together to narrow the list.",
  shortforms: "Type one in a note and press Tab. Tab then steps through the places to fill, Esc leaves them, and ⌘Z brings the short form back. A snippet of yours with the same name takes its place.",
} as const;

/**
 * Shows a cheat sheet over the panel, as ⌘/ shows Keyboard Shortcuts, with a filter. Esc, Done
 * and a click outside close it, and `restore` puts focus back.
 */
export function showCheatSheet(kind: CheatKind, restore: () => void): void {
  open?.close();
  const sections = cheatSections(kind);
  const backdrop = element("div", "sheet-backdrop");
  const sheet = element("div", `sheet cheat-sheet cheat-${kind}`);
  sheet.setAttribute("role", "dialog");
  sheet.setAttribute("aria-modal", "true");
  sheet.setAttribute("aria-label", `${titles[kind]} Cheat Sheet`);
  const done = element("button", "sheet-done", "Done");
  done.type = "button";
  const header = element("header", "");
  header.append(element("h2", "", `${titles[kind]} Cheat Sheet`), done);
  const filter = element("input", "cheat-filter");
  filter.type = "search";
  filter.placeholder = "Filter";
  filter.setAttribute("aria-label", "Filter");
  filter.spellcheck = false;
  const body = element("div", "sheet-body");
  sheet.append(header, element("p", "cheat-hint", hints[kind]), filter, body);

  const draw = () => {
    body.replaceChildren();
    const shown = filterCheat(sections, filter.value);
    if (shown.length === 0) body.append(element("p", "cheat-none", "No line holds every word."));
    for (const section of shown) {
      const part = element("section", "");
      part.append(element("h3", "", section.title));
      for (const row of section.rows) {
        const line = element("div", kind === "math" || kind === "markdown" || kind === "bases" || kind === "search" ? "cheat-row" : "cheat-row cheat-block");
        line.append(element("code", "cheat-said", row.said));
        if (row.gives) line.append(element(kind === "math" || kind === "markdown" || kind === "bases" || kind === "search" ? "span" : "pre", "cheat-gives", row.gives));
        if (row.note) line.append(element("span", "cheat-note", row.note));
        part.append(line);
      }
      body.append(part);
    }
  };
  draw();
  filter.addEventListener("input", draw);
  backdrop.append(sheet);

  const onKey = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    close();
  };
  const close = () => {
    window.removeEventListener("keydown", onKey, true);
    backdrop.remove();
    open = undefined;
    restore();
  };
  window.addEventListener("keydown", onKey, true);
  backdrop.addEventListener("mousedown", (event) => {
    if (event.target === backdrop) close();
  });
  done.addEventListener("click", close);
  document.body.append(backdrop);
  filter.focus();
  open = { close };
}
