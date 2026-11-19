import type { AIClaudeState, AIContextRow, AIFinishRow, AIPrepared, WebToNative } from "../bridge/protocol";
import { decodeChatList, decodeChatOpened } from "../bridge/protocol";
import { asked, chatAsking, type ChatView, finished, held, newChat, opened, outgoing, received, released, withdrawn } from "./chat";

// M41.3: the chat pane beside the editor (SPEC "Chat"). Answers are drawn as text, never as markup.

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
  estimate(text: string, detail: string | undefined, context: readonly AIContextRow[], claude: AIClaudeState): string;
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
  private open = false;
  /** The turn Claude's line holds back until Send. */
  private pending: Extract<WebToNative, { type: "chatSend" }> | null = null;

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
    head.append(kicker, this.title, this.button("Recent", () => void this.toggleRecent()), this.button("New", () => this.start()), this.button("Close", () => this.close()));
    this.recent.className = "chat-recent";
    this.recent.hidden = true;
    this.log.className = "chat-log";
    this.line.className = "chat-line";
    this.field.className = "chat-field";
    this.field.rows = 3;
    this.field.placeholder = "Ask about this note";
    this.field.setAttribute("aria-label", "Ask about this note");
    this.field.addEventListener("keydown", (event) => {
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
    this.dom.append(grip, head, this.recent, this.log, this.line, this.field);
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
    this.field.focus();
  }

  close(): void {
    if (!this.open) return;
    this.open = false;
    this.recent.hidden = true;
    this.host.shown(false);
    this.host.focusEditor();
  }

  private start(): void {
    this.pending = null;
    this.view = newChat(chatId());
    this.recent.hidden = true;
    this.render();
    this.field.focus();
  }

  private async send(): Promise<void> {
    if (this.view.asked !== null) return;
    const { id, text } = this.host.note();
    const message = outgoing(this.view.id, id, text, this.field.value);
    if (!message) return;
    this.field.value = "";
    const claude = this.host.claude();
    if (claude) {
      // Before Claude gets the note, the user sees what goes and what it costs, as with every run.
      this.view = held(this.view, message.question, null);
      this.render();
      const { context, refusal } = await this.host.prepare();
      if (this.view.id !== message.chat || this.view.asked !== message.question) return;
      const sentence = refusal === undefined ? chatAsking(this.view, id, message.text, context, this.host.estimate([message.text, ...this.view.turns.map((turn) => turn.text)].join("\n"), message.question, context, claude)) : null;
      if (sentence !== null) {
        this.pending = message;
        this.view = held(this.view, message.question, sentence);
        this.render();
        return;
      }
    }
    this.view = asked(this.view, message.question);
    this.render();
    void this.host.post(message);
  }

  private release(): void {
    const message = this.pending;
    if (message === null || message.chat !== this.view.id) return;
    this.pending = null;
    this.view = released(this.view);
    this.render();
    this.field.focus();
    void this.host.post(message);
  }

  private withdraw(): void {
    const message = this.pending;
    if (message === null) return;
    this.pending = null;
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

  done(chat: string, finish: AIFinishRow, leftOut?: string): void {
    if (chat !== this.view.id) return;
    this.view = finished(this.view, finish, leftOut);
    this.render();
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
    this.view = opened(id, turns);
    this.recent.hidden = true;
    this.render();
    this.field.focus();
  }

  private render(): void {
    this.title.textContent = this.view.turns[0]?.text ?? this.view.asked ?? "New chat";
    const rows = this.view.turns.map((turn) => this.row(turn.role === "user" ? "You" : "Margin", turn.text));
    if (this.view.asked !== null) rows.push(this.row("You", this.view.asked));
    if (this.view.waiting !== null) rows.push(this.asking(this.view.waiting));
    else if (this.view.answer !== null) rows.push(this.row("Margin", this.view.answer === "" ? "…" : this.view.answer));
    if (rows.length === 0) rows.push(Object.assign(document.createElement("div"), { className: "chat-empty", textContent: "Ask about the open note. It goes along with each question, as it is when you ask." }));
    this.log.replaceChildren(...rows);
    this.log.scrollTop = this.log.scrollHeight;
    this.line.textContent = this.view.line ?? "";
    this.line.hidden = this.view.line === null;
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
