import type { StateInline } from "markdown-it";

const misses = new WeakMap<StateInline, Map<string, number>>();

/**
 * Where `close` next occurs in the inline section from `from`, or -1. A miss means no `close`
 * follows `from` before the section ends, so it holds for every later opener too; it is
 * remembered per section end, because a nested parse narrows the section. Without it, a
 * paragraph of unclosed openers searched the rest of the paragraph once per opener.
 */
export function findClose(state: StateInline, close: string, from: number): number {
  let known = misses.get(state);
  if (!known) {
    known = new Map();
    misses.set(state, known);
  }
  const key = `${state.posMax}:${close}`;
  const missedFrom = known.get(key);
  if (missedFrom !== undefined && from >= missedFrom) return -1;
  const at = state.src.indexOf(close, from);
  if (at !== -1 && at < state.posMax) return at;
  known.set(key, Math.min(missedFrom ?? Number.POSITIVE_INFINITY, from));
  return -1;
}
