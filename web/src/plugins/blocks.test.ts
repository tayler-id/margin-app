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

function drawers(answer: (text: string) => PluginAnswer | Promise<PluginAnswer>) {
  const asked: string[] = [];
  const drawer: BlockDrawers = {
    drawer: (language) => (language === "chart" ? "charts" : undefined),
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
  const drawing = drawPluginBlocks(root, { drawer: () => "charts", call: () => new Promise((resolve) => (release = resolve)) }, sanitize);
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
