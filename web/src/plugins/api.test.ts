// @vitest-environment happy-dom
import { beforeAll, expect, test, vi } from "vitest";

// M32.F3: the shim's part in a plugin's frame, which starts the plugin in a module worker and passes
// messages between the page and the worker. Here the frame is the test's own window, whose parent
// is itself, so what goes to the parent lands in the spy, and a stand-in Worker keeps what it gets.

const posted = vi.fn();
const made: { url: string; options: unknown; sent: unknown[]; hear?: (event: MessageEvent) => void }[] = [];
const blobs = new Map<string, Blob>();

class StandInWorker {
  private readonly made: (typeof made)[number];
  constructor(url: string, options: unknown) {
    this.made = { url, options, sent: [] };
    made.push(this.made);
  }
  postMessage(data: unknown): void {
    this.made.sent.push(data);
  }
  addEventListener(type: string, hear: (event: MessageEvent) => void): void {
    if (type === "message") this.made.hear = hear;
  }
}

beforeAll(async () => {
  window.postMessage = posted;
  const script = document.createElement("script");
  script.src = "margin-plugin://tidy/.margin/api.js";
  script.setAttribute("data-main", "margin-plugin://tidy/src/main.js");
  Object.defineProperty(document, "currentScript", { configurable: true, value: script });
  Object.assign(globalThis, { Worker: StandInWorker });
  URL.createObjectURL = (blob: Blob) => {
    const url = `blob:stand-in/${blobs.size}`;
    blobs.set(url, blob);
    return url;
  };
  await import("./api");
});

test("the frame starts one module worker that imports the shim, then the main file, then says the plugin is ready", async () => {
  expect(made.map(({ options }) => options)).toEqual([{ type: "module" }]);
  const [worker] = made;
  if (!worker) throw new Error("no worker was made");
  expect(await blobs.get(worker.url)?.text()).toBe(
    'import("margin-plugin://tidy/.margin/api.js").then(() => import("margin-plugin://tidy/src/main.js")).then(() => postMessage({ margin: "ready" }));\n',
  );
});

test("the page's messages go to the worker, the worker's go to the page, and no one else's go anywhere", () => {
  const [worker] = made;
  if (!worker?.hear) throw new Error("the frame does not hear its worker");
  window.dispatchEvent(new MessageEvent("message", { source: window, data: { margin: "call", call: 1 } }));
  window.dispatchEvent(new MessageEvent("message", { source: null, data: { margin: "call", call: 2 } }));
  expect(worker.sent).toEqual([{ margin: "call", call: 1 }]);
  worker.hear(new MessageEvent("message", { data: { margin: "reply", call: 1, text: "x" } }));
  expect(posted).toHaveBeenLastCalledWith({ margin: "reply", call: 1, text: "x" }, "*");
});
