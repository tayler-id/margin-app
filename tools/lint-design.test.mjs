import { test } from "node:test";
import assert from "node:assert/strict";
import { lint } from "./lint-design.mjs";

const neutral = "borders, outlines, rings and strokes stay neutral";
const dash = "—";

test("flags an accent custom property on a CSS border", () => {
  const css = ".row {\n  color: var(--text);\n}\n.row.selected {\n  border: 1px solid var(--accent);\n}\n";
  assert.deepEqual(lint([{ path: "web/src/list.css", text: css }]), [
    `web/src/list.css:5: border takes an accent color (var(--accent)); ${neutral}`,
  ]);
});

test("follows a custom property that resolves to the accent in another file", () => {
  const tokens = ":root { --ring: var(--accent-strong); --hairline: rgba(0, 0, 0, 0.1); }";
  const panel = ".panel { box-shadow: 0 0 0 2px var(--ring); border-bottom: 1px solid var(--hairline); }";
  assert.deepEqual(lint([{ path: "web/src/tokens.css", text: tokens }, { path: "web/src/panel.css", text: panel }]), [
    `web/src/panel.css:1: box-shadow takes an accent color (var(--ring)); ${neutral}`,
  ]);
});

test("flags system accent keywords on outlines and strokes, and leaves fills and the focus ring alone", () => {
  const css = [
    "a { outline: 1px solid AccentColor; }",
    "svg path { stroke: -apple-system-control-accent; }",
    "button:focus-visible { outline: auto; outline-color: -webkit-focus-ring-color; }",
    ".playing { background: var(--accent); color: AccentColorText; }",
    "/* border: 1px solid var(--accent) is banned */",
  ].join("\n");
  assert.deepEqual(lint([{ path: "web/src/a.css", text: css }]), [
    `web/src/a.css:1: outline takes an accent color (AccentColor); ${neutral}`,
    `web/src/a.css:2: stroke takes an accent color (-apple-system-control-accent); ${neutral}`,
  ]);
});

test("flags accent colors in TypeScript style objects and style assignments", () => {
  const ts = [
    'export const theme = { ".cm-cursor": { borderLeftColor: "var(--accent)", color: "var(--accent)" } };',
    'row.style.outlineColor = "AccentColor";',
    'row.style.borderColor = "var(--hairline)";',
  ].join("\n");
  assert.deepEqual(lint([{ path: "web/src/editor/theme.ts", text: ts }]), [
    `web/src/editor/theme.ts:1: border-left-color takes an accent color (var(--accent)); ${neutral}`,
    `web/src/editor/theme.ts:2: outline-color takes an accent color (AccentColor); ${neutral}`,
  ]);
});

test("flags Swift borders, strokes and shadows drawn in the accent color", () => {
  const swift = [
    "layer?.borderColor = NSColor.controlAccentColor.cgColor",
    "layer?.borderColor = NSColor.separatorColor.cgColor",
    "RoundedRectangle(cornerRadius: 6).stroke(Color.accentColor, lineWidth: 1)",
    "Text(title).foregroundStyle(Color.accentColor)",
  ].join("\n");
  assert.deepEqual(lint([{ path: "App/Panel/Row.swift", text: swift }]), [
    `App/Panel/Row.swift:1: borderColor takes an accent color (controlAccentColor); ${neutral}`,
    `App/Panel/Row.swift:3: .stroke takes an accent color (accentColor); ${neutral}`,
  ]);
});

test("flags an em dash in Swift and web sources, and escaped em dashes outside tests", () => {
  const files = [
    { path: "App/Toast.swift", text: `let message = "Moved to Trash ${dash} Undo"\n` },
    { path: "web/src/toast.ts", text: 'const label = "Saved \\u2014 2 notes";\n' },
    { path: "web/index.html", text: "<title>Margin &mdash; notes</title>\n" },
    { path: "web/src/flavors/typography.test.ts", text: 'expect(render("a---b")).toBe("a\\u2014b");\n' },
  ];
  assert.deepEqual(lint(files), [
    "App/Toast.swift:1: em dash; use a period or a comma",
    "web/src/toast.ts:1: escaped em dash; use a period or a comma",
    "web/index.html:1: escaped em dash; use a period or a comma",
  ]);
});

test("flags accent edges in CSS written inside TypeScript strings and template literals", () => {
  const ts = [
    "const css = `.a {",
    "  border: 1px solid var(--accent);",
    "}`;",
    "el.style.cssText = `outline: 2px solid AccentColor`;",
    "el.innerHTML = '<div style=\"box-shadow: 0 0 0 1px var(--accent-strong)\">x</div>';",
    "const fine = `color: var(--accent); border: 1px solid var(--hairline)`;",
  ].join("\n");
  assert.deepEqual(lint([{ path: "web/src/preview/inline.ts", text: ts }]), [
    `web/src/preview/inline.ts:2: border takes an accent color (var(--accent)); ${neutral}`,
    `web/src/preview/inline.ts:4: outline takes an accent color (AccentColor); ${neutral}`,
    `web/src/preview/inline.ts:5: box-shadow takes an accent color (var(--accent-strong)); ${neutral}`,
  ]);
});

test("flags Swift edges whose accent sits on a continuation line or in a local", () => {
  const swift = [
    "layer?.borderColor =",
    "    NSColor.controlAccentColor.cgColor",
    "let ring = NSColor.keyboardFocusIndicatorColor",
    "view.layer?.borderColor = ring.cgColor",
    "let label = NSColor.labelColor",
    "view.layer?.borderColor = label.cgColor",
  ].join("\n");
  assert.deepEqual(lint([{ path: "App/Panel/Row.swift", text: swift }]), [
    `App/Panel/Row.swift:1: borderColor takes an accent color (controlAccentColor); ${neutral}`,
    `App/Panel/Row.swift:4: borderColor takes an accent color (keyboardFocusIndicatorColor); ${neutral}`,
  ]);
});
