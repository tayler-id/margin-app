import type { AIClaudeState, AIContextRow, AIFinishRow, AIPage, AIPrepared, ChatAddition, ChatCallRow, ChatSearchRow, ChatToolRow, WebToNative } from "../bridge/protocol";
import { type ChatPassage, type ChatReads, decodeChatAdded, decodeChatFound, decodeChatList, decodeChatOpened, decodeChatSaved, decodeNoteListResult, type ChatTurn } from "../bridge/protocol";
import { plural } from "./across";
import { additionDetail, additionRows, allNotes, countRows, missed, answerParts, asked, atChoices, atWord, called, chatAsking, choiceLabel, type ChatPart, type ChatView, finished, held, newChat, noteWords, opened, outgoing, passageRows, passagesLine, passageTitle, placeChange, received, released, searched, toolsListed, turnSources, withdrawn, withoutAt } from "./chat";

// M41.3: the chat pane beside the editor (SPEC "Chat"). Answers are drawn as text, never as markup,
// with their citations as links and their suggested changes as blocks with Apply (M41.5).

export interface ChatHost {
  post(message: WebToNative): Promise<unknown>;
  /** The open note's id and text, or an empty id with no note open. */
  note(): { id: string; text: string };
  focusEditor(): void;
  /** Puts the pane beside the editor, or takes it away. */
  shown(open: boolean): void;
  /** The folder's rules for a run, as every AI command reads them first. */
  prepare(): Promise<AIPrepared>;
  /** Claude's model and prices when Claude answers, or undefined on this Mac. */
  claude(): AIClaudeState | undefined;
  estimate(text: string, detail: string | undefined, context: readonly AIContextRow[], claude: AIClaudeState, runs?: number, searches?: number): string;
  /** Opens a web page in the browser (M41.20). */
  openWeb(href: string): void;
  /** A note's text as native reads it, to check an answer's quotes, or null when it cannot. */
  peek(id: string): Promise<string | null>;
  /** Opens a note by a wiki link's target. */
  openLink(target: string): void;
  /** Puts `text` over `from` to `to` of the open note as a proposal, or says why it cannot. */
  propose(from: number, to: number, text: string): string | null;
}

