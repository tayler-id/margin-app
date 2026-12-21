// @vitest-environment happy-dom
import { describe, expect, test } from "vitest";
import { directionOf, markDirections } from "../preview/direction";
import { textDirectionOf } from "./front-matter";

describe("textDirectionOf", () => {
  test("a note's dir property takes the setting's place, in YAML or TOML, in any case", () => {
    expect(textDirectionOf("---\ndir: rtl\n---\n", "auto")).toBe("rtl");
    expect(textDirectionOf("---\ndir: LTR\n---\n", "rtl")).toBe("ltr");
    expect(textDirectionOf("+++\ndir = \"auto\"\n+++\n", "rtl")).toBe("auto");
    expect(textDirectionOf("---\ndir: sideways\n---\n", "rtl")).toBe("rtl");
    expect(textDirectionOf("# No front matter\n", "ltr")).toBe("ltr");
  });
});

// M24.35: each block that holds text runs in the direction of its own first strong letter. The
// preview's sanitizer keeping the attribute is held by direction.spec.ts in WebKit.

describe("directionOf", () => {
  test("the first letter decides, and digits and marks before it do not", () => {
    expect(directionOf("שלום world")).toBe("rtl");
    expect(directionOf("Hello שלום")).toBe("ltr");
    expect(directionOf("40 - مرحبا")).toBe("rtl");
    expect(directionOf("“ܫܠܡܐ”")).toBe("rtl");
    expect(directionOf("Ωμέγα")).toBe("ltr");
    expect(directionOf("12, 13.")).toBeUndefined();
  });
});

describe("markDirections", () => {
  test("a heading, paragraph, list, quote or table whose first letter turns the direction around it carries it, and items and cells follow theirs", () => {
    const root = document.createElement("div");
    root.innerHTML = "<h2>שלום</h2><p>Text</p><ul><li><p>פריט</p></li><li>Item<ol><li>Inner</li></ol></li></ul><blockquote><p>ציטוט</p><p>Said</p></blockquote><table><tr><th>עמודה</th><th>Column</th></tr><tr><td><p>1</p></td><td>b</td></tr></table><dl><dt>Term</dt><dd>מונח</dd></dl>";
    markDirections(root);
    expect([...root.querySelectorAll("[dir]")].map((element) => `${element.tagName.toLowerCase()}=${element.getAttribute("dir")}`)).toEqual([
      "h2=rtl", "ul=rtl", "blockquote=rtl", "p=ltr", "table=rtl",
    ]);
  });

  test("a note written left to right is as it was", () => {
    const root = document.createElement("div");
    root.innerHTML = "<h1>Harbour</h1><p>Text</p><ul><li>Item</li></ul><blockquote><p>Said</p></blockquote>";
    const before = root.innerHTML;
    markDirections(root);
    expect(root.innerHTML).toBe(before);
  });

  test("around a right-to-left page, an English block carries ltr and a Hebrew one nothing", () => {
    const root = document.createElement("div");
    root.innerHTML = "<p>שלום</p><p>Text</p>";
    markDirections(root, "rtl");
    expect(root.innerHTML).toBe('<p>שלום</p><p dir="ltr">Text</p>');
  });

  test("code, rules, pictures, a block without letters and one that names its own direction keep theirs", () => {
    const root = document.createElement("div");
    root.innerHTML = '<pre><code>שלום = 1</code></pre><hr><figure><img alt=""></figure><p>12.</p><p dir="ltr">שלום kept</p>';
    markDirections(root);
    expect(root.innerHTML).toBe('<pre><code>שלום = 1</code></pre><hr><figure><img alt=""></figure><p>12.</p><p dir="ltr">שלום kept</p>');
  });
});
