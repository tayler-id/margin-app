// @vitest-environment happy-dom
import { beforeAll, expect, test, vi } from "vitest";

// M32.31: the shim a plugin's frame loads before the plugin. Here the frame is the test's own
// window, whose parent is itself, so a reply to the parent lands in the spy.

const posted = vi.fn();
interface Shim {
  command(id: string, run: (text: string) => string | Promise<string>): void;
  slash(id: string, run: (text: string) => string): void;
  block(language: string, draw: (text: string) => string): void;
}

beforeAll(async () => {
  window.postMessage = posted;
  await import("./api");
});

const shim = (): Shim => (globalThis as unknown as { margin: Shim }).margin;
const call = (data: unknown): void => {
  window.dispatchEvent(new MessageEvent("message", { source: window, data }));
};
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

test("the shim says the plugin is ready once the frame has loaded", () => {
  window.dispatchEvent(new Event("load"));
  expect(posted).toHaveBeenLastCalledWith({ margin: "ready" }, "*");
});

test("a call reaches the plugin's function for its kind and id, and its text goes back with the call's number", async () => {
  shim().command("shout", (text) => text.toUpperCase());
  shim().slash("stamp", () => "stamped");
  call({ margin: "call", call: 4, kind: "command", id: "shout", text: "quiet words" });
  await settle();
  expect(posted).toHaveBeenLastCalledWith({ margin: "reply", call: 4, text: "QUIET WORDS" }, "*");
  call({ margin: "call", call: 5, kind: "slash", id: "stamp", text: "" });
  await settle();
  expect(posted).toHaveBeenLastCalledWith({ margin: "reply", call: 5, text: "stamped" }, "*");
});

test("a call for nothing the plugin added, or one whose function throws, says so", async () => {
  shim().command("broken", () => {
    throw new Error("no");
  });
  call({ margin: "call", call: 6, kind: "command", id: "absent", text: "x" });
  await settle();
  expect(posted).toHaveBeenLastCalledWith({ margin: "reply", call: 6, failed: "missing" }, "*");
  call({ margin: "call", call: 7, kind: "command", id: "broken", text: "x" });
  await settle();
  expect(posted).toHaveBeenLastCalledWith({ margin: "reply", call: 7, failed: "threw" }, "*");
});

test("a message from anything but the page, or one that is not a call, is left alone", async () => {
  posted.mockClear();
  window.dispatchEvent(new MessageEvent("message", { source: null, data: { margin: "call", call: 8, kind: "command", id: "shout", text: "x" } }));
  call({ margin: "call", call: 9, kind: "elsewhere", id: "shout", text: "x" });
  call({ margin: "reply", call: 10, text: "x" });
  await settle();
  expect(posted).not.toHaveBeenCalled();
});
