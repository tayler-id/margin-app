import type { BacklinkNote } from "../bridge/protocol";

/**
 * The footer's "3 notes link here" and its list (M16.2). The button shows the notes that link to
 * the open note, a click lists them above the footer, the arrow keys choose one, and Enter or a
 * click opens it. Esc closes the list and gives the keys back to the editor.
 */
export class BacklinksFooter {
  readonly button = document.createElement("button");
  private list: HTMLElement | null = null;
  private notes: readonly BacklinkNote[] = [];
  private chosen = 0;

  constructor(
    private readonly open: (id: string) => void,
    private readonly refocus: () => void,
  ) {
    this.button.className = "counts-backlinks";
    this.button.type = "button";
    this.button.hidden = true;
    this.button.addEventListener("click", () => (this.list === null ? this.show() : this.close()));
  }

  /** The notes that link to `id`, kept only while `id` is the open note. */
  set(id: string, open: string, notes: readonly BacklinkNote[]): void {
    if (id !== open) return;
    this.close();
    this.notes = notes;
    this.button.hidden = notes.length === 0;
    this.button.textContent = notes.length === 1 ? "1 note links here" : `${notes.length.toLocaleString()} notes link here`;
  }

  /** Another note opened, whose backlinks native sends when it has any. */
  clear(): void {
    this.close();
    this.notes = [];
    this.button.hidden = true;
  }

  private show(): void {
    const list = document.createElement("div");
    list.className = "backlinks-list";
    list.setAttribute("role", "listbox");
    list.setAttribute("aria-label", "Notes that link here");
    list.tabIndex = -1;
    this.notes.forEach((note, index) => {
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
    if (this.list === null || this.notes.length === 0) return;
    this.chosen = Math.min(Math.max(index, 0), this.notes.length - 1);
    [...this.list.children].forEach((row, at) => row.setAttribute("aria-selected", String(at === this.chosen)));
    this.list.children[this.chosen]?.scrollIntoView({ block: "nearest" });
  }

  private choose(index: number): void {
    const note = this.notes[index];
    this.close();
    if (note !== undefined) this.open(note.id);
  }

  private close(): void {
    this.list?.remove();
    this.list = null;
  }
}
