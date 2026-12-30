import type { PaymentProvider } from "@proofcore/adapter-payments";
import { CheckoutService, UsageMeter, WebhookProcessor } from "@proofcore/billing";
import { OPERATOR, type Operator } from "@proofcore/contracts";
import { auditSite, scanPage } from "@proofcore/core";
import type { PaymentAutomationEvent } from "../automation.js";
import type { Database } from "../db/types.js";
import type { EmailSender } from "../email.js";
import { createEmailSender } from "../email.js";
import type { AppConfig } from "../env.js";
import { createPaddleGateway, type PaddleGateway } from "../paddle.js";
import { createProjectKnowledge, type ProjectKnowledge } from "../project-knowledge.js";
import type { ScenarioReport, ScenarioStep } from "../scenario.js";
import {
  type ApiKeyRecord,
  AppStore,
  type SessionRecord,
  type UserRecord,
} from "../store/app-store.js";
import { SqlBillingStore } from "../store/billing-store.js";
import { PaddleStore } from "../store/paddle-store.js";
import { refuseBlockedHost } from "./blocked-hosts.js";

/**
 * Composition root. Routes receive these services, never a global.
 *
 * The same object graph is built by the Worker, the Node dev server and every test,
 * so an integration test exercises the exact wiring production uses.
 */
export interface LocalScenarioInput {
  url: string;
  name: string;
  steps: ScenarioStep[];
  allowDestructive: boolean;
}

export interface Services {
  n8n?: { trigger: (event: string, payload: PaymentAutomationEvent) => Promise<void> };

  db: Database;
  config: AppConfig;
  store: AppStore;
  billing: SqlBillingStore;
  provider: PaymentProvider;
  checkout: CheckoutService;
  webhooks: WebhookProcessor;
  /**
   * Paddle's mirror: customer, subscription and delivery-ledger rows fed by webhooks.
   * Always present (the tables exist whether or not Paddle is configured); it only
   * becomes reachable through the Paddle routes when `paddle` is configured.
   */
  paddleStore: PaddleStore;
  /**
   * Paddle's network surface, or null when this deployment does not sell through Paddle.
   * Routes answer 503 when null instead of guessing an environment. Injected in tests
   * so a portal test never reaches the network.
   */
  paddle: PaddleGateway | null;
  meter: UsageMeter;
  email: EmailSender;
  /** Who sells. Live payments stay closed while a buyer could not read who that is. */
  operator: Operator;
  /** Absent when SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY is not configured: file audits then answer 503. */
  projectKnowledge: ProjectKnowledge | null;
  /**
   * A real browser on this machine, for the Node server only.
   *
   * The deployed Worker drives Cloudflare's Browser Rendering binding; the local server
   * has no such binding, but the machine already has a Chromium and the CLI already
   * drives it over CDP. Injecting that runner keeps one execution path and lets the same
   * scenario run locally without a paid service or a downloaded browser. Absent in the
   * Worker and in tests: there, a scenario that needs a browser is refused, not faked.
   */
  localScenario?: (input: LocalScenarioInput) => Promise<ScenarioReport>;
  /**
   * Interactive browser sessions on this machine's Chromium, for the Node server only.
   * The Worker supplies Cloudflare's rendering binding instead; both implement the same
   * agent interface, so the assistant's browser tools behave the same in either place.
   */
  browserAgent?: import("../browser-agent.js").BrowserAgent;
  clock: () => Date;
  /**
   * The page scanner, injected so a route can be tested without reaching the network.
   * Production passes `scanPage` itself; a test passes a stub, exactly like `fetchImpl`.
   */
  scan: typeof scanPage;
  /** The site crawler, injected for the same reason as the page scanner. */
  siteAudit: typeof auditSite;
  /**
   * Browser renderer for JavaScript-rendered pages. The Node server injects its local
   * Chromium; the Worker has none and leaves it absent, so a scan there measures the
   * server response and says so instead of inventing a DOM.
   */
  renderer?: import("@proofcore/core").PageRenderer;
  /**
   * The scan engine on a machine of its own, when the deployment has one. Absent means the
   * scan runs in this process.
   */
  scanEngine?: import("../scan-service.js").RunScan;
  /**
   * Re-run the project's FLOW module for a verification analysis.
   *
   * Injected because the real one runs the engine and spends a test run; a route test
   * supplies a stub. Absent means `app.ts` wires `runModule`; a test that forgets it
   * gets a refusal, not a fake pass.
   */
  runFlow?: (input: { workspaceId: string; projectId: string }) => Promise<FlowRunSummary>;
}

