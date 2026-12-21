import type { BacklinkNote, MentionNote } from "../bridge/protocol";

/** The button's words: the notes that link here, the notes that mention the open note, or both. */
export function backlinksLabel(links: number, mentions: number): string {
  const linked = links === 1 ? "1 note links here" : `${links.toLocaleString()} notes link here`;
  if (mentions === 0) return linked;
  if (links === 0) return mentions === 1 ? "1 note mentions this" : `${mentions.toLocaleString()} notes mention this`;
  return `${linked}, ${mentions.toLocaleString()} ${mentions === 1 ? "mentions" : "mention"} this`;
}

/**
 * The footer's "3 notes link here" and its list (M16.2). The button shows the notes that link to
 * the open note, a click lists them above the footer, the arrow keys choose one, and Enter or a
 * click opens it. Esc closes the list and gives the keys back to the editor. The notes that name
 * the open note without a link follow under their own kicker, each with its count (M24.22).
 */
export class BacklinksFooter {
  readonly button = document.createElement("button");
  private list: HTMLElement | null = null;
  private notes: readonly BacklinkNote[] = [];
  private mentions: readonly MentionNote[] = [];
  private chosen = 0;

  constructor(
    private readonly open: (id: string) => void,
    private readonly refocus: () => void,
    private readonly link: (id: string) => void = () => {},
  ) {
    this.button.className = "counts-backlinks";
    this.button.type = "button";
    this.button.hidden = true;
    this.button.addEventListener("click", () => (this.list === null ? this.show() : this.close()));
  }

  /** The notes that link to `id` and those that mention it, kept only while `id` is the open note. */
  set(id: string, open: string, notes: readonly BacklinkNote[], mentions: readonly MentionNote[]): void {
    if (id !== open) return;
    this.close();
    this.notes = notes;
    this.mentions = mentions;
    this.button.hidden = notes.length === 0 && mentions.length === 0;
    this.button.textContent = backlinksLabel(notes.length, mentions.length);
  }

  private get entries(): readonly BacklinkNote[] {
    return [...this.notes, ...this.mentions];
  }

  /** Another note opened, whose backlinks native sends when it has any. */
  clear(): void {
    this.close();
    this.notes = [];
    this.mentions = [];
    this.button.hidden = true;
  }

  private show(): void {
    const list = document.createElement("div");
    list.className = "backlinks-list";
    list.setAttribute("role", "listbox");
    list.setAttribute("aria-label", "Notes that link here");
    list.tabIndex = -1;
    this.entries.forEach((note, index) => {
      if (index === this.notes.length) {
        const kicker = document.createElement("div");
        kicker.className = "backlinks-kicker";
        kicker.textContent = "Unlinked mentions";
        list.append(kicker);
      }
      const row = document.createElement("div");
      row.setAttribute("role", "option");
      const title = document.createElement("span");
      title.className = "backlinks-title";
      title.textContent = note.title;
      row.append(title);
      if (note.folder !== "") {
        const folder = document.createElement("span");
        folder.className = "backlinks-folder";
        folder.textContent = note.folder;
        row.append(folder);
      }
      const mention = this.mentions[index - this.notes.length];
      if (mention !== undefined) {
        const count = document.createElement("span");
        count.className = "backlinks-count";
        count.textContent = mention.count.toLocaleString();
        // M24.221: Link makes this note's mentions wikilinks, and opens nothing.
        const link = document.createElement("button");
        link.type = "button";
        link.className = "backlinks-link";
        link.textContent = "Link";
        link.setAttribute("aria-label", `Link the mentions in ${mention.title}`);
        link.addEventListener("mousedown", (event) => event.preventDefault());
        link.addEventListener("click", (event) => {
          event.stopPropagation();
          this.close();
          this.link(mention.id);
        });
        row.append(count, link);
      }
      row.addEventListener("mousedown", (event) => event.preventDefault());
      row.addEventListener("click", () => this.choose(index));
      list.append(row);
    });
    list.addEventListener("keydown", (event) => {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        this.mark(this.chosen + (event.key === "ArrowDown" ? 1 : -1));
      } else if (event.key === "Enter") {
        this.choose(this.chosen);
      } else if (event.key === "Escape") {
        this.close();
        this.refocus();
      } else {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
    });
    this.button.after(list);
    this.list = list;
    this.mark(0);
    list.focus();
  }

  private mark(index: number): void {
    const options = this.list === null ? [] : [...this.list.querySelectorAll('[role="option"]')];
    if (options.length === 0) return;
    this.chosen = Math.min(Math.max(index, 0), options.length - 1);
    options.forEach((row, at) => row.setAttribute("aria-selected", String(at === this.chosen)));
    options[this.chosen]?.scrollIntoView({ block: "nearest" });
  }

  private choose(index: number): void {
    const note = this.entries[index];
    this.close();
    if (note !== undefined) this.open(note.id);
  }

  private close(): void {
    this.list?.remove();
    this.list = null;
  }
}