/** A chat's id, as native reads it with UUID(uuidString:). */
export function chatId(random: (bytes: Uint8Array<ArrayBuffer>) => void = (bytes) => crypto.getRandomValues(bytes)): string {
  const bytes = new Uint8Array(new ArrayBuffer(16));
  random(bytes);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0").toUpperCase()).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export class ChatPane {
  readonly dom = document.createElement("aside");
  private view: ChatView = newChat(chatId());
  private readonly title = document.createElement("span");
  private readonly recent = document.createElement("div");
  private readonly log = document.createElement("div");
  private readonly line = document.createElement("div");
  private readonly field = document.createElement("textarea");
  /** What goes along, above the field: the open note first, then what `@` added (M41.4). */
  private readonly going = document.createElement("div");
  private readonly goingList = document.createElement("div");
  private readonly choices = document.createElement("div");
  /** The notes and folders `@` added to this chat, as native last counted them. */
  private additions: ChatAddition[] = [];
  /** The passages All notes found for the question that waits, each a row Remove takes off (M50.7). */
  private passages: ChatPassage[] = [];
  /** All notes' count from the index for the question that waits, a row Remove takes off (M50.8). */
  private counted: string | null = null;
  /** What the turn may read with Margin's note tools, when the model takes tools (M50.9). */
  private reads: ChatReads | null = null;
  /** The notes the answer that missed already had, which Search Harder's search leaves out (M50.10). */
  private excluding: string[] | null = null;
  /** The line for the question that waits, worked out again when a passage leaves the list. */
  private line_: (() => string | null) | null = null;
  /** The open note the list's Remove took off. It stays home until another note opens or a chat starts. */
  private kept: string | null = null;
  /** The `@` word being completed, the notes and folders it may become, and the one Return picks. */
  private at: { start: number; query: string } | null = null;
  private options: string[] = [];
  private active = 0;
  private ids: readonly string[] | null = null;
  private open = false;
  /** The turn Claude's line holds back until Send. */
  private pending: Extract<WebToNative, { type: "chatSend" }> | null = null;
  /** Web Search, with Claude only, off until turned on (M41.20). */
  private searching = false;
  private readonly searchToggle: HTMLButtonElement;
  /** The tools the chat may call, and the calls the user has answered (M41.21). */
  private readonly toolList = document.createElement("div");
  private readonly answered = new Set<string>();
  /** The notes other than the open one that answers' quotes are checked against, as native read them, and those asked for. */
  private readonly texts = new Map<string, string>();
  private readonly reading = new Set<string>();

  constructor(private readonly host: ChatHost) {
    this.dom.className = "chat";
    this.dom.setAttribute("aria-label", "Chat");
    const grip = document.createElement("div");
    grip.className = "chat-grip";
    grip.addEventListener("pointerdown", (event) => this.drag(event, grip));
    const head = document.createElement("div");
    head.className = "chat-head";
    const kicker = document.createElement("span");
    kicker.className = "chat-kicker";
    kicker.textContent = "Chat";
    this.title.className = "chat-title";
    this.searchToggle = this.button("Web Search", () => this.toggleSearch());
    this.searchToggle.classList.add("chat-toggle");
    this.searchToggle.setAttribute("aria-pressed", "false");
    head.append(kicker, this.title, this.searchToggle, this.button("Recent", () => void this.toggleRecent()), this.button("New", () => this.start()), this.saveButton(), this.button("Close", () => this.close()));
    this.recent.className = "chat-recent";
    this.recent.hidden = true;
    this.log.className = "chat-log";
    this.line.className = "chat-line";
    this.field.className = "chat-field";
    this.field.rows = 3;
    this.field.placeholder = "Ask, or type @ to add a note";
    this.field.setAttribute("aria-label", "Ask about this note");
    this.going.className = "chat-going";
    const goingKicker = document.createElement("div");
    goingKicker.className = "chat-going-kicker";
    goingKicker.textContent = "Goes along";
    this.goingList.setAttribute("role", "list");
    this.goingList.setAttribute("aria-label", "Goes along");
    this.going.append(goingKicker, this.goingList);
    this.choices.className = "chat-choices";
    this.choices.setAttribute("role", "listbox");
    this.choices.setAttribute("aria-label", "Notes and folders");
    this.choices.hidden = true;
    this.field.addEventListener("input", () => void this.complete());
    this.field.addEventListener("focus", () => this.renderGoing());
    this.field.addEventListener("keydown", (event) => {
      if (this.options.length > 0 && !event.isComposing) {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          this.active = (this.active + (event.key === "ArrowDown" ? 1 : this.options.length - 1)) % this.options.length;
          this.renderChoices();
          return;
        }
        if ((event.key === "Enter" && !event.shiftKey && !event.metaKey) || event.key === "Tab") {
          event.preventDefault();
          void this.pick(this.options[this.active]);
          return;
        }
        if (event.key === "Escape") {
          event.preventDefault();
          this.closeChoices();
          return;
        }
      }
      if (event.key === "Enter" && event.metaKey && this.pending !== null) {
        event.preventDefault();
        this.release();
      } else if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        void this.send();
      } else if (event.key === "Escape") {
        event.preventDefault();
        this.host.focusEditor();
      }
    });
    this.toolList.className = "chat-tools";
    this.dom.append(grip, head, this.toolList, this.recent, this.log, this.line, this.going, this.choices, this.field);
    this.render();
  }

  private button(name: string, action: () => void): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "chat-action";
    button.textContent = name;
    button.addEventListener("click", action);
    return button;
  }

  /** Ask in Chat: the pane opens, or comes back into view, with the field ready to type in. */
  show(): void {
    if (!this.open) {
      this.open = true;
      this.host.shown(true);
    }
    this.aiChanged();
    this.renderGoing();
    this.field.focus();
  }

  /** Web Search shows only with Claude, and turns off when Claude is no longer chosen (M41.20). */
  aiChanged(): void {
    const claude = this.host.claude();
    this.searchToggle.hidden = claude === undefined || claude.provider !== undefined;
    if (this.searchToggle.hidden && this.searching) this.toggleSearch();
  }

  /** Another note opened, so the list's first row is that note. */
  noteChanged(): void {
    this.renderGoing();
  }

  close(): void {
    if (!this.open) return;
    // The chat's MCP servers run only while it is open (M41.21).
    void this.host.post({ type: "chatClose", chat: this.view.id });
    this.open = false;
    this.recent.hidden = true;
    this.host.shown(false);
    this.host.focusEditor();
  }

  private start(): void {
    void this.host.post({ type: "chatClose", chat: this.view.id });
    this.pending = null;
    this.additions = [];
    this.passages = [];
    this.counted = null;
    this.reads = null;
    this.line_ = null;
    this.kept = null;
    this.closeChoices();
    this.view = newChat(chatId());
    this.recent.hidden = true;
    this.render();
    this.field.focus();
  }

  private async send(): Promise<void> {
    if (this.view.asked !== null) return;
    const open = this.host.note();
    const id = this.kept === open.id ? "" : open.id;
    const everywhere = this.additions.some(({ path }) => path === allNotes);
    const built = outgoing(this.view.id, id, open.text, this.field.value, this.additions.map(({ path }) => path).filter((path) => path !== allNotes));
    if (!built) return;
    this.field.value = "";
    const claude = this.host.claude();
    const searches = this.searching && claude !== undefined;
    const message = searches ? { ...built, webSearch: true } : built;
    if (everywhere) {
      // M50.7: native finds what the question would send, and the list shows it before anything goes.
      this.view = held(this.view, message.question, null);
      this.render();
      const excluding = this.excluding;
      this.excluding = null;
      const found = decodeChatFound(await this.host.post({ type: "chatFind", chat: message.chat, question: message.question, ...(excluding === null ? {} : { excluding }) }));
      if (this.view.id !== message.chat || this.view.asked !== message.question) return;
      this.passages = found.passages;
      this.counted = found.count ?? null;
      this.reads = found.reads ?? null;
    }
    if (claude) {
      // Before Claude gets the note, the user sees what goes and what it costs, as with every run.
      this.view = held(this.view, message.question, null);
      this.render();
      const { context: rules, refusal } = await this.host.prepare();
      if (this.view.id !== message.chat || this.view.asked !== message.question) return;
      if (refusal === undefined) {
        this.line_ = () => {
          const context = [...rules, ...additionRows(this.additions), ...passageRows(this.passages), ...countRows(this.counted)];
          const reads = this.reads ?? undefined;
          const estimated = reads === undefined ? context : [...context, { title: "reads", words: reads.words, bytes: 0 }];
          return chatAsking(this.view, id, message.text, context, this.host.estimate([message.text, ...this.view.turns.map((turn) => turn.text)].join("\n"), message.question, estimated, claude, 1, searches ? 5 : 0), claude.provider, searches, reads);
        };
        const sentence = this.line_();
        if (sentence !== null) {
          this.pending = message;
          this.view = held(this.view, message.question, sentence);
          this.render();
          return;
        }
      }
    } else if (everywhere) {
      this.line_ = () => passagesLine(this.passages);
      this.pending = message;
      this.view = held(this.view, message.question, this.line_());
      this.render();
      return;
    }
    const going = this.withPassages(message);
    this.view = asked(this.view, message.question);
    this.render();
    void this.host.post(going);
  }

  /** The turn with the passages the list still holds, which native reads again before any goes. */
  private withPassages(message: Extract<WebToNative, { type: "chatSend" }>): Extract<WebToNative, { type: "chatSend" }> {
    const passages = this.passages.map(({ note, hash, words }) => ({ note, hash, words }));
    const counts = this.counted !== null;
    const reads = this.reads !== null;
    this.passages = [];
    this.counted = null;
    this.reads = null;
    this.line_ = null;
    return { ...message, ...(passages.length === 0 ? {} : { passages }), ...(counts ? { count: true } : {}), ...(reads ? { notes: true } : {}) };
  }

  /** A passage left the list while its question waits, so the line counts what goes now. */
  private recount(): void {
    const line = this.line_?.() ?? null;
    if (this.pending === null || this.view.asked === null || line === null) return;
    this.view = held(this.view, this.view.asked, line);
    this.render();
  }

  private release(): void {
    const message = this.pending;
    if (message === null || message.chat !== this.view.id) return;
    this.pending = null;
    const going = this.withPassages(message);
    this.view = released(this.view);
    this.render();
    this.field.focus();
    void this.host.post(going);
  }

  private withdraw(): void {
    const message = this.pending;
    if (message === null) return;
    this.pending = null;
    this.passages = [];
    this.counted = null;
    this.reads = null;
    this.line_ = null;
    this.view = withdrawn(this.view);
    this.field.value = message.question;
    this.render();
    this.field.focus();
  }

  /** A piece of an answer from native, for this chat only. */
  text(chat: string, piece: string): void {
    if (chat !== this.view.id) return;
    this.view = received(this.view, piece);
    this.render();
  }

  private toggleSearch(): void {
    this.searching = !this.searching;
    this.searchToggle.setAttribute("aria-pressed", String(this.searching));
  }

  /** The tools this chat may call (M41.21). */
  toolsFor(chat: string, tools: readonly ChatToolRow[]): void {
    if (chat !== this.view.id) return;
    this.view = toolsListed(this.view, tools);
    this.render();
  }

  /** A call that waits for the user, or one that ran or was denied. */
  call(chat: string, call: ChatCallRow): void {
    if (chat !== this.view.id) return;
    this.view = called(this.view, call);
    this.render();
  }

  private answer(call: ChatCallRow, allow: boolean): void {
    this.answered.add(call.id);
    void this.host.post({ type: "chatToolAnswer", chat: this.view.id, id: call.id, allow });
    this.render();
  }

  private renderTools(): void {
    this.toolList.hidden = this.view.tools.length === 0;
    const kicker = Object.assign(document.createElement("div"), { className: "chat-sources-kicker", textContent: "Tools" });
    const list = document.createElement("div");
    list.setAttribute("role", "list");
    list.setAttribute("aria-label", "Tools");
    list.append(...this.view.tools.map(({ server, name, readOnly }) => Object.assign(document.createElement("div"), { role: "listitem", textContent: `${name} from ${server}${readOnly ? "" : ", asks first"}` })));
    for (const item of list.children) item.setAttribute("role", "listitem");
    this.toolList.replaceChildren(kicker, list);
  }

  /** One tool call: who wants to run what, with its arguments, then what it gave back. */
  private callRow(call: ChatCallRow): HTMLElement {
    const row = document.createElement("div");
    row.className = "chat-call";
    const said = {
      asked: `${call.server} wants to run ${call.tool}`,
      ran: `Ran ${call.tool} from ${call.server}`,
      denied: `Denied ${call.tool} from ${call.server}`,
      failed: `${call.tool} from ${call.server} failed`,
    }[call.state];
    row.append(Object.assign(document.createElement("div"), { textContent: said }), Object.assign(document.createElement("pre"), { className: "chat-call-arguments", textContent: call.arguments }));
    if (call.result !== undefined && call.result !== "") row.append(Object.assign(document.createElement("div"), { className: "chat-call-result", textContent: call.result }));
    if (call.state === "asked" && !this.answered.has(call.id)) {
      const choices = document.createElement("div");
      choices.className = "chat-call-choices";
      choices.append(this.button("Allow Once", () => this.answer(call, true)), this.button("Deny", () => this.answer(call, false)));
      row.append(choices);
    }
    return row;
  }

  /** A web search native ran for this chat's turn (M41.20). */
  search(chat: string, search: ChatSearchRow): void {
    if (chat !== this.view.id) return;
    this.view = searched(this.view, search);
    this.render();
  }

  done(chat: string, finish: AIFinishRow, leftOut?: string, notes?: readonly string[], sources?: readonly AIPage[]): void {
    if (chat !== this.view.id) return;
    this.view = finished(this.view, finish, leftOut, notes, sources);
    this.render();
  }

  /** Save Chat as Note, short in the header so the chat's title keeps its room. Its name and tooltip say it whole. */
  private saveButton(): HTMLButtonElement {
    const button = this.button("Save", () => void this.save());
    button.setAttribute("aria-label", "Save as Note");
    button.title = "Save as Note";
    return button;
  }

  /** Save Chat as Note: native writes the chat's saved turns as a note, and the line says which. */
  private async save(): Promise<void> {
    const chat = this.view.id;
    const saved = decodeChatSaved(await this.host.post({ type: "chatSave", chat }));
    if (chat !== this.view.id) return;
    this.say("problem" in saved ? saved.problem : `Saved as the note \u201c${saved.title}\u201d.`);
  }

  private say(line: string): void {
    this.view = { ...this.view, line };
    this.render();
  }

  /** Apply: the change goes where the open note holds its text once, as a proposal the user reviews. */
  private apply(search: string, replace: string): void {
    const place = placeChange(this.host.note().text, search);
    const problem = "problem" in place ? place.problem : this.host.propose(place.from, place.to, replace);
    if (problem !== null) this.say(problem);
  }

  /** Reads each note a turn's quotes name that is not open, once, and draws the answer again when it arrives. */
  private read(notes: readonly string[] | undefined): boolean {
    const open = this.host.note().id;
    let waiting = false;
    for (const id of notes ?? []) {
      if (id === open || this.texts.has(id)) continue;
      waiting = true;
      if (this.reading.has(id)) continue;
      this.reading.add(id);
      void this.host.peek(id).then((text) => {
        this.texts.set(id, text ?? "");
        this.reading.delete(id);
        this.render();
      });
    }
    return waiting;
  }

  private async toggleRecent(): Promise<void> {
    if (!this.recent.hidden) {
      this.recent.hidden = true;
      return;
    }
    const chats = decodeChatList(await this.host.post({ type: "chatList" }));
    this.recent.replaceChildren(
      ...(chats.length === 0
        ? [Object.assign(document.createElement("div"), { className: "chat-recent-empty", textContent: "No saved chats yet." })]
        : chats.map((chat) => this.button(chat.title, () => void this.load(chat.id)))),
    );
    this.recent.hidden = false;
  }

  private async load(id: string): Promise<void> {
    const turns = decodeChatOpened(await this.host.post({ type: "chatOpen", chat: id }));
    this.pending = null;
    this.additions = [];
    this.passages = [];
    this.counted = null;
    this.reads = null;
    this.line_ = null;
    this.kept = null;
    this.closeChoices();
    this.view = opened(id, turns);
    this.recent.hidden = true;
    this.render();
    this.field.focus();
  }

  private render(): void {
    this.title.textContent = this.view.turns[0]?.text ?? this.view.asked ?? "New chat";
    this.aiChanged();
    this.renderTools();
    const rows = this.view.turns.flatMap((turn) => (turn.role === "user" ? [this.row("You", turn.text)] : [...(turn.searches ?? []).map((search) => this.searchRow(search)), ...(turn.calls ?? []).map((call) => this.callRow(call)), this.answerRow(turn)]));
    if (this.view.asked !== null) rows.push(this.row("You", this.view.asked), ...this.view.searches.map((search) => this.searchRow(search)), ...this.view.calls.map((call) => this.callRow(call)));
    if (this.view.waiting !== null) rows.push(this.asking(this.view.waiting));
    else if (this.view.answer !== null) rows.push(this.row("Margin", this.view.answer === "" ? "…" : this.view.answer));
    if (rows.length === 0) rows.push(Object.assign(document.createElement("div"), { className: "chat-empty", textContent: "Ask about the open note. It goes along with each question, as it is when you ask." }));
    this.log.replaceChildren(...rows);
    this.log.scrollTop = this.log.scrollHeight;
    this.line.textContent = this.view.line ?? "";
    this.line.hidden = this.view.line === null;
    this.renderGoing();
  }

  /** The open note, unless Remove kept it home, then each note or folder `@` added, each with its words and a Remove button. */
  private renderGoing(): void {
    const { id, text } = this.host.note();
    const rows: HTMLElement[] = [];
    if (id !== "" && this.kept !== id) {
      rows.push(this.goingRow(id, plural(noteWords(text), "word"), () => {
        this.kept = id;
        this.renderGoing();
      }));
    }
    for (const addition of this.additions) {
      rows.push(this.goingRow(choiceLabel(addition.path), additionDetail(addition), () => {
        this.additions = this.additions.filter((each) => each !== addition);
        this.renderGoing();
      }));
    }
    if (this.counted !== null) {
      rows.push(this.goingRow("Count from the index", this.counted, () => {
        this.counted = null;
        this.renderGoing();
        this.recount();
      }));
    }
    for (const passage of this.passages) {
      rows.push(this.goingRow(passageTitle(passage), plural(passage.words, "word"), () => {
        this.passages = this.passages.filter((each) => each !== passage);
        this.renderGoing();
        this.recount();
      }));
    }
    this.goingList.replaceChildren(...rows);
    this.going.hidden = rows.length === 0;
  }

  private goingRow(title: string, detail: string, remove: () => void): HTMLElement {
    const row = document.createElement("div");
    row.className = "chat-going-row";
    row.setAttribute("role", "listitem");
    const name = document.createElement("span");
    name.className = "chat-going-title";
    name.textContent = title;
    const about = document.createElement("span");
    about.className = "chat-going-detail";
    about.textContent = detail;
    const button = this.button("Remove", () => {
      remove();
      this.field.focus();
    });
    button.setAttribute("aria-label", `Remove ${title}`);
    row.append(name, about, button);
    return row;
  }

  /** Each keystroke finds the `@` word the caret ends, and offers the notes and folders it may become. */
  private async complete(): Promise<void> {
    const at = atWord(this.field.value, this.field.selectionStart ?? this.field.value.length);
    this.at = at;
    if (at === null) return this.closeChoices();
    this.ids ??= decodeNoteListResult(await this.host.post({ type: "listNotes" })).ids;
    // A later keystroke started its own look, so this one's choices are stale.
    if (this.at !== at) return;
    this.options = atChoices(this.ids, at.query, this.additions.map(({ path }) => path));
    this.active = 0;
    this.renderChoices();
  }

  private renderChoices(): void {
    this.choices.replaceChildren(
      ...this.options.map((path, index) => {
        const option = document.createElement("div");
        option.className = "chat-choice";
        option.setAttribute("role", "option");
        option.setAttribute("aria-selected", String(index === this.active));
        option.textContent = choiceLabel(path);
        // Pressing keeps the field focused, so the pick lands where the caret was.
        option.addEventListener("mousedown", (event) => {
          event.preventDefault();
          void this.pick(path);
        });
        return option;
      }),
    );
    this.choices.hidden = this.options.length === 0;
  }

  private closeChoices(): void {
    this.at = null;
    this.options = [];
    this.ids = null;
    this.choices.replaceChildren();
    this.choices.hidden = true;
  }

  /** The `@` word leaves the field, and native counts what the note or folder would send as the folder's rules let it. */
  private async pick(path: string | undefined): Promise<void> {
    const at = this.at;
    if (path === undefined || at === null) return;
    this.field.value = withoutAt(this.field.value, at);
    this.field.setSelectionRange(at.start, at.start);
    this.closeChoices();
    if (path === allNotes) {
      // Native finds All notes' passages when a question is sent, so there is nothing to count yet.
      this.additions = [...this.additions.filter((each) => each.path !== allNotes), { path: allNotes, words: 0, notes: 0, keptOut: 0 }];
      return this.renderGoing();
    }
    const chat = this.view.id;
    const rows = decodeChatAdded(await this.host.post({ type: "chatAdd", paths: [path] }));
    if (chat !== this.view.id) return;
    for (const row of rows) this.additions = [...this.additions.filter((each) => each.path !== row.path), row];
    this.renderGoing();
  }

  private asking(sentence: string): HTMLElement {
    const bar = document.createElement("div");
    bar.className = "chat-asking";
    bar.setAttribute("role", "group");
    bar.setAttribute("aria-label", "Before this leaves your Mac");
    const kicker = document.createElement("div");
    kicker.className = "chat-asking-kicker";
    kicker.textContent = "Before this leaves your Mac";
    const text = document.createElement("p");
    text.className = "chat-asking-text";
    text.textContent = sentence;
    const actions = document.createElement("div");
    actions.className = "chat-asking-actions";
    const send = this.button("Send", () => this.release());
    send.title = "Send ⌘↩";
    actions.append(send, this.button("Cancel", () => this.withdraw()));
    bar.append(kicker, text, actions);
    return bar;
  }

  /** An answer, its citations checked against the notes that went with its turn and its changes each with Apply. */
  private answerRow(turn: ChatTurn): HTMLElement {
    const row = this.row("Margin", "");
    const body = row.querySelector(".chat-text");
    if (!body) return row;
    // Until native has read a note the turn sent, its quotes are not marked either way.
    const waiting = this.read(turn.notes);
    const parts = answerParts(turn.text, turnSources(turn.notes, this.host.note(), this.texts));
    // A change block keeps its own space, so the blank lines the model put round it go.
    const trimmed = parts.map((part, index): ChatPart => {
      if (part.kind !== "text") return part;
      let text = part.text;
      if (parts[index + 1]?.kind === "change") text = text.replace(/\n+$/, "");
      if (parts[index - 1]?.kind === "change") text = text.replace(/^\n+/, "");
      return { kind: "text", text };
    });
    body.append(...trimmed.map((part) => this.part(part, waiting)));
    // M50.10: the newest answer that says the notes do not hold it can ask again, wider.
    if (missed(turn.text) && this.view.asked === null && this.view.turns.at(-1) === turn) {
      row.append(this.button("Search Harder", () => void this.harder(turn)));
    }
    if (turn.sources && turn.sources.length > 0) {
      const sources = document.createElement("div");
      sources.className = "chat-sources";
      const kicker = Object.assign(document.createElement("div"), { className: "chat-sources-kicker", textContent: "Sources" });
      const list = this.pages(turn.sources);
      list.setAttribute("aria-label", "Sources");
      sources.append(kicker, list);
      row.append(sources);
    }
    return row;
  }

  /** Asks the question again across all notes, without the notes the answer that missed had. */
  private async harder(turn: ChatTurn): Promise<void> {
    const at = this.view.turns.indexOf(turn);
    const question = this.view.turns.slice(0, at).reverse().find(({ role }) => role === "user")?.text;
    if (question === undefined) return;
    if (!this.additions.some(({ path }) => path === allNotes)) this.additions = [...this.additions, { path: allNotes, words: 0, notes: 0, keptOut: 0 }];
    this.excluding = [...(turn.notes ?? [])];
    this.field.value = question;
    await this.send();
  }

  /** One web search: its query and the pages it read, or why none came (M41.20). */
  private searchRow(search: ChatSearchRow): HTMLElement {
    const row = document.createElement("div");
    row.className = "chat-search";
    const said = document.createElement("div");
    said.textContent = `Searched the web for “${search.query}”${search.problem === undefined ? "" : `. ${search.problem}`}`;
    row.append(said);
    if (search.pages.length > 0) row.append(this.pages(search.pages));
    return row;
  }

  /** Pages as links, which open in the browser rather than in the panel. */
  private pages(pages: readonly AIPage[]): HTMLElement {
    const list = document.createElement("div");
    list.className = "chat-pages";
    list.setAttribute("role", "list");
    list.append(
      ...pages.map(({ title, url }) => {
        const item = document.createElement("div");
        item.setAttribute("role", "listitem");
        const link = Object.assign(document.createElement("a"), { href: url, textContent: title });
        link.addEventListener("click", (event) => {
          event.preventDefault();
          this.host.openWeb(url);
        });
        item.append(link);
        return item;
      }),
    );
    return list;
  }

  private part(part: ChatPart, waiting: boolean): Node {
    if (part.kind === "text") return document.createTextNode(part.text);
    if (part.kind === "change") return this.change(part.search, part.replace);
    const holder = document.createElement("span");
    holder.className = "chat-citation";
    const target = part.heading === undefined ? part.note : `${part.note}#${part.heading}`;
    const link = document.createElement("a");
    link.className = "chat-cite";
    link.href = "#";
    link.textContent = target;
    link.addEventListener("click", (event) => {
      event.preventDefault();
      this.host.openLink(target);
    });
    const quote = document.createElement("q");
    quote.className = "chat-quote";
    quote.textContent = part.quote;
    holder.append(link, quote);
    if (!part.found && !waiting) {
      const missing = document.createElement("span");
      missing.className = "chat-missing";
      missing.textContent = "Not found in note";
      holder.append(missing);
    }
    return holder;
  }

  /** A change the answer suggests: what it replaces, what it puts there, and Apply. */
  private change(search: string, replace: string): HTMLElement {
    const block = document.createElement("div");
    block.className = "chat-change";
    block.setAttribute("role", "group");
    block.setAttribute("aria-label", "Suggested change");
    const kicker = document.createElement("div");
    kicker.className = "chat-change-kicker";
    kicker.textContent = "Suggested change";
    const before = document.createElement("del");
    before.className = "chat-change-before";
    before.textContent = search;
    const after = document.createElement("ins");
    after.className = "chat-change-after";
    after.textContent = replace;
    block.append(kicker, before, after, this.button("Apply", () => this.apply(search, replace)));
    return block;
  }

  private row(who: string, text: string): HTMLElement {
    const row = document.createElement("div");
    row.className = "chat-turn";
    row.dataset.who = who === "You" ? "user" : "assistant";
    const label = document.createElement("div");
    label.className = "chat-who";
    label.textContent = who;
    const body = document.createElement("div");
    body.className = "chat-text";
    body.textContent = text;
    row.append(label, body);
    return row;
  }

  /** The grip on the pane's left edge widens it, between 240 points and three fifths of the page. */
  private drag(event: PointerEvent, grip: HTMLElement): void {
    event.preventDefault();
    const start = event.clientX;
    const width = this.dom.getBoundingClientRect().width;
    grip.setPointerCapture(event.pointerId);
    const move = (next: PointerEvent) => {
      const wanted = Math.min(Math.max(width + start - next.clientX, 240), window.innerWidth * 0.6);
      this.dom.style.setProperty("--chat-width", `${Math.round(wanted)}px`);
    };
    const end = () => {
      grip.removeEventListener("pointermove", move);
      grip.removeEventListener("pointerup", end);
    };
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", end);
  }
}

let pane: ChatPane | undefined;

export function connectChat(chat: ChatPane): void {
  pane = chat;
}

/** Ask in Chat, from the palette, ⌘J and the note menu. */
export function openChat(): void {
  pane?.show();
}
