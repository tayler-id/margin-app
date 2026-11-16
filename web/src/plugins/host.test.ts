// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from "vitest";
import type { PluginSpec } from "../bridge/protocol";
import { domFrame, PluginHost, type PluginFrame } from "./host";

// M32.31: the page's side of the plugin frames. A frame stands in for each plugin here, since a
// margin-plugin: frame loads only in the real app.

interface Fake extends PluginFrame {
  readonly window: object;
  readonly posted: unknown[];
  removed: boolean;
}

function setUp(limitMs = 2000) {
  const made: Fake[] = [];
  const host = new PluginHost((spec) => {
    const fake: Fake = { window: { name: spec.name }, posted: [], removed: false, post: (message) => fake.posted.push(message), remove: () => (fake.removed = true) };
    made.push(fake);
    return fake;
  }, new EventTarget(), limitMs);
  return { host, made };
}

const spec = (name: string): PluginSpec => ({ name, commands: [{ id: "count", title: "Count Words" }], slash: [], blocks: [] });
const pending = <T>(promise: Promise<T>): Promise<T | "pending"> => Promise.race([promise, new Promise<"pending">((resolve) => setTimeout(() => resolve("pending"), 0))]);

afterEach(() => {
  vi.useRealTimers();
});

test("a plugin is called once it says it is ready, and its answer comes back", async () => {
  const { host, made } = setUp();
  host.set([spec("wordcount")]);
  const [frame] = made;
  if (!frame) throw new Error("no frame was made");
  expect(await host.call("wordcount", "command", "count", "two words")).toEqual({ problem: "wordcount has not started yet." });
  host.take(frame.window, { margin: "ready" });
  const answer = host.call("wordcount", "command", "count", "two words");
  expect(frame.posted).toEqual([{ margin: "call", call: 1, kind: "command", id: "count", text: "two words" }]);
  host.take(frame.window, { margin: "reply", call: 1, text: "2" });
  expect(await answer).toEqual({ text: "2" });
});

test("a message from a window the page did not make is ignored, and no plugin answers another's call", async () => {
  const { host, made } = setUp();
  host.set([spec("first"), spec("second")]);
  const [first, second] = made;
  if (!first || !second) throw new Error("two frames were not made");
  host.take({ name: "stranger" }, { margin: "ready" });
  expect(await host.call("first", "command", "count", "x")).toEqual({ problem: "first has not started yet." });
  host.take(first.window, { margin: "ready" });
  host.take(second.window, { margin: "ready" });
  const answer = host.call("first", "command", "count", "x");
  host.take({ name: "stranger" }, { margin: "reply", call: 1, text: "from a stranger" });
  host.take(second.window, { margin: "reply", call: 1, text: "from second" });
  expect(await pending(answer)).toBe("pending");
  host.take(first.window, { margin: "reply", call: 1, text: "from first" });
  expect(await answer).toEqual({ text: "from first" });
});

test("an answer that is not text is refused", async () => {
  const { host, made } = setUp();
  host.set([spec("wordcount")]);
  const frame = made[0];
  if (!frame) throw new Error("no frame was made");
  host.take(frame.window, { margin: "ready" });
  const answer = host.call("wordcount", "command", "count", "x");
  host.take(frame.window, { margin: "reply", call: 1, text: 3 });
  expect(await answer).toEqual({ problem: "wordcount answered with something that is not text." });
});

test("a plugin that has nothing for a call, or whose function threw, says so in plain words", async () => {
  const { host, made } = setUp();
  host.set([spec("wordcount")]);
  const frame = made[0];
  if (!frame) throw new Error("no frame was made");
  host.take(frame.window, { margin: "ready" });
  const missing = host.call("wordcount", "command", "absent", "x");
  host.take(frame.window, { margin: "reply", call: 1, failed: "missing" });
  expect(await missing).toEqual({ problem: "wordcount has nothing called absent." });
  const threw = host.call("wordcount", "command", "count", "x");
  host.take(frame.window, { margin: "reply", call: 2, failed: "threw" });
  expect(await threw).toEqual({ problem: "wordcount stopped with an error while it ran count." });
});

