import type { AIClaudeState, AIContextRow, AIFinishRow, AskNotes, AskPassage, WebToNative } from "../bridge/protocol";
import { type AnswerPart, readAnswer } from "./answer";
import { button, element, plural } from "./across";
import { maskProtected } from "./protect";

/** What Ask About Notes needs from the rest of the page. */
export interface AskHost {
  post(message: WebToNative): void;
  read(question: string): Promise<AskNotes>;
  nextRun(): number;
  restore(): void;
  /** Opens a note by a wiki link's target. */
  open(target: string): void;
  estimate(text: string, detail: string | undefined, context: readonly AIContextRow[], claude: AIClaudeState, runs?: number): string;
  claude(): AIClaudeState | undefined;
}

let live: { text(run: number, text: string): boolean; done(run: number, finish: AIFinishRow): boolean } | undefined;

/** Hands a reply to the sheet when it belongs to its run. */
export const askText = (run: number, text: string) => live?.text(run, text) ?? false;
export const askDone = (run: number, finish: AIFinishRow) => live?.done(run, finish) ?? false;

/** What the model reads, with marked passages as placeholders, as in any run. */
function sourceOf({ id, heading, text }: AskPassage): AskPassage {
  return { id, ...(heading === undefined ? {} : { heading }), text: maskProtected(text).text };
}

const block = ({ id, heading, text }: AskPassage) => `Note: ${id}\n${heading === undefined ? "" : `Heading: ${heading}\n`}${text}`;

class AskSheet {
  private phase: "choose" | "writing" | "answered" = "choose";
  private passages: readonly AskPassage[] = [];
  private context: readonly AIContextRow[] = [];
  private run: number | undefined;
  private reply = "";
  private problem: string | undefined;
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
    private readonly host: AskHost,
    private readonly question: string,
  ) {
    this.sheet.setAttribute("role", "dialog");
    this.sheet.setAttribute("aria-modal", "true");
    this.sheet.setAttribute("aria-label", "Ask About Notes");
    this.sheet.tabIndex = -1;
    const header = element("header", "");
    header.append(element("h2", "", "Ask About Notes"), element("span", "across-ask", question));
    this.sheet.append(header, this.body, this.footer);
    this.backdrop.append(this.sheet);
    window.addEventListener("keydown", this.onKey, true);
    document.body.append(this.backdrop);
    this.sheet.focus();
    live = { text: (run, text) => this.text(run, text), done: (run, finish) => this.done(run, finish) };
  }

  async load(): Promise<void> {
    const { passages, context } = await this.host.read(this.question);
    this.passages = passages.map(sourceOf);
    this.context = context;
    this.draw();
  }

  private close(): void {
    if (this.run !== undefined) this.host.post({ type: "aiCancel", run: this.run });
    window.removeEventListener("keydown", this.onKey, true);
    this.backdrop.remove();
    live = undefined;
    this.host.restore();
  }

  private text(run: number, text: string): boolean {
    if (this.run !== run) return false;
    this.reply += text;
    this.draw();
    return true;
  }

  private done(run: number, finish: AIFinishRow): boolean {
    if (this.run !== run) return false;
    this.run = undefined;
    this.phase = "answered";
    if (finish.kind !== "done") this.problem = finish.reason ?? (finish.kind === "length" ? "The reply was cut short." : "Stopped");
    this.draw();
    return true;
  }

  private draw(): void {
    this.body.replaceChildren();
    this.footer.replaceChildren();
    if (this.phase === "choose") this.drawChoose();
    else if (this.phase === "writing") this.drawWriting();
    else this.drawAnswer();
  }

  private drawChoose(): void {
    const claude = this.host.claude();
    if (this.passages.length === 0 && !this.touched) {
      this.body.append(element("p", "across-line", "No note matches that."));
      this.footer.append(button("Done", () => this.close()));
      return;
    }
    if (claude && this.passages.length > 0) this.body.append(element("p", "across-line", this.bar(claude)));
    for (const passage of this.passages) {
      const group = element("section", "across-note");
      group.setAttribute("role", "group");
      group.setAttribute("aria-label", passage.id);
      const head = element("div", "across-note-head");
      head.append(
        element("h3", "", passage.heading === undefined ? passage.id : `${passage.id}, ${passage.heading}`),
        button(
          "Remove",
          () => {
            this.touched = true;
            this.passages = this.passages.filter((candidate) => candidate !== passage);
            this.draw();
          },
          `Remove ${passage.id}`,
        ),
      );
      group.append(head, element("p", "across-line ask-passage", passage.text));
      this.body.append(group);
    }
    const ask = button("Ask", () => this.send());
    ask.disabled = this.passages.length === 0;
    this.footer.append(button("Cancel", () => this.close()), ask);
  }

  /** Set once the user removes a note, so an empty list reads as their choice. */
  private touched = false;

  private bar(claude: AIClaudeState): string {
    const words = this.passages.reduce((sum, { text }) => sum + text.split(/\s+/).filter(Boolean).length, 0) + this.context.reduce((sum, row) => sum + row.words, 0);
    const named = new Intl.ListFormat("en-US").format([plural(this.passages.length, "note"), ...this.context.map(({ title }) => title)]);
    return `${claude.provider ?? "Claude"} gets ${named}, ${words.toLocaleString("en-US")} words, an estimated cost of ${this.host.estimate(this.passages.map(({ text }) => text).join("\n"), this.question, this.context, claude)}, before thinking.`;
  }

  private send(): void {
    const [first] = this.passages;
    if (!first) return;
    this.run = this.host.nextRun();
    this.phase = "writing";
    this.draw();
    this.host.post({ type: "aiRun", run: this.run, command: "ai.ask", scope: "note", text: this.passages.map(block).join("\n\n"), detail: this.question, note: first.id });
  }

  private drawWriting(): void {
    this.body.append(element("p", "across-answer", this.reply === "" ? "Reading the notes" : this.reply));
    this.footer.append(button("Stop", () => this.run !== undefined && this.host.post({ type: "aiCancel", run: this.run })));
  }

  private drawPart(part: AnswerPart): HTMLElement {
    if (part.kind === "text") return element("span", "", part.text);
    const holder = element("span", "ask-citation");
    const target = part.heading === undefined ? part.note : `${part.note}#${part.heading}`;
    const link = element("a", "ask-link", target);
    link.href = "#";
    link.addEventListener("click", (event) => {
      event.preventDefault();
      this.host.open(target);
      this.close();
    });
    holder.append(link, element("q", "ask-quote", part.quote));
    if (!part.found) holder.append(element("span", "ask-missing", "Not found in note"));
    return holder;
  }

  private drawAnswer(): void {
    if (this.problem !== undefined) this.body.append(element("p", "across-line", this.problem));
    const answer = element("p", "across-answer");
    answer.append(...readAnswer(this.reply, this.passages).map((part) => this.drawPart(part)));
    this.body.append(answer);
    this.footer.append(button("Done", () => this.close()));
  }
}

/** Finds the passages a question points at, shows them, and answers from what the user keeps. */
export function openAsk(host: AskHost, question: string): void {
  void new AskSheet(host, question).load();
}