export interface FlowRunSummary {
  runId: string | null;
  reportId: string | null;
  status: string;
  cases: { id: string; status: string; failure?: { code?: string; message?: string } }[];
  note?: string;
}

export function createServices(input: {
  db: Database;
  config: AppConfig;
  provider: PaymentProvider;
  clock?: () => Date;
  scan?: typeof scanPage;
  siteAudit?: typeof auditSite;
  /** Paddle gateway override: a test passes a stub; production falls back to the SDK. */
  paddle?: PaddleGateway | null;
}): Services {
  const clock = input.clock ?? (() => new Date());
  const store = new AppStore(input.db, clock);
  const billing = new SqlBillingStore(input.db, clock);
  const checkout = new CheckoutService(billing, input.provider, clock);
  const email = createEmailSender(
    {
      db: input.db,
      store,
      clock: () => services.clock(),
      maxPerMinute: input.config.mailMaxPerMinute,
    },
    {
      ...(input.config.resendApiKey ? { RESEND_API_KEY: input.config.resendApiKey } : {}),
      ...(input.config.mailFrom ? { MAIL_FROM: input.config.mailFrom } : {}),
      ...(input.config.smtpHost ? { SMTP_HOST: input.config.smtpHost } : {}),
      ...(input.config.smtpPort ? { SMTP_PORT: input.config.smtpPort } : {}),
      ...(input.config.smtpUser ? { SMTP_USER: input.config.smtpUser } : {}),
      ...(input.config.smtpPass ? { SMTP_PASS: input.config.smtpPass } : {}),
      ...(input.config.smtpSecure ? { SMTP_SECURE: input.config.smtpSecure } : {}),
      ...(input.config.smtpFrom ? { SMTP_FROM: input.config.smtpFrom } : {}),
      ...(input.config.smtpHelo ? { SMTP_HELO: input.config.smtpHelo } : {}),
      ...(input.config.emailjsServiceId
        ? { EMAILJS_SERVICE_ID: input.config.emailjsServiceId }
        : {}),
      ...(input.config.emailjsTemplateId
        ? { EMAILJS_TEMPLATE_ID: input.config.emailjsTemplateId }
        : {}),
      ...(input.config.emailjsPublicKey
        ? { EMAILJS_PUBLIC_KEY: input.config.emailjsPublicKey }
        : {}),
      ...(input.config.emailjsPrivateKey
        ? { EMAILJS_PRIVATE_KEY: input.config.emailjsPrivateKey }
        : {}),
    }
  );
  const projectKnowledge = createProjectKnowledge({
    url: input.config.supabaseUrl,
    key: input.config.supabaseServiceKey,
  });
  const meter = new UsageMeter(billing, {
    now: () => clock().getTime(),
    iso: () => clock().toISOString(),
  });
  const webhooks = new WebhookProcessor(billing, input.provider, checkout, clock);
  const paddleStore = new PaddleStore(input.db, clock);
  // `undefined` means "build it from configuration"; an explicit `null` (a test, or a
  // deployment that has not configured Paddle) means "there is none", and the Paddle
  // routes then answer 503 rather than inventing an environment.
  const paddle =
    input.paddle !== undefined
      ? input.paddle
      : input.config.paddle
        ? createPaddleGateway(input.config.paddle)
        : null;
  const services: Services = {
    db: input.db,
    config: input.config,
    store,
    billing,
    provider: input.provider,
    checkout,
    webhooks,
    paddleStore,
    paddle,
    meter,
    email,
    operator: OPERATOR,
    projectKnowledge,
    clock,
    scan: (url, options) => {
      refuseBlockedHost(url);
      return (input.scan ?? scanPage)(url, options);
    },
    siteAudit: (options) => {
      refuseBlockedHost(options.url);
      return (input.siteAudit ?? auditSite)(options);
    },
  };
  return services;
}

/** Variables set by middleware and read by handlers. */
export interface Variables {
  user: UserRecord;
  session: SessionRecord;
  requestId: string;
  apiKey: ApiKeyRecord;
}

export type AppEnv = {
  Variables: Variables;
  /**
   * The Worker's `browser` binding, declared in wrangler.toml.
   *
   * Optional on purpose: a Worker without the binding still serves every tool, and
   * `browse_url` then reports `server_html` instead of pretending it rendered the page.
   */
  Bindings: { BROWSER?: unknown };
};
