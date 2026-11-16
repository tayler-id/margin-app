// @vitest-environment node
import { beforeAll, expect, test, vi } from "vitest";

// M32.F3: the shim's part in a plugin's worker, where the plugin's main file runs. A worker has no
// document, so here the test's global stands in for the worker's, and what it posts lands in the spy.

const posted = vi.fn();
const target = new EventTarget();
interface Shim {
  command(id: string, run: (text: string) => string | Promise<string>): void;
  slash(id: string, run: (text: string) => string): void;
  block(language: string, draw: (text: string) => string): void;
}

beforeAll(async () => {
  Object.assign(globalThis, { addEventListener: target.addEventListener.bind(target), postMessage: posted });
  await import("./api");
});

const shim = (): Shim => (globalThis as unknown as { margin: Shim }).margin;
const call = (data: unknown): void => {
  target.dispatchEvent(new MessageEvent("message", { data }));
};
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

test("a call reaches the plugin's function for its kind and id, and its text goes back with the call's number", async () => {
  shim().command("shout", (text) => text.toUpperCase());
  shim().slash("stamp", () => "stamped");
  shim().block("chart", (text) => `<b>${text}</b>`);
  call({ margin: "call", call: 4, kind: "command", id: "shout", text: "quiet words" });
  await settle();
  expect(posted).toHaveBeenLastCalledWith({ margin: "reply", call: 4, text: "QUIET WORDS" });
  call({ margin: "call", call: 5, kind: "slash", id: "stamp", text: "" });
  await settle();
  expect(posted).toHaveBeenLastCalledWith({ margin: "reply", call: 5, text: "stamped" });
  call({ margin: "call", call: 6, kind: "block", id: "chart", text: "a" });
  await settle();
  expect(posted).toHaveBeenLastCalledWith({ margin: "reply", call: 6, text: "<b>a</b>" });
});

test("a call for nothing the plugin added, or one whose function throws, says so", async () => {
  shim().command("broken", () => {
    throw new Error("no");
  });
  call({ margin: "call", call: 7, kind: "command", id: "absent", text: "x" });
  await settle();
  expect(posted).toHaveBeenLastCalledWith({ margin: "reply", call: 7, failed: "missing" });
  call({ margin: "call", call: 8, kind: "command", id: "broken", text: "x" });
  await settle();
  expect(posted).toHaveBeenLastCalledWith({ margin: "reply", call: 8, failed: "threw" });
});

test("a message that is not a call is left alone", async () => {
  posted.mockClear();
  call({ margin: "call", call: 9, kind: "elsewhere", id: "shout", text: "x" });
  call({ margin: "reply", call: 10, text: "x" });
  call("call");
  await settle();
  expect(posted).not.toHaveBeenCalled();
});
