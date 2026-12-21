import { expect, test } from "vitest";
import { setCommandModels, stateFor } from "./command-models";
import { estimate } from "./run";

// M41.19: a command that names its own model runs and is priced as that model.

const openAI = { model: "gpt-6.2-astra", rates: { input: 8, output: 40, cacheRead: 0.4, cacheWrite: 10 }, pricesDate: "2026-11-21", provider: "OpenAI" };
const luna = { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 };

test("a command that names a model takes its model and rates, and any other keeps the provider's", () => {
  setCommandModels([{ command: "ai.summarize", model: "gpt-6-luna", rates: luna }]);
  expect(stateFor(openAI, "ai.summarize")).toEqual({ ...openAI, model: "gpt-6-luna", rates: luna });
  expect(stateFor(openAI, "ai.rewrite")).toEqual(openAI);
  expect(stateFor(undefined, "ai.summarize")).toBeUndefined();
  setCommandModels([]);
  expect(stateFor(openAI, "ai.summarize")).toEqual(openAI);
});

test("the estimate is the named model's", () => {
  setCommandModels([{ command: "ai.summarize", model: "gpt-6-luna", rates: luna }]);
  const text = "x".repeat(1_000_000);
  expect(estimate(text, "", [], stateFor(openAI, "ai.summarize") ?? openAI)).toBe("about $0.15");
  expect(estimate(text, "", [], stateFor(openAI, "ai.rewrite") ?? openAI)).toBe("about $12.00");
});
