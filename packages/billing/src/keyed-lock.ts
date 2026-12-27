/**
 * One piece of work at a time per key, in arrival order.
 *
 * A webhook, the return page and the sweep can settle payments of the same subscription at
 * the same instant. Each one reads the subscription, waits, then writes it back: without an
 * order, the second write erases the first and a paid month disappears.
 *
 * It orders one process, which is where the SQLite database lives. Across processes, the
 * `fundedByIntentIds` guard in `CheckoutService.settle` still stops a double extension.
 */
export class KeyedLock {
  private readonly tails = new Map<string, Promise<unknown>>();

  async run<T>(key: string, work: () => Promise<T>): Promise<T> {
    const previous = this.tails.get(key) ?? Promise.resolve();
    const current = previous.then(work, work);
    // The tail never rejects: a failed turn must not fail the next one.
    const tail = current.then(
      () => undefined,
      () => undefined
    );
    this.tails.set(key, tail);
    try {
      return await current;
    } finally {
      if (this.tails.get(key) === tail) this.tails.delete(key);
    }
  }
}