test("a plugin that does not answer within the limit gives a problem, and its late answer is ignored", async () => {
  vi.useFakeTimers();
  const { host, made } = setUp();
  host.set([spec("wordcount")]);
  const frame = made[0];
  if (!frame) throw new Error("no frame was made");
  host.take(frame.window, { margin: "ready" });
  const answer = host.call("wordcount", "command", "count", "x");
  vi.advanceTimersByTime(2000);
  expect(await answer).toEqual({ problem: "wordcount did not answer within 2 seconds." });
  expect(() => host.take(frame.window, { margin: "reply", call: 1, text: "late" })).not.toThrow();
});

test("a plugin that does not answer within the limit is started again in a new frame, and its other calls end (M32.F3)", async () => {
  vi.useFakeTimers();
  const { host, made } = setUp();
  host.set([spec("wordcount")]);
  const [first] = made;
  if (!first) throw new Error("no frame was made");
  host.take(first.window, { margin: "ready" });
  const stuck = host.call("wordcount", "command", "count", "x");
  vi.advanceTimersByTime(1000);
  const behind = host.call("wordcount", "command", "count", "y");
  vi.advanceTimersByTime(1000);
  vi.useRealTimers();
  expect(await pending(stuck)).toEqual({ problem: "wordcount did not answer within 2 seconds." });
  expect(await pending(behind)).toEqual({ problem: "wordcount was started again before it answered." });
  expect([first.removed, made.length, host.ready("wordcount")]).toEqual([true, 2, false]);
  host.take(first.window, { margin: "ready" });
  expect(host.ready("wordcount")).toBe(false);
  const fresh = made[1];
  if (!fresh) throw new Error("no new frame was made");
  host.take(fresh.window, { margin: "ready" });
  const again = host.call("wordcount", "command", "count", "z");
  host.take(fresh.window, { margin: "reply", call: 3, text: "1" });
  expect(await again).toEqual({ text: "1" });
});

test("a plugin that is not on is refused, and turning one off takes its frame away and ends its calls", async () => {
  const { host, made } = setUp();
  expect(await host.call("nope", "command", "count", "x")).toEqual({ problem: "nope is not on." });
  host.set([spec("wordcount")]);
  const frame = made[0];
  if (!frame) throw new Error("no frame was made");
  host.take(frame.window, { margin: "ready" });
  const answer = host.call("wordcount", "command", "count", "x");
  host.set([]);
  expect(frame.removed).toBe(true);
  expect(await pending(answer)).toEqual({ problem: "wordcount was turned off." });
});

test("the page hears each plugin start, so it can draw what the plugin draws", () => {
  const { host, made } = setUp();
  const started: string[] = [];
  host.onReady = (name) => started.push(name);
  host.set([spec("first"), spec("second")]);
  const [first, second] = made;
  if (!first || !second) throw new Error("two frames were not made");
  host.take(second.window, { margin: "ready" });
  host.take({ name: "stranger" }, { margin: "ready" });
  host.take(first.window, { margin: "ready" });
  expect(started).toEqual(["second", "first"]);
});

test("the page can ask whether a plugin has started, so a block it failed on is kept only once it ran (M32.F2)", () => {
  const { host, made } = setUp();
  host.set([spec("first")]);
  const [first] = made;
  if (!first) throw new Error("no frame was made");
  expect([host.ready("first"), host.ready("other")]).toEqual([false, false]);
  host.take(first.window, { margin: "ready" });
  expect([host.ready("first"), host.ready("other")]).toEqual([true, false]);
  host.set([]);
  expect(host.ready("first")).toBe(false);
});

test("a plugin that stays on keeps its frame when the list changes", () => {
  const { host, made } = setUp();
  host.set([spec("first")]);
  host.set([spec("first"), spec("second")]);
  expect(made.map((frame) => (frame.window as { name: string }).name)).toEqual(["first", "second"]);
  host.set([spec("second")]);
  expect(made.map((frame) => frame.removed)).toEqual([true, false]);
  expect(host.list().map(({ name }) => name)).toEqual(["second"]);
});

test("a plugin's frame is hidden, sandboxed with scripts alone, and loads the plugin's own address", () => {
  const frame = domFrame(document)(spec("wordcount"));
  const element = document.querySelector("iframe");
  if (!element) throw new Error("no frame in the document");
  expect([element.hidden, element.getAttribute("sandbox"), element.getAttribute("src"), element.title]).toEqual([true, "allow-scripts", "margin-plugin://wordcount/", "Plugin wordcount"]);
  frame.remove();
  expect(document.querySelector("iframe")).toBeNull();
});
