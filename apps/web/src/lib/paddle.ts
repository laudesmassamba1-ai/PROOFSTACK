import { initializePaddle, type Paddle, type PaddleEventData } from "@paddle/paddle-js";

type PaddleEnvironment = "sandbox" | "production";

interface PaddleEnv {
  VITE_PADDLE_ENVIRONMENT?: string;
  VITE_PADDLE_CLIENT_TOKEN?: string;
  [key: string]: unknown;
}

export interface PaddleClientConfig {
  environment: PaddleEnvironment;
  token: string;
}

/**
 * Card checkout configuration, read from Vite's public environment.
 *
 * Both variables are mandatory and the environment is never inferred from the token:
 * a silent sandbox fallback in production would charge test cards against the wrong
 * account, and a live token in sandbox would charge real cards during a test. Missing
 * or inconsistent configuration throws so the deployment fails loudly instead of
 * showing a checkout that points at an unknown account.
 */
export function paddleConfig(env: PaddleEnv | undefined): PaddleClientConfig {
  const declared = env?.VITE_PADDLE_ENVIRONMENT?.trim().toLowerCase();
  const token = env?.VITE_PADDLE_CLIENT_TOKEN?.trim();
  if (declared !== "sandbox" && declared !== "production") {
    throw new Error(
      `VITE_PADDLE_ENVIRONMENT must be "sandbox" or "production" (received ${JSON.stringify(declared ?? "")}).`
    );
  }
  if (!token) {
    throw new Error("VITE_PADDLE_CLIENT_TOKEN is required for Paddle.js checkout.");
  }
  if (declared === "sandbox" && !token.startsWith("test_")) {
    throw new Error("Paddle sandbox requires a test_ client-side token.");
  }
  if (declared === "production" && !token.startsWith("live_")) {
    throw new Error("Paddle production requires a live_ client-side token.");
  }
  return { environment: declared, token };
}

/** Whether checkout can be shown. Never hides a misconfigured environment silently. */
export function hasPaddleConfig(env: PaddleEnv | undefined): boolean {
  try {
    paddleConfig(env);
    return true;
  } catch {
    return false;
  }
}

let instance: Promise<Paddle> | null = null;
let eventListener: ((event: PaddleEventData) => void) | null = null;
let currentCustomerId: string | null = null;

/** One listener for the Paddle singleton; the billing page registers and clears it. */
export function onPaddleEvent(listener: ((event: PaddleEventData) => void) | null): void {
  eventListener = listener;
}

/**
 * Lazily load Paddle.js once. The pricing page calls this to run PricePreview; the
 * rest of the dashboard only loads it when the person opens checkout.
 */
export function loadPaddle(customerId?: string | null): Promise<Paddle> {
  const config = paddleConfig(import.meta.env);
  const nextCustomerId = customerId?.trim() || null;
  if (!instance) {
    currentCustomerId = nextCustomerId;
    instance = initializePaddle({
      environment: config.environment,
      token: config.token,
      // Paddle Retain needs Paddle's customer ID (ctm_...), never our own user id or an
      // email. Omitted while signed out.
      ...(nextCustomerId ? { pwCustomer: { id: nextCustomerId } } : {}),
      checkout: { settings: { displayMode: "overlay", variant: "one-page", theme: "light" } },
      eventCallback: (event) => eventListener?.(event),
    })
      .then((paddle) => {
        if (!paddle) {
          instance = null;
          throw new Error("Paddle.js did not initialise.");
        }
        return paddle;
      })
      .catch((error: unknown) => {
        console.error("[paddle] initialization failed", error);
        instance = null;
        throw error;
      });
  } else if (nextCustomerId !== currentCustomerId) {
    // The singleton is already running: update the Retain customer instead of
    // re-initialising. An empty object clears it after sign-out.
    currentCustomerId = nextCustomerId;
    void instance
      .then((paddle) => {
        paddle.Update({ pwCustomer: nextCustomerId ? { id: nextCustomerId } : {} });
      })
      .catch(() => undefined);
  }
  return instance;
}
