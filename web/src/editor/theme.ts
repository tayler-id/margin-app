import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { tags } from "@lezer/highlight";

const label = "var(--label)";
const dimmed = "var(--tertiary-label)";

export const theme = EditorView.theme({
  "&": { flex: "1", minHeight: "0", color: label, backgroundColor: "transparent", font: "-apple-system-body", fontSize: "14px" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "inherit", lineHeight: "1.55", padding: "12px 0" },
  ".cm-content": { padding: "0 20px", caretColor: label },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: label },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection": {
    backgroundColor: "var(--selection)",
  },
  // The [[ list. CodeMirror's base theme paints the chosen option blue; the editor's class twice
  // outranks it, so the chosen option sits on the neutral selection surface instead.
  "&.cm-editor .cm-tooltip.cm-tooltip-autocomplete": {
    border: "1px solid var(--hairline)",
    borderRadius: "8px",
    backgroundColor: "var(--toast-surface)",
    boxShadow: "0 6px 20px rgba(0, 0, 0, 0.14)",
    padding: "4px",
  },
  "&.cm-editor .cm-tooltip.cm-tooltip-autocomplete > ul": { font: "13px -apple-system, sans-serif", maxHeight: "15em" },
  "&.cm-editor .cm-tooltip.cm-tooltip-autocomplete > ul > li": { padding: "3px 8px", borderRadius: "5px", color: "var(--label)" },
  "&.cm-editor .cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]": { backgroundColor: "var(--selection)", color: "var(--label)" },
  "&.cm-editor .cm-completionDetail": { marginLeft: "8px", color: "var(--secondary-label)", fontStyle: "normal" },
  "&.cm-editor .cm-completionMatchedText": { textDecoration: "none", fontWeight: "600" },
});

export const highlighting = syntaxHighlighting(
  HighlightStyle.define([
    { tag: tags.heading1, fontSize: "1.6em", fontWeight: "700" },
    { tag: tags.heading2, fontSize: "1.35em", fontWeight: "700" },
    { tag: tags.heading3, fontSize: "1.15em", fontWeight: "650" },
    { tag: [tags.heading4, tags.heading5, tags.heading6], fontWeight: "650" },
    { tag: tags.emphasis, fontStyle: "italic" },
    { tag: tags.strong, fontWeight: "700" },
    { tag: tags.strikethrough, textDecoration: "line-through" },
    { tag: [tags.processingInstruction, tags.contentSeparator, tags.labelName], color: dimmed },
    { tag: tags.monospace, fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: "0.92em" },
    { tag: [tags.link, tags.url], textDecoration: "underline", color: "var(--secondary-label)" },
    { tag: tags.quote, color: "var(--secondary-label)" },
    { tag: [tags.comment, tags.meta], color: dimmed },
    { tag: tags.inserted, textDecoration: "underline" },
    { tag: tags.deleted, textDecoration: "line-through" },
    { tag: tags.special(tags.content), backgroundColor: "var(--note-highlight)" },
    { tag: tags.special(tags.string), color: "var(--secondary-label)" },
  ]),
);
