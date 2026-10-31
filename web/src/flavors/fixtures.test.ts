import { describe, expect, test } from "vitest";
import { createMarkdown, profileNames } from "./profiles";

const files = import.meta.glob<string>("../../fixtures/flavors/**/*.{md,html}", { query: "?raw", import: "default", eager: true });
const prefix = "../../fixtures/flavors/";
const inputs = Object.keys(files).filter((path) => path.endsWith(".md"));

describe("flavor fixtures: each input has an expected rendering for every profile", () => {
  test("the fixtures folder has inputs", () => {
    expect(inputs.length).toBeGreaterThan(0);
  });
  for (const input of inputs) {
    const stem = input.slice(0, -".md".length);
    for (const profile of profileNames) {
      test(`${stem.slice(prefix.length)} in the ${profile} profile`, () => {
        const expected = files[`${stem}.${profile}.html`];
        if (expected === undefined) throw new Error(`missing ${stem.slice(prefix.length)}.${profile}.html`);
        expect(createMarkdown(profile).render(files[input] ?? "")).toBe(expected);
      });
    }
  }
});
