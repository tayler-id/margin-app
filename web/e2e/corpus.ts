/** A deterministic Markdown note of at least `bytes` UTF-8 bytes, mixing the blocks real notes use. */
export function markdownNote(bytes: number, seed = 1): string {
  let state = seed >>> 0;
  const random = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const words = "margin note panel search write read plan list idea draft review ship folder file sync quiet focus garden river stone café naïve".split(" ");
  const pick = () => words[Math.floor(random() * words.length)] ?? "note";
  const sentence = (n: number) => Array.from({ length: n }, pick).join(" ");
  const blocks: string[] = [];
  let size = 0;
  for (let i = 0; size < bytes; i += 1) {
    let block: string;
    switch (i % 8) {
      case 0: block = `## ${sentence(4)}`; break;
      case 1: block = `${sentence(40)} **${pick()}** and *${pick()}* with \`${pick()}\` and [a link](https://example.com/${pick()}).`; break;
      case 2: block = Array.from({ length: 4 }, (_, k) => `- [${k % 2 ? "x" : " "}] ${sentence(6)}`).join("\n"); break;
      case 3: block = "```ts\n" + Array.from({ length: 4 }, () => `const ${pick()} = "${sentence(3)}";`).join("\n") + "\n```"; break;
      case 4: block = `> ${sentence(25)}`; break;
      case 5: block = "| a | b | c |\n| --- | --- | --- |\n" + Array.from({ length: 3 }, () => `| ${pick()} | ${pick()} | ${pick()} |`).join("\n"); break;
      case 6: block = Array.from({ length: 3 }, (_, k) => `${k + 1}. ${sentence(8)} ~~${pick()}~~`).join("\n"); break;
      default: block = sentence(60); break;
    }
    blocks.push(block);
    size += new TextEncoder().encode(block).length + 2;
  }
  return blocks.join("\n\n") + "\n";
}

/**
 * A deterministic note of exactly `lines` lines for the preview probe: headings, paragraphs with
 * inline math, display math, code in two languages, tables, lists, quotes, GitHub alerts and a
 * Mermaid diagram every 120 blocks. The line `Edit here.` sits in the middle.
 */
export function mixedNote(lines: number, seed = 7): string {
  let state = seed >>> 0;
  const random = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const words = "margin note panel search write read plan list idea draft review ship folder file sync quiet focus garden river stone".split(" ");
  const pick = () => words[Math.floor(random() * words.length)] ?? "note";
  const sentence = (n: number) => Array.from({ length: n }, pick).join(" ");
  const out: string[] = [];
  for (let i = 0; out.length < lines; i += 1) {
    if (out.length >= lines / 2 && !out.includes("Edit here.")) out.push("Edit here.", "");
    let block: string[];
    switch (i % 12) {
      case 0: block = [`## ${sentence(4)} ${i}`]; break;
      case 1: block = [`${sentence(30)} with $x_{${i}}^2 + \\alpha$ and **${pick()}** and [a link](https://example.com/${pick()}).`]; break;
      case 2: block = Array.from({ length: 4 }, (_, k) => `- [${k % 2 ? "x" : " "}] ${sentence(6)}`); break;
      case 3: block = ["```ts", ...Array.from({ length: 4 }, (_, k) => `const ${pick()}${k} = "${sentence(3)}";`), "```"]; break;
      case 4: block = [`> ${sentence(25)}`]; break;
      case 5: block = ["| a | b | c |", "| --- | --- | --- |", ...Array.from({ length: 3 }, () => `| ${pick()} | ${pick()} | ${pick()} |`)]; break;
      case 6: block = Array.from({ length: 3 }, (_, k) => `${k + 1}. ${sentence(8)} ~~${pick()}~~`); break;
      case 7: block = ["$$", `\\sum_{k=1}^{${i}} k^2 = \\frac{n(n+1)(2n+1)}{6}`, "$$"]; break;
      case 8: block = ["```python", `def ${pick()}_${i}(x):`, `    return x * ${i}`, "```"]; break;
      case 9: block = ["> [!NOTE]", `> ${sentence(12)}`]; break;
      case 10: block = [sentence(50)]; break;
      default: block = i % 120 === 11 ? ["```mermaid", "graph TD", `  A${i}[${pick()}] --> B${i}[${pick()}]`, `  B${i} --> C${i}[${pick()}]`, "```"] : [`${sentence(20)} and $\\beta_{${i}}$.`]; break;
    }
    out.push(...block, "");
  }
  return out.slice(0, lines).join("\n") + "\n";
}
