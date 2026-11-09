// What a line holds before any arithmetic: no answer for a heading or a comment line, a variable
// name for a declaration, and the text left once Markdown, labels and comments are out.

export type LineShape = { readonly kind: "none" } | { readonly kind: "expr"; readonly text: string; readonly assign?: string };

export function shapeOf(raw: string): LineShape {
  let text = raw.replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, "").replace(/^\s*>\s?/, "");
  if (/^#{1,6}\s/.test(text) || text.trim() === "") return { kind: "none" };
  const slash = text.indexOf("//");
  if (slash >= 0) text = text.slice(0, slash);
  text = text.replace(/"[^"]*"/g, " ");
  const label = /^[^:]*:\s/.exec(text);
  if (label) text = text.slice(label[0].length);
  if (text.trim() === "") return { kind: "none" };
  const assign = /^\s*([A-Za-z][A-Za-z0-9 ]*?)\s*=(?!=)\s*(.*)$/.exec(text);
  if (assign) return { kind: "expr", text: assign[2] as string, assign: (assign[1] as string).toLowerCase() };
  return { kind: "expr", text };
}
