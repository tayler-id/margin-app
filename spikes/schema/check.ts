import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { statements } from "./parse.ts";

const folder = join(import.meta.dirname, "../../web/src/schema/fixtures");
let wrong = 0;
for (const name of readdirSync(folder).sort()) {
  const source = readFileSync(join(folder, name), "utf8");
  const [, total, subset] = /statements: (\d+), in the subset: (\d+)/.exec(source) ?? [];
  const found = statements(source);
  const read = found.filter(({ kind }) => kind !== "unknown").length;
  const ok = found.length === Number(total) && read === Number(subset);
  if (!ok) {
    wrong += 1;
    console.log(`${name}: found ${found.length} of ${total}, read ${read} of ${subset}`);
    for (const one of found) if (one.kind === "unknown") console.log(`   unknown: ${one.reason} :: ${one.text.slice(0, 60).replaceAll("\n", " ")}`);
  }
}
console.log(wrong === 0 ? "all fixtures match their headers" : `${wrong} fixtures differ`);
