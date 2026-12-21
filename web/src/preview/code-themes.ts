import type { ThemeRegistrationRaw } from "shiki";

// Margin's code themes. Highlighting carries meaning by weight, style and shade of grey, as the
// visual rules ask: keywords bold, strings and punctuation lighter, comments italic and lighter
// still. Every color is a pure grey, so code reads the same in greyscale.

type Shades = { text: string; quiet: string; faint: string; strong: string; surface: string };

function theme(name: string, type: "light" | "dark", shade: Shades): ThemeRegistrationRaw {
  return {
    name,
    type,
    colors: { "editor.background": shade.surface, "editor.foreground": shade.text },
    settings: [
      { settings: { foreground: shade.text, background: shade.surface } },
      { scope: ["comment", "punctuation.definition.comment"], settings: { foreground: shade.faint, fontStyle: "italic" } },
      { scope: ["keyword", "storage", "storage.type", "storage.modifier", "keyword.control", "markup.heading", "markup.bold"], settings: { foreground: shade.text, fontStyle: "bold" } },
      { scope: ["string", "punctuation.definition.string", "markup.inline.raw"], settings: { foreground: shade.quiet } },
      { scope: ["constant", "constant.numeric", "constant.language", "constant.character", "support.constant"], settings: { foreground: shade.strong } },
      { scope: ["punctuation", "meta.brace", "keyword.operator"], settings: { foreground: shade.quiet, fontStyle: "" } },
      { scope: ["markup.italic"], settings: { fontStyle: "italic" } },
      { scope: ["markup.deleted"], settings: { foreground: shade.faint } },
    ],
  };
}

export const marginLight = theme("margin-light", "light", { text: "#1c1c1c", quiet: "#555555", faint: "#666666", strong: "#484848", surface: "#f2f2f2" });
export const marginDark = theme("margin-dark", "dark", { text: "#f5f5f5", quiet: "#aeaeae", faint: "#9c9c9c", strong: "#d0d0d0", surface: "#2a2a2a" });
