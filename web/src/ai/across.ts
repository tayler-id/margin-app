import type { AcrossEdit, AcrossNotes, AcrossResult, AgentProposal, AIClaudeState, AIContextRow, AIFinishRow, AuthorshipSource, WebToNative } from "../bridge/protocol";
import { acceptedCount, acceptedSpans, acceptedText, acceptNote, type AcrossHunk, type AcrossReview, around, choose, rejectNote, reviewOf } from "./across-state";
import { fillReview } from "./fill";
import { flagWords } from "./proposal";
import { maskProtected, unmaskProtected } from "./protect";

/** What a change across notes needs from the rest of the page. */
export interface AcrossHost {
  post(message: WebToNative): void;
  notes(): Promise<readonly string[]>;
  read(ids: readonly string[]): Promise<AcrossNotes>;
  apply(edits: readonly AcrossEdit[]): Promise<AcrossResult>;
  undo(): Promise<AcrossResult>;
  /** Takes the next run number, which aiText and aiDone come back under. */
  nextRun(): number;
  /** Puts focus back in the note. */
  restore(): void;
  /** Who writes the replies, for the note's authorship record. */
  author(): AuthorshipSource;
  /** What these words should cost, in the Send bar's words. */
  estimate(text: string, detail: string | undefined, context: readonly AIContextRow[], claude: AIClaudeState, runs?: number): string;
  claude(): AIClaudeState | undefined;
}

interface Slot {
  id: string;
  base: string;
  digest: string;
  masked: string;
  passages: readonly string[];
  review?: AcrossReview;
  message?: string;
  /** Who asked for it and why, when an agent did. */
  asked?: string;
  /** What wrote it, when that is not the run's own provider. */
  author?: AuthorshipSource;
}

type Phase = "pick" | "asking" | "writing" | "review" | "finished";

export const plural = (count: number, word: string) => `${count.toLocaleString("en-US")} ${word}${count === 1 ? "" : "s"}`;

export function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function button(label: string, run: () => void, name = label): HTMLButtonElement {
  const node = element("button", "sheet-done", label);
  node.type = "button";
  node.setAttribute("aria-label", name);
  node.addEventListener("mousedown", (event) => event.preventDefault());
  node.addEventListener("click", run);
  return node;
}

let live: { text(run: number, text: string): boolean; done(run: number, finish: AIFinishRow): boolean; close(): void } | undefined;
let reviewing: AcrossSheet | undefined;

/** Hands a reply to the sheet when it belongs to one of its runs. */
export const acrossText = (run: number, text: string) => live?.text(run, text) ?? false;
export const acrossDone = (run: number, finish: AIFinishRow) => live?.done(run, finish) ?? false;

