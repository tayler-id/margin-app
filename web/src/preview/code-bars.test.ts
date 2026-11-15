// @vitest-environment happy-dom
import { expect, test } from "vitest";
import { addCodeBars } from "./code-bars";

test("each code block gets a row with its language and a Copy button, and diagrams and bases get none", () => {
  const root = document.createElement("div");
  root.innerHTML = '<pre><code class="language-ts">const a = 1;\n</code></pre><pre><code>plain\n</code></pre><pre class="mermaid">graph TD</pre><pre class="base-source">views:</pre>';
  addCodeBars(root);
  addCodeBars(root);
  const bars = [...root.querySelectorAll<HTMLElement>(".code-bar")];
  expect(bars.map((bar) => [bar.querySelector(".code-language")?.textContent ?? null, bar.querySelector(".code-copy")?.textContent, bar.dataset.code, bar.nextElementSibling?.tagName])).toEqual([
    ["ts", "Copy", "const a = 1;", "PRE"],
    [null, "Copy", "plain", "PRE"],
  ]);
  expect(bars.map((bar) => bar.querySelector(".code-copy")?.getAttribute("aria-label"))).toEqual(["Copy the ts code", "Copy the code"]);
});
