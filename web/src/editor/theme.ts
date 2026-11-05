import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { tags } from "@lezer/highlight";

const label = "var(--label)";
const dimmed = "var(--tertiary-label)";
const monospaced = "ui-monospace, SFMono-Regular, Menlo, monospace";

export const theme = EditorView.theme({
  // A size container, so the content's bottom padding can be a share of the editor's height.
  "&": { flex: "1", minHeight: "0", color: label, backgroundColor: "transparent", font: "-apple-system-body", fontSize: "var(--text-size)", containerType: "size" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "inherit", lineHeight: "1.6" },
  ".cm-content": { padding: "28px 32px 40cqh", caretColor: label },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: label, borderLeftWidth: "2px" },
  // Headings size the whole line, so the space above each is in the heading's own ems.
  ".cm-heading": { position: "relative", lineHeight: "1.25", fontWeight: "650", paddingTop: "0.4em" },
  ".cm-heading-1": { fontSize: "1.75em", fontWeight: "700", letterSpacing: "-0.01em", paddingTop: "0.8em" },
  ".cm-heading-2": { fontSize: "1.4em", fontWeight: "700", letterSpacing: "-0.01em", paddingTop: "0.6em" },
  ".cm-heading-3": { fontSize: "1.15em" },
  // Out of the line's flow, so a heading's text starts where the body's does. 6 px is .cm-line's left padding.
  ".cm-heading-mark": { position: "absolute", right: "calc(100% - 6px)", color: dimmed, fontWeight: "400", whiteSpace: "pre" },
  // The marker and the text are flex items, so a wrapped row starts under the text at any marker's width.
  ".cm-list-line": { display: "flex" },
  ".cm-list-marker": { flex: "none", whiteSpace: "pre" },
  ".cm-list-text": { flex: "1", minWidth: "0" },
  ".cm-inline-code": { padding: "0 3px", borderRadius: "4px", backgroundColor: "var(--code-fill)", fontFamily: monospaced, fontSize: "0.9em", boxDecorationBreak: "clone", WebkitBoxDecorationBreak: "clone" },
  // Images under their lines (U16).
  ".cm-image": { display: "block", padding: "6px 0 2px" },
  ".cm-image img": { display: "block", maxWidth: "100%", height: "auto", maxHeight: "320px", objectFit: "contain", borderRadius: "6px" },
  ".cm-image-missing": { display: "block", color: dimmed, fontSize: "12px", lineHeight: "1.4" },
  // What draws in place of hidden marks (U15).
  ".cm-bullet": { color: "var(--secondary-label)" },
  ".cm-list-number, .cm-list-number *": { color: "var(--secondary-label)" },
  ".cm-rule": { display: "inline-block", width: "100%", height: "1px", verticalAlign: "middle", backgroundColor: "var(--hairline)" },
  ".cm-quote-line": { paddingLeft: "14px", boxShadow: "inset 2px 0 0 var(--hairline)" },
  ".cm-task-done": { color: "var(--secondary-label)" },
  ".cm-task-box": {
    position: "relative",
    display: "inline-block",
    boxSizing: "border-box",
    width: "14px",
    height: "14px",
    border: "1px solid var(--secondary-label)",
    borderRadius: "4px",
    verticalAlign: "-2px",
    cursor: "default",
  },
  '.cm-task-box[aria-checked="true"]': { backgroundColor: "var(--secondary-label)" },
  '.cm-task-box[aria-checked="true"]::after': {
    content: '""',
    position: "absolute",
    left: "3.5px",
    top: "0.5px",
    width: "4px",
    height: "8px",
    border: "solid var(--sheet-surface)",
    borderWidth: "0 1.5px 1.5px 0",
    transform: "rotate(45deg)",
  },
  ".cm-code-line": { backgroundColor: "var(--code-fill)", fontFamily: monospaced, fontSize: "0.9em" },
  ".cm-code-indented": { fontFamily: monospaced, fontSize: "0.9em" },
  ".cm-code-fence": { color: dimmed, fontSize: "0.85em" },
  ".cm-code-first": { borderTopLeftRadius: "6px", borderTopRightRadius: "6px" },
  ".cm-code-last": { borderBottomLeftRadius: "6px", borderBottomRightRadius: "6px" },
  // Line numbers, when Settings turns them on. CodeMirror's own gutter is a light grey bar with a border.
  ".cm-gutters": { backgroundColor: "transparent", color: dimmed, border: "none" },
  ".cm-lineNumbers .cm-gutterElement": { padding: "0 4px 0 12px" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection": {
    backgroundColor: "var(--selection)",
  },
  // The [[ list. CodeMirror's base theme paints the chosen option blue; the editor's class twice
  // outranks it, so the chosen option sits on the neutral chosen surface instead.
  "&.cm-editor .cm-tooltip.cm-tooltip-autocomplete": {
    border: "1px solid var(--hairline)",
    borderRadius: "8px",
    backgroundColor: "var(--toast-surface)",
    boxShadow: "0 6px 20px rgba(0, 0, 0, 0.14)",
    padding: "4px",
  },
  "&.cm-editor .cm-tooltip.cm-tooltip-autocomplete > ul": { font: "13px -apple-system, sans-serif", maxHeight: "15em" },
  "&.cm-editor .cm-tooltip.cm-tooltip-autocomplete > ul > li": { display: "flex", alignItems: "center", boxSizing: "border-box", minHeight: "26px", padding: "3px 8px", borderRadius: "5px", color: "var(--label)" },
  "&.cm-editor .cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]": { backgroundColor: "var(--chosen)", color: "var(--label)" },
  "&.cm-editor .cm-slash-keys": { display: "flex", marginLeft: "auto", paddingLeft: "24px" },
  "&.cm-editor .cm-completionDetail": { marginLeft: "8px", color: "var(--secondary-label)", fontStyle: "normal" },
  "&.cm-editor .cm-completionMatchedText": { textDecoration: "none", fontWeight: "600" },
  // The find bar. Focus shows as a brighter neutral surface, never a ring.
  "&.cm-editor > .cm-panels.cm-panels-top": { backgroundColor: "transparent", color: "var(--label)", borderBottom: "1px solid var(--hairline)" },
  "&.cm-editor .cm-find": { display: "flex", flexDirection: "column", gap: "6px", padding: "6px 12px", font: "12px -apple-system, sans-serif" },
  "&.cm-editor .cm-find-row": { display: "flex", alignItems: "center", gap: "6px" },
  "&.cm-editor .cm-find-row[hidden]": { display: "none" },
  "&.cm-editor .cm-find input": {
    flex: "1",
    minWidth: "0",
    height: "22px",
    padding: "0 8px",
    border: "1px solid var(--hairline)",
    borderRadius: "6px",
    backgroundColor: "var(--field-surface)",
    color: "inherit",
    font: "inherit",
    outline: "none",
    boxShadow: "none",
    appearance: "none",
  },
  "&.cm-editor .cm-find input:focus": { backgroundColor: "var(--field-focus)" },
  "&.cm-editor .cm-find button": {
    height: "22px",
    padding: "0 9px",
    border: "1px solid var(--hairline)",
    borderRadius: "6px",
    backgroundColor: "var(--field-surface)",
    color: "inherit",
    font: "inherit",
    outline: "none",
  },
  "&.cm-editor .cm-find button:hover:not(:disabled), &.cm-editor .cm-find button:focus-visible": { backgroundColor: "var(--field-focus)" },
  "&.cm-editor .cm-find button:disabled": { color: "var(--tertiary-label)" },
  "&.cm-editor .cm-find-count": { minWidth: "64px", color: "var(--secondary-label)", fontVariantNumeric: "tabular-nums", textAlign: "right" },
  "&.cm-editor .cm-find-match": { backgroundColor: "var(--search-term)" },
  "&.cm-editor .cm-find-match.cm-find-current": { backgroundColor: "var(--find-current)" },
  // The outline: the chosen heading sits on the neutral chosen surface.
  "&.cm-editor .cm-outline": { display: "flex", flexDirection: "column", gap: "4px", padding: "6px 12px", font: "12px -apple-system, sans-serif" },
  "&.cm-editor .cm-outline input": {
    height: "22px",
    padding: "0 8px",
    border: "1px solid var(--hairline)",
    borderRadius: "6px",
    backgroundColor: "var(--field-surface)",
    color: "inherit",
    font: "inherit",
    outline: "none",
    boxShadow: "none",
    appearance: "none",
  },
  "&.cm-editor .cm-outline input:focus": { backgroundColor: "var(--field-focus)" },
  "&.cm-editor .cm-outline ul": { margin: "0", padding: "0", listStyle: "none", maxHeight: "12em", overflowY: "auto" },
  "&.cm-editor .cm-outline li": { padding: "2px 8px", borderRadius: "5px", cursor: "default", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" },
  "&.cm-editor .cm-outline li[data-level='1']": { fontWeight: "600" },
  "&.cm-editor .cm-outline li[aria-selected='true']": { backgroundColor: "var(--chosen)" },
  "&.cm-editor .cm-outline-empty": { padding: "2px 8px", color: "var(--secondary-label)" },
  "&.cm-editor .cm-outline-empty[hidden]": { display: "none" },
});

export const highlighting = syntaxHighlighting(
  HighlightStyle.define([
    { tag: tags.emphasis, fontStyle: "italic" },
    { tag: tags.strong, fontWeight: "700" },
    { tag: tags.strikethrough, textDecoration: "line-through" },
    { tag: tags.monospace, fontFamily: monospaced },
    { tag: tags.quote, color: "var(--secondary-label)" },
    { tag: tags.link, color: label, textDecorationLine: "underline", textDecorationColor: dimmed, textDecorationThickness: "1px", textUnderlineOffset: "2px" },
    // A quote's and a link's classes reach every token inside them, so these two rules come after and win.
    { tag: tags.url, color: dimmed, textDecorationLine: "none" },
    { tag: [tags.processingInstruction, tags.contentSeparator, tags.labelName], color: dimmed, textDecorationLine: "none" },
    { tag: [tags.comment, tags.meta], color: dimmed },
    { tag: tags.inserted, textDecoration: "underline" },
    { tag: tags.deleted, textDecoration: "line-through" },
    { tag: tags.special(tags.content), backgroundColor: "var(--note-highlight)" },
    { tag: tags.special(tags.string), color: "var(--secondary-label)" },
  ]),
);
