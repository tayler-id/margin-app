const leading = /^[ \t]*(?:>[ \t]?|(?:[-*+]|\d{1,9}[.)])[ \t]+(?:\[[ xX]\][ \t]+)?)/;
// A mark pair counts only with no word character outside it, so 2*3*4 and 1_000 stay as they are.
const emphasis = /(?<![\w*_])(\*\*|__|\*|_)(?=\S)(.+?)(?<=\S)\1(?![\w*_])/g;

/**
 * A line with its Markdown taken off, so Margin reads what the calculation says: list markers, task
 * boxes, quote marks, emphasis marks, inline code and link targets.
 */
export function strip(line: string): string {
  let out = line;
  for (let found = leading.exec(out); found !== null && found[0] !== ""; found = leading.exec(out)) out = out.slice(found[0].length);
  return out
    .replace(/(`+)[\s\S]*?\1/g, "")
    .replace(/\[\^[^\]]+\]/g, "")
    .replace(/!?\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_all, name: string, alias?: string) => alias ?? name)
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\[[^\]]*\]/g, "$1")
    .replace(/<(?:https?|mailto):[^>\s]+>/g, "")
    .replace(emphasis, "$2");
}
