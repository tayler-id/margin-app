/**
 * Least-recently-used map. Reading or writing a key makes it the most recent. It holds at most
 * `capacity` entries, and with `weigh`, at most `maxWeight` in total, dropping the oldest first.
 * An entry heavier than `maxWeight` alone is not kept.
 */
export class StateCache<V> {
  private readonly entries = new Map<string, V>();

  constructor(
    readonly capacity = 20,
    private readonly weigh: (value: V) => number = () => 0,
    private readonly maxWeight = Number.POSITIVE_INFINITY,
  ) {}

  get(key: string): V | undefined {
    const value = this.entries.get(key);
    if (value !== undefined) {
      this.entries.delete(key);
      this.entries.set(key, value);
    }
    return value;
  }

  set(key: string, value: V): void {
    this.entries.delete(key);
    if (this.weigh(value) > this.maxWeight) return;
    this.entries.set(key, value);
    let weight = 0;
    for (const entry of this.entries.values()) weight += this.weigh(entry);
    for (const [oldest, entry] of this.entries) {
      if (this.entries.size <= this.capacity && weight <= this.maxWeight) break;
      this.entries.delete(oldest);
      weight -= this.weigh(entry);
    }
  }

  keys(): string[] {
    return [...this.entries.keys()];
  }
}
