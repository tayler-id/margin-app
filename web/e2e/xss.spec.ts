import { readFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { build } from "vite";
import { openEditorPage } from "./editor-page";

const harnessOut = join(import.meta.dirname, "..", "..", "build", "harness-render");
const csp = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' margin-file: data: https:; font-src 'self'; connect-src 'none'";

test.beforeAll(async () => {
  await build({ root: join(import.meta.dirname, "harness"), base: "./", logLevel: "silent", build: { outDir: harnessOut, emptyOutDir: true } });
});

/** Serves the harness build with the app's CSP as a header too, as the scheme handler does. */
async function openHarness(page: Page): Promise<void> {
  await page.route("https://harness.test/**", async (route) => {
    const path = normalize(new URL(route.request().url()).pathname).replace(/^\/+/, "") || "index.html";
    try {
      const body = readFileSync(join(harnessOut, path));
      const type = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" }[extname(path)] ?? "application/octet-stream";
      await route.fulfill({ body, contentType: type, headers: { "Content-Security-Policy": csp } });
    } catch {
      await route.fulfill({ status: 404 });
    }
  });
  await page.goto("https://harness.test/index.html");
  await page.waitForFunction(() => "renderNote" in window);
}

const vectors = [
  "<script>window.__pwned = 1</script>",
  '<img src="x" onerror="window.__pwned = 1">',
  '<svg onload="window.__pwned = 1"><circle r="1"></circle></svg>',
  '<iframe srcdoc="<script>parent.__pwned = 1</script>"></iframe>',
  '<object data="javascript:window.__pwned = 1"></object>',
  '<embed src="javascript:window.__pwned = 1">',
  '<details open ontoggle="window.__pwned = 1"><summary>x</summary></details>',
  '<input autofocus onfocus="window.__pwned = 1">',
  '<form action="javascript:window.__pwned = 1"><button>go</button></form>',
  '<style>body { background: url("javascript:window.__pwned = 1") }</style>',
  '<base href="javascript:window.__pwned = 1//">',
  '<meta http-equiv="refresh" content="0;url=javascript:window.__pwned = 1">',
  '<math><mtext><table><mglyph><style><img src=x onerror="window.__pwned = 1"></style></mglyph></table></mtext></math>',
  '<a href="javascript:window.__pwned = 1">link</a>',
  "[link](javascript:window.__pwned=1)",
  "![image](javascript:window.__pwned=1)",
  "<javascript:window.__pwned=1>",
  '[[" onmouseover="window.__pwned = 1]]',
  '![[x.png|" onload="window.__pwned = 1]]',
  '#tag"><img src=x onerror="window.__pwned = 1">',
  '> [!note] <img src=x onerror="window.__pwned = 1">\n> body',
  '{++<img src=x onerror="window.__pwned = 1">++}',
  '$<img src=x onerror="window.__pwned = 1">$',
  '```mermaid\n<img src=x onerror="window.__pwned = 1">\n```',
];

/** What survived in #preview that could run script: forbidden elements, on* attributes, javascript: URLs. */
function dangers(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const found: string[] = [];
    for (const element of document.querySelectorAll("#preview *")) {
      const tag = element.tagName.toLowerCase();
      if (["script", "iframe", "object", "embed", "form", "style", "base", "meta", "link"].includes(tag)) found.push(tag);
      for (const attribute of element.attributes) {
        if (/^on/i.test(attribute.name)) found.push(`${tag} ${attribute.name}`);
        if (/^(href|src|action|formaction|data|xlink:href)$/i.test(attribute.name) && /^\s*javascript:/i.test(attribute.value)) found.push(`${tag} ${attribute.name}=${attribute.value}`);
      }
    }
    return found;
  });
}

test("a corpus of XSS vectors renders without running script or keeping a javascript: URL", async ({ page }) => {
  await openHarness(page);
  const kept: string[] = [];
  for (const vector of vectors) {
    await page.evaluate((markdown) => (window as unknown as { renderNote(m: string): string }).renderNote(markdown), vector);
    await page.waitForTimeout(30);
    for (const danger of await dangers(page)) kept.push(`${vector} -> ${danger}`);
  }
  expect(kept).toEqual([]);
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
});

