import { describe, expect, test } from "vitest";
import { createMarkdown, profileNames } from "../flavors/profiles";
import { frameDocument, ownLook } from "./html-blocks";

// M38.2: a ```{=html} fence draws as a frame in every flavor (D56), and ```html stays code.

const block = "```{=html}\n<p>Hi</p>\n```\n";

describe("the fence", () => {
  test("a {=html} fence is a block the preview draws, with its text kept for the frame and as code beneath, in every flavor", () => {
    for (const profile of profileNames) {
      expect(createMarkdown(profile).render(block), profile).toBe('<div class="html-block" data-html="%3Cp%3EHi%3C%2Fp%3E%0A"><pre><code>&lt;p&gt;Hi&lt;/p&gt;\n</code></pre></div>\n');
    }
  });

  test("an html fence stays code, and a raw HTML block stays HTML", () => {
    expect(createMarkdown("all").render("```html\n<p>Hi</p>\n```\n")).toBe('<pre><code class="language-html">&lt;p&gt;Hi&lt;/p&gt;\n</code></pre>\n');
    expect(createMarkdown("all").render("<p>Hi</p>\n")).toBe("<p>Hi</p>\n");
  });
});

describe("the frame's document", () => {
  test("a block that styles body, html or :root brings its own look, and one that styles a class does not", () => {
    expect(ownLook("<style>body { margin: 0 }</style><p>x</p>")).toBe(true);
    expect(ownLook("<style>\n:root { --ink: red }\n</style>")).toBe(true);
    expect(ownLook("<style>.card, html { color: red }</style>")).toBe(true);
    expect(ownLook("<style>.body { color: red }</style><body>")).toBe(false);
    expect(ownLook("<p style=\"color: red\">x</p>")).toBe(false);
  });

  test("the block comes after the preview's look and the script that reports its height and its links", () => {
    const look = { font: "15px Inter", color: "rgb(1, 2, 3)", link: "rgb(4, 5, 6)", code: "13px Menlo", scheme: "light" as const };
    const plain = frameDocument("<p>Hi</p>", look);
    expect(plain.startsWith('<!doctype html><meta charset="utf-8"><style>')).toBe(true);
    expect(plain).toContain("font: 15px Inter;");
    expect(plain).toContain("color: rgb(1, 2, 3);");
    expect(plain).toContain("color-scheme: light;");
    expect(plain.endsWith("</script><p>Hi</p>")).toBe(true);
    const own = frameDocument("<style>body { margin: 0 }</style><p>Hi</p>", look);
    expect(own.startsWith('<!doctype html><meta charset="utf-8"><script>')).toBe(true);
    expect(own).not.toContain("font: 15px Inter;");
  });
});
