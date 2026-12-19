import type { Services } from "./http/services.js";
import { drainWebhooks } from "./outbound.js";

const TICK_MS = 10_000;

/** One pass over both queues. The Worker calls it from its cron trigger. */
export async function drainOutboxes(services: Services): Promise<void> {
  await Promise.all([services.email.drain(), drainWebhooks(services)]);
}

/**
 * The clock of the mail and webhook queues, for the Node server: it has no cron.
 *
 * Passes never overlap. Stopping waits for the message being handed over, so a deployment
 * does not cut a send in the middle and leave its outcome unknown.
 */
export function startOutboxWorker(
  services: Services,
  onError: (error: unknown) => void,
  tickMs = TICK_MS
): { stop(): Promise<void> } {
  let pass: Promise<void> | null = null;
  const tick = () => {
    pass ??= drainOutboxes(services)
      .catch(onError)
      .finally(() => {
        pass = null;
      });
  };
  tick();
  const timer = setInterval(tick, tickMs);
  timer.unref();
  return {
    async stop() {
      clearInterval(timer);
      await pass;
      await services.email.idle();
    },
  };
}
