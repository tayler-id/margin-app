// @vitest-environment happy-dom
import { afterEach, expect, test } from "vitest";
import { drawPluginBlocks, forgetPluginBlocks, type BlockDrawers } from "./blocks";
import type { PluginAnswer } from "./host";

// M32.5: a plugin draws a fenced block of a language it names in the preview, and its drawing
// goes through the preview's own sanitizer. DOMPurify does not sanitize under happy-dom, so
// `clean` stands in for it here, and xss.spec.ts runs every vector through the real one in WebKit.

const sanitize = (html: string): string => `<u>cleaned</u>${String(html).replaceAll("<script>", "&lt;script&gt;")}`;

afterEach(() => {
  forgetPluginBlocks();
  document.body.innerHTML = "";
});

function preview(html: string): HTMLElement {
  const root = document.createElement("div");
  root.innerHTML = html;
  document.body.append(root);
  return root;
}

const fence = (language: string, text: string, line = "3") => `<pre data-source-line="${line}"><code class="language-${language}">${text}</code></pre>`;

function drawers(answer: (text: string) => PluginAnswer | Promise<PluginAnswer>, started = true) {
  const asked: string[] = [];
  const drawer: BlockDrawers = {
    drawer: (language) => (language === "chart" ? "charts" : undefined),
    started: () => started,
    call: (name, kind, id, text) => {
      asked.push(`${name} ${kind} ${id} ${text}`);
      return Promise.resolve(answer(text));
    },
  };
  return { asked, drawer };
}

test("a block of a language a plugin draws shows the drawing, sanitized, where the block was, and other blocks stay", async () => {
  const { asked, drawer } = drawers((text) => ({ text: `<b>${text}</b><script>alert(1)</script>` }));
  const root = preview(fence("chart", "a,b") + fence("js", "x", "9"));
  await drawPluginBlocks(root, drawer, sanitize);
  expect(asked).toEqual(["charts block chart a,b"]);
  expect(root.innerHTML).toBe(`<div class="plugin-block" data-plugin="charts" data-source-line="3"><u>cleaned</u><b>a,b</b>&lt;script&gt;alert(1)</div>${fence("js", "x", "9")}`);
});

test("a block whose plugin has a problem stays as code", async () => {
  const { drawer } = drawers(() => ({ problem: "charts has not started yet." }));
  const root = preview(fence("chart", "a,b"));
  await drawPluginBlocks(root, drawer, sanitize);
  expect(root.innerHTML).toBe(fence("chart", "a,b"));
});

test("a block whose text changed while the plugin drew is left for the next pass", async () => {
  let release: (answer: PluginAnswer) => void = () => {};
  const root = preview(fence("chart", "a,b"));
  const drawing = drawPluginBlocks(root, { drawer: () => "charts", started: () => true, call: () => new Promise((resolve) => (release = resolve)) }, sanitize);
  const code = root.querySelector("code");
  if (!code) throw new Error("no code block");
  code.textContent = "a,b,c";
  release({ text: "<b>a,b</b>" });
  await drawing;
  expect(root.innerHTML).toBe(fence("chart", "a,b,c"));
});

test("the same block drawn again is asked of the plugin once, until the plugins change", async () => {
  const { asked, drawer } = drawers((text) => ({ text: `<i>${text}</i>` }));
  await drawPluginBlocks(preview(fence("chart", "once")), drawer, sanitize);
  const again = preview(fence("chart", "once"));
  await drawPluginBlocks(again, drawer, sanitize);
  expect(asked).toEqual(["charts block chart once"]);
  expect(again.innerHTML).toBe(`<div class="plugin-block" data-plugin="charts" data-source-line="3"><u>cleaned</u><i>once</i></div>`);
  forgetPluginBlocks();
  await drawPluginBlocks(preview(fence("chart", "once")), drawer, sanitize);
  expect(asked).toEqual(["charts block chart once", "charts block chart once"]);
});

// M32.F2: a block whose plugin ran and failed is not asked again until the plugins change, and
// the blocks of one pass are asked at once, so ten failing blocks cost one wait, not ten.

test("a block whose plugin ran and failed is asked once, until the plugins that are on change", async () => {
  const { asked, drawer } = drawers(() => ({ problem: "charts stopped with an error while it ran chart." }));
  await drawPluginBlocks(preview(fence("chart", "a")), drawer, sanitize);
  const again = preview(fence("chart", "a"));
  await drawPluginBlocks(again, drawer, sanitize);
  expect([asked, again.innerHTML]).toEqual([["charts block chart a"], fence("chart", "a")]);
  forgetPluginBlocks();
  await drawPluginBlocks(preview(fence("chart", "a")), drawer, sanitize);
  expect(asked).toEqual(["charts block chart a", "charts block chart a"]);
});

test("a block whose plugin had not started is asked again on the next pass", async () => {
  const { asked, drawer } = drawers(() => ({ problem: "charts has not started yet." }), false);
  await drawPluginBlocks(preview(fence("chart", "a")), drawer, sanitize);
  await drawPluginBlocks(preview(fence("chart", "a")), drawer, sanitize);
  expect(asked).toEqual(["charts block chart a", "charts block chart a"]);
});

test("the blocks of one pass are asked at once, not one after another", async () => {
  let open: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => (open = resolve));
  const { asked, drawer } = drawers(async (text) => {
    await gate;
    return { text };
  });
  const root = preview(fence("chart", "a") + fence("chart", "b", "5") + fence("chart", "c", "7"));
  const pass = drawPluginBlocks(root, drawer, sanitize);
  await Promise.resolve();
  expect(asked).toEqual(["charts block chart a", "charts block chart b", "charts block chart c"]);
  open();
  await pass;
  expect(root.querySelectorAll(".plugin-block")).toHaveLength(3);
});

test("a block whose plugin timed out is kept as failed, though the plugin is started again before its answer comes (M32.F3)", async () => {
  let running = true;
  const { asked, drawer } = drawers(() => {
    running = false;
    return { problem: "charts did not answer within 2 seconds." };
  });
  const restarting: BlockDrawers = { ...drawer, started: () => running };
  await drawPluginBlocks(preview(fence("chart", "a")), restarting, sanitize);
  running = true;
  await drawPluginBlocks(preview(fence("chart", "a")), restarting, sanitize);
  expect(asked).toEqual(["charts block chart a"]);
});
