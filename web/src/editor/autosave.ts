export interface Timers {
  now(): number;
  set(run: () => void, ms: number): ReturnType<typeof setTimeout>;
  clear(handle: ReturnType<typeof setTimeout>): void;
}

const realTimers: Timers = { now: () => Date.now(), set: (run, ms) => setTimeout(run, ms), clear: (handle) => clearTimeout(handle) };

/** Saves 400 ms after the last change, and at least every 3 s while changes keep coming. */
export class SaveScheduler {
  constructor(
    private readonly save: () => void,
    private readonly timers: Timers = realTimers,
    private readonly idleMs = 400,
    private readonly maxWaitMs = 3000,
  ) {}

  private burstStart: number | undefined;
  private pending: ReturnType<typeof setTimeout> | undefined;

  change(): void {
    const now = this.timers.now();
    this.burstStart ??= now;
    if (this.pending !== undefined) this.timers.clear(this.pending);
    const wait = Math.min(this.idleMs, this.burstStart + this.maxWaitMs - now);
    this.pending = this.timers.set(() => {
      this.pending = undefined;
      this.burstStart = undefined;
      this.save();
    }, Math.max(wait, 0));
  }

  cancel(): void {
    if (this.pending !== undefined) this.timers.clear(this.pending);
    this.pending = undefined;
    this.burstStart = undefined;
  }
}
