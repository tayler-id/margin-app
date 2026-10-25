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
