/**
 * M32.31: the script native puts before a plugin's main file in its frame, built on its own as
 * plugin-api.js. It gives the plugin `margin.command`, `margin.slash` and `margin.block`, answers
 * the page's calls with what the plugin's function gives back, and says the plugin is ready once
 * its main file has run. The frame loads it as a classic script, so it imports nothing.
 */
type Run = (text: string) => string | Promise<string>;
const kinds = ["command", "slash", "block"] as const;
type Kind = (typeof kinds)[number];
const handlers: Record<Kind, Map<string, Run>> = { command: new Map(), slash: new Map(), block: new Map() };

Object.assign(globalThis, {
  margin: {
    command: (id: string, run: Run) => void handlers.command.set(id, run),
    slash: (id: string, run: Run) => void handlers.slash.set(id, run),
    block: (language: string, draw: Run) => void handlers.block.set(language, draw),
  },
});

const isKind = (value: unknown): value is Kind => kinds.some((kind) => kind === value);

addEventListener("message", (event) => {
  if (event.source !== parent) return;
  const data: unknown = event.data;
  if (typeof data !== "object" || data === null) return;
  const { margin, call, kind, id, text } = data as Record<string, unknown>;
  if (margin !== "call" || typeof call !== "number" || !isKind(kind) || typeof id !== "string" || typeof text !== "string") return;
  const run = handlers[kind].get(id);
  if (!run) {
    parent.postMessage({ margin: "reply", call, failed: "missing" }, "*");
    return;
  }
  Promise.resolve()
    .then(() => run(text))
    .then(
      (answer) => parent.postMessage({ margin: "reply", call, text: answer }, "*"),
      () => parent.postMessage({ margin: "reply", call, failed: "threw" }, "*"),
    );
});

// Module scripts run before load, so the plugin's main file has added its functions by now.
addEventListener("load", () => parent.postMessage({ margin: "ready" }, "*"));

export {};
