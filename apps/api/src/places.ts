/**
 * A number of places and the line in front of them.
 *
 * Three rules a counter with an array of callbacks does not give:
 *  - a freed place is handed to the first in line at once, so somebody who arrives in between
 *    neither overtakes the line nor makes one too many;
 *  - whoever leaves the line leaves it for good, wherever they stood;
 *  - the limit may move while people wait (see `browser-capacity.ts`).
 */
export interface TakeOptions {
  /** Leaves the line, or never enters it. A place already given is not taken back. */
  signal?: AbortSignal;
  /** How many are ahead, on arrival and then every few seconds. */
  onWait?: (ahead: number) => void;
  /** Had a place, gave it back for a while: goes before those who never had one. */
  returning?: boolean;
  /** Nobody is looking at the screen: people go first, see `BACKGROUND_SHARE`. */
  background?: boolean;
}

interface Waiter {
  go: () => void;
  onWait: ((ahead: number) => void) | undefined;
}

/** One place in four goes to the background line, so a busy day never stops it entirely. */
const BACKGROUND_SHARE = 4;
const LOOK_AGAIN_MS = 1_000;
const TELL_EVERY = 5;

export class Places {
  #taken = 0;
  #people: Waiter[] = [];
  #background: Waiter[] = [];
  #given = 0;
  #clock: ReturnType<typeof setInterval> | null = null;
  readonly #limit: () => number;

  constructor(limit: () => number) {
    this.#limit = limit;
  }

  get taken(): number {
    return this.#taken;
  }

  get waiting(): number {
    return this.#people.length + this.#background.length;
  }

  /** Whether a newcomer would have to wait. */
  get full(): boolean {
    return this.waiting > 0 || this.#taken >= this.#limit();
  }

  /** Resolves with the function that gives the place back. */
  async take(options: TakeOptions = {}): Promise<() => void> {
    options.signal?.throwIfAborted();
    if (!this.full) {
      this.#taken += 1;
      return this.#release();
    }
    const line = options.background ? this.#background : this.#people;
    await new Promise<void>((resolve, reject) => {
      const waiter: Waiter = {
        go: () => {
          options.signal?.removeEventListener("abort", leave);
          resolve();
        },
        onWait: options.onWait,
      };
      const leave = () => {
        const at = line.indexOf(waiter);
        if (at >= 0) line.splice(at, 1);
        this.#watch();
        reject(options.signal?.reason);
      };
      options.signal?.addEventListener("abort", leave, { once: true });
      if (options.returning) line.unshift(waiter);
      else line.push(waiter);
      const ahead = options.returning ? 0 : line.length - 1;
      options.onWait?.(options.background ? this.#people.length + ahead : ahead);
      this.#watch();
    });
    return this.#release();
  }

  /** The place is counted before the promise settles: nobody can slip in between. */
  #admit(): void {
    while (this.waiting > 0 && this.#taken < this.#limit()) {
      const turn = this.#people.length === 0 || (this.#given + 1) % BACKGROUND_SHARE === 0;
      const next = (turn ? this.#background.shift() : undefined) ?? this.#people.shift();
      const chosen = next ?? this.#background.shift();
      if (!chosen) return;
      this.#given += 1;
      this.#taken += 1;
      chosen.go();
    }
  }

  #release(): () => void {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.#taken -= 1;
      this.#admit();
      this.#watch();
    };
  }

  /** One clock for the whole line, not one per person: thousands may be waiting. */
  #watch(): void {
    if (this.waiting === 0) {
      if (this.#clock) clearInterval(this.#clock);
      this.#clock = null;
      return;
    }
    if (this.#clock) return;
    let ticks = 0;
    this.#clock = setInterval(() => {
      this.#admit();
      ticks += 1;
      if (ticks % TELL_EVERY === 0) {
        [...this.#people, ...this.#background].forEach((waiter, ahead) => {
          waiter.onWait?.(ahead);
        });
      }
      this.#watch();
    }, LOOK_AGAIN_MS);
    this.#clock.unref?.();
  }
}
