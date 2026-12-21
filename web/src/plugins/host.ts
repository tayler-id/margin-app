import type { PluginSpec } from "../bridge/protocol";

/**
 * M32.31: the page's side of the plugins that are on. Each runs in a frame native serves from
 * margin-plugin://<name>/ under a sandbox, and the page talks to it by postMessage alone. The page
 * takes a message only from a frame it made, a plugin hears the note's text only in a call the
 * user made, and no plugin can answer another's call.
 */
export type PluginCallKind = "command" | "slash" | "block";
export type PluginAnswer = { text: string } | { problem: string };

/** What the host needs of one plugin's frame. */
export interface PluginFrame {
  /** The window the frame's messages come from, which identifies them. */
  readonly window: unknown;
  post(message: unknown): void;
  remove(): void;
}

export function domFrame(document: Document): (spec: PluginSpec) => PluginFrame {
  return (spec) => {
    const frame = document.createElement("iframe");
    frame.hidden = true;
    frame.setAttribute("sandbox", "allow-scripts");
    frame.setAttribute("aria-hidden", "true");
    frame.title = `Plugin ${spec.name}`;
    frame.src = `margin-plugin://${spec.name}/`;
    document.body.append(frame);
    return {
      get window() {
        return frame.contentWindow;
      },
      // The frame's origin is opaque, so no narrower target than "*" reaches it.
      post: (message) => frame.contentWindow?.postMessage(message, "*"),
      remove: () => frame.remove(),
    };
  };
}

interface Running {
  spec: PluginSpec;
  frame: PluginFrame;
  ready: boolean;
}

export class PluginHost {
  private readonly running = new Map<string, Running>();
  private readonly pending = new Map<number, { name: string; id: string; settle: (answer: PluginAnswer) => void }>();
  private next = 1;
  /** Hears each plugin start, so the page can draw what it draws. */
  onReady: (name: string) => void = () => {};

  constructor(
    private readonly make: (spec: PluginSpec) => PluginFrame,
    events: EventTarget,
    private readonly limitMs = 2000,
  ) {
    events.addEventListener("message", (event) => {
      if (event instanceof MessageEvent) this.take(event.source, event.data);
    });
  }

  /** Makes a frame for each plugin newly on and takes away the frame of each one turned off. */
  set(specs: readonly PluginSpec[]): void {
    const names = new Set(specs.map(({ name }) => name));
    for (const [name, plugin] of this.running) {
      if (names.has(name)) continue;
      plugin.frame.remove();
      this.running.delete(name);
      for (const [call, waiting] of this.pending) {
        if (waiting.name !== name) continue;
        this.pending.delete(call);
        waiting.settle({ problem: `${name} was turned off.` });
      }
    }
    for (const spec of specs) {
      const plugin = this.running.get(spec.name);
      if (plugin) plugin.spec = spec;
      else this.running.set(spec.name, { spec, frame: this.make(spec), ready: false });
    }
  }

  list(): PluginSpec[] {
    return [...this.running.values()].map(({ spec }) => spec);
  }

  /** Whether a plugin that is on has said it is ready. */
  ready(name: string): boolean {
    return this.running.get(name)?.ready ?? false;
  }

  call(name: string, kind: PluginCallKind, id: string, text: string): Promise<PluginAnswer> {
    const plugin = this.running.get(name);
    if (!plugin) return Promise.resolve({ problem: `${name} is not on.` });
    if (!plugin.ready) return Promise.resolve({ problem: `${name} has not started yet.` });
    const call = this.next++;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (!this.pending.delete(call)) return;
        resolve({ problem: `${name} did not answer within ${this.limitMs / 1000} seconds.` });
        this.restart(name);
      }, this.limitMs);
      this.pending.set(call, {
        name,
        id,
        settle: (answer) => {
          clearTimeout(timer);
          resolve(answer);
        },
      });
      plugin.frame.post({ margin: "call", call, kind, id, text });
    });
  }

  /** A plugin that did not answer may be stuck in its worker, which only taking its frame away ends (M32.F3). */
  private restart(name: string): void {
    const plugin = this.running.get(name);
    if (!plugin) return;
    plugin.frame.remove();
    plugin.frame = this.make(plugin.spec);
    plugin.ready = false;
    for (const [call, waiting] of this.pending) {
      if (waiting.name !== name) continue;
      this.pending.delete(call);
      waiting.settle({ problem: `${name} was started again before it answered.` });
    }
  }

  /** One message from a window, taken only when the window is a frame the host made. */
  take(source: unknown, data: unknown): void {
    if (source === null || source === undefined) return;
    const found = [...this.running].find(([, plugin]) => plugin.frame.window === source);
    if (!found || typeof data !== "object" || data === null) return;
    const [name, plugin] = found;
    const message = data as { margin?: unknown; call?: unknown; text?: unknown; failed?: unknown };
    if (message.margin === "ready") {
      plugin.ready = true;
      this.onReady(name);
      return;
    }
    if (message.margin !== "reply" || typeof message.call !== "number") return;
    const waiting = this.pending.get(message.call);
    if (!waiting || waiting.name !== name) return;
    this.pending.delete(message.call);
    if (typeof message.text === "string") waiting.settle({ text: message.text });
    else if (message.failed === "missing") waiting.settle({ problem: `${name} has nothing called ${waiting.id}.` });
    else if (message.failed === "threw") waiting.settle({ problem: `${name} stopped with an error while it ran ${waiting.id}.` });
    else waiting.settle({ problem: `${name} answered with something that is not text.` });
  }
}