test("the sanitizer keeps what Margin's renderer writes", async ({ page }) => {
  await openHarness(page);
  const html = await page.evaluate(() =>
    (window as unknown as { renderNote(m: string): string }).renderNote("> [!tip]- Folded\n> Body\n\nSee [[Plans|the plan]], #work and ![[photo.png|240]] or [site](https://commonmark.org/).\n\n- [x] done\n"),
  );
  expect(html).toContain('<details class="callout" data-callout="tip">');
  expect(html).toContain('<a class="wikilink" href="#" data-target="Plans">the plan</a>');
  expect(html).toContain('<span class="tag" data-tag="work">#work</span>');
  expect(html).toContain('<img class="embed" src="margin-file:///photo.png" alt="photo.png" width="240">');
  expect(html).toContain('<a href="https://commonmark.org/">site</a>');
  expect(html).toContain('<input type="checkbox" checked="" disabled="">');
});

test("the CSP alone stops an inline handler that skips the sanitizer", async ({ page }) => {
  await openHarness(page);
  await page.evaluate(() => (window as unknown as { renderRaw(h: string): void }).renderRaw('<img src="x" onerror="window.__pwned = 1">'));
  await page.waitForTimeout(100);
  expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
});

test("the editor page runs no inline script", async ({ page }) => {
  await openEditorPage(page);
  expect(await page.evaluate(() => {
    const script = document.createElement("script");
    script.textContent = "window.__pwned = 1";
    document.body.append(script);
    return (window as unknown as { __pwned?: number }).__pwned;
  })).toBeUndefined();
});

test("heading ids survive the sanitizer even when they name a document property, and img ids still do not", async ({ page }) => {
  await openHarness(page);
  const html = await page.evaluate(() => (window as unknown as { renderNote(m: string): string }).renderNote('# Links\n\n# Title\n\n[TOC]\n\n<img id="cookie" src="x.png">\n'));
  expect(html).toContain('<h1 id="links">Links</h1>');
  expect(html).toContain('<h1 id="title">Title</h1>');
  expect(html).toContain('<a href="#links">Links</a>');
  expect(html).toContain('<img src="x.png">');
});

test("the allow-list follows GitHub's: no style attributes, no form controls but task checkboxes, no svg use", async ({ page }) => {
  await openHarness(page);
  const markdown = [
    '<a href="data:text/html,<b>x</b>">data link</a>',
    '<div style="position:fixed;inset:0">overlay</div>',
    '<input type="text" value="secret"> <input type="password"> <textarea>t</textarea> <select><option>o</option></select> <button>b</button>',
    '<img src="https://example.com/t.gif">',
    '<svg><use href="#x"></use></svg>',
    '<a href="//example.com/">protocol relative</a>',
    "",
    "- [x] done",
  ].join("\n\n");
  await page.evaluate((m) => (window as unknown as { renderNote(m: string): string }).renderNote(m), markdown);
  const found = await page.evaluate(() => ({
    dataHrefs: [...document.querySelectorAll("#preview a")].filter((a) => /^\s*data:/i.test(a.getAttribute("href") ?? "")).length,
    styled: document.querySelectorAll("#preview [style]").length,
    controls: [...document.querySelectorAll("#preview input, #preview textarea, #preview select, #preview button")].map((e) => `${e.tagName.toLowerCase()}:${e.getAttribute("type") ?? ""}`),
    remoteImage: document.querySelector('#preview img[src="https://example.com/t.gif"]') !== null,
    use: document.querySelectorAll("#preview use").length,
    protocolRelative: document.querySelector('#preview a[href="//example.com/"]') !== null,
  }));
  expect(found).toEqual({ dataHrefs: 0, styled: 0, controls: ["input:checkbox"], remoteImage: true, use: 0, protocolRelative: true });
});
