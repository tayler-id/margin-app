import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("the Margin target keeps the pre-build phase that rebuilds the web bundle on every build", () => {
  const yml = readFileSync(join(root, "project.yml"), "utf8");
  const margin = yml.split(/^ {2}Margin:$/m)[1]?.split(/^ {2}\S/m)[0];
  if (!margin) throw new Error("project.yml has no Margin target");
  assert.match(
    margin,
    /\n {4}preBuildScripts:\n {6}- name: Build web bundle\n {8}script: make -C "\$SRCROOT" web\n {8}basedOnDependencyAnalysis: false\n/,
  );
});
