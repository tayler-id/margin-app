import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { SaveScheduler } from "./autosave";

describe("SaveScheduler", () => {
  let saves: number[];
  let scheduler: SaveScheduler;

  beforeEach(() => {
    vi.useFakeTimers({ now: 0 });
    saves = [];
    scheduler = new SaveScheduler(() => saves.push(Date.now()));
  });

  afterEach(() => vi.useRealTimers());

  function changeAt(...times: number[]): void {
    for (const t of times) {
      vi.setSystemTime(t);
      vi.advanceTimersByTime(0);
      scheduler.change();
    }
  }

  test("saves 400 ms after the last change of a short burst", () => {
    changeAt(0);
    vi.advanceTimersByTime(100);
    changeAt(100, 200);
    vi.advanceTimersToNextTimer();
    expect(saves).toEqual([600]);
  });

  test("saves every 3 s while changes keep coming every 100 ms", () => {
    for (let t = 0; t <= 6500; t += 100) {
      vi.advanceTimersByTime(t - Date.now());
      scheduler.change();
    }
    expect(saves).toEqual([3000, 6000]);
  });

  test("cancel drops a pending save", () => {
    changeAt(0);
    vi.advanceTimersByTime(100);
    scheduler.cancel();
    vi.advanceTimersByTime(5000);
    expect(saves).toEqual([]);
  });

  test("nothing saves without a change", () => {
    vi.advanceTimersByTime(10_000);
    expect(saves).toEqual([]);
  });
});
