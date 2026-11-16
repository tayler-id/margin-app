import type { NotePeek } from "../bridge/protocol";
import { profileOf } from "../flavors/front-matter";
import type { ProfileName } from "../flavors/names";
import { createMarkdown } from "../flavors/profiles";
import { routePreviewClicks } from "../preview/clicks";
import { captionImages, resolveImages } from "../preview/images";
import { highlightCode, renderMath, renderMermaid } from "../preview/post-render";
import { sanitize } from "../preview/sanitize";
import type { JumpRow } from "./list-panel";

/** What the reference pane asks of the page (M24.171). */
export interface ReferenceHost {
  peek(id: string): Promise<NotePeek>;
  listNotes(): Promise<readonly string[]>;
  /** The note in the editor, which the list leaves out. */
  currentId(): string;
  fallbackProfile(): ProfileName;
  name(id: string): { title: string; folder: string };
  openLink(href: string): void;
  openWikiLink(target: string, create: boolean): void;
  /** Puts the pane in the page or takes it out, as a note is pinned or unpinned. */
  shown(pinned: boolean): void;
  /** Gives the editor the keys. */
  focus(): void;
}

/**
 * A note drawn as the preview draws one: in its own flavor, sanitized, with its images read from
 * its own folder, and its math, code and diagrams drawn. The promise settles once those are drawn.
 */
export function drawReference(root: HTMLElement, id: string, text: string, fallback: ProfileName): Promise<void> {
  root.innerHTML = sanitize(createMarkdown(profileOf(text, fallback)).render(text));
  resolveImages(root, id);
  captionImages(root);
  return Promise.all([renderMath(root), highlightCode(root), renderMermaid(root)]).then(() => undefined);
}

/**
 * A note pinned beside the draft, read-only, for VoiceOver a complementary region named
 * Reference and the note's title. It is read again when the folder changes, keeps its scroll
 * when it is drawn again, and follows a rename.
 */
/** A note the list offers: its title, with its folder under it. */
export interface NoteRow extends JumpRow {
  id: string;
}

export class ReferencePane {
  readonly dom = document.createElement("aside");
  private readonly title = document.createElement("span");
  private readonly body = document.createElement("div");
  private id: string | null = null;
  private drawn: string | undefined;
  private reading = 0;

  constructor(private readonly host: ReferenceHost) {
    this.dom.className = "reference";
    const head = document.createElement("div");
    head.className = "reference-head";
    const kicker = document.createElement("span");
    kicker.className = "reference-kicker";
    kicker.textContent = "Reference";
    this.title.className = "reference-title";
    const unpin = document.createElement("button");
    unpin.type = "button";
    unpin.className = "reference-unpin";
    unpin.textContent = "Unpin";
    unpin.addEventListener("click", () => this.unpin());
    head.append(kicker, this.title, unpin);
    this.body.className = "preview reference-body";
    // A task box does not change here, and a double-click goes nowhere, since the note is read-only.
    routePreviewClicks(this.body, {
      toggleTask: () => {},
      openSource: () => {},
      openEntity: () => {},
      openLink: (href) => host.openLink(href),
      openWikiLink: (target, create) => host.openWikiLink(target, create),
    });
    this.dom.append(head, this.body);
  }

  /** The folder's notes but the one in the editor, by title, as rows for the list. */
  async rows(): Promise<NoteRow[]> {
    const current = this.host.currentId();
    const ids = (await this.host.listNotes()).filter((id) => id !== current);
    return ids
      .map((id) => {
        const { title, folder } = this.host.name(id);
        return { id, text: title, ...(folder === "" ? {} : { detail: folder }) };
      })
      .sort((a, b) => a.text.localeCompare(b.text));
  }

  /** The note pinned beside the draft, which a saved layout keeps. */
  pinnedId(): string | null {
    return this.id;
  }

  pin(id: string): void {
    this.id = id;
    this.drawn = undefined;
    this.name();
    this.body.replaceChildren();
    this.host.shown(true);
    this.refresh();
  }

  unpin(): void {
    this.id = null;
    this.reading += 1;
    this.drawn = undefined;
    this.body.replaceChildren();
    this.host.shown(false);
    this.host.focus();
  }

  /** Reads the note again, and draws it when its text changed. */
  refresh(): void {
    void this.read();
  }

  moved(from: string, to: string): void {
    if (this.id !== from) return;
    this.id = to;
    this.name();
  }

  private name(): void {
    const title = this.id === null ? "" : this.host.name(this.id).title;
    this.title.textContent = title;
    this.dom.setAttribute("aria-label", `Reference: ${title}`);
  }

  private async read(): Promise<void> {
    const id = this.id;
    if (id === null) return;
    const run = ++this.reading;
    const read = await this.host.peek(id);
    if (run !== this.reading || id !== this.id) return;
    if ("problem" in read) {
      this.drawn = undefined;
      const problem = document.createElement("p");
      problem.className = "reference-problem";
      problem.textContent = read.problem;
      this.body.replaceChildren(problem);
      return;
    }
    if (read.text === this.drawn) return;
    this.drawn = read.text;
    await drawReference(this.body, id, read.text, this.host.fallbackProfile());
  }
}
