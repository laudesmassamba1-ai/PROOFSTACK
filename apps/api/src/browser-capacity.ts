/**
 * How many browser sessions this machine can carry right now.
 *
 * A fixed number is wrong twice: too low on a quiet machine, where people wait for nothing,
 * and too high on a loaded one. There, an out-of-memory kill ends every scan at once, and a
 * starved processor makes healthy pages look slow, so the reports would accuse sites of our
 * own load. The number therefore follows the machine: it grows one session at a time while
 * there is room, and shrinks as sessions end when there is not. No running scan is cut.
 */
import { readFileSync } from "node:fs";
import { availableParallelism, cpus, freemem, totalmem } from "node:os";

/** Shares of what this process may use, from 0 to 1. */
export interface Load {
  memory: number;
  cpu: number;
}

export interface CapacityLimits {
  /** Always offered, unless the memory is nearly gone. */
  floor: number;
  /** Never passed, however quiet the machine is. */
  ceiling: number;
}

const MEMORY_FULL = 0.88;
const MEMORY_BUSY = 0.7;
const CPU_BUSY = 0.8;

/** The next limit, from the present one, the sessions open and the state of the machine. */
export function nextLimit(
  current: number,
  open: number,
  load: Load,
  { floor, ceiling }: CapacityLimits
): number {
  // Nearly full: the sessions that end are not replaced, down to a single one.
  if (load.memory >= MEMORY_FULL) return Math.max(1, Math.min(current, open - 1));
  if (load.memory >= MEMORY_BUSY || load.cpu >= CPU_BUSY) {
    return Math.max(floor, Math.min(current, open));
  }
  if (open >= current) return Math.min(ceiling, Math.max(floor, current + 1));
  return Math.max(floor, Math.min(current, open + 1));
}

function number(path: string): number | null {
  try {
    const value = Number(readFileSync(path, "utf8").trim());
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

/** The container's own memory, without the file cache the kernel gives back on demand. */
function containerMemory(): number {
  const limit = number("/sys/fs/cgroup/memory.max");
  const used = number("/sys/fs/cgroup/memory.current");
  if (limit === null || used === null || limit <= 0) return 0;
  let cache = 0;
  try {
    const stat = readFileSync("/sys/fs/cgroup/memory.stat", "utf8");
    cache = Number(/^inactive_file (\d+)$/m.exec(stat)?.[1] ?? 0);
  } catch {
    // Without the detail the figure is only more careful.
  }
  return (used - cache) / limit;
}

/** Reads the machine; the processor's share is the one since the previous reading. */
export function machineLoad(): () => Load {
  const times = () => {
    let idle = 0;
    let total = 0;
    for (const cpu of cpus()) {
      idle += cpu.times.idle;
      for (const value of Object.values(cpu.times)) total += value;
    }
    return { idle, total };
  };
  let last = times();
  return () => {
    const now = times();
    const total = now.total - last.total;
    const cpu = total > 0 ? 1 - (now.idle - last.idle) / total : 0;
    last = now;
    // The other containers count too: the machine can be full while this one is not.
    return { memory: Math.max(containerMemory(), 1 - freemem() / totalmem()), cpu };
  };
}

/** A new session needs a few seconds to show its weight: never add two in one reading. */
const READ_EVERY_MS = 4_000;

/**
 * The limit to give to `Places`. It is read when somebody asks, not by a timer: a machine
 * nobody uses does no work.
 */
export function adaptiveLimit(
  limits: CapacityLimits,
  open: () => number,
  read: () => Load = machineLoad(),
  now: () => number = Date.now
): () => number {
  let limit = limits.floor;
  let readAt = now();
  return () => {
    const elapsed = now() - readAt;
    if (elapsed < READ_EVERY_MS) return limit;
    readAt = now();
    limit = nextLimit(limit, open(), read(), limits);
    return limit;
  };
}

/** From the environment, with values that suit the machine when nothing is set. */
export function browserLimits(env: NodeJS.ProcessEnv = process.env): CapacityLimits {
  const whole = (value: string | undefined, fallback: number) => {
    const given = Math.floor(Number(value));
    return value?.trim() && Number.isFinite(given) ? Math.max(1, given) : fallback;
  };
  const floor = whole(env.SCAN_BROWSER_SESSIONS, 3);
  const ceiling = whole(env.SCAN_BROWSER_MAX, Math.max(floor, availableParallelism() * 3));
  return { floor, ceiling: Math.max(floor, ceiling) };
}