class AcrossSheet {
  private phase: Phase = "pick";
  private all: readonly string[] = [];
  private filter = "";
  private readonly ticked = new Set<string>();
  private slots: Slot[] = [];
  private context: readonly AIContextRow[] = [];
  private run: { number: number; slot: Slot; reply: string; finished: (finish: AIFinishRow) => void } | undefined;
  private stopped = false;
  private summary: readonly string[] = [];
  private readonly backdrop = element("div", "sheet-backdrop");
  private readonly sheet = element("div", "sheet across");
  private readonly body = element("div", "across-body");
  private readonly footer = element("footer", "across-footer");
  private readonly onKey = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    this.close();
  };

  constructor(
    private readonly host: AcrossHost,
    private readonly ask: string,
    private readonly title = ask,
    private readonly read: readonly AIContextRow[] = [],
    private readonly label = "Change Across Notes",
    /** Called with the proposals this sheet settled, when it reviews what agents sent. */
    private readonly settled?: () => void,
    /** The front matter key each reply is the value of, for Fill Property with AI (M41.12). */
    private readonly fill?: string,
  ) {
    this.sheet.setAttribute("role", "dialog");
    this.sheet.setAttribute("aria-modal", "true");
    this.sheet.setAttribute("aria-label", label);
    this.sheet.tabIndex = -1;
    const header = element("header", "");
    header.append(element("h2", "", label), element("span", "across-ask", title));
    this.sheet.append(header, this.body, this.footer);
    this.backdrop.append(this.sheet);
    window.addEventListener("keydown", this.onKey, true);
    document.body.append(this.backdrop);
    live = { text: (run, text) => this.text(run, text), done: (run, finish) => this.done(run, finish), close: () => this.close() };
  }

  async pick(): Promise<void> {
    this.all = await this.host.notes();
    this.draw();
  }

  /** Skips the list, for notes already chosen. */
  async only(ids: readonly string[]): Promise<void> {
    this.all = ids;
    for (const id of ids) this.ticked.add(id);
    await this.begin();
  }

  /** Goes straight to the review, for changes that already exist. */
  proposals(list: readonly AgentProposal[]): void {
    this.slots = list.map(({ client, why, path, base, digest, text }) => ({
      id: path,
      base,
      digest,
      masked: "",
      passages: [],
      review: reviewOf(path, base, digest, text),
      asked: `${digest === "" ? "New note. " : ""}${client}: ${why}`,
      author: { kind: "ai", provider: "agent", model: client, at: new Date().toISOString() },
    }));
    this.phase = "review";
    this.draw();
  }

  /** Shows what happened to a set, with no list to review. */
  show(lines: readonly string[]): void {
    this.phase = "finished";
    this.summary = lines;
    this.draw();
  }

  close(): void {
    if (this.run) this.host.post({ type: "aiCancel", run: this.run.number });
    window.removeEventListener("keydown", this.onKey, true);
    this.backdrop.remove();
    live = undefined;
    if (reviewing === this) reviewing = undefined;
    this.host.restore();
  }

  private text(run: number, text: string): boolean {
    if (this.run?.number !== run) return false;
    this.run.reply += text;
    return true;
  }

  private done(run: number, finish: AIFinishRow): boolean {
    if (this.run?.number !== run) return false;
    this.run.finished(finish);
    return true;
  }

  private draw(): void {
    const draws: Record<Phase, () => void> = { pick: () => this.drawPick(), asking: () => this.drawAsking(), writing: () => this.drawWriting(), review: () => this.drawReview(), finished: () => this.drawFinished() };
    this.body.replaceChildren();
    this.footer.replaceChildren();
    draws[this.phase]();
  }

  private drawPick(): void {
    const field = element("input", "across-filter");
    field.type = "text";
    field.placeholder = "Filter notes";
    field.setAttribute("aria-label", "Filter notes");
    field.value = this.filter;
    const list = element("div", "across-list");
    const review = button("Review", () => void this.begin());
    const showRows = () => {
      const wanted = this.filter.toLowerCase();
      list.replaceChildren(
        ...this.all
          .filter((id) => id.toLowerCase().includes(wanted))
          .map((id) => {
            const row = element("button", "across-row");
            row.type = "button";
            row.setAttribute("role", "checkbox");
            row.setAttribute("aria-label", id);
            const on = this.ticked.has(id);
            row.setAttribute("aria-checked", String(on));
            row.append(element("span", "across-check", on ? "✓" : ""), element("span", "", id));
            row.addEventListener("click", () => {
              if (this.ticked.has(id)) this.ticked.delete(id);
              else this.ticked.add(id);
              showRows();
            });
            return row;
          }),
      );
      const count = this.ticked.size;
      review.textContent = count === 0 ? "Review" : `Review ${plural(count, "note")}`;
      review.setAttribute("aria-label", review.textContent);
      review.disabled = count === 0;
    };
    field.addEventListener("input", () => {
      this.filter = field.value;
      showRows();
    });
    showRows();
    this.body.append(field, list);
    this.footer.append(button("Cancel", () => this.close()), review);
    field.focus();
  }

  private async begin(): Promise<void> {
    const { notes, context } = await this.host.read(this.all.filter((id) => this.ticked.has(id)));
    this.context = [...context, ...this.read];
    this.slots = notes.map(({ id, text, digest, problem }) => {
      const { text: masked, passages } = maskProtected(text ?? "");
      return { id, base: text ?? "", digest: digest ?? "", masked, passages, ...(problem === undefined ? {} : { message: this.fill === undefined ? problem : `Skipped. ${problem}` }) };
    });
    if (this.host.claude()) {
      this.phase = "asking";
      this.draw();
    } else {
      void this.writeAll();
    }
  }

  private drawAsking(): void {
    const claude = this.host.claude();
    if (!claude) return;
    const going = this.slots.filter(({ message }) => message === undefined);
    const words = going.reduce((sum, { masked }) => sum + masked.split(/\s+/).filter(Boolean).length, 0) + this.context.reduce((sum, row) => sum + row.words, 0);
    const named = new Intl.ListFormat("en-US").format([plural(going.length, "note"), ...this.context.map(({ title }) => title)]);
    // Each note goes as a run of its own, with native's instructions and the ask (M25-P3-2).
    const cost = this.host.estimate(going.map(({ masked }) => masked).join("\n"), this.ask, this.context, claude, going.length);
    this.body.append(element("p", "across-line", `${claude.provider ?? "Claude"} gets ${named}, ${words.toLocaleString("en-US")} words, an estimated cost of ${cost}, before thinking.`));
    this.footer.append(button("Cancel", () => this.close()), button("Send", () => void this.writeAll()));
  }

  private async writeAll(): Promise<void> {
    this.phase = "writing";
    this.draw();
    for (const slot of this.slots) {
      if (slot.message !== undefined) continue;
      if (this.stopped) {
        slot.message = "Stopped";
        continue;
      }
      await this.write(slot);
      this.draw();
    }
    this.phase = "review";
    this.draw();
  }

  private write(slot: Slot): Promise<void> {
    return new Promise((resolve) => {
      const number = this.host.nextRun();
      this.run = {
        number,
        slot,
        reply: "",
        finished: (finish) => {
          const reply = this.run?.reply ?? "";
          this.run = undefined;
          if (finish.kind === "done" && this.fill !== undefined) {
            const review = fillReview(slot.id, slot.base, slot.digest, reply, this.fill);
            if (typeof review === "string") slot.message = review;
            else slot.review = review;
          } else if (finish.kind === "done") slot.review = reviewOf(slot.id, slot.base, slot.digest, unmaskProtected(reply, slot.passages), this.ask);
          else slot.message = finish.kind === "cancelled" ? "Stopped" : finish.kind === "length" ? "The reply was cut short." : (finish.reason ?? "Could not finish.");
          resolve();
        },
      };
      this.host.post({ type: "aiRun", run: number, command: this.fill === undefined ? "ai.across" : "ai.fillProperty", scope: "note", text: slot.masked, detail: this.ask, note: slot.id, ...(this.fill === undefined ? {} : { property: this.fill }) });
    });
  }

  private drawWriting(): void {
    const finished = this.slots.filter(({ review, message }) => review !== undefined || message !== undefined).length;
    this.body.append(element("p", "across-line", `Writing ${Math.min(finished + 1, this.slots.length)} of ${this.slots.length}`));
    this.footer.append(
      button("Stop", () => {
        this.stopped = true;
        if (this.run) this.host.post({ type: "aiCancel", run: this.run.number });
      }),
    );
  }

  private replace(slot: Slot, review: AcrossReview): void {
    slot.review = review;
    const top = this.body.scrollTop;
    this.draw();
    this.body.scrollTop = top;
  }

  private drawHunk(slot: Slot, review: AcrossReview, hunk: AcrossHunk): HTMLElement {
    const row = element("div", `across-hunk across-${hunk.choice}`);
    const text = element("span", "across-change");
    const removed = review.base.slice(hunk.from, hunk.to);
    const { before, after } = around(review.base, hunk);
    text.append(element("span", "across-context", before));
    if (removed) text.append(element("del", "cm-proposal-del", removed));
    if (hunk.insert) text.append(element("ins", "cm-proposal-ins", hunk.insert));
    text.append(element("span", "across-context", after));
    row.append(text);
    for (const kind of new Set(hunk.flags.map((flag) => flag.kind))) row.append(element("span", "cm-proposal-flag", `! ${flagWords[kind]} changed`));
    row.append(button("✓", () => this.replace(slot, choose(review, hunk.id, "accepted")), `Accept change ${hunk.id}`), button("✕", () => this.replace(slot, choose(review, hunk.id, "rejected")), `Reject change ${hunk.id}`));
    return row;
  }

  private drawReview(): void {
    for (const slot of this.slots) {
      const group = element("section", "across-note");
      group.setAttribute("role", "group");
      group.setAttribute("aria-label", slot.id);
      const head = element("div", "across-note-head");
      head.append(element("h3", "", slot.id));
      group.append(head);
      const { review, message, asked } = slot;
      if (asked !== undefined) group.append(element("p", "across-line", asked));
      if (message !== undefined) group.append(element("p", "across-line", message));
      else if (review && review.hunks.length === 0) group.append(element("p", "across-line", "No changes"));
      else if (review) {
        head.append(button("Accept Note", () => this.replace(slot, acceptNote(review))), button("Reject Note", () => this.replace(slot, rejectNote(review))));
        group.append(...review.hunks.map((hunk) => this.drawHunk(slot, review, hunk)));
      }
      this.body.append(group);
    }
    const reviews = this.slots.flatMap(({ review }) => (review ? [review] : []));
    const count = acceptedCount(reviews);
    const apply = button(count === 0 ? "Apply" : `Apply ${plural(count, "change")}`, () => void this.applyChosen());
    apply.disabled = count === 0;
    const all = button("Accept All", () => {
      for (const slot of this.slots) if (slot.review) slot.review = acceptNote(slot.review);
      this.draw();
    });
    const reject = button("Reject All", () => {
      this.settled?.();
      this.close();
    });
    this.footer.append(button("Cancel", () => this.close()), ...(this.settled ? [reject] : []), all, apply);
  }

  private async applyChosen(): Promise<void> {
    const fallback = this.host.author();
    const edits = this.slots.flatMap(({ review, author }): AcrossEdit[] => {
      if (!review?.hunks.some(({ choice }) => choice === "accepted")) return [];
      const source = author ?? fallback;
      return [{ id: review.id, digest: review.digest, text: acceptedText(review), authorship: acceptedSpans(review).map((span) => ({ ...span, source })) }];
    });
    if (reviewing === this) reviewing = undefined;
    const { applied, held } = await this.host.apply(edits);
    this.settled?.();
    this.show([`Changed ${plural(applied.length, "note")}.`, ...held.map(({ reason }) => reason)]);
  }

  private drawFinished(): void {
    this.body.append(...this.summary.map((line) => element("p", "across-line", line)));
    this.footer.append(
      button("Undo", () => void this.undo()),
      button("Done", () => this.close()),
    );
  }

  private async undo(): Promise<void> {
    this.show(lines(await this.host.undo()));
    this.closeOnly();
  }

  /** Leaves Done alone, once there is nothing left to undo. */
  closeOnly(): void {
    this.footer.replaceChildren(button("Done", () => this.close()));
  }
}

