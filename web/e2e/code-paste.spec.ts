import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M24.45: a code block copied from a chat or a developer tool pastes as one fenced block, its lines and
// language kept and its header left out.

async function pasteInto(page: Page, html: string, plain: string): Promise<string> {
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Paste.md", epoch: 1, text: "", profile: "all" });
  await page.locator(".cm-content").focus();
  await page.evaluate(({ html, plain }) => {
    const target = document.querySelector(".cm-content");
    if (!target) throw new Error("no editor content to paste into");
    const transfer = new DataTransfer();
    transfer.setData("text/html", html);
    transfer.setData("text/plain", plain);
    const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: transfer });
    if (!event.clipboardData) Object.defineProperty(event, "clipboardData", { value: transfer });
    target.dispatchEvent(event);
  }, { html, plain });
  const flushed = (await receive(page, { type: "flush" })) as { text: string } | null;
  if (!flushed) throw new Error("the paste wrote nothing");
  return flushed.text;
}

const python = "def total(items):\n    return sum(items)";

test("a header inside the block, with a language label and a copy button, gives the fence its language and leaves the paste", async ({ page }) => {
  const html = `<p>Try this:</p><pre><div class="header"><span>python</span><button>Copy code</button></div><div><code class="whitespace-pre">${python}</code></div></pre><p>Done.</p>`;
  expect(await pasteInto(page, html, `Try this:\npython\nCopy code\n${python}\nDone.`)).toBe(`Try this:\n\n\`\`\`python\n${python}\n\`\`\`\n\nDone.`);
});

test("a language label in its own element just before the block becomes the fence's language, with no stray line", async ({ page }) => {
  const html = `<p>Run:</p><div><div><span>bash</span><button>Copy</button></div><pre><code>ls -la\ncd notes</code></pre></div>`;
  expect(await pasteInto(page, html, "Run:\nbash\nCopy\nls -la\ncd notes")).toBe("Run:\n\n```bash\nls -la\ncd notes\n```");
});

test("a code element's own language class wins over a label", async ({ page }) => {
  const html = `<pre><div><span>text</span></div><code class="language-swift">let x = 1</code></pre>`;
  expect(await pasteInto(page, html, "text\nlet x = 1")).toBe("```swift\nlet x = 1\n```");
});

test("line breaks written as <br> stay line ends, in a pre and in its code", async ({ page }) => {
  const html = "<pre>first line<br>  second line<br>third</pre><pre><code>a = 1<br>b = 2</code></pre>";
  expect(await pasteInto(page, html, "first line\n  second line\nthird\na = 1\nb = 2")).toBe("```\nfirst line\n  second line\nthird\n```\n\n```\na = 1\nb = 2\n```");
});

test("a pre with inline styles and no code element, as a developer tool copies it, pastes as one fence", async ({ page }) => {
  const html = `<pre style="background-color:#2b2b2b;color:#a9b7c6;font-family:'Menlo';font-size:9.0pt;"><span style="color:#cc7832;">#!/usr/bin/env bash</span>\necho "hi"</pre>`;
  expect(await pasteInto(page, html, '#!/usr/bin/env bash\necho "hi"')).toBe('```\n#!/usr/bin/env bash\necho "hi"\n```');
});

test("a pre that holds a table pastes as the table", async ({ page }) => {
  const html = "<pre><table><tr><th>Size</th><th>Count</th></tr><tr><td>Small</td><td>4</td></tr></table></pre>";
  expect(await pasteInto(page, html, "Size\tCount\nSmall\t4")).toBe("| Size | Count |\n| --- | --- |\n| Small | 4 |");
});

test("a paragraph that only says a language, before a block in a document, stays as text", async ({ page }) => {
  const html = "<p>python</p><p>is a language.</p><pre><code>print(1)</code></pre>";
  expect(await pasteInto(page, html, "python\nis a language.\nprint(1)")).toBe("python\n\nis a language.\n\n```\nprint(1)\n```");
});

test("a paragraph that says a language just before a block, in a wrapper of two, stays as text", async ({ page }) => {
  const html = "<div><p>python</p><pre><code>print(1)</code></pre></div>";
  expect(await pasteInto(page, html, "python\nprint(1)")).toBe("python\n\n```\nprint(1)\n```");
});

test("a one-word line just before a block in a longer passage stays as text", async ({ page }) => {
  const html = "<div><div>Notes</div><pre><code>x = 1</code></pre><p>More.</p></div>";
  expect(await pasteInto(page, html, "Notes\nx = 1\nMore.")).toBe("Notes\n\n```\nx = 1\n```\n\nMore.");
});

test("a header with a title and a copy button before a block keeps its title and loses the button", async ({ page }) => {
  const html = "<div><div><span>Example output</span><button>Copy</button></div><pre><code>ok</code></pre></div>";
  expect(await pasteInto(page, html, "Example output\nCopy\nok")).toBe("Example output\n\n```\nok\n```");
});
