/**
 * M32.31 and M32.F3: the script native puts in a plugin's frame, built on its own as plugin-api.js.
 * In the frame it starts the plugin in a module worker, so a plugin that never returns stops only
 * its own thread, and passes messages between the page and the worker. In the worker it gives the
 * plugin `margin.command`, `margin.slash` and `margin.block`, answers the page's calls with what
 * the plugin's function gives back, and says the plugin is ready once its main file has run.
 * Native loads it as a classic script and the worker as a module, so it imports nothing.
 */
type Run = (text: string) => string | Promise<string>;
const kinds = ["command", "slash", "block"] as const;
type Kind = (typeof kinds)[number];

const isKind = (value: unknown): value is Kind => kinds.some((kind) => kind === value);

/** The frame's part. Native's page names the plugin's main file on this script's `data-main`. */
function inFrame(): void {
  const script = document.currentScript;
  const main = script?.getAttribute("data-main");
  if (!(script instanceof HTMLScriptElement) || !main) return;
  // The worker inherits the frame's policy, so it may load scripts from the plugin's own address alone.
  // In the real web view a blob's static imports of margin-plugin: never load, and import() does.
  const source = `import(${JSON.stringify(script.src)}).then(() => import(${JSON.stringify(main)})).then(() => postMessage({ margin: "ready" }));\n`;
  const worker = new Worker(URL.createObjectURL(new Blob([source], { type: "text/javascript" })), { type: "module" });
  worker.addEventListener("message", (event) => parent.postMessage(event.data, "*"));
  addEventListener("message", (event) => {
    if (event.source === parent) worker.postMessage(event.data);
  });
}

/** The worker's part, where the plugin's main file runs. */
function inWorker(): void {
  const reply = (message: unknown): void => (globalThis as unknown as { postMessage(message: unknown): void }).postMessage(message);
  const handlers: Record<Kind, Map<string, Run>> = { command: new Map(), slash: new Map(), block: new Map() };
  Object.assign(globalThis, {
    margin: {
      command: (id: string, run: Run) => void handlers.command.set(id, run),
      slash: (id: string, run: Run) => void handlers.slash.set(id, run),
      block: (language: string, draw: Run) => void handlers.block.set(language, draw),
    },
  });
  addEventListener("message", (event) => {
    const data: unknown = event.data;
    if (typeof data !== "object" || data === null) return;
    const { margin, call, kind, id, text } = data as Record<string, unknown>;
    if (margin !== "call" || typeof call !== "number" || !isKind(kind) || typeof id !== "string" || typeof text !== "string") return;
    const run = handlers[kind].get(id);
    if (!run) {
      reply({ margin: "reply", call, failed: "missing" });
      return;
    }
    Promise.resolve()
      .then(() => run(text))
      .then(
        (answer) => reply({ margin: "reply", call, text: answer }),
        () => reply({ margin: "reply", call, failed: "threw" }),
      );
  });
}

if (typeof document === "undefined") inWorker();
else inFrame();

export {};