function lines({ applied, held }: AcrossResult): readonly string[] {
  return [applied.length === 0 && held.length === 0 ? "Nothing to undo." : `Restored ${plural(applied.length, "note")}.`, ...held.map(({ reason }) => reason)];
}

/** Asks for the notes, runs the ask over each, and reviews every change in one list. */
export function openAcross(host: AcrossHost, ask: string): void {
  live?.close();
  void new AcrossSheet(host, ask).pick();
}

/** What agents proposed, in the same review, where only Apply writes. `finish` says the user dealt with them. */
export function reviewProposals(host: AcrossHost, list: readonly AgentProposal[], finish: () => void): void {
  live?.close();
  const clients = [...new Set(list.map(({ client }) => client))].join(", ");
  reviewing = new AcrossSheet(host, "", `From ${clients}`, [], "Agent Proposals", finish);
  reviewing.proposals(list);
}

/** Closes a review of proposals that are gone. A review already applied keeps its summary. */
export function dropProposalReview(): void {
  reviewing?.close();
}

/** Runs one note through the same review, with what it depends on going along. */
export function proposeUpdate(host: AcrossHost, id: string, target: string, dependency: string, text: string): void {
  live?.close();
  const read = [{ title: dependency, words: text.split(/\s+/).filter(Boolean).length, bytes: new TextEncoder().encode(text).length }];
  void new AcrossSheet(host, `Update this note so it agrees with ${target}. Change only what disagrees. Here is ${target}:\n\n${text}`, `Update from ${target}`, read).only([id]);
}

/** Fill Property with AI (M41.12): the ask goes over each row's note, and each reply becomes the value of `key`. */
export function openFill(host: AcrossHost, key: string, ask: string, ids: readonly string[]): void {
  live?.close();
  void new AcrossSheet(host, ask, `${key}, ${ask}`, [], "Fill Property with AI", undefined, key).only(ids);
}

/** Restores the last set, for the command that reaches it after its sheet has closed. */
export async function undoAcross(host: AcrossHost): Promise<void> {
  live?.close();
  const sheet = new AcrossSheet(host, "Undo");
  const result = await host.undo();
  sheet.show(lines(result));
  sheet.closeOnly();
}
