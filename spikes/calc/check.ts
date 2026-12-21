// Runs the first 120 fixture rows through the hand-written evaluator on Margin's BigInt decimal
// and prints each row that fails. Run with `node spikes/calc/check.ts`.
import { makeEvaluator } from "./evaluate.ts";
import { format } from "./format.ts";
import { bigDec } from "./num.ts";
import { firstExamples } from "./rows.ts";

const evaluator = makeEvaluator(bigDec);
let passed = 0;
let total = 0;
for (const example of firstExamples()) {
  const shown = evaluator.evaluate(example.lines.map(([line]) => line));
  example.lines.forEach(([line, answer], i) => {
    total += 1;
    const got = format(bigDec, shown[i] ?? null);
    if (got === answer) passed += 1;
    else console.log(`${example.box}  ${line}  wanted ${JSON.stringify(answer)}  got ${JSON.stringify(got)}`);
  });
}
console.log(`${passed} of ${total}`);
