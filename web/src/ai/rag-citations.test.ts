import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { readAnswer } from "./answer";

// M50.7: `make rag-eval` checks each answerable question's citation as Chat checks an answer's
// quotes (M41.5): a reply that quotes the sentence answering the question, checked against the
// passages that question would send. It runs only after the question set wrote those passages.

interface Cited {
  id: string;
  relevant: string[];
  answer: string;
  passages: { id: string; heading: string; text: string }[];
}

const build = join(import.meta.dirname, "..", "..", "..", "build");

test.skipIf(process.env.RAG_EVAL !== "1")("each answer's quote is checked against the passages its question would send", () => {
  const cited = JSON.parse(readFileSync(join(build, "rag-eval-passages.json"), "utf8")) as Cited[];
  expect(cited.length).toBeGreaterThan(0);
  const missing: string[] = [];
  for (const question of cited) {
    const note = question.relevant[0] ?? "";
    const reply = `The notes say so. [[${note.replace(/\.md$/, "")}]] "${question.answer}"`;
    const sources = question.passages.map(({ id, heading, text }) => ({ id, ...(heading === "" ? {} : { heading }), text }));
    const found = readAnswer(reply, sources).some((part) => part.kind === "citation" && part.found);
    if (!found) missing.push(question.id);
  }
  const line = `citations: ${cited.length - missing.length} of ${cited.length} answers' quotes are in the passages their questions would send${missing.length === 0 ? "" : `; not found for ${missing.join(", ")}`}\n`;
  writeFileSync(join(build, "rag-citations.txt"), line);
  console.log(line);
});
