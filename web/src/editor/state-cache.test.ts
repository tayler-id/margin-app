import { expect, test } from "vitest";
import { StateCache } from "./state-cache";

test("keeps the most recent entries up to its capacity", () => {
  const cache = new StateCache<number>(3);
  for (const [i, key] of ["a", "b", "c", "d"].entries()) cache.set(key, i);
  expect(cache.keys()).toEqual(["b", "c", "d"]);
  expect(cache.get("a")).toBeUndefined();
  expect(cache.get("b")).toBe(1);
});

test("reading a key makes it the most recent, so the next eviction skips it", () => {
  const cache = new StateCache<number>(2);
  cache.set("a", 1);
  cache.set("b", 2);
  expect(cache.get("a")).toBe(1);
  cache.set("c", 3);
  expect(cache.keys()).toEqual(["a", "c"]);
});

test("setting an existing key replaces its value and moves it to the end", () => {
  const cache = new StateCache<number>(3);
  cache.set("a", 1);
  cache.set("b", 2);
  cache.set("a", 10);
  expect(cache.keys()).toEqual(["b", "a"]);
  expect(cache.get("a")).toBe(10);
});

test("holds 20 entries by default", () => {
  const cache = new StateCache<number>();
  for (let i = 0; i < 21; i += 1) cache.set(`n${i}`, i);
  expect(cache.keys()).toHaveLength(20);
  expect(cache.get("n0")).toBeUndefined();
  expect(cache.get("n1")).toBe(1);
});

test("with a weight limit, the oldest entries go until the rest fit, and an entry heavier than the limit is not kept", () => {
  const cache = new StateCache<number>(20, (size) => size, 10);
  cache.set("a", 4);
  cache.set("b", 4);
  cache.set("c", 4);
  expect(cache.keys()).toEqual(["b", "c"]);
  cache.set("huge", 11);
  expect(cache.keys()).toEqual(["b", "c"]);
  expect(cache.get("huge")).toBeUndefined();
});
