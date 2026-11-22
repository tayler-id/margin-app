import type { SyntaxNodeRef } from "@lezer/common";
import { sheetFor, withAnswers } from "./editor/answers";
import { editorParser } from "./editor/syntax";
import type { ProfileName } from "./flavors/names";
import { labelKey } from "./markdown-bundle";

interface Edit {
  from: number;
  to: number;
  insert: string;
}

/**
 * The note as plain text, for Export as Plain Text and Copy as Plain Text (M15.4). List markers,
 * task boxes and table cells stay, a table's cells split by tabs; heading, emphasis, code and quote
 * marks go, as do front matter, fence lines, a table's delimiter row, link definitions, HTML tags and
 * script and style text, with a line that held only those; a link reads `text (url)`, a reference
 * link through its definition, an image its alt text and a wikilink its alias or name; and each calc line ends in
 * ` | answer`, lined up in its scope, with none on a declaration, as D12 says.
 */
export function plainText(text: string, profile: ProfileName): string {
  const starts = [0];
  for (let at = text.indexOf("\n"); at !== -1; at = text.indexOf("\n", at + 1)) starts.push(at + 1);
  const lineAt = (pos: number) => {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if ((starts[mid] ?? 0) <= pos) low = mid;
      else high = mid - 1;
    }
    return low;
  };
  const dropped = new Set<number>();
  const drop = (from: number, to: number) => {
    for (let line = lineAt(from); line <= lineAt(Math.max(from, to - 1)); line += 1) dropped.add(line);
  };
  const edits: Edit[] = [];
  const cut = (from: number, to: number, insert = "") => edits.push({ from, to, insert });
  const spacesAfter = (at: number) => {
    let end = at;
    while (text[end] === " " || text[end] === "\t") end += 1;
    return end;
  };
  const spacesBefore = (at: number) => {
    let start = at;
    while (start > 0 && (text[start - 1] === " " || text[start - 1] === "\t")) start -= 1;
    return start;
  };
  const lineText = (pos: number) => {
    const line = lineAt(pos);
    return { from: starts[line] ?? 0, to: (starts[line + 1] ?? text.length + 1) - 1 };
  };
  const childrenOf = (node: SyntaxNodeRef, name: string) => {
    const found: { from: number; to: number }[] = [];
    for (let child = node.node.firstChild; child !== null; child = child.nextSibling) if (child.name === name) found.push({ from: child.from, to: child.to });
    return found;
  };

  /** HTML's words: script and style text is code, and a line that held only tags or code goes with them. */
  const wordsOfHTML = (from: number, to: number) => {
    const block = text.slice(from, to);
    const kept = block.replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, (code) => code.replace(/[^\n]/g, "")).replace(/<[^>]*>/g, "");
    const keptLines = kept.split("\n");
    let at = from;
    block.split("\n").forEach((line, index) => {
      const left = keptLines[index] ?? "";
      if (left.trim() === "" && line.trim() !== "") drop(at, at + line.length + 1);
      else if (left !== line) cut(at, at + line.length, left);
      at += line.length + 1;
    });
  };

  const tree = editorParser(profile).parse(text);
  const definitions = new Map<string, string>();
  tree.iterate({
    enter: (node) => {
      if (node.name !== "LinkReference") return true;
      const label = node.node.getChild("LinkLabel");
      const url = node.node.getChild("URL");
      const key = label === null ? "" : labelKey(text.slice(label.from + 1, label.to - 1));
      if (url !== null && key !== "" && !definitions.has(key)) definitions.set(key, text.slice(url.from, url.to).replace(/^<(.*)>$/, "$1"));
      return false;
    },
  });
  tree.iterate({
      enter: (node) => {
        const parent = node.node.parent?.name;
        switch (node.name) {
          case "FrontMatter":
          case "LinkReference":
          case "Comment":
          case "CommentBlock":
            drop(node.from, node.to);
            return false;
          case "HeaderMark":
            if (parent === "SetextHeading1" || parent === "SetextHeading2") drop(node.from, node.to);
            else if (node.from === node.node.parent?.from) cut(node.from, spacesAfter(node.to));
            else cut(spacesBefore(node.from), node.to);
            return false;
          case "EmphasisMark":
          case "StrikethroughMark":
            cut(node.from, node.to);
            return false;
          case "CodeMark":
            if (parent === "FencedCode") drop(node.from, node.to);
            else cut(node.from, node.to);
            return false;
          case "QuoteMark":
            cut(node.from, text[node.to] === " " ? node.to + 1 : node.to);
            return false;
          case "Escape":
            cut(node.from, node.from + 1);
            return false;
          case "Link": {
            const marks = childrenOf(node, "LinkMark");
            const open = marks[0];
            const close = marks[1];
            if (open === undefined || close === undefined) return true;
            const url = childrenOf(node, "URL")[0];
            const shown = text.slice(open.to, close.from);
            const label = childrenOf(node, "LinkLabel")[0];
            const named = label === undefined ? "" : text.slice(label.from + 1, label.to - 1);
            const target = url === undefined ? (definitions.get(labelKey(named === "" ? shown : named)) ?? "") : text.slice(url.from, url.to).replace(/^<(.*)>$/, "$1");
            cut(open.from, open.to);
            cut(close.from, node.to, target === "" || target === shown ? "" : ` (${target})`);
            return true;
          }
          case "Image": {
            const close = childrenOf(node, "LinkMark")[1];
            cut(node.from, node.to, close === undefined ? "" : text.slice(node.from + 2, close.from));
            return false;
          }
          case "Autolink":
            for (const mark of childrenOf(node, "LinkMark")) cut(mark.from, mark.to);
            return false;
          case "WikiLink": {
            const inner = text.slice(node.from, node.to).replace(/^!?\[\[/, "").replace(/\]\]$/, "");
            const [name = "", alias] = inner.split("|");
            const embed = text[node.from] === "!";
            cut(node.from, node.to, (!embed && alias !== undefined ? alias : name).trim());
            return false;
          }
          case "HTMLTag":
            cut(node.from, node.to);
            return false;
          case "HTMLBlock":
            wordsOfHTML(node.from, node.to);
            return false;
          case "FencedCode": {
            // M38.4: a {=html} block is HTML a frame draws, so it gives its words as an HTML block does.
            const info = node.node.getChild("CodeInfo");
            const code = node.node.getChild("CodeText");
            if (info === null || text.slice(info.from, info.to).trim() !== "{=html}") return true;
            for (const mark of childrenOf(node, "CodeMark")) drop(mark.from, mark.to);
            if (code !== null) wordsOfHTML(code.from, code.to);
            return false;
          }
          case "TableDelimiter": {
            if (text.slice(node.from, node.to).includes("-")) {
              drop(node.from, node.to);
              return false;
            }
            const line = lineText(node.from);
            const leading = text.slice(line.from, node.from).trim() === "";
            const trailing = text.slice(node.to, line.to).trim() === "";
            if (leading) cut(node.from, spacesAfter(node.to));
            else if (trailing) cut(spacesBefore(node.from), node.to);
            else cut(spacesBefore(node.from), spacesAfter(node.to), "\t");
            return false;
          }
          default:
            return true;
        }
      },
    });

  // Edits never add or remove a line, so each line keeps its index for its answer.
  let out = "";
  let cursor = 0;
  // The cuts around an empty table cell overlap, and slicing from past the cursor adds nothing.
  for (const edit of edits.sort((a, b) => a.from - b.from || a.to - b.to)) {
    const removed = (text.slice(edit.from, edit.to).match(/\n/g) ?? []).length - (edit.insert.match(/\n/g) ?? []).length;
    out += text.slice(cursor, edit.from) + edit.insert + "\n".repeat(Math.max(removed, 0));
    cursor = edit.to;
  }
  const converted = (out + text.slice(cursor)).split("\n");

  const found = sheetFor(text);
  for (const scope of found.scopes) {
    const part = converted.slice(scope.from, scope.to).map((line, index) => {
      const answer = found.answers.get(scope.from + index);
      return { text: line, ...(answer === undefined || answer.declared ? {} : { answer }) };
    });
    withAnswers(part)
      .split("\n")
      .forEach((line, index) => {
        converted[scope.from + index] = line;
      });
  }
  return converted.filter((_, index) => !dropped.has(index)).join("\n");
}
