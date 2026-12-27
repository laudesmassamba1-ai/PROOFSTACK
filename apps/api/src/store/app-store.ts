import type {
  EnvironmentKind,
  ModuleId,
  RunStatus,
  Severity,
  TestRun,
  TestStatus,
} from "@proofcore/contracts";
import {
  type AnalysisCoverage,
  type AnalysisSource,
  type AnalysisStatus,
  type AnalysisTargetType,
  type FlowStep,
  iso,
  ProofCoreError,
  type RemediationStatus,
  type RemediationStepRecord,
  slugify,
  uuid,
} from "@proofcore/core";
import {
  bool,
  type Database,
  json,
  nullableStr,
  num,
  parseJson,
  type Row,
  str,
} from "../db/types.js";
import type { OnboardingEventRecord } from "../onboarding-funnel.js";
import type { ProgressDay, ProgressInput } from "../progress.js";

/**
 * Tenant data.
 *
 * Every method that reads tenant-owned data takes the caller's workspace as an
 * argument, and every query filters on it. A route cannot "forget" the scope because
 * there is no method that returns a project by id alone.
 */

/**
 * The canonical Analysis row.
 *
 * JSON columns are parsed here so no route has to know that `coverage` was stored as
 * text; a corrupt column degrades to an empty object instead of throwing during a
 * list call that only needed one row.
 */
/** A remediation row: the fix, its chain, and the analysis that proved it. */
export interface RemediationRecord {
  id: string;
  workspaceId: string;
  projectId: string | null;
  analysisId: string;
  findingKey: string;
  module: string;
  controlId: string;
  title: string;
  status: RemediationStatus;
  severity: string;
  priority: string;
  cause: string;
  ownerId: string | null;
  dueAt: string | null;
  steps: RemediationStepRecord[];
  fix: string;
  verification: string;
  proof: string;
  verificationAnalysisId: string | null;
  verificationOutcome: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  appliedAt: string | null;
  verifiedAt: string | null;
}

function remediationFromRow(row: Row): RemediationRecord {
  return {
    id: str(row, "id"),
    workspaceId: str(row, "workspace_id"),
    projectId: nullableStr(row, "project_id"),
    analysisId: str(row, "analysis_id"),
    findingKey: str(row, "finding_key"),
    module: str(row, "module"),
    controlId: str(row, "control_id"),
    title: str(row, "title"),
    status: str(row, "status") as RemediationStatus,
    severity: str(row, "severity"),
    priority: str(row, "priority"),
    cause: str(row, "cause"),
    ownerId: nullableStr(row, "owner_id"),
    dueAt: nullableStr(row, "due_at"),
    steps: parseJson<RemediationStepRecord[]>(row.steps, []),
    fix: str(row, "fix"),
    verification: str(row, "verification"),
    proof: str(row, "proof"),
    verificationAnalysisId: nullableStr(row, "verification_analysis_id"),
    verificationOutcome: nullableStr(row, "verification_outcome"),
    createdBy: str(row, "created_by"),
    createdAt: str(row, "created_at"),
    updatedAt: str(row, "updated_at"),
    appliedAt: nullableStr(row, "applied_at"),
    verifiedAt: nullableStr(row, "verified_at"),
  };
}

export interface AnalysisRecord {
  id: string;
  workspaceId: string;
  projectId: string | null;
  createdBy: string;
  source: AnalysisSource;
  targetType: AnalysisTargetType;
  target: string;
  scope: string;
  requestedModules: string[];
  applicableModules: string[];
  engine: string;
  engineVersion: string;
  environment: string;
  status: AnalysisStatus;
  coverage: AnalysisCoverage;
  startedAt: string;
  endedAt: string | null;
  durationMs: number | null;
  result: unknown;
  metadata: Record<string, unknown>;
  reportId: string | null;
  pageAuditId: string | null;
  runId: string | null;
  correlationId: string;
  idempotencyKey: string | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

const EMPTY_COVERAGE: AnalysisCoverage = {
  requestedModules: [],
  applicableModules: [],
  measuredModules: [],
  skipped: [],
};

/** The saved definition of a FLOW scenario. */
export interface FlowScenarioRecord {
  id: string;
  workspaceId: string;
  projectId: string | null;
  name: string;
  target: string;
  steps: FlowStep[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  lastRunAt: string | null;
  lastReport: unknown;
}

function flowScenarioFromRow(row: Row): FlowScenarioRecord {
  return {
    id: str(row, "id"),
    workspaceId: str(row, "workspace_id"),
    projectId: nullableStr(row, "project_id"),
    name: str(row, "name"),
    target: str(row, "target"),
    steps: parseJson<FlowStep[]>(row.steps, []),
    createdBy: str(row, "created_by"),
    createdAt: str(row, "created_at"),
    updatedAt: str(row, "updated_at"),
    lastRunAt: nullableStr(row, "last_run_at"),
    lastReport: parseJson<unknown>(row.last_report, null),
  };
}

function analysisFromRow(row: Row): AnalysisRecord {
  return {
    id: str(row, "id"),
    workspaceId: str(row, "workspace_id"),
    projectId: nullableStr(row, "project_id"),
    createdBy: str(row, "created_by"),
    source: str(row, "source") as AnalysisSource,
    targetType: str(row, "target_type") as AnalysisTargetType,
    target: str(row, "target"),
    scope: str(row, "scope"),
    requestedModules: parseJson<string[]>(row.requested_modules, []),
    applicableModules: parseJson<string[]>(row.applicable_modules, []),
    engine: str(row, "engine"),
    engineVersion: str(row, "engine_version"),
    environment: str(row, "environment"),
    status: str(row, "status") as AnalysisStatus,
    coverage: parseJson<AnalysisCoverage>(row.coverage, EMPTY_COVERAGE),
    startedAt: str(row, "started_at"),
    endedAt: nullableStr(row, "ended_at"),
    durationMs:
      row.duration_ms === null || row.duration_ms === undefined ? null : num(row, "duration_ms"),
    result: parseJson<unknown>(row.result, null),
    metadata: parseJson<Record<string, unknown>>(row.metadata, {}),
    reportId: nullableStr(row, "report_id"),
    pageAuditId: nullableStr(row, "page_audit_id"),
    runId: nullableStr(row, "run_id"),
    correlationId: str(row, "correlation_id"),
    idempotencyKey: nullableStr(row, "idempotency_key"),
    error: nullableStr(row, "error"),
    createdAt: str(row, "created_at"),
    updatedAt: str(row, "updated_at"),
  };
}

export type Role = "owner" | "admin" | "member" | "viewer";

export interface UserRecord {
  id: string;
  email: string;
  emailNormalized: string;
  name: string;
  passwordHash: string;
  createdAt: string;
  emailVerifiedAt: string | null;
  /** Account-scoped so the choice follows the person across devices. */
  hapticsEnabled: boolean;
  /** Last interface language seen, "fr" or "en". Null: never seen. E-mails follow it. */
  locale: string | null;
}

export interface InvitationRecord {
  id: string;
  workspaceId: string;
  invitedUserId: string;
  invitedByUserId: string;
  role: Role;
  status: "pending" | "accepted" | "declined" | "revoked";
  createdAt: string;
  respondedAt: string | null;
}

export interface SessionRecord {
  id: string;
  userId: string;
  tokenHash: string;
  createdAt: string;
  expiresAt: string;
  lastSeenAt: string | null;
  /** Context the browser can show next to a session ("Chrome · 82.64.x.x"). */
  userAgent?: string | null;
  ip?: string | null;
}

export interface DeviceGrantRecord {
  id: string;
  deviceCodeHash: string;
  userCode: string;
  status: "pending" | "approved" | "denied" | "consumed";
  userId: string | null;
  createdAt: string;
  expiresAt: string;
  decidedAt: string | null;
  consumedAt: string | null;
  pollCount: number;
  clientName: string | null;
  ip: string | null;
}

export interface AiConversationRecord {
  id: string;
  userId: string;
  workspaceId: string;
  title: string;
  effort: string;
  messages: unknown[];
  createdAt: string;
  updatedAt: string;
}

/**
 * One durable statement about a workspace.
 *
 * Memory is deliberately small and human: a sentence, a kind and where it came from.
 * It is scoped to the workspace, so changing the model — or the person — does not
 * restart the product's context.
 */
export interface WorkspaceMemoryRecord {
  id: string;
  workspaceId: string;
  /** Null for a workspace-wide fact; otherwise the only project the fact is injected into. */
  projectId: string | null;
  kind: string;
  text: string;
  source: string;
  createdAt: string;
  updatedAt: string;
}

export interface AiUsageTotals {
  mode: "personal" | "managed";
  calls: number;
  input: number;
  output: number;
  turns: number;
}

export interface AiProfileRecord {
  userId: string;
  providerBaseUrl: string;
  providerModel: string;
  providerKind: string;
  providerId: string;
  apiKeyEncrypted: string;
  keyFingerprint: string;
  updatedAt: string;
}

export interface WorkspaceWebhookRecord {
  id: string;
  workspaceId: string;
  url: string;
  /** Kept server-side to sign deliveries; shown in plaintext only at creation. */
  secret: string;
  secretPrefix: string;
  events: string[];
  disabled: boolean;
  createdAt: string;
  lastStatus: number | null;
  lastStatusAt: string | null;
  lastError: string | null;
}

export interface OnboardingRecord {
  workspaceId: string;
  experience: "simple" | "studio";
  projectType: string | null;
  goal: string | null;
  level: string | null;
  target: string | null;
  teamScale: string | null;
  role: string | null;
  risk: string | null;
  deadline: string | null;
  completed: boolean;
  completedAt: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceRecord {
  id: string;
  name: string;
  slug: string;
  createdAt: string;
}

export interface ProjectRecord {
  id: string;
  workspaceId: string;
  name: string;
  baseUrl: string;
  stack: string | null;
  environment: EnvironmentKind;
  enabledModules: ModuleId[];
  /** JSON subtree saved by the web configuration editor; null means "not configured". */
  moduleConfig: string | null;
  createdAt: string;
  updatedAt: string;
  lastRunAt: string | null;
  lastRunStatus: RunStatus | null;
}

export interface RunRecord {
  id: string;
  workspaceId: string;
  projectId: string;
  status: RunStatus;
  startedAt: string;
  endedAt: string;
  durationMs: number;
  environment: EnvironmentKind;
  revision: string | null;
  totals: Record<string, RunTotals>;
  createdAt: string;
  /** The stored report for this run, when one exists. */
  reportId?: string | null;
}

export interface RunTotals {
  total: number;
  passed: number;
  failed: number;
  warnings: number;
  errors: number;
  skipped: number;
}

export interface FindingRecord {
  id: string;
  reportId: string;
  projectId: string;
  module: ModuleId;
  title: string;
  severity: Severity;
  status: TestStatus;
  code: string | null;
  fingerprint: string | null;
  detectedAt: string;
}

export interface ApiKeyRecord {
  id: string;
  workspaceId: string;
  projectId: string | null;
  label: string;
  prefix: string;
  tokenHash: string;
  scopes: string[];
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  expiresAt: string | null;
}

/**
 * One person's inbox row. `title`/`body` are plain facts recorded at event time: the
 * client maps `kind` to its own bilingual copy but never invents the underlying event.
 */
export interface NotificationRecord {
  id: string;
  workspaceId: string;
  userId: string;
  kind: string;
  title: string;
  body: string;
  link: string | null;
  dedupeKey: string;
  readAt: string | null;
  createdAt: string;
}

export type ScanJobStatus = "queued" | "running" | "completed" | "failed" | "cancelled";

/** One queued scan, as the API and the worker see it. */
export interface ScanJobRecord {
  id: string;
  workspaceId: string;
  createdBy: string;
  projectId: string | null;
  url: string;
  host: string;
  status: ScanJobStatus;
  attempts: number;
  availableAt: string;
  leaseUntil: string | null;
  auditId: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
}

function scanJobFromRow(row: Row): ScanJobRecord {
  return {
    id: str(row, "id"),
    workspaceId: str(row, "workspace_id"),
    createdBy: str(row, "created_by"),
    projectId: nullableStr(row, "project_id"),
    url: str(row, "url"),
    host: str(row, "host"),
    status: str(row, "status") as ScanJobStatus,
    attempts: num(row, "attempts"),
    availableAt: str(row, "available_at"),
    leaseUntil: nullableStr(row, "lease_until"),
    auditId: nullableStr(row, "audit_id"),
    errorCode: nullableStr(row, "error_code"),
    errorMessage: nullableStr(row, "error_message"),
    createdAt: str(row, "created_at"),
    updatedAt: str(row, "updated_at"),
    completedAt: nullableStr(row, "completed_at"),
  };
}

/** Shared by the list and its count: binds workspace, floor status, module, module. */
const OPEN_FINDINGS = `FROM findings f
  WHERE f.workspace_id = ? AND f.status IN ('FAILED', ?) AND (? IS NULL OR f.module = ?)
    AND NOT EXISTS (
      SELECT 1 FROM findings later
      WHERE later.project_id = f.project_id AND later.fingerprint = f.fingerprint
        AND later.status IN ('PASSED', 'FAILED', 'WARNING')
        AND (later.detected_at > f.detected_at
             OR (later.detected_at = f.detected_at AND later.id > f.id))
    )`;

export class AppStore {
  constructor(
    readonly db: Database,
    private readonly clock: () => Date = () => new Date()
  ) {}

  /** Serializes enqueue transactions on the single local connection. */
  private enqueueTail: Promise<void> = Promise.resolve();

  // ------------------------------------------------------------------ users

  async createUser(input: {
    email: string;
    emailNormalized: string;
    name: string;
    passwordHash: string;
    locale?: "fr" | "en" | null;
  }): Promise<UserRecord> {
    const user: UserRecord = {
      id: `usr_${uuid().replaceAll("-", "").slice(0, 20)}`,
      email: input.email,
      emailNormalized: input.emailNormalized,
      name: input.name,
      passwordHash: input.passwordHash,
      createdAt: iso(this.clock()),
      emailVerifiedAt: null,
      hapticsEnabled: true,
      locale: input.locale ?? null,
    };
    try {
      await this.db
        .prepare(
          `INSERT INTO users (id, email, email_normalized, name, password_hash, created_at, email_verified_at, locale)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          user.id,
          user.email,
          user.emailNormalized,
          user.name,
          user.passwordHash,
          user.createdAt,
          null,
          user.locale
        )
        .run();
    } catch (error) {
      // The unique index is the authority on identity, not a prior SELECT.
      if (isUniqueViolation(error)) {
        throw new ProofCoreError({
          message: "An account with this email already exists",
          category: "VALIDATION",
          code: "email_taken",
        });
      }
      throw error;
    }
    return user;
  }

  async findUserByNormalizedEmail(emailNormalized: string): Promise<UserRecord | null> {
    const row = await this.db
      .prepare("SELECT * FROM users WHERE email_normalized = ?")
      .bind(emailNormalized)
      .first<Row>();
    return row ? mapUser(row) : null;
  }

  async findUserById(id: string): Promise<UserRecord | null> {
    const row = await this.db.prepare("SELECT * FROM users WHERE id = ?").bind(id).first<Row>();
    return row ? mapUser(row) : null;
  }

  /**
   * Persist the account-scoped haptics preference.
   *
   * Returns the stored value rather than trusting the caller: two tabs may race, and the
   * session payload a client reads must be the value the database actually holds.
   */
  async updateUserHaptics(id: string, enabled: boolean): Promise<boolean> {
    await this.db
      .prepare("UPDATE users SET haptics_enabled = ? WHERE id = ?")
      .bind(enabled ? 1 : 0, id)
      .run();
    const row = await this.db
      .prepare("SELECT haptics_enabled FROM users WHERE id = ?")
      .bind(id)
      .first<Row>();
    return row ? Number(row.haptics_enabled) === 1 : enabled;
  }

  async updateUserLocale(id: string, locale: "fr" | "en"): Promise<void> {
    await this.db.prepare("UPDATE users SET locale = ? WHERE id = ?").bind(locale, id).run();
  }

  // ---------------------------------------------------- account lifecycle

  async createAuthToken(input: {
    id: string;
    userId: string;
    kind: "password_reset" | "email_verify";
    tokenHash: string;
    expiresAt: string;
    requestedIp?: string | null;
  }): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO auth_tokens (id, user_id, kind, token_hash, created_at, expires_at, requested_ip)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        input.id,
        input.userId,
        input.kind,
        input.tokenHash,
        iso(this.clock()),
        input.expiresAt,
        input.requestedIp ?? null
      )
      .run();
  }

  /**
   * Consumes a token atomically.
   *
   * `UPDATE ... WHERE consumed_at IS NULL` is the whole point: two concurrent clicks on
   * the same link must not both succeed, and a consumed token must never be reusable.
   */
  async consumeAuthToken(
    tokenHash: string,
    kind: "password_reset" | "email_verify"
  ): Promise<{ userId: string } | null> {
    const row = await this.db
      .prepare(
        `SELECT id, user_id, expires_at, consumed_at FROM auth_tokens
         WHERE token_hash = ? AND kind = ?`
      )
      .bind(tokenHash, kind)
      .first<Row>();
    if (!row) return null;
    if (nullableStr(row, "consumed_at")) return null;
    if (str(row, "expires_at") <= iso(this.clock())) return null;
    const result = await this.db
      .prepare("UPDATE auth_tokens SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL")
      .bind(iso(this.clock()), str(row, "id"))
      .run();
    if (result.changes !== 1) return null;
    return { userId: str(row, "user_id") };
  }

  async invalidateAuthTokens(
    userId: string,
    kind: "password_reset" | "email_verify"
  ): Promise<void> {
    await this.db
      .prepare(
        "UPDATE auth_tokens SET consumed_at = ? WHERE user_id = ? AND kind = ? AND consumed_at IS NULL"
      )
      .bind(iso(this.clock()), userId, kind)
      .run();
  }

  /**
   * Change a password and revoke sessions.
   *
   * The two callers want different things, so the policy is a parameter rather than a
   * hidden default:
   *  - a reset link (nobody is signed in) revokes every session;
   *  - a change made from inside the app keeps the session that made it, otherwise the
   *    person is thrown out of the page they just used.
   * Returns how many sessions were revoked, so the route can tell the truth about it.
   */
  async updateUserPassword(
    userId: string,
    passwordHash: string,
    options: { keepSessionId?: string } = {}
  ): Promise<number> {
    await this.db
      .prepare("UPDATE users SET password_hash = ? WHERE id = ?")
      .bind(passwordHash, userId)
      .run();
    if (options.keepSessionId) {
      const result = await this.db
        .prepare("DELETE FROM sessions WHERE user_id = ? AND id <> ?")
        .bind(userId, options.keepSessionId)
        .run();
      return result.changes;
    }
    const result = await this.db
      .prepare("DELETE FROM sessions WHERE user_id = ?")
      .bind(userId)
      .run();
    return result.changes;
  }

  /**
   * Replace a session's token in place.
   *
   * Rotation keeps the session's identity and its dates but retires the secret. A token
   * captured before a password change therefore stops working, while the browser that
   * made the change stays signed in on the new one.
   */
  async rotateSession(sessionId: string, tokenHash: string, expiresAt: string): Promise<void> {
    await this.db
      .prepare("UPDATE sessions SET token_hash = ?, expires_at = ? WHERE id = ?")
      .bind(tokenHash, expiresAt, sessionId)
      .run();
  }

  async markEmailVerified(userId: string): Promise<void> {
    await this.db
      .prepare("UPDATE users SET email_verified_at = ? WHERE id = ? AND email_verified_at IS NULL")
      .bind(iso(this.clock()), userId)
      .run();
  }

  async enqueueEmail(input: {
    id: string;
    userId?: string | null;
    to: string;
    subject: string;
    text: string;
    html?: string | null;
    kind: string;
    status: "queued" | "sent" | "failed" | "unconfigured";
    provider?: string | null;
    providerId?: string | null;
    error?: string | null;
    nextAttemptAt?: string | null;
    expiresAt?: string | null;
  }): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO email_outbox (id, user_id, to_address, subject, body_text, body_html,
                                   kind, status, provider, provider_id, error, created_at, sent_at,
                                   next_attempt_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        input.id,
        input.userId ?? null,
        input.to,
        input.subject,
        input.text,
        input.html ?? null,
        input.kind,
        input.status,
        input.provider ?? null,
        input.providerId ?? null,
        input.error ?? null,
        iso(this.clock()),
        input.status === "sent" ? iso(this.clock()) : null,
        input.nextAttemptAt ?? null,
        input.expiresAt ?? null
      )
      .run();
  }

  async listEmailOutbox(limit = 50): Promise<
    {
      id: string;
      to: string;
      subject: string;
      kind: string;
      status: string;
      error: string | null;
      createdAt: string;
    }[]
  > {
    const rows = await this.db
      .prepare(
        `SELECT id, to_address, subject, kind, status, error, created_at FROM email_outbox
         ORDER BY created_at DESC, rowid DESC LIMIT ?`
      )
      .bind(limit)
      .all<Row>();
    return rows.map((row) => ({
      id: str(row, "id"),
      to: str(row, "to_address"),
      subject: str(row, "subject"),
      kind: str(row, "kind"),
      status: str(row, "status"),
      error: nullableStr(row, "error"),
      createdAt: str(row, "created_at"),
    }));
  }

  /**
   * Full body of one queued message.
   *
   * Only the operator endpoint calls this: it is how a human delivers a reset link by
   * hand when no mail provider is configured. Without it the fallback I documented
   * would be a promise with no implementation.
   */
  async getEmailOutboxEntry(
    id: string
  ): Promise<{ id: string; to: string; subject: string; body: string; status: string } | null> {
    const row = await this.db
      .prepare("SELECT id, to_address, subject, body_text, status FROM email_outbox WHERE id = ?")
      .bind(id)
      .first<Row>();
    if (!row) return null;
    return {
      id: str(row, "id"),
      to: str(row, "to_address"),
      subject: str(row, "subject"),
      body: str(row, "body_text"),
      status: str(row, "status"),
    };
  }

  async createSupportMessage(input: {
    id: string;
    userId?: string | null;
    fromAddress: string;
    workspaceId?: string | null;
    subject: string;
    body: string;
    locale?: "fr" | "en" | null;
  }): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO support_messages (id, user_id, from_address, workspace_id, subject, body, created_at, locale)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        input.id,
        input.userId ?? null,
        input.fromAddress,
        input.workspaceId ?? null,
        input.subject,
        input.body,
        iso(this.clock()),
        input.locale ?? null
      )
      .run();
  }

  /** One support message, for the reference the customer kept. */
  async getSupportMessage(id: string): Promise<{
    id: string;
    fromAddress: string;
    subject: string;
    body: string;
    status: string;
    reply: string | null;
    repliedAt: string | null;
    createdAt: string;
    updatedAt: string | null;
    locale: string | null;
  } | null> {
    const row = await this.db
      .prepare("SELECT * FROM support_messages WHERE id = ?")
      .bind(id)
      .first<Row>();
    if (!row) return null;
    return {
      id: str(row, "id"),
      fromAddress: str(row, "from_address"),
      subject: str(row, "subject"),
      body: str(row, "body"),
      status: str(row, "status"),
      reply: nullableStr(row, "reply_body"),
      repliedAt: nullableStr(row, "replied_at"),
      createdAt: str(row, "created_at"),
      updatedAt: nullableStr(row, "updated_at"),
      locale: nullableStr(row, "locale"),
    };
  }

  async replyToSupportMessage(
    id: string,
    reply: string,
    status: "open" | "in_progress" | "resolved"
  ): Promise<void> {
    const now = iso(this.clock());
    await this.db
      .prepare(
        `UPDATE support_messages
         SET reply_body = ?, replied_at = ?, status = ?, updated_at = ?
         WHERE id = ?`
      )
      .bind(reply, now, status, now, id)
      .run();
  }

  /** The operator's queue, newest first. Only the console calls this. */
  async listSupportMessages(limit = 50): Promise<Row[]> {
    return this.db
      .prepare(
        `SELECT id, from_address, subject, body, status, reply_body, replied_at, created_at,
                updated_at
         FROM support_messages ORDER BY created_at DESC LIMIT ?`
      )
      .bind(limit)
      .all<Row>();
  }

  // --------------------------------------------------------------- sessions

  async createSession(input: {
    userId: string;
    tokenHash: string;
    expiresAt: string;
    userAgent?: string;
    ip?: string;
  }): Promise<SessionRecord> {
    const session: SessionRecord = {
      id: `ses_${uuid().replaceAll("-", "").slice(0, 20)}`,
      userId: input.userId,
      tokenHash: input.tokenHash,
      createdAt: iso(this.clock()),
      expiresAt: input.expiresAt,
      lastSeenAt: null,
    };
    await this.db
      .prepare(
        `INSERT INTO sessions (id, user_id, token_hash, created_at, expires_at, last_seen_at, user_agent, ip)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        session.id,
        session.userId,
        session.tokenHash,
        session.createdAt,
        session.expiresAt,
        null,
        input.userAgent ?? null,
        input.ip ?? null
      )
      .run();
    return session;
  }

  /** Resolve a session and the user it belongs to, in one query. */
  async findSessionByTokenHash(
    tokenHash: string
  ): Promise<{ session: SessionRecord; user: UserRecord } | null> {
    const row = await this.db
      .prepare(
        `SELECT s.id AS session_id, s.user_id, s.token_hash, s.created_at AS session_created_at,
                s.expires_at, s.last_seen_at,
                u.id AS user_id_ref, u.email, u.email_normalized, u.name, u.password_hash,
                u.created_at AS user_created_at, u.email_verified_at, u.haptics_enabled, u.locale
         FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ?`
      )
      .bind(tokenHash)
      .first<Row>();
    if (!row) return null;
    return {
      session: {
        id: str(row, "session_id"),
        userId: str(row, "user_id"),
        tokenHash: str(row, "token_hash"),
        createdAt: str(row, "session_created_at"),
        expiresAt: str(row, "expires_at"),
        lastSeenAt: nullableStr(row, "last_seen_at"),
      },
      user: {
        id: str(row, "user_id_ref"),
        email: str(row, "email"),
        emailNormalized: str(row, "email_normalized"),
        name: str(row, "name"),
        passwordHash: str(row, "password_hash"),
        createdAt: str(row, "user_created_at"),
        emailVerifiedAt: nullableStr(row, "email_verified_at"),
        hapticsEnabled: Number(row.haptics_enabled) === 1,
        locale: nullableStr(row, "locale"),
      },
    };
  }

  async touchSession(id: string): Promise<void> {
    await this.db
      .prepare("UPDATE sessions SET last_seen_at = ? WHERE id = ?")
      .bind(iso(this.clock()), id)
      .run();
  }

  /** Mark a session as used and move its idle deadline, in one write. */
  async extendSession(id: string, expiresAt: string): Promise<void> {
    await this.db
      .prepare("UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?")
      .bind(iso(this.clock()), expiresAt, id)
      .run();
  }

  async deleteSession(id: string): Promise<void> {
    await this.db.prepare("DELETE FROM sessions WHERE id = ?").bind(id).run();
  }

  /**
   * Durable brute-force memory.
   *
   * The in-memory limiter in the route is per isolate, so it resets on every cold
   * start. These three helpers back it with rows that all isolates see, and they are
   * only written on a failed attempt — a successful sign-in costs one read.
   *
   * `since` is passed in by the caller so the lockout window is a route policy, not a
   * storage detail.
   */
  async recordAuthAttempt(scope: string, now = this.clock()): Promise<void> {
    await this.db
      .prepare("INSERT INTO auth_attempts (id, scope, at) VALUES (?, ?, ?)")
      .bind(uuid(), scope, iso(now))
      .run();
  }

  /** Attempts for one scope inside the window, pruning anything older than it. */
  async countAuthAttempts(scope: string, since: Date): Promise<number> {
    await this.db
      .prepare("DELETE FROM auth_attempts WHERE scope = ? AND at < ?")
      .bind(scope, iso(since))
      .run();
    const row = await this.db
      .prepare("SELECT COUNT(*) AS count FROM auth_attempts WHERE scope = ? AND at >= ?")
      .bind(scope, iso(since))
      .first<Row>();
    return row ? num(row, "count") : 0;
  }

  /** A correct password clears the counter: the person proved who they are. */
  async clearAuthAttempts(scope: string): Promise<void> {
    await this.db.prepare("DELETE FROM auth_attempts WHERE scope = ?").bind(scope).run();
  }

  /** Revoke every session but the one in hand: what a password change must do. */
  async deleteSessionsExcept(userId: string, keepSessionId: string): Promise<number> {
    const result = await this.db
      .prepare("DELETE FROM sessions WHERE user_id = ? AND id <> ?")
      .bind(userId, keepSessionId)
      .run();
    return result.changes;
  }

  async sessionById(id: string): Promise<SessionRecord | null> {
    const row = await this.db.prepare("SELECT * FROM sessions WHERE id = ?").bind(id).first<Row>();
    if (!row) return null;
    return {
      id: str(row, "id"),
      userId: str(row, "user_id"),
      tokenHash: str(row, "token_hash"),
      createdAt: str(row, "created_at"),
      expiresAt: str(row, "expires_at"),
      lastSeenAt: nullableStr(row, "last_seen_at"),
      ...(nullableStr(row, "user_agent") ? { userAgent: nullableStr(row, "user_agent") } : {}),
      ...(nullableStr(row, "ip") ? { ip: nullableStr(row, "ip") } : {}),
    };
  }

  /**
   * Delete a person's account and everything that only exists because of it.
   *
   * Workspace rows are the caller's responsibility: a workspace has its own lifetime
   * and may have other members, so the route decides which ones to delete first. This
   * walk removes what a departure unambiguously owns.
   */
  async deleteUserAccount(userId: string): Promise<void> {
    const userScoped = [
      "sessions",
      "auth_tokens",
      "device_grants",
      "ai_profiles",
      "ai_conversations",
      "browser_sessions",
      "email_outbox",
      "workspace_members",
      "oauth_identities",
      "onboarding_events",
      "scan_questions",
    ];
    // Invitations are addressed to a person, not owned by them: drop both directions.
    await this.db
      .prepare(
        "DELETE FROM workspace_invitations WHERE invited_user_id = ? OR invited_by_user_id = ?"
      )
      .bind(userId, userId)
      .run();
    for (const table of userScoped) {
      await this.db.prepare(`DELETE FROM ${table} WHERE user_id = ?`).bind(userId).run();
    }
    await this.db
      .prepare("DELETE FROM email_claims WHERE claim_key LIKE ?")
      .bind(`device:${userId}:%`)
      .run();
    // Support messages keep their reference for the operator's queue, but they lose the
    // identity link: the message is a support artefact, the person is gone.
    await this.db
      .prepare("UPDATE support_messages SET user_id = NULL WHERE user_id = ?")
      .bind(userId)
      .run();
    // The payer's name and address. A record another workspace still pays under is kept.
    await this.db
      .prepare(
        `DELETE FROM customers
          WHERE email_normalized = (SELECT email_normalized FROM users WHERE id = ?)
            AND id NOT IN (SELECT customer_id FROM subscriptions)`
      )
      .bind(userId)
      .run();
    await this.db.prepare("DELETE FROM users WHERE id = ?").bind(userId).run();
  }

  /**
   * Remove what sign-in leaves behind, for everybody.
   *
   * `deleteExpiredSessions` only runs when the same person signs in again. Sessions of people
   * who never came back, attempts, used links and closed browser tabs stayed for good, with
   * the address and the browser of each person.
   */
  async purgeSignInLeftovers(now: string): Promise<void> {
    const ago = (days: number) => iso(new Date(Date.parse(now) - days * 86_400_000));
    await this.db.prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(now).run();
    await this.db.prepare("DELETE FROM device_grants WHERE expires_at <= ?").bind(now).run();
    await this.db.prepare("DELETE FROM auth_attempts WHERE at <= ?").bind(ago(1)).run();
    await this.db.prepare("DELETE FROM auth_tokens WHERE expires_at <= ?").bind(ago(7)).run();
    await this.db.prepare("DELETE FROM browser_sessions WHERE updated_at <= ?").bind(ago(1)).run();
  }

  async deleteExpiredSessions(userId: string, now = this.clock()): Promise<void> {
    await this.db
      .prepare("DELETE FROM sessions WHERE user_id = ? AND expires_at <= ?")
      .bind(userId, iso(now))
      .run();
  }

  async listSessions(userId: string, now = this.clock()): Promise<SessionRecord[]> {
    const rows = await this.db
      .prepare(
        "SELECT * FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY created_at DESC"
      )
      .bind(userId, iso(now))
      .all<Row>();
    return rows.map(mapSession);
  }

  // ---------------------------------------------------------- device grants

  /** RFC 8628-style grant for `proofcore login --device`. Only the SHA-256 of
   *  the device code is persisted; the raw code is bearer knowledge. */
  async createDeviceGrant(input: {
    deviceCodeHash: string;
    userCode: string;
    expiresAt: string;
    clientName?: string;
    ip?: string;
  }): Promise<DeviceGrantRecord> {
    const grant: DeviceGrantRecord = {
      id: `dvc_${uuid().replaceAll("-", "").slice(0, 20)}`,
      deviceCodeHash: input.deviceCodeHash,
      userCode: input.userCode,
      status: "pending",
      userId: null,
      createdAt: iso(this.clock()),
      expiresAt: input.expiresAt,
      decidedAt: null,
      consumedAt: null,
      pollCount: 0,
      clientName: input.clientName ?? null,
      ip: input.ip ?? null,
    };
    await this.db
      .prepare(
        `INSERT INTO device_grants (id, device_code_hash, user_code, status, user_id, created_at, expires_at, decided_at, consumed_at, poll_count, client_name, ip)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        grant.id,
        grant.deviceCodeHash,
        grant.userCode,
        grant.status,
        null,
        grant.createdAt,
        grant.expiresAt,
        null,
        null,
        0,
        grant.clientName,
        grant.ip
      )
      .run();
    return grant;
  }

  async findDeviceGrantByUserCode(userCode: string): Promise<DeviceGrantRecord | null> {
    const row = await this.db
      .prepare("SELECT * FROM device_grants WHERE user_code = ?")
      .bind(userCode)
      .first<Row>();
    return row ? mapDeviceGrant(row) : null;
  }

  async findDeviceGrantByDeviceCodeHash(hash: string): Promise<DeviceGrantRecord | null> {
    const row = await this.db
      .prepare("SELECT * FROM device_grants WHERE device_code_hash = ?")
      .bind(hash)
      .first<Row>();
    return row ? mapDeviceGrant(row) : null;
  }

  /** Mark a grant approved (or denied) for a user. Only a pending grant can be
   *  decided: an approved, denied or consumed grant keeps its first decision. */
  async decideDeviceGrant(
    id: string,
    status: "approved" | "denied",
    userId: string
  ): Promise<void> {
    await this.db
      .prepare(
        `UPDATE device_grants SET status = ?, user_id = ?, decided_at = ?
         WHERE id = ? AND status = 'pending'`
      )
      .bind(status, userId, iso(this.clock()), id)
      .run();
  }

  async markDevicePolled(id: string): Promise<void> {
    await this.db
      .prepare("UPDATE device_grants SET poll_count = poll_count + 1 WHERE id = ?")
      .bind(id)
      .run();
  }

  /** Consume an approved grant so the same approval can never mint two sessions. */
  async consumeDeviceGrant(id: string): Promise<void> {
    await this.db
      .prepare(
        `UPDATE device_grants SET status = 'consumed', consumed_at = ?
         WHERE id = ? AND status = 'approved'`
      )
      .bind(iso(this.clock()), id)
      .run();
  }

  async deleteExpiredDeviceGrants(now = this.clock()): Promise<void> {
    await this.db.prepare("DELETE FROM device_grants WHERE expires_at <= ?").bind(iso(now)).run();
  }

  // ---------------------------------------------------------- ai experience

  async createBrowserSession(input: {
    id: string;
    userId: string;
    workspaceId: string;
    targetSessionId: string;
    url: string;
    controller?: "ai" | "user";
  }): Promise<void> {
    const now = iso(this.clock());
    await this.db
      .prepare(
        `INSERT INTO browser_sessions
           (id, user_id, workspace_id, target_session_id, url, controller, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        input.id,
        input.userId,
        input.workspaceId,
        input.targetSessionId,
        input.url,
        input.controller ?? "ai",
        now,
        now
      )
      .run();
  }

  async getBrowserSession(
    userId: string,
    id: string
  ): Promise<{
    id: string;
    targetSessionId: string;
    url: string;
    controller: "ai" | "user";
  } | null> {
    const row = await this.db
      .prepare(
        "SELECT id, target_session_id, url, controller FROM browser_sessions WHERE id = ? AND user_id = ?"
      )
      .bind(id, userId)
      .first<{
        id: string;
        target_session_id: string;
        url: string;
        controller: string | null;
      }>();
    if (!row) return null;
    return {
      id: row.id,
      targetSessionId: row.target_session_id,
      url: row.url,
      controller: row.controller === "user" ? "user" : "ai",
    };
  }

  async setBrowserController(userId: string, id: string, controller: "ai" | "user"): Promise<void> {
    await this.db
      .prepare(
        "UPDATE browser_sessions SET controller = ?, updated_at = ? WHERE id = ? AND user_id = ?"
      )
      .bind(controller, iso(this.clock()), id, userId)
      .run();
  }

  async listBrowserSessions(userId: string): Promise<{ id: string; targetSessionId: string }[]> {
    const rows = await this.db
      .prepare(
        "SELECT id, target_session_id FROM browser_sessions WHERE user_id = ? ORDER BY updated_at DESC"
      )
      .bind(userId)
      .all<{ id: string; target_session_id: string }>();
    return rows.map((row) => ({
      id: row.id,
      targetSessionId: row.target_session_id,
    }));
  }

  async touchBrowserSession(userId: string, id: string, url: string): Promise<void> {
    await this.db
      .prepare("UPDATE browser_sessions SET url = ?, updated_at = ? WHERE id = ? AND user_id = ?")
      .bind(url, iso(this.clock()), id, userId)
      .run();
  }

  async deleteBrowserSession(userId: string, id: string): Promise<void> {
    await this.db
      .prepare("DELETE FROM browser_sessions WHERE id = ? AND user_id = ?")
      .bind(id, userId)
      .run();
  }

  async saveAiConversation(input: {
    id: string;
    userId: string;
    workspaceId: string;
    title: string;
    effort: string;
    messages: unknown[];
  }): Promise<AiConversationRecord> {
    const now = iso(this.clock());
    await this.db
      .prepare(
        `INSERT INTO ai_conversations (id, user_id, workspace_id, title, effort, messages, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET title = excluded.title, effort = excluded.effort,
           messages = excluded.messages, updated_at = excluded.updated_at
         WHERE ai_conversations.user_id = excluded.user_id`
      )
      .bind(
        input.id,
        input.userId,
        input.workspaceId,
        input.title,
        input.effort,
        json(input.messages),
        now,
        now
      )
      .run();
    const row = await this.db
      .prepare("SELECT * FROM ai_conversations WHERE id = ? AND user_id = ?")
      .bind(input.id, input.userId)
      .first<Row>();
    if (!row) {
      throw new ProofCoreError({
        message: "ai conversation vanished after upsert",
        category: "ASSERTION",
        code: "ai_conversation_missing",
      });
    }
    return mapAiConversation(row);
  }

  async listAiConversations(
    userId: string,
    workspaceId: string,
    limit = 50,
    offset = 0
  ): Promise<{ id: string; title: string; effort: string; updatedAt: string }[]> {
    const rows = await this.db
      .prepare(
        `SELECT id, title, effort, updated_at FROM ai_conversations
         WHERE user_id = ? AND workspace_id = ?
         ORDER BY updated_at DESC LIMIT ? OFFSET ?`
      )
      .bind(userId, workspaceId, limit, offset)
      .all<Row>();
    return rows.map((row) => ({
      id: str(row, "id"),
      title: str(row, "title"),
      effort: str(row, "effort"),
      updatedAt: str(row, "updated_at"),
    }));
  }

  async countAiConversations(userId: string, workspaceId: string): Promise<number> {
    const row = await this.db
      .prepare(
        "SELECT COUNT(*) AS count FROM ai_conversations WHERE user_id = ? AND workspace_id = ?"
      )
      .bind(userId, workspaceId)
      .first<Row>();
    return row ? num(row, "count") : 0;
  }

  async getAiConversation(userId: string, id: string): Promise<AiConversationRecord | null> {
    const row = await this.db
      .prepare("SELECT * FROM ai_conversations WHERE user_id = ? AND id = ?")
      .bind(userId, id)
      .first<Row>();
    return row ? mapAiConversation(row) : null;
  }

  /**
   * Rename one conversation. Used to repair titles written before the scan stopped
   * pasting its report as the first message: the list shows the corrected title on the
   * next read instead of keeping forty rows called "here is the raw result…".
   */
  async renameAiConversation(userId: string, id: string, title: string): Promise<void> {
    await this.db
      .prepare("UPDATE ai_conversations SET title = ? WHERE user_id = ? AND id = ?")
      .bind(title, userId, id)
      .run();
  }

  async deleteAiConversation(userId: string, id: string): Promise<boolean> {
    const result = await this.db
      .prepare("DELETE FROM ai_conversations WHERE user_id = ? AND id = ?")
      .bind(userId, id)
      .run();
    return result.changes > 0;
  }

  // ------------------------------------------------------------------ memory

  /**
   * Facts the assistant may read, by scope:
   *  - `undefined`: every fact in the workspace (the memory screen);
   *  - `null`: workspace-wide facts only (a chat with no project in view);
   *  - a project id: workspace-wide facts plus that project's own facts.
   * Another project's facts never reach the prompt of this one.
   */
  async listWorkspaceMemory(
    workspaceId: string,
    limit = 100,
    projectId?: string | null
  ): Promise<WorkspaceMemoryRecord[]> {
    if (projectId === undefined) {
      const rows = await this.db
        .prepare(
          `SELECT * FROM workspace_memory WHERE workspace_id = ?
           ORDER BY updated_at DESC LIMIT ?`
        )
        .bind(workspaceId, limit)
        .all<Row>();
      return rows.map(mapWorkspaceMemory);
    }
    const rows = await this.db
      .prepare(
        `SELECT * FROM workspace_memory WHERE workspace_id = ?
           AND (project_id IS NULL OR project_id = ?)
         ORDER BY updated_at DESC LIMIT ?`
      )
      .bind(workspaceId, projectId ?? "", limit)
      .all<Row>();
    return rows.map(mapWorkspaceMemory);
  }

  /** One row per chat turn: the provider's own token counts and who paid for them. */
  async recordAiUsage(input: {
    workspaceId: string;
    userId: string;
    conversationId: string | null;
    projectId: string | null;
    mode: "personal" | "managed";
    provider: string;
    model: string;
    calls: number;
    input: number;
    output: number;
  }): Promise<void> {
    const id = `aiu_${uuid().replaceAll("-", "").slice(0, 20)}`;
    await this.db
      .prepare(
        `INSERT INTO ai_usage_ledger (id, workspace_id, user_id, conversation_id, project_id, mode,
           provider, model, calls, input_tokens, output_tokens, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        input.workspaceId,
        input.userId,
        input.conversationId,
        input.projectId,
        input.mode,
        input.provider,
        input.model,
        input.calls,
        input.input,
        input.output,
        iso(this.clock())
      )
      .run();
  }

  /** What one person spent in one workspace since `sinceIso`, split by who paid. */
  async sumAiUsage(
    workspaceId: string,
    userId: string,
    sinceIso: string
  ): Promise<AiUsageTotals[]> {
    const rows = await this.db
      .prepare(
        `SELECT mode, COUNT(*) AS turns, SUM(calls) AS calls,
           SUM(input_tokens) AS input, SUM(output_tokens) AS output
         FROM ai_usage_ledger
         WHERE workspace_id = ? AND user_id = ? AND created_at >= ?
         GROUP BY mode ORDER BY mode`
      )
      .bind(workspaceId, userId, sinceIso)
      .all<Row>();
    return rows.map((row) => ({
      mode: str(row, "mode") === "managed" ? "managed" : "personal",
      calls: num(row, "calls"),
      input: num(row, "input"),
      output: num(row, "output"),
      turns: num(row, "turns"),
    }));
  }

  /**
   * Remember a statement, or refresh the one that already says the same thing.
   *
   * The dedupe key is the normalised sentence, so "Prices are in XOF." and "prices are
   * in XOF" are one memory rather than two that contradict each other later. Returns
   * `created: false` when the fact was already known — the caller uses that to tell the
   * model not to repeat itself.
   */
  async rememberWorkspaceFact(input: {
    workspaceId: string;
    kind: string;
    text: string;
    source?: string;
    projectId?: string | null;
  }): Promise<{ record: WorkspaceMemoryRecord; created: boolean }> {
    const now = iso(this.clock());
    const text = input.text.trim().replace(/\s+/g, " ").slice(0, 400);
    const projectId = input.projectId ?? null;
    // The project is part of the identity: the same sentence can be true of two projects
    // and must not collapse into one row that disappears from the other.
    const dedupeKey =
      (projectId ? `project:${projectId}|` : "") +
      text
        .toLowerCase()
        .replace(/[.!\s]+$/g, "")
        .replace(/\s+/g, " ");
    const existing = await this.db
      .prepare("SELECT * FROM workspace_memory WHERE workspace_id = ? AND dedupe_key = ?")
      .bind(input.workspaceId, dedupeKey)
      .first<Row>();
    if (existing) {
      await this.db
        .prepare("UPDATE workspace_memory SET updated_at = ?, kind = ? WHERE id = ?")
        .bind(now, input.kind, str(existing, "id"))
        .run();
      const refreshed = await this.db
        .prepare("SELECT * FROM workspace_memory WHERE id = ?")
        .bind(str(existing, "id"))
        .first<Row>();
      return { record: mapWorkspaceMemory(refreshed ?? existing), created: false };
    }
    const id = `mem_${uuid().replaceAll("-", "").slice(0, 20)}`;
    await this.db
      .prepare(
        `INSERT INTO workspace_memory (id, workspace_id, kind, text, source, dedupe_key, created_at, updated_at, project_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        input.workspaceId,
        input.kind,
        text,
        input.source ?? "assistant",
        dedupeKey,
        now,
        now,
        projectId
      )
      .run();
    return {
      record: {
        id,
        workspaceId: input.workspaceId,
        kind: input.kind,
        text,
        source: input.source ?? "assistant",
        projectId,
        createdAt: now,
        updatedAt: now,
      },
      created: true,
    };
  }

  async forgetWorkspaceFact(workspaceId: string, id: string): Promise<boolean> {
    const result = await this.db
      .prepare("DELETE FROM workspace_memory WHERE id = ? AND workspace_id = ?")
      .bind(id, workspaceId)
      .run();
    return result.changes > 0;
  }

  async saveAiProfile(input: {
    userId: string;
    providerBaseUrl: string;
    providerModel: string;
    providerKind: string;
    providerId: string;
    apiKeyEncrypted: string;
    keyFingerprint: string;
  }): Promise<AiProfileRecord> {
    const now = iso(this.clock());
    await this.db
      .prepare(
        `INSERT INTO ai_profiles (user_id, provider_base_url, provider_model, api_key_encrypted, key_fingerprint, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET provider_base_url = excluded.provider_base_url,
           provider_model = excluded.provider_model, api_key_encrypted = excluded.api_key_encrypted,
           key_fingerprint = excluded.key_fingerprint, updated_at = excluded.updated_at`
      )
      .bind(
        input.userId,
        input.providerBaseUrl,
        input.providerModel,
        input.apiKeyEncrypted,
        input.keyFingerprint,
        now
      )
      .run();
    return {
      userId: input.userId,
      providerBaseUrl: input.providerBaseUrl,
      providerModel: input.providerModel,
      providerKind: input.providerKind,
      providerId: input.providerId,
      apiKeyEncrypted: input.apiKeyEncrypted,
      keyFingerprint: input.keyFingerprint,
      updatedAt: now,
    };
  }

  async getAiProfile(userId: string): Promise<AiProfileRecord | null> {
    const row = await this.db
      .prepare("SELECT * FROM ai_profiles WHERE user_id = ?")
      .bind(userId)
      .first<Row>();
    if (!row) return null;
    return {
      userId: str(row, "user_id"),
      providerBaseUrl: str(row, "provider_base_url"),
      providerModel: str(row, "provider_model"),
      providerKind: str(row, "provider_kind") || "openai",
      providerId: str(row, "provider_id") || "custom",
      apiKeyEncrypted: str(row, "api_key_encrypted"),
      keyFingerprint: str(row, "key_fingerprint"),
      updatedAt: str(row, "updated_at"),
    };
  }

  async deleteAiProfile(userId: string): Promise<void> {
    await this.db.prepare("DELETE FROM ai_profiles WHERE user_id = ?").bind(userId).run();
  }

  // ------------------------------------------------------ outbound webhooks

  async createWorkspaceWebhook(input: {
    workspaceId: string;
    url: string;
    secret: string;
    secretPrefix: string;
    events: string[];
  }): Promise<WorkspaceWebhookRecord> {
    const record: WorkspaceWebhookRecord = {
      id: `whk_${uuid().replaceAll("-", "").slice(0, 20)}`,
      workspaceId: input.workspaceId,
      url: input.url,
      secret: input.secret,
      secretPrefix: input.secretPrefix,
      events: input.events,
      disabled: false,
      createdAt: iso(this.clock()),
      lastStatus: null,
      lastStatusAt: null,
      lastError: null,
    };
    await this.db
      .prepare(
        `INSERT INTO workspace_webhooks (id, workspace_id, url, secret, secret_prefix, events, disabled, created_at, last_status, last_status_at, last_error)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?, NULL, NULL, NULL)`
      )
      .bind(
        record.id,
        record.workspaceId,
        record.url,
        record.secret,
        record.secretPrefix,
        record.events.join(","),
        record.createdAt
      )
      .run();
    return record;
  }

  async listWorkspaceWebhooks(workspaceId: string): Promise<WorkspaceWebhookRecord[]> {
    const rows = await this.db
      .prepare("SELECT * FROM workspace_webhooks WHERE workspace_id = ? ORDER BY created_at ASC")
      .bind(workspaceId)
      .all<Row>();
    return rows.filter((row) => !row.disabled).map(mapWorkspaceWebhook);
  }

  async deleteWorkspaceWebhook(workspaceId: string, id: string): Promise<boolean> {
    const result = await this.db
      .prepare("DELETE FROM workspace_webhooks WHERE workspace_id = ? AND id = ?")
      .bind(workspaceId, id)
      .run();
    if (result.changes > 0) {
      await this.db.prepare("DELETE FROM webhook_deliveries WHERE webhook_id = ?").bind(id).run();
    }
    return result.changes > 0;
  }

  async markWebhookDelivery(
    id: string,
    status: number | null,
    error: string | null
  ): Promise<void> {
    await this.db
      .prepare(
        "UPDATE workspace_webhooks SET last_status = ?, last_status_at = ?, last_error = ? WHERE id = ?"
      )
      .bind(status, iso(this.clock()), error, id)
      .run();
  }

  // ------------------------------------------------------------- workspaces

  async workspaceRole(workspaceId: string, userId: string): Promise<Role | null> {
    const row = await this.db
      .prepare("SELECT role FROM workspace_members WHERE workspace_id = ? AND user_id = ?")
      .bind(workspaceId, userId)
      .first<Row>();
    return row ? (str(row, "role") as Role) : null;
  }

  async listWorkspaces(userId: string): Promise<(WorkspaceRecord & { role: Role })[]> {
    const rows = await this.db
      .prepare(
        `SELECT w.*, m.role FROM workspaces w
         JOIN workspace_members m ON m.workspace_id = w.id
         WHERE m.user_id = ?
         ORDER BY w.created_at ASC`
      )
      .bind(userId)
      .all<Row>();
    return rows.map((row) => ({ ...mapWorkspace(row), role: str(row, "role") as Role }));
  }

  /** Saved FLOW scenarios: the reusable definition, not the execution history. */
  async createFlowScenario(input: {
    id: string;
    workspaceId: string;
    projectId: string | null;
    name: string;
    target: string;
    steps: FlowStep[];
    createdBy: string;
    now: Date;
  }): Promise<FlowScenarioRecord> {
    const at = iso(input.now);
    await this.db
      .prepare(
        `INSERT INTO flow_scenarios
           (id, workspace_id, project_id, name, target, steps, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        input.id,
        input.workspaceId,
        input.projectId,
        input.name,
        input.target,
        json(input.steps),
        input.createdBy,
        at,
        at
      )
      .run();
    const created = await this.getFlowScenario(input.workspaceId, input.id);
    if (!created) {
      throw new ProofCoreError({
        message: "flow scenario disappeared after insert",
        category: "INTERNAL",
      });
    }
    return created;
  }

  async listFlowScenarios(
    workspaceId: string,
    projectId?: string | null
  ): Promise<FlowScenarioRecord[]> {
    const rows = projectId
      ? await this.db
          .prepare(
            "SELECT * FROM flow_scenarios WHERE workspace_id = ? AND project_id = ? ORDER BY updated_at DESC"
          )
          .bind(workspaceId, projectId)
          .all<Row>()
      : await this.db
          .prepare("SELECT * FROM flow_scenarios WHERE workspace_id = ? ORDER BY updated_at DESC")
          .bind(workspaceId)
          .all<Row>();
    return rows.map(flowScenarioFromRow);
  }

  async getFlowScenario(workspaceId: string, id: string): Promise<FlowScenarioRecord | null> {
    const row = await this.db
      .prepare("SELECT * FROM flow_scenarios WHERE workspace_id = ? AND id = ?")
      .bind(workspaceId, id)
      .first<Row>();
    return row ? flowScenarioFromRow(row) : null;
  }

  async updateFlowScenario(input: {
    workspaceId: string;
    id: string;
    name: string;
    target: string;
    steps: FlowStep[];
    now: Date;
  }): Promise<FlowScenarioRecord | null> {
    const result = await this.db
      .prepare(
        "UPDATE flow_scenarios SET name = ?, target = ?, steps = ?, updated_at = ? WHERE workspace_id = ? AND id = ?"
      )
      .bind(
        input.name,
        input.target,
        json(input.steps),
        iso(input.now),
        input.workspaceId,
        input.id
      )
      .run();
    if (result.changes === 0) return null;
    return this.getFlowScenario(input.workspaceId, input.id);
  }

  async deleteFlowScenario(workspaceId: string, id: string): Promise<boolean> {
    const result = await this.db
      .prepare("DELETE FROM flow_scenarios WHERE workspace_id = ? AND id = ?")
      .bind(workspaceId, id)
      .run();
    return result.changes > 0;
  }

  /** Keep the last report beside the definition; the execution itself is an Analysis. */
  async recordFlowScenarioRun(input: {
    workspaceId: string;
    id: string;
    report: unknown;
    now: Date;
  }): Promise<void> {
    await this.db
      .prepare(
        "UPDATE flow_scenarios SET last_run_at = ?, last_report = ? WHERE workspace_id = ? AND id = ?"
      )
      .bind(iso(input.now), json(input.report), input.workspaceId, input.id)
      .run();
  }

  async getOnboarding(workspaceId: string): Promise<OnboardingRecord | null> {
    const row = await this.db
      .prepare("SELECT * FROM workspace_onboarding WHERE workspace_id = ?")
      .bind(workspaceId)
      .first<Row>();
    return row ? mapOnboarding(row) : null;
  }

  /**
   * Upsert: the first save creates the row, later ones only move the fields that were
   * supplied. `completed` is derived by the caller from the merged state, never trusted
   * from the request alone.
   */
  async saveOnboarding(input: {
    workspaceId: string;
    experience: "simple" | "studio";
    projectType: string | null;
    goal: string | null;
    level: string | null;
    target: string | null;
    teamScale: string | null;
    role: string | null;
    risk: string | null;
    deadline: string | null;
    completed: boolean;
    updatedBy: string;
    now: Date;
  }): Promise<OnboardingRecord> {
    const at = iso(input.now);
    await this.db
      .prepare(
        `INSERT INTO workspace_onboarding
           (workspace_id, experience, project_type, goal, level, target, team_scale, role, risk, deadline, completed, completed_at, updated_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(workspace_id) DO UPDATE SET
           experience = excluded.experience,
           project_type = excluded.project_type,
           goal = excluded.goal,
           level = excluded.level,
           target = excluded.target,
           team_scale = excluded.team_scale,
           role = excluded.role,
           risk = excluded.risk,
           deadline = excluded.deadline,
           completed = excluded.completed,
           completed_at = CASE
             WHEN excluded.completed = 1 AND workspace_onboarding.completed = 0 THEN excluded.completed_at
             WHEN excluded.completed = 0 THEN NULL
             ELSE workspace_onboarding.completed_at
           END,
           updated_by = excluded.updated_by,
           updated_at = excluded.updated_at`
      )
      .bind(
        input.workspaceId,
        input.experience,
        input.projectType,
        input.goal,
        input.level,
        input.target,
        input.teamScale,
        input.role,
        input.risk,
        input.deadline,
        input.completed ? 1 : 0,
        input.completed ? at : null,
        input.updatedBy,
        at,
        at
      )
      .run();
    const row = await this.db
      .prepare("SELECT * FROM workspace_onboarding WHERE workspace_id = ?")
      .bind(input.workspaceId)
      .first<Row>();
    if (!row) throw new Error("onboarding row disappeared after write");
    return mapOnboarding(row);
  }

  async getWorkspace(workspaceId: string): Promise<WorkspaceRecord | null> {
    const row = await this.db
      .prepare("SELECT * FROM workspaces WHERE id = ?")
      .bind(workspaceId)
      .first<Row>();
    return row ? mapWorkspace(row) : null;
  }

  async createWorkspace(input: {
    name: string;
    userId: string;
  }): Promise<WorkspaceRecord & { role: Role }> {
    const base = slugify(input.name, 40) || "workspace";

    // Slug allocation is a read-then-write, which is a race: two sign-ups with the same
    // workspace name both see the slug as free and the second INSERT fails on the unique
    // index. That surfaced as a 500 on sign-up, which is the worst possible place for
    // one — the account exists but the customer sees an error. The fix is to treat the
    // unique constraint as the authority and retry, rather than to trust the read.
    let slug = base;
    let inserted = false;
    for (let attempt = 0; attempt < 12 && !inserted; attempt += 1) {
      // Readable numbers first, then a random ending: "Mon espace" is a name thousands of
      // people pick, and a counter alone refused every sign-up after the fiftieth.
      slug =
        attempt === 0
          ? base
          : attempt < 5
            ? `${base}-${attempt + 1}`
            : `${base}-${uuid().replaceAll("-", "").slice(0, 8)}`;
      const workspace: WorkspaceRecord = {
        id: `ws_${uuid().replaceAll("-", "").slice(0, 20)}`,
        name: input.name,
        slug,
        createdAt: iso(this.clock()),
      };
      try {
        await this.db
          .prepare("INSERT INTO workspaces (id, name, slug, created_at) VALUES (?, ?, ?, ?)")
          .bind(workspace.id, workspace.name, workspace.slug, workspace.createdAt)
          .run();
        inserted = true;
        await this.db
          .prepare(
            "INSERT INTO workspace_members (workspace_id, user_id, role, created_at) VALUES (?, ?, ?, ?)"
          )
          .bind(workspace.id, input.userId, "owner", workspace.createdAt)
          .run();
        return { ...workspace, role: "owner" };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        // Only a slug collision is retryable; anything else is a real failure.
        if (!message.includes("UNIQUE constraint failed: workspaces.slug")) throw error;
      }
    }

    throw new ProofCoreError({
      message: `Could not allocate a unique workspace slug from "${input.name}" after 12 attempts`,
      category: "INTERNAL",
      code: "workspace_slug_exhausted",
    });
  }

  async workspaceMemberCount(workspaceId: string): Promise<number> {
    const row = await this.db
      .prepare("SELECT COUNT(*) AS count FROM workspace_members WHERE workspace_id = ?")
      .bind(workspaceId)
      .first<Row>();
    return row ? num(row, "count") : 0;
  }

  async listMembers(workspaceId: string): Promise<
    {
      userId: string;
      name: string;
      email: string;
      role: Role;
      joinedAt: string;
      locale: string | null;
    }[]
  > {
    const rows = await this.db
      .prepare(
        `SELECT m.user_id, m.role, m.created_at, u.name, u.email, u.locale
         FROM workspace_members m JOIN users u ON u.id = m.user_id
         WHERE m.workspace_id = ? ORDER BY m.created_at ASC`
      )
      .bind(workspaceId)
      .all<Row>();
    return rows.map((row) => ({
      userId: str(row, "user_id"),
      name: str(row, "name"),
      email: str(row, "email"),
      role: str(row, "role") as Role,
      joinedAt: str(row, "created_at"),
      locale: nullableStr(row, "locale"),
    }));
  }

  /** Adds a user to a workspace. The caller resolved the user and the role guard. */
  // ------------------------------------------------------------ invitations

  /**
   * Invitations are the only way in, and they need the invitee's answer.
   *
   * Returns the new invitation, or `null` when a pending one already exists for that
   * person — the partial unique index is the authority, so two admins clicking "invite"
   * at the same time cannot produce two rows.
   */
  async createInvitation(input: {
    workspaceId: string;
    invitedUserId: string;
    invitedByUserId: string;
    role: Role;
  }): Promise<InvitationRecord | null> {
    const existing = await this.db
      .prepare(
        `SELECT id FROM workspace_invitations
         WHERE workspace_id = ? AND invited_user_id = ? AND status = 'pending'`
      )
      .bind(input.workspaceId, input.invitedUserId)
      .first<Row>();
    if (existing) return null;
    const invitation: InvitationRecord = {
      id: `inv_${uuid().replaceAll("-", "").slice(0, 20)}`,
      workspaceId: input.workspaceId,
      invitedUserId: input.invitedUserId,
      invitedByUserId: input.invitedByUserId,
      role: input.role,
      status: "pending",
      createdAt: iso(this.clock()),
      respondedAt: null,
    };
    await this.db
      .prepare(
        `INSERT INTO workspace_invitations
           (id, workspace_id, invited_user_id, invited_by_user_id, role, status, created_at, responded_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`
      )
      .bind(
        invitation.id,
        invitation.workspaceId,
        invitation.invitedUserId,
        invitation.invitedByUserId,
        invitation.role,
        invitation.status,
        invitation.createdAt
      )
      .run();
    return invitation;
  }

  async getInvitation(id: string): Promise<InvitationRecord | null> {
    const row = await this.db
      .prepare("SELECT * FROM workspace_invitations WHERE id = ?")
      .bind(id)
      .first<Row>();
    return row ? mapInvitation(row) : null;
  }

  /** What the invitee sees, with the workspace name and who asked. */
  async listInvitationsForUser(
    userId: string
  ): Promise<(InvitationRecord & { workspaceName: string; invitedByName: string })[]> {
    const rows = await this.db
      .prepare(
        `SELECT i.*, w.name AS workspace_name, u.name AS invited_by_name
         FROM workspace_invitations i
         JOIN workspaces w ON w.id = i.workspace_id
         LEFT JOIN users u ON u.id = i.invited_by_user_id
         WHERE i.invited_user_id = ? AND i.status = 'pending'
         ORDER BY i.created_at DESC`
      )
      .bind(userId)
      .all<Row>();
    return rows.map((row) => ({
      ...mapInvitation(row),
      workspaceName: str(row, "workspace_name"),
      invitedByName: nullableStr(row, "invited_by_name") ?? "",
    }));
  }

  /** What an owner or admin sees on the workspace, with the invitee's identity. */
  async listWorkspaceInvitations(
    workspaceId: string
  ): Promise<(InvitationRecord & { email: string; name: string })[]> {
    const rows = await this.db
      .prepare(
        `SELECT i.*, u.email, u.name
         FROM workspace_invitations i JOIN users u ON u.id = i.invited_user_id
         WHERE i.workspace_id = ? AND i.status = 'pending'
         ORDER BY i.created_at DESC`
      )
      .bind(workspaceId)
      .all<Row>();
    return rows.map((row) => ({
      ...mapInvitation(row),
      email: str(row, "email"),
      name: str(row, "name"),
    }));
  }

  async countPendingInvitations(userId: string): Promise<number> {
    const row = await this.db
      .prepare(
        "SELECT COUNT(*) AS count FROM workspace_invitations WHERE invited_user_id = ? AND status = 'pending'"
      )
      .bind(userId)
      .first<Row>();
    return row ? num(row, "count") : 0;
  }

  /**
   * Answer an invitation.
   *
   * The update is conditional on `status = 'pending'`, so two clicks (or two tabs) cannot
   * both succeed: the second one changes zero rows and the route reports `409`. Returns
   * false when nothing changed, which is the honest answer for "already answered",
   * "revoked", or "not yours" — the route maps that to 404/409 without leaking which.
   */
  async respondToInvitation(
    id: string,
    invitedUserId: string,
    status: "accepted" | "declined"
  ): Promise<boolean> {
    const result = await this.db
      .prepare(
        `UPDATE workspace_invitations SET status = ?, responded_at = ?
         WHERE id = ? AND invited_user_id = ? AND status = 'pending'`
      )
      .bind(status, iso(this.clock()), id, invitedUserId)
      .run();
    return result.changes > 0;
  }

  async revokeInvitation(workspaceId: string, id: string): Promise<boolean> {
    const result = await this.db
      .prepare(
        `UPDATE workspace_invitations SET status = 'revoked', responded_at = ?
         WHERE id = ? AND workspace_id = ? AND status = 'pending'`
      )
      .bind(iso(this.clock()), id, workspaceId)
      .run();
    return result.changes > 0;
  }

  async addWorkspaceMember(input: {
    workspaceId: string;
    userId: string;
    role: Role;
  }): Promise<{ userId: string; role: Role; joinedAt: string }> {
    const joinedAt = iso(this.clock());
    await this.db
      .prepare(
        "INSERT INTO workspace_members (workspace_id, user_id, role, created_at) VALUES (?, ?, ?, ?)"
      )
      .bind(input.workspaceId, input.userId, input.role, joinedAt)
      .run();
    return { userId: input.userId, role: input.role, joinedAt };
  }

  async workspaceMemberRole(workspaceId: string, userId: string): Promise<Role | null> {
    // Same query as workspaceRole, named for the member-management reads so the
    // intent in callers is not "can this user in" but "what is this member".
    return this.workspaceRole(workspaceId, userId);
  }

  async updateWorkspaceMemberRole(
    workspaceId: string,
    userId: string,
    role: Role
  ): Promise<boolean> {
    const result = await this.db
      .prepare("UPDATE workspace_members SET role = ? WHERE workspace_id = ? AND user_id = ?")
      .bind(role, workspaceId, userId)
      .run();
    return result.changes > 0;
  }

  async removeWorkspaceMember(workspaceId: string, userId: string): Promise<boolean> {
    const result = await this.db
      .prepare("DELETE FROM workspace_members WHERE workspace_id = ? AND user_id = ?")
      .bind(workspaceId, userId)
      .run();
    return result.changes > 0;
  }

  async ownerCount(workspaceId: string): Promise<number> {
    const row = await this.db
      .prepare(
        "SELECT COUNT(*) AS count FROM workspace_members WHERE workspace_id = ? AND role = 'owner'"
      )
      .bind(workspaceId)
      .first<Row>();
    return row ? num(row, "count") : 0;
  }

  /** Renames a workspace. The slug stays: it is a stable address, not a label. */
  async renameWorkspace(workspaceId: string, name: string): Promise<WorkspaceRecord | null> {
    await this.db
      .prepare("UPDATE workspaces SET name = ? WHERE id = ?")
      .bind(name, workspaceId)
      .run();
    return this.getWorkspace(workspaceId);
  }

  /** Deletes a workspace and every row that hangs off it, explicitly: the
   * schema declares ON DELETE CASCADE, but D1 connections do not enable
   * foreign keys by default — the deletion walks its own tables. */
  async deleteWorkspace(workspaceId: string): Promise<boolean> {
    const workspace = await this.getWorkspace(workspaceId);
    if (!workspace) return false;
    // The db port has no batch; sequential deletes are correct (a failure stops
    // the walk and the workspace row survives — deletion stays all-or-nothing
    // from the caller's point of view because it is retried, not partial-by-silence).
    // Every table here must actually carry workspace_id. `webhook_events` used to be in
    // this list and does not: the first delete threw "no such column", which made every
    // workspace deletion a 500. Those rows are provider-global anyway — removing them
    // would also break replay protection for events we have already processed.
    const tables = [
      "findings",
      "reports",
      "test_runs",
      "api_keys",
      "invoices",
      "payment_intents",
      "subscriptions",
      "usage_events",
      "audit_logs",
      "idempotency_keys",
      "workspace_webhooks",
      "webhook_deliveries",
      "projects",
      "workspace_members",
      // Workspace-scoped content that is not part of the billing walk: leaving it
      // behind would keep conversations and support messages alive after the
      // workspace is gone, which is exactly what "delete" must not do.
      "ai_conversations",
      "browser_sessions",
      "support_messages",
      "workspace_invitations",
      "scan_jobs",
      "page_audits",
      "workspace_memory",
      // Spend history is tenant data too: it names who used the assistant and how much.
      "ai_usage_ledger",
      "audit_finding_states",
      "notifications",
      "remediations",
      "onboarding_events",
    ];
    for (const table of tables) {
      await this.db.prepare(`DELETE FROM ${table} WHERE workspace_id = ?`).bind(workspaceId).run();
    }
    // The workspaces row carries its own id column, not workspace_id.
    await this.db.prepare("DELETE FROM workspaces WHERE id = ?").bind(workspaceId).run();
    return true;
  }

  // ----------------------------------------------------------- page audits

  /**
   * Scans are workspace data: they name the addresses a tenant cared about, so deleting the
   * workspace deletes them (the table is in the deletion walk above).
   */
  async createPageAudit(input: {
    id: string;
    workspaceId: string;
    createdBy: string;
    url: string;
    finalUrl: string;
    status: number;
    durationMs: number;
    worstVerdict: string;
    failed: number;
    warnings: number;
    payload: string;
    ownership: string;
    redacted: boolean;
    /** The project the scan was run from, when there was one. */
    projectId?: string | null;
    /** True for a free analysis: the payload is already cut to its 60 % share. */
    freePreview?: boolean;
  }): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO page_audits
           (id, workspace_id, project_id, created_by, url, final_url, status, duration_ms,
            worst_verdict, failed, warnings, payload, ownership, redacted, created_at, free_preview)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        input.id,
        input.workspaceId,
        input.projectId ?? null,
        input.createdBy,
        input.url,
        input.finalUrl,
        input.status,
        input.durationMs,
        input.worstVerdict,
        input.failed,
        input.warnings,
        input.payload,
        input.ownership,
        input.redacted ? 1 : 0,
        iso(this.clock()),
        input.freePreview ? 1 : 0
      )
      .run();
  }

  /** How many free analyses this person has already run, across all their workspaces. */
  async countFreePreviews(userId: string): Promise<number> {
    const row = await this.db
      .prepare(
        "SELECT COUNT(*) AS count FROM page_audits WHERE created_by = ? AND free_preview = 1"
      )
      .bind(userId)
      .first<Row>();
    return row ? num(row, "count") : 0;
  }

  /**
   * Reserve one free analysis before the scan starts.
   *
   * The old gate counted finished audits and only wrote the next one after the scan: two
   * concurrent requests both saw one use and both were allowed. The counter is seeded from
   * the audits that already exist, then incremented atomically, so the decision and the
   * reservation are one write. A failed scan calls `releaseFreePreview`.
   */
  async reserveFreePreview(
    userId: string,
    limit: number,
    now = this.clock()
  ): Promise<{ allowed: boolean; used: number }> {
    const scope = "free_preview";
    const start = iso(now);
    const expiresAt = "9999-12-31T23:59:59.999Z";
    await this.db
      .prepare(
        `INSERT INTO rate_limits (scope, key, window_start, count, expires_at)
         SELECT ?, ?, ?, (SELECT COUNT(*) FROM page_audits WHERE created_by = ? AND free_preview = 1), ?
         WHERE NOT EXISTS (
           SELECT 1 FROM rate_limits WHERE scope = ? AND key = ?
         )
         ON CONFLICT(scope, key) DO NOTHING`
      )
      .bind(scope, userId, start, userId, expiresAt, scope, userId)
      .run();
    const hit = await this.hitRateLimit({
      scope,
      key: userId,
      windowMs: 100 * 365 * 24 * 60 * 60 * 1000,
      now,
    });
    if (hit.count > limit) {
      await this.releaseFreePreview(userId);
      return { allowed: false, used: limit };
    }
    return { allowed: true, used: hit.count };
  }

  /** Give back a reservation when the scan that reserved it never produced a report. */
  async releaseFreePreview(userId: string): Promise<void> {
    await this.db
      .prepare(
        `UPDATE rate_limits
         SET count = CASE WHEN count > 0 THEN count - 1 ELSE 0 END
         WHERE scope = 'free_preview' AND key = ?`
      )
      .bind(userId)
      .run();
  }

  async getPageAudit(workspaceId: string, id: string): Promise<Row | null> {
    const row = await this.db
      .prepare("SELECT * FROM page_audits WHERE workspace_id = ? AND id = ?")
      .bind(workspaceId, id)
      .first<Row>();
    return row ?? null;
  }

  async listPageAudits(
    workspaceId: string,
    options: { limit: number; offset: number; projectId?: string | null }
  ): Promise<{ rows: Row[]; total: number }> {
    // The project page asks for its own history; the workspace-wide list stays the default,
    // so a scan with no project is still reachable from the scan screen.
    const scope = options.projectId ? " AND project_id = ?" : "";
    const args: unknown[] = options.projectId ? [workspaceId, options.projectId] : [workspaceId];
    const total = await this.db
      .prepare(`SELECT COUNT(*) AS count FROM page_audits WHERE workspace_id = ?${scope}`)
      .bind(...args)
      .first<Row>();
    const rows = await this.db
      .prepare(
        `SELECT id, url, final_url, status, duration_ms, worst_verdict, failed, warnings,
                ownership, redacted, project_id, created_at
         FROM page_audits WHERE workspace_id = ?${scope}
         ORDER BY created_at DESC LIMIT ? OFFSET ?`
      )
      .bind(...args, options.limit, options.offset)
      .all<Row>();
    return { rows, total: total ? num(total, "count") : 0 };
  }

  /**
   * The most recent scans of one project, newest first.
   *
   * Two rows are enough to compare a re-control: the latest scan and the one before it.
   * The payload is included because the finding ids live there, not in a separate table.
   */
  async latestPageAudits(workspaceId: string, projectId: string, limit = 2): Promise<Row[]> {
    return this.db
      .prepare(
        `SELECT * FROM page_audits WHERE workspace_id = ? AND project_id = ?
         ORDER BY created_at DESC LIMIT ?`
      )
      .bind(workspaceId, projectId, limit)
      .all<Row>();
  }

  /**
   * The modules whose results the last free analysis kept for the full report. They were
   * run: a screen that calls them "not tested" would be wrong.
   */
  async withheldModules(workspaceId: string): Promise<string[]> {
    const rows = await this.db
      .prepare(
        `SELECT DISTINCT json_extract(entry.value, '$.module') AS module
         FROM (SELECT payload FROM page_audits WHERE workspace_id = ? AND free_preview = 1
               ORDER BY created_at DESC LIMIT 1) AS audit,
              json_each(audit.payload, '$.preview.locked') AS entry`
      )
      .bind(workspaceId)
      .all<Row>();
    return rows.map((row) => str(row, "module"));
  }

  // --------------------------------------------------------------- scan queue

  /**
   * A queued scan.
   *
   * The queue is intentionally separate from `page_audits`: a job can fail, be cancelled
   * or wait for capacity without pretending a report exists. `audit_id` is the link to
   * the report once the worker has produced one.
   */
  async enqueueScanJobs(input: {
    workspaceId: string;
    createdBy: string;
    projectId?: string | null;
    urls: readonly string[];
    now?: Date;
  }): Promise<ScanJobRecord[]> {
    const now = iso(input.now ?? this.clock());
    const jobs: ScanJobRecord[] = input.urls.map((url) => ({
      id: `job_${uuid().replaceAll("-", "").slice(0, 20)}`,
      workspaceId: input.workspaceId,
      createdBy: input.createdBy,
      projectId: input.projectId ?? null,
      url,
      host: hostOf(url),
      status: "queued",
      attempts: 0,
      availableAt: now,
      leaseUntil: null,
      auditId: null,
      errorCode: null,
      errorMessage: null,
      createdAt: now,
      updatedAt: now,
      completedAt: null,
    }));
    const exec = this.db.exec?.bind(this.db);
    const insert = async () => {
      // D1 caps bound parameters per statement. Fifty rows of ten columns is comfortably
      // below the limit and keeps a thousand-URL batch to twenty inserts.
      for (let start = 0; start < jobs.length; start += 50) {
        const chunk = jobs.slice(start, start + 50);
        const values = chunk.map(() => "(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").join(", ");
        await this.db
          .prepare(
            `INSERT INTO scan_jobs
             (id, workspace_id, created_by, project_id, url, host, status, available_at,
              created_at, updated_at)
           VALUES ${values}`
          )
          .bind(
            ...chunk.flatMap((job) => [
              job.id,
              job.workspaceId,
              job.createdBy,
              job.projectId,
              job.url,
              job.host,
              job.status,
              job.availableAt,
              job.createdAt,
              job.updatedAt,
            ])
          )
          .run();
      }
    };
    // One transaction on the local server: the queue must accept a batch before it can
    // be a queue. The process owns a single connection, so two concurrent enqueues would
    // collide ("cannot start a transaction within a transaction"): they wait their turn.
    // D1 has no `exec`, so it keeps the per-chunk autocommit path.
    if (exec === undefined) {
      await insert();
      return jobs;
    }
    const run = this.enqueueTail.then(async () => {
      exec("BEGIN IMMEDIATE");
      try {
        await insert();
        exec("COMMIT");
      } catch (error) {
        exec("ROLLBACK");
        throw error;
      }
    });
    this.enqueueTail = run.then(
      () => undefined,
      () => undefined
    );
    await run;
    return jobs;
  }

  async countScanJobs(
    options: { workspaceId?: string; statuses?: readonly ScanJobStatus[] } = {}
  ): Promise<number> {
    const where: string[] = [];
    const args: unknown[] = [];
    if (options.workspaceId) {
      where.push("workspace_id = ?");
      args.push(options.workspaceId);
    }
    if (options.statuses && options.statuses.length > 0) {
      where.push(`status IN (${options.statuses.map(() => "?").join(",")})`);
      args.push(...options.statuses);
    }
    const row = await this.db
      .prepare(
        `SELECT COUNT(*) AS count FROM scan_jobs${where.length ? ` WHERE ${where.join(" AND ")}` : ""}`
      )
      .bind(...args)
      .first<Row>();
    return row ? num(row, "count") : 0;
  }

  /**
   * Claim one job, atomically.
   *
   * The subquery chooses the row and the outer UPDATE marks it in the same statement, so
   * two workers cannot claim the same id. An expired lease is eligible again: a process
   * that died mid-scan must not strand its job until the end of time.
   */
  async claimScanJob(input: { now?: Date; leaseMs: number }): Promise<ScanJobRecord | null> {
    const now = input.now ?? this.clock();
    const nowIso = iso(now);
    const leaseUntil = iso(new Date(now.getTime() + input.leaseMs));
    // Two statements, not one `OR`: SQLite turns the OR into a MULTI-INDEX OR with a
    // temporary sort, which made a 500k queue claim in 180 ms instead of 8 ms. Expired
    // leases are rare, so the common path is the indexed queued query.
    const expired = await this.db
      .prepare(
        `UPDATE scan_jobs
         SET status = 'running', attempts = attempts + 1, lease_until = ?, updated_at = ?
         WHERE id = (
           SELECT id FROM scan_jobs
           WHERE status = 'running' AND lease_until IS NOT NULL AND lease_until <= ?
           ORDER BY lease_until
           LIMIT 1
         )
         RETURNING *`
      )
      .bind(leaseUntil, nowIso, nowIso)
      .first<Row>();
    if (expired) return scanJobFromRow(expired);
    const row = await this.db
      .prepare(
        `UPDATE scan_jobs
         SET status = 'running', attempts = attempts + 1, lease_until = ?, updated_at = ?
         WHERE id = (
           SELECT id FROM scan_jobs
           WHERE status = 'queued' AND available_at <= ?
           ORDER BY available_at, created_at
           LIMIT 1
         )
         RETURNING *`
      )
      .bind(leaseUntil, nowIso, nowIso)
      .first<Row>();
    return row ? scanJobFromRow(row) : null;
  }

  /** Say that a claimed job is still being worked on. False when it is no longer running. */
  async renewScanJob(input: { id: string; leaseMs: number; now?: Date }): Promise<boolean> {
    const now = input.now ?? this.clock();
    const result = await this.db
      .prepare(
        "UPDATE scan_jobs SET lease_until = ?, updated_at = ? WHERE id = ? AND status = 'running'"
      )
      .bind(iso(new Date(now.getTime() + input.leaseMs)), iso(now), input.id)
      .run();
    return Number(result.changes ?? 0) > 0;
  }

  async completeScanJob(input: { id: string; auditId: string; now?: Date }): Promise<boolean> {
    const now = iso(input.now ?? this.clock());
    const result = await this.db
      .prepare(
        `UPDATE scan_jobs
         SET status = 'completed', audit_id = ?, lease_until = NULL, updated_at = ?,
             completed_at = ?
         WHERE id = ? AND status = 'running'`
      )
      .bind(input.auditId, now, now, input.id)
      .run();
    return Number(result.changes ?? 0) > 0;
  }

  /** Put a transient failure back in the queue with a backoff. */
  async retryScanJob(input: {
    id: string;
    availableAt: string;
    code: string;
    message: string;
    now?: Date;
  }): Promise<boolean> {
    const now = iso(input.now ?? this.clock());
    const result = await this.db
      .prepare(
        `UPDATE scan_jobs
         SET status = 'queued', available_at = ?, lease_until = NULL, error_code = ?,
             error_message = ?, updated_at = ?
         WHERE id = ? AND status = 'running'`
      )
      .bind(input.availableAt, input.code, input.message, now, input.id)
      .run();
    return Number(result.changes ?? 0) > 0;
  }

  async failScanJob(input: {
    id: string;
    code: string;
    message: string;
    now?: Date;
  }): Promise<boolean> {
    const now = iso(input.now ?? this.clock());
    const result = await this.db
      .prepare(
        `UPDATE scan_jobs
         SET status = 'failed', error_code = ?, error_message = ?, lease_until = NULL,
             updated_at = ?, completed_at = ?
         WHERE id = ? AND status = 'running'`
      )
      .bind(input.code, input.message, now, now, input.id)
      .run();
    return Number(result.changes ?? 0) > 0;
  }

  async cancelScanJob(input: {
    workspaceId: string;
    id: string;
    now?: Date;
  }): Promise<ScanJobRecord | null> {
    const now = iso(input.now ?? this.clock());
    const result = await this.db
      .prepare(
        `UPDATE scan_jobs
         SET status = 'cancelled', lease_until = NULL, updated_at = ?, completed_at = ?
         WHERE id = ? AND workspace_id = ? AND status = 'queued'`
      )
      .bind(now, now, input.id, input.workspaceId)
      .run();
    if (Number(result.changes ?? 0) === 0) return null;
    return this.getScanJob(input.workspaceId, input.id);
  }

  async getScanJob(workspaceId: string, id: string): Promise<ScanJobRecord | null> {
    const row = await this.db
      .prepare("SELECT * FROM scan_jobs WHERE workspace_id = ? AND id = ?")
      .bind(workspaceId, id)
      .first<Row>();
    return row ? scanJobFromRow(row) : null;
  }

  async listScanJobs(
    workspaceId: string,
    options: { limit: number; offset: number; status?: ScanJobStatus | null }
  ): Promise<{ rows: ScanJobRecord[]; total: number }> {
    const filter = options.status ? " AND status = ?" : "";
    const args: unknown[] = options.status ? [workspaceId, options.status] : [workspaceId];
    const total = await this.db
      .prepare(`SELECT COUNT(*) AS count FROM scan_jobs WHERE workspace_id = ?${filter}`)
      .bind(...args)
      .first<Row>();
    const rows = await this.db
      .prepare(
        `SELECT * FROM scan_jobs WHERE workspace_id = ?${filter}
         ORDER BY created_at DESC LIMIT ? OFFSET ?`
      )
      .bind(...args, options.limit, options.offset)
      .all<Row>();
    return { rows: rows.map(scanJobFromRow), total: total ? num(total, "count") : 0 };
  }

  // ------------------------------------------------------------------ analyses

  /**
   * Create the canonical record for one execution.
   *
   * With an idempotency key, a retried POST returns the row the first attempt made
   * instead of minting a second analysis for the same intent. The unique index is the
   * authority; the read first is only an optimisation for the common retry case.
   */
  async createAnalysis(input: {
    id: string;
    workspaceId: string;
    projectId: string | null;
    createdBy: string;
    source: AnalysisSource;
    targetType: AnalysisTargetType;
    target: string;
    scope: string;
    requestedModules: string[];
    applicableModules: string[];
    engine: string;
    engineVersion: string;
    environment: string;
    status: AnalysisStatus;
    coverage: AnalysisCoverage;
    startedAt: string;
    metadata?: Record<string, unknown>;
    correlationId: string;
    idempotencyKey?: string | null;
    pageAuditId?: string | null;
  }): Promise<AnalysisRecord> {
    const key = input.idempotencyKey ?? null;
    if (key) {
      const existing = await this.findAnalysisByIdempotency(input.workspaceId, key);
      if (existing) return existing;
    }
    const now = iso(this.clock());
    await this.db
      .prepare(
        `INSERT INTO analyses
           (id, workspace_id, project_id, created_by, source, target_type, target, scope,
            requested_modules, applicable_modules, engine, engine_version, environment, status,
            coverage, started_at, result, metadata, page_audit_id, correlation_id,
            idempotency_key, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        input.id,
        input.workspaceId,
        input.projectId,
        input.createdBy,
        input.source,
        input.targetType,
        input.target,
        input.scope,
        json(input.requestedModules),
        json(input.applicableModules),
        input.engine,
        input.engineVersion,
        input.environment,
        input.status,
        json(input.coverage),
        input.startedAt,
        json(input.metadata ?? {}),
        input.pageAuditId ?? null,
        input.correlationId,
        key,
        now,
        now
      )
      .run();
    const created = await this.getAnalysis(input.workspaceId, input.id);
    if (!created) {
      throw new ProofCoreError({
        message: `analysis ${input.id} was inserted but cannot be read back`,
        category: "INTERNAL",
        code: "analysis_not_readable",
      });
    }
    return created;
  }

  async findAnalysisByIdempotency(
    workspaceId: string,
    idempotencyKey: string
  ): Promise<AnalysisRecord | null> {
    const row = await this.db
      .prepare("SELECT * FROM analyses WHERE workspace_id = ? AND idempotency_key = ?")
      .bind(workspaceId, idempotencyKey)
      .first<Row>();
    return row ? analysisFromRow(row) : null;
  }

  async getAnalysis(workspaceId: string, id: string): Promise<AnalysisRecord | null> {
    const row = await this.db
      .prepare("SELECT * FROM analyses WHERE workspace_id = ? AND id = ?")
      .bind(workspaceId, id)
      .first<Row>();
    return row ? analysisFromRow(row) : null;
  }

  async listAnalyses(
    workspaceId: string,
    options: {
      limit: number;
      offset: number;
      projectId?: string | null;
      status?: AnalysisStatus | null;
      source?: AnalysisSource | null;
      targetType?: AnalysisTargetType | null;
      /** Case-insensitive match on the target or the id, for the history search box. */
      query?: string | null;
    }
  ): Promise<{ rows: AnalysisRecord[]; total: number }> {
    const where: string[] = ["workspace_id = ?"];
    const args: unknown[] = [workspaceId];
    if (options.projectId) {
      where.push("project_id = ?");
      args.push(options.projectId);
    }
    if (options.status) {
      where.push("status = ?");
      args.push(options.status);
    }
    if (options.source) {
      where.push("source = ?");
      args.push(options.source);
    }
    if (options.targetType) {
      where.push("target_type = ?");
      args.push(options.targetType);
    }
    if (options.query) {
      where.push("(LOWER(target) LIKE ? OR LOWER(id) LIKE ?)");
      const pattern = `%${options.query.toLowerCase()}%`;
      args.push(pattern, pattern);
    }
    const scope = where.join(" AND ");
    const total = await this.db
      .prepare(`SELECT COUNT(*) AS count FROM analyses WHERE ${scope}`)
      .bind(...args)
      .first<Row>();
    const rows = await this.db
      .prepare(
        `SELECT * FROM analyses WHERE ${scope} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`
      )
      .bind(...args, options.limit, options.offset)
      .all<Row>();
    return { rows: rows.map(analysisFromRow), total: total ? num(total, "count") : 0 };
  }

  /**
   * Apply a patch, optionally only when the row is still in one of `expected` states.
   *
   * The guard is how a finish and a cancel race each other: the second writer's UPDATE
   * matches zero rows instead of overwriting the terminal state the first one set.
   */
  async updateAnalysis(input: {
    workspaceId: string;
    id: string;
    patch: {
      status?: AnalysisStatus;
      coverage?: AnalysisCoverage;
      result?: unknown;
      error?: string | null;
      endedAt?: string | null;
      durationMs?: number | null;
      pageAuditId?: string | null;
      reportId?: string | null;
      runId?: string | null;
      metadata?: Record<string, unknown>;
      applicableModules?: string[];
    };
    expected?: readonly AnalysisStatus[];
  }): Promise<boolean> {
    const sets: string[] = [];
    const args: unknown[] = [];
    const patch = input.patch;
    if (patch.status !== undefined) {
      sets.push("status = ?");
      args.push(patch.status);
    }
    if (patch.coverage !== undefined) {
      sets.push("coverage = ?");
      args.push(json(patch.coverage));
    }
    if (patch.result !== undefined) {
      sets.push("result = ?");
      args.push(json(patch.result));
    }
    if (patch.error !== undefined) {
      sets.push("error = ?");
      args.push(patch.error);
    }
    if (patch.endedAt !== undefined) {
      sets.push("ended_at = ?");
      args.push(patch.endedAt);
    }
    if (patch.durationMs !== undefined) {
      sets.push("duration_ms = ?");
      args.push(patch.durationMs);
    }
    if (patch.pageAuditId !== undefined) {
      sets.push("page_audit_id = ?");
      args.push(patch.pageAuditId);
    }
    if (patch.reportId !== undefined) {
      sets.push("report_id = ?");
      args.push(patch.reportId);
    }
    if (patch.runId !== undefined) {
      sets.push("run_id = ?");
      args.push(patch.runId);
    }
    if (patch.metadata !== undefined) {
      sets.push("metadata = ?");
      args.push(json(patch.metadata));
    }
    if (patch.applicableModules !== undefined) {
      sets.push("applicable_modules = ?");
      args.push(json(patch.applicableModules));
    }
    if (sets.length === 0) return true;
    sets.push("updated_at = ?");
    args.push(iso(this.clock()));
    const guard = input.expected?.length
      ? ` AND status IN (${input.expected.map(() => "?").join(", ")})`
      : "";
    // Bind order follows the SQL: the workspace and id are in the WHERE prefix, the
    // expected statuses belong to the guard appended after them.
    args.push(input.workspaceId, input.id);
    if (input.expected?.length) args.push(...input.expected);
    const result = await this.db
      .prepare(`UPDATE analyses SET ${sets.join(", ")} WHERE workspace_id = ? AND id = ?${guard}`)
      .bind(...args)
      .run();
    return result.changes > 0;
  }

  /** Attach a page audit that named no project to the site it turned out to be about. */
  async attachPageAudit(
    workspaceId: string,
    pageAuditId: string,
    projectId: string
  ): Promise<void> {
    await this.db
      .prepare(
        "UPDATE page_audits SET project_id = ? WHERE workspace_id = ? AND id = ? AND project_id IS NULL"
      )
      .bind(projectId, workspaceId, pageAuditId)
      .run();
  }

  /** Attach an already-stored page audit to its analysis (no payload copy). */
  async linkPageAuditAnalysis(
    workspaceId: string,
    pageAuditId: string,
    analysisId: string
  ): Promise<void> {
    await this.db
      .prepare("UPDATE page_audits SET analysis_id = ? WHERE workspace_id = ? AND id = ?")
      .bind(analysisId, workspaceId, pageAuditId)
      .run();
  }

  async linkRunAnalysis(workspaceId: string, runId: string, analysisId: string): Promise<void> {
    await this.db
      .prepare("UPDATE test_runs SET analysis_id = ? WHERE workspace_id = ? AND id = ?")
      .bind(analysisId, workspaceId, runId)
      .run();
  }

  /** Correction states for one project, keyed by the caller. */
  async listAuditFindingStates(workspaceId: string, projectId: string): Promise<Row[]> {
    return this.db
      .prepare("SELECT * FROM audit_finding_states WHERE workspace_id = ? AND project_id = ?")
      .bind(workspaceId, projectId)
      .all<Row>();
  }

  async setAuditFindingState(input: {
    workspaceId: string;
    projectId: string;
    findingKey: string;
    state: "todo" | "in_progress" | "fixed" | "verify";
    note?: string | null;
  }): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO audit_finding_states
           (workspace_id, project_id, finding_key, state, note, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(workspace_id, project_id, finding_key)
         DO UPDATE SET state = excluded.state, note = excluded.note,
                       updated_at = excluded.updated_at`
      )
      .bind(
        input.workspaceId,
        input.projectId,
        input.findingKey,
        input.state,
        input.note ?? null,
        iso(this.clock())
      )
      .run();
  }

  /**
   * Records the outcome of re-checking one finding against the live site.
   *
   * The state is untouched unless the caller says otherwise: a verification is evidence,
   * and only a `fixed` verdict is allowed to move the workflow on its own.
   */
  async recordFindingVerification(input: {
    workspaceId: string;
    projectId: string;
    findingKey: string;
    status: string;
    observed: string;
    before: string;
    verdict: "fixed" | "still_present" | "worse" | "not_checked" | "inconclusive";
    state?: "todo" | "in_progress" | "fixed" | "verify";
  }): Promise<void> {
    const at = iso(this.clock());
    await this.db
      .prepare(
        `INSERT INTO audit_finding_states
           (workspace_id, project_id, finding_key, state, note, updated_at,
            verified_at, verified_status, verified_observed, verified_before, verified_verdict)
         VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(workspace_id, project_id, finding_key)
         DO UPDATE SET updated_at = excluded.updated_at,
                       state = COALESCE(?, audit_finding_states.state),
                       verified_at = excluded.verified_at,
                       verified_status = excluded.verified_status,
                       verified_observed = excluded.verified_observed,
                       verified_before = excluded.verified_before,
                       verified_verdict = excluded.verified_verdict`
      )
      .bind(
        input.workspaceId,
        input.projectId,
        input.findingKey,
        input.state ?? "verify",
        at,
        at,
        input.status,
        input.observed,
        input.before,
        input.verdict,
        input.state ?? null
      )
      .run();
  }

  // --------------------------------------------------------------- projects

  async createProject(input: {
    workspaceId: string;
    name: string;
    baseUrl: string;
    stack?: string;
    environment: EnvironmentKind;
    enabledModules: ModuleId[];
  }): Promise<ProjectRecord> {
    const now = iso(this.clock());
    const project: ProjectRecord = {
      id: `prj_${uuid().replaceAll("-", "").slice(0, 20)}`,
      workspaceId: input.workspaceId,
      name: input.name,
      baseUrl: input.baseUrl,
      stack: input.stack ?? null,
      environment: input.environment,
      enabledModules: input.enabledModules,
      moduleConfig: null,
      createdAt: now,
      updatedAt: now,
      lastRunAt: null,
      lastRunStatus: null,
    };
    await this.db
      .prepare(
        `INSERT INTO projects (id, workspace_id, name, base_url, stack, environment, enabled_modules,
                               created_at, updated_at, deleted_at, last_run_at, last_run_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL)`
      )
      .bind(
        project.id,
        project.workspaceId,
        project.name,
        project.baseUrl,
        project.stack,
        project.environment,
        json(project.enabledModules),
        project.createdAt,
        project.updatedAt
      )
      .run();
    return project;
  }

  /**
   * Saves the validated module subtree. The route validates it first; this method only
   * persists, so a half-validated object can never reach the column.
   */
  async setProjectModuleConfig(
    workspaceId: string,
    projectId: string,
    moduleConfig: string
  ): Promise<boolean> {
    const result = await this.db
      .prepare(
        `UPDATE projects SET module_config = ?, updated_at = ?
         WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL`
      )
      .bind(moduleConfig, iso(this.clock()), projectId, workspaceId)
      .run();
    return result.changes > 0;
  }

  async listProjects(workspaceId: string): Promise<ProjectRecord[]> {
    const rows = await this.db
      .prepare(
        "SELECT * FROM projects WHERE workspace_id = ? AND deleted_at IS NULL ORDER BY created_at ASC"
      )
      .bind(workspaceId)
      .all<Row>();
    return rows.map(mapProject);
  }

  async countActiveProjects(workspaceId: string): Promise<number> {
    const row = await this.db
      .prepare(
        "SELECT COUNT(*) AS count FROM projects WHERE workspace_id = ? AND deleted_at IS NULL"
      )
      .bind(workspaceId)
      .first<Row>();
    return row ? num(row, "count") : 0;
  }

  /** Scoped read: the workspace is part of the predicate, not a check afterwards. */
  async getProject(workspaceId: string, projectId: string): Promise<ProjectRecord | null> {
    const row = await this.db
      .prepare("SELECT * FROM projects WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL")
      .bind(projectId, workspaceId)
      .first<Row>();
    return row ? mapProject(row) : null;
  }

  async updateProject(
    workspaceId: string,
    projectId: string,
    patch: {
      name?: string;
      baseUrl?: string;
      stack?: string | null;
      environment?: EnvironmentKind;
      enabledModules?: ModuleId[];
    }
  ): Promise<ProjectRecord | null> {
    const existing = await this.getProject(workspaceId, projectId);
    if (!existing) return null;
    const next: ProjectRecord = {
      ...existing,
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.baseUrl !== undefined ? { baseUrl: patch.baseUrl } : {}),
      ...(patch.stack !== undefined ? { stack: patch.stack } : {}),
      ...(patch.environment !== undefined ? { environment: patch.environment } : {}),
      ...(patch.enabledModules !== undefined ? { enabledModules: patch.enabledModules } : {}),
      updatedAt: iso(this.clock()),
    };
    await this.db
      .prepare(
        `UPDATE projects SET name = ?, base_url = ?, stack = ?, environment = ?, enabled_modules = ?, updated_at = ?
         WHERE id = ? AND workspace_id = ?`
      )
      .bind(
        next.name,
        next.baseUrl,
        next.stack,
        next.environment,
        json(next.enabledModules),
        next.updatedAt,
        projectId,
        workspaceId
      )
      .run();
    return next;
  }

  async softDeleteProject(workspaceId: string, projectId: string): Promise<boolean> {
    const result = await this.db
      .prepare(
        "UPDATE projects SET deleted_at = ?, updated_at = ? WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL"
      )
      .bind(iso(this.clock()), iso(this.clock()), projectId, workspaceId)
      .run();
    return result.changes > 0;
  }

  async markProjectRun(projectId: string, at: string, status: RunStatus): Promise<void> {
    await this.db
      .prepare(
        "UPDATE projects SET last_run_at = ?, last_run_status = ?, updated_at = ? WHERE id = ?"
      )
      .bind(at, status, at, projectId)
      .run();
  }

  // ------------------------------------------------------------------- runs

  /** Store a run, its report payload and its findings. The run id is the identity. */
  async saveRun(input: {
    run: TestRun;
    projectId: string;
    workspaceId: string;
    totals: Record<string, RunTotals>;
    retainedUntil?: string;
  }): Promise<{ runId: string; reportId: string; retainedUntil: string | null }> {
    const { run } = input;
    const runId = run.id;
    // Reuse the report of an already-uploaded run: a retry with a fresh idempotency
    // key must replace the stored result, not add a second report to it.
    const existingReport = await this.db
      .prepare("SELECT id FROM reports WHERE run_id = ? AND workspace_id = ?")
      .bind(runId, input.workspaceId)
      .first<Row>();
    const reportId = existingReport
      ? str(existingReport, "id")
      : `rpt_${uuid().replaceAll("-", "").slice(0, 20)}`;
    const createdAt = iso(this.clock());
    await this.db
      .prepare(
        `INSERT OR IGNORE INTO test_runs (id, workspace_id, project_id, status, started_at, ended_at,
                                          duration_ms, environment, revision, totals, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        runId,
        input.workspaceId,
        input.projectId,
        run.status,
        run.startedAt,
        run.endedAt,
        run.durationMs,
        run.environment,
        run.revision ?? null,
        json(input.totals),
        createdAt
      )
      .run();
    await this.db
      .prepare(
        `INSERT OR REPLACE INTO reports (id, run_id, workspace_id, project_id, status, payload, created_at, retained_until)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        reportId,
        runId,
        input.workspaceId,
        input.projectId,
        run.status,
        json(run),
        createdAt,
        input.retainedUntil ?? null
      )
      .run();

    // Findings are extracted from the run so the dashboard can list them without
    // parsing every stored report. The payload remains the source of truth, and the
    // finding id is stable per (run, finding) so a re-upload replaces rather than
    // duplicates.
    //
    // One finding per statement cost ~1.5 ms each on `node:sqlite`, which made a
    // seventy-finding scan spend more time writing rows than scanning the page. Rows are
    // grouped: nine at a time on D1 (eleven columns keeps every statement at 99 bound
    // parameters, under its 100-parameter limit),  eighty on the local server where SQLite
    // accepts the larger statement and fewer calls matter more.
    const findings = run.findings ?? [];
    const chunkSize = this.db.exec === undefined ? 9 : 80;
    for (let start = 0; start < findings.length; start += chunkSize) {
      const chunk = findings.slice(start, start + chunkSize);
      const values = chunk.map(() => "(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").join(", ");
      await this.db
        .prepare(
          `INSERT OR REPLACE INTO findings (id, report_id, workspace_id, project_id, module, title, severity,
                                            status, code, fingerprint, detected_at)
           VALUES ${values}`
        )
        .bind(
          ...chunk.flatMap((finding) => [
            finding.id,
            reportId,
            input.workspaceId,
            input.projectId,
            finding.module,
            finding.title,
            finding.severity,
            finding.status,
            finding.failure?.code ?? null,
            finding.fingerprint,
            finding.endedAt,
          ])
        )
        .run();
    }
    return { runId, reportId, retainedUntil: input.retainedUntil ?? null };
  }

  async listRuns(
    workspaceId: string,
    projectId: string,
    limit = 25,
    offset = 0
  ): Promise<RunRecord[]> {
    const rows = await this.db
      .prepare(
        `SELECT r.*, rp.id AS report_id FROM test_runs r
         LEFT JOIN reports rp ON rp.run_id = r.id
         WHERE r.workspace_id = ? AND r.project_id = ?
         ORDER BY r.started_at DESC LIMIT ? OFFSET ?`
      )
      .bind(workspaceId, projectId, limit, offset)
      .all<Row>();
    return rows.map(mapRun);
  }

  async countRuns(workspaceId: string, projectId: string): Promise<number> {
    const row = await this.db
      .prepare("SELECT COUNT(*) AS count FROM test_runs WHERE workspace_id = ? AND project_id = ?")
      .bind(workspaceId, projectId)
      .first<Row>();
    return row ? num(row, "count") : 0;
  }

  async recentRuns(
    workspaceId: string,
    limit = 10,
    offset = 0
  ): Promise<(RunRecord & { projectName: string })[]> {
    const rows = await this.db
      .prepare(
        `SELECT r.*, p.name AS project_name, rp.id AS report_id FROM test_runs r
         JOIN projects p ON p.id = r.project_id
         LEFT JOIN reports rp ON rp.run_id = r.id
         WHERE r.workspace_id = ? ORDER BY r.started_at DESC LIMIT ? OFFSET ?`
      )
      .bind(workspaceId, limit, offset)
      .all<Row>();
    return rows.map((row) => ({ ...mapRun(row), projectName: str(row, "project_name") }));
  }

  async countWorkspaceRuns(workspaceId: string): Promise<number> {
    const row = await this.db
      .prepare("SELECT COUNT(*) AS count FROM test_runs WHERE workspace_id = ?")
      .bind(workspaceId)
      .first<Row>();
    return row ? num(row, "count") : 0;
  }

  async getReportPayload(workspaceId: string, reportId: string): Promise<TestRun | null> {
    const row = await this.db
      .prepare("SELECT payload FROM reports WHERE id = ? AND workspace_id = ?")
      .bind(reportId, workspaceId)
      .first<Row>();
    if (!row) return null;
    return parseJson<TestRun | null>(row.payload, null);
  }

  /** Resolve a report through the run id the model already knows. */
  async getReportByRunId(workspaceId: string, runId: string): Promise<TestRun | null> {
    const row = await this.db
      .prepare("SELECT payload FROM reports WHERE workspace_id = ? AND run_id = ?")
      .bind(workspaceId, runId)
      .first<Row>();
    if (!row) return null;
    return parseJson<TestRun | null>(row.payload, null);
  }

  /**
   * Retention, actually enforced.
   *
   * Every stored report carries the `retained_until` its workspace's plan bought
   * (`report_retention_days`), but a row nobody deletes is a promise nobody keeps: the
   * payload outlives the entitlement and the customer's data outlives the customer's
   * consent. Purging is the other half of writing `retained_until` down.
   *
   * The run row itself stays: it is the ledger (totals, status, usage), not the
   * customer's content. Findings go with their report — they cascade — so a purged run
   * shows in history as what it now is: a run whose report expired.
   */
  async purgeExpiredReports(workspaceId: string, now: string): Promise<number> {
    const result = await this.db
      .prepare(
        "DELETE FROM reports WHERE workspace_id = ? AND retained_until IS NOT NULL AND retained_until <= ?"
      )
      .bind(workspaceId, now)
      .run();
    return result.changes;
  }

  /** The scheduled sweep: one statement across every workspace. */
  async purgeAllExpiredReports(now: string): Promise<number> {
    const result = await this.db
      .prepare("DELETE FROM reports WHERE retained_until IS NOT NULL AND retained_until <= ?")
      .bind(now)
      .run();
    return result.changes;
  }

  /**
   * Upload idempotency keys only need to live as long as a retry can plausibly take:
   * past that window they are dead weight that grows forever. Thirty days is generous —
   * the CLI's own retries happen within minutes.
   */
  async purgeExpiredIdempotencyKeys(now: string, keepDays = 30): Promise<number> {
    const cutoff = new Date(new Date(now).getTime() - keepDays * 86_400_000).toISOString();
    const result = await this.db
      .prepare("DELETE FROM idempotency_keys WHERE created_at <= ?")
      .bind(cutoff)
      .run();
    return result.changes;
  }

  /** The privacy page promises 30 days at most for the mail queue. */
  async purgeOldEmails(now: string, keepDays = 30): Promise<number> {
    const cutoff = new Date(new Date(now).getTime() - keepDays * 86_400_000).toISOString();
    const result = await this.db
      .prepare("DELETE FROM email_outbox WHERE created_at <= ?")
      .bind(cutoff)
      .run();
    return result.changes;
  }

  async purgeOldWebhookDeliveries(now: string, keepDays = 30): Promise<number> {
    const cutoff = new Date(new Date(now).getTime() - keepDays * 86_400_000).toISOString();
    const result = await this.db
      .prepare("DELETE FROM webhook_deliveries WHERE created_at <= ?")
      .bind(cutoff)
      .run();
    return result.changes;
  }

  async listReports(workspaceId: string, projectId: string, limit = 25) {
    const rows = await this.db
      .prepare(
        `SELECT id, run_id, status, created_at, retained_until FROM reports
         WHERE workspace_id = ? AND project_id = ? ORDER BY created_at DESC LIMIT ?`
      )
      .bind(workspaceId, projectId, limit)
      .all<Row>();
    return rows.map((row) => ({
      id: str(row, "id"),
      runId: str(row, "run_id"),
      status: str(row, "status") as RunStatus,
      createdAt: str(row, "created_at"),
      retainedUntil: nullableStr(row, "retained_until"),
    }));
  }

  /**
   * A remediation row.
   *
   * The steps are JSON because the chain is read and written as one value; the verification
   * fields are columns because a report filters on them ("verified this week").
   */
  async createRemediation(input: {
    id: string;
    workspaceId: string;
    projectId: string | null;
    analysisId: string;
    findingKey: string;
    module: string;
    controlId: string;
    title: string;
    severity: string;
    priority: string;
    cause: string;
    ownerId: string | null;
    dueAt: string | null;
    steps: RemediationStepRecord[];
    fix: string;
    verification: string;
    proof: string;
    createdBy: string;
  }): Promise<RemediationRecord> {
    const now = iso(this.clock());
    await this.db
      .prepare(
        `INSERT INTO remediations
           (id, workspace_id, project_id, analysis_id, finding_key, module, control_id, title,
            status, severity, priority, cause, owner_id, due_at, steps, fix, verification, proof,
            created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'proposed', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        input.id,
        input.workspaceId,
        input.projectId,
        input.analysisId,
        input.findingKey,
        input.module,
        input.controlId,
        input.title,
        input.severity,
        input.priority,
        input.cause,
        input.ownerId,
        input.dueAt,
        json(input.steps),
        input.fix,
        input.verification,
        input.proof,
        input.createdBy,
        now,
        now
      )
      .run();
    const record = await this.getRemediation(input.workspaceId, input.id);
    if (!record) throw new Error("remediation disappeared after insert");
    return record;
  }

  async getRemediation(workspaceId: string, id: string): Promise<RemediationRecord | null> {
    const row = await this.db
      .prepare("SELECT * FROM remediations WHERE id = ? AND workspace_id = ?")
      .bind(id, workspaceId)
      .first<Row>();
    return row ? remediationFromRow(row) : null;
  }

  async findRemediationByFinding(
    workspaceId: string,
    analysisId: string,
    findingKey: string
  ): Promise<RemediationRecord | null> {
    const row = await this.db
      .prepare(
        "SELECT * FROM remediations WHERE workspace_id = ? AND analysis_id = ? AND finding_key = ?"
      )
      .bind(workspaceId, analysisId, findingKey)
      .first<Row>();
    return row ? remediationFromRow(row) : null;
  }

  async listRemediations(
    workspaceId: string,
    filters: {
      limit: number;
      offset: number;
      status?: string;
      priority?: string;
      projectId?: string;
      ownerId?: string;
    }
  ): Promise<{ rows: RemediationRecord[]; total: number }> {
    const where = ["workspace_id = ?"];
    const bind: unknown[] = [workspaceId];
    if (filters.status) {
      where.push("status = ?");
      bind.push(filters.status);
    }
    if (filters.priority) {
      where.push("priority = ?");
      bind.push(filters.priority);
    }
    if (filters.projectId) {
      where.push("project_id = ?");
      bind.push(filters.projectId);
    }
    if (filters.ownerId) {
      where.push("owner_id = ?");
      bind.push(filters.ownerId);
    }
    const clause = where.join(" AND ");
    const totalRow = await this.db
      .prepare(`SELECT COUNT(*) AS count FROM remediations WHERE ${clause}`)
      .bind(...bind)
      .first<Row>();
    const rows = await this.db
      .prepare(
        "SELECT * FROM remediations WHERE " +
          clause +
          " ORDER BY CASE priority WHEN 'P0' THEN 0 WHEN 'P1' THEN 1 WHEN 'P2' THEN 2 ELSE 3 END," +
          " created_at DESC LIMIT ? OFFSET ?"
      )
      .bind(...bind, filters.limit, filters.offset)
      .all<Row>();
    return { rows: rows.map(remediationFromRow), total: Number(totalRow?.count ?? 0) };
  }

  /**
   * Update a remediation, optionally only if it is still in an expected state.
   *
   * The expected-state guard is what stops two tabs from applying two different fixes to
   * the same finding: the second update finds no row and the route answers 409.
   */
  async updateRemediation(input: {
    workspaceId: string;
    id: string;
    patch: {
      status?: RemediationStatus;
      ownerId?: string | null;
      dueAt?: string | null;
      steps?: RemediationStepRecord[];
      appliedAt?: string | null;
      verifiedAt?: string | null;
      verificationAnalysisId?: string | null;
      verificationOutcome?: string | null;
    };
    expected?: readonly RemediationStatus[];
  }): Promise<RemediationRecord | null> {
    const sets: string[] = [];
    const values: unknown[] = [];
    const patch = input.patch;
    if (patch.status !== undefined) {
      sets.push("status = ?");
      values.push(patch.status);
    }
    if (patch.ownerId !== undefined) {
      sets.push("owner_id = ?");
      values.push(patch.ownerId);
    }
    if (patch.dueAt !== undefined) {
      sets.push("due_at = ?");
      values.push(patch.dueAt);
    }
    if (patch.steps !== undefined) {
      sets.push("steps = ?");
      values.push(json(patch.steps));
    }
    if (patch.appliedAt !== undefined) {
      sets.push("applied_at = ?");
      values.push(patch.appliedAt);
    }
    if (patch.verifiedAt !== undefined) {
      sets.push("verified_at = ?");
      values.push(patch.verifiedAt);
    }
    if (patch.verificationAnalysisId !== undefined) {
      sets.push("verification_analysis_id = ?");
      values.push(patch.verificationAnalysisId);
    }
    if (patch.verificationOutcome !== undefined) {
      sets.push("verification_outcome = ?");
      values.push(patch.verificationOutcome);
    }
    if (sets.length === 0) return this.getRemediation(input.workspaceId, input.id);
    sets.push("updated_at = ?");
    const guard =
      input.expected && input.expected.length > 0
        ? ` AND status IN (${input.expected.map(() => "?").join(", ")})`
        : "";
    values.push(iso(this.clock()), input.id, input.workspaceId);
    if (input.expected) values.push(...input.expected);
    const result = await this.db
      .prepare(
        `UPDATE remediations SET ${sets.join(", ")} WHERE id = ? AND workspace_id = ?${guard}`
      )
      .bind(...values)
      .run();
    if (Number(result.changes ?? 0) === 0) return null;
    return this.getRemediation(input.workspaceId, input.id);
  }

  /** Every remediation still open, for a project dashboard. */

  /**
   * One atomic increment of a fixed-window counter.
   *
   * RETURNING is what makes this a decision rather than a guess: the count that decides
   * is the count this call produced, even when ten isolates hit the same key at once.
   */
  async hitRateLimit(input: {
    scope: string;
    key: string;
    windowMs: number;
    now: Date;
  }): Promise<{ count: number; resetAt: string }> {
    const start = input.now.toISOString();
    const expiresAt = new Date(input.now.getTime() + input.windowMs).toISOString();
    const row = await this.db
      .prepare(
        `INSERT INTO rate_limits (scope, key, window_start, count, expires_at)
         VALUES (?, ?, ?, 1, ?)
         ON CONFLICT(scope, key) DO UPDATE SET
           count = CASE
             WHEN rate_limits.expires_at <= excluded.window_start THEN 1
             ELSE rate_limits.count + 1
           END,
           window_start = excluded.window_start,
           expires_at = CASE
             WHEN rate_limits.expires_at <= excluded.window_start THEN excluded.expires_at
             ELSE rate_limits.expires_at
           END
         RETURNING count, expires_at`
      )
      .bind(input.scope, input.key, start, expiresAt)
      .first<Row>();
    if (!row) throw new Error("rate limit counter did not return a row");
    return { count: Number(row.count), resetAt: str(row, "expires_at") };
  }

  async openScanQuestion(id: string, userId: string, expiresAt: string): Promise<void> {
    await this.db
      .prepare(
        "INSERT INTO scan_questions (id, user_id, answer, expires_at) VALUES (?, ?, NULL, ?)"
      )
      .bind(id, userId, expiresAt)
      .run();
  }

  /** Only the person who was asked may answer, once, in time. False when that is not so. */
  async answerScanQuestion(id: string, userId: string, answer: string, now: string) {
    const row = await this.db
      .prepare(
        `UPDATE scan_questions SET answer = ?
         WHERE id = ? AND user_id = ? AND answer IS NULL AND expires_at > ? RETURNING id`
      )
      .bind(answer, id, userId, now)
      .first<Row>();
    return row !== null && row !== undefined;
  }

  /** `null` while nobody answered, `undefined` when the question is gone. */
  async readScanAnswer(id: string): Promise<string | null | undefined> {
    const row = await this.db
      .prepare("SELECT answer FROM scan_questions WHERE id = ?")
      .bind(id)
      .first<{ answer: string | null }>();
    return row ? row.answer : undefined;
  }

  async closeScanQuestion(id: string): Promise<void> {
    await this.db.prepare("DELETE FROM scan_questions WHERE id = ?").bind(id).run();
  }

  /** Questions whose scan died before the answer came. */
  async purgeScanQuestions(now: string): Promise<void> {
    await this.db.prepare("DELETE FROM scan_questions WHERE expires_at <= ?").bind(now).run();
  }

  async openRemediationCount(workspaceId: string): Promise<number> {
    const row = await this.db
      .prepare(
        "SELECT COUNT(*) AS count FROM remediations WHERE workspace_id = ? AND status IN ('proposed','approved','applied')"
      )
      .bind(workspaceId)
      .first<Row>();
    return Number(row?.count ?? 0);
  }

  /**
   * What is still open: the latest measurement of a control on a site says FAILED (or
   * WARNING). A control that passed since is closed; one that was skipped since is not,
   * because a check that did not run proves nothing. Every screen that counts "points to
   * fix" reads this, so two screens cannot disagree.
   */
  async openFindings(
    workspaceId: string,
    options: { module?: ModuleId; failedOnly?: boolean; limit?: number; offset?: number } = {}
  ): Promise<FindingRecord[]> {
    const rows = await this.db
      .prepare(
        `SELECT f.* ${OPEN_FINDINGS}
         ORDER BY f.status = 'FAILED' DESC, f.detected_at DESC, f.id LIMIT ? OFFSET ?`
      )
      .bind(
        workspaceId,
        options.failedOnly ? "FAILED" : "WARNING",
        options.module ?? null,
        options.module ?? null,
        options.limit ?? 100,
        options.offset ?? 0
      )
      .all<Row>();
    return rows.map(mapFinding);
  }

  async countOpenFindings(
    workspaceId: string,
    options: { module?: ModuleId; failedOnly?: boolean } = {}
  ): Promise<number> {
    const row = await this.db
      .prepare(`SELECT COUNT(*) AS count ${OPEN_FINDINGS}`)
      .bind(
        workspaceId,
        options.failedOnly ? "FAILED" : "WARNING",
        options.module ?? null,
        options.module ?? null
      )
      .first<Row>();
    return row ? num(row, "count") : 0;
  }

  /** Findings across every project of a workspace, optionally for one module. */
  async workspaceFindings(
    workspaceId: string,
    module?: ModuleId,
    limit = 100,
    offset = 0
  ): Promise<FindingRecord[]> {
    const rows = await this.db
      .prepare(
        `SELECT * FROM findings WHERE workspace_id = ? AND (? IS NULL OR module = ?)
         ORDER BY detected_at DESC LIMIT ? OFFSET ?`
      )
      .bind(workspaceId, module ?? null, module ?? null, limit, offset)
      .all<Row>();
    return rows.map(mapFinding);
  }

  async countWorkspaceFindings(workspaceId: string, module?: ModuleId): Promise<number> {
    const row = await this.db
      .prepare(
        "SELECT COUNT(*) AS count FROM findings WHERE workspace_id = ? AND (? IS NULL OR module = ?)"
      )
      .bind(workspaceId, module ?? null, module ?? null)
      .first<Row>();
    return row ? num(row, "count") : 0;
  }

  /** Aggregated evolution data: runs per day, severity mix, module pass rates. */
  async workspaceInsights(
    workspaceId: string,
    days = 30
  ): Promise<{
    runsPerDay: { day: string; total: number; passed: number; failed: number }[];
    severityCounts: { severity: string; count: number }[];
    moduleTotals: {
      module: string;
      passed: number;
      failed: number;
      warnings: number;
      total: number;
    }[];
    since: string;
  }> {
    const since = new Date(this.clock().getTime() - days * 86_400_000).toISOString();
    const runRows = await this.db
      .prepare(
        `SELECT started_at, status, totals FROM test_runs
         WHERE workspace_id = ? AND started_at >= ? ORDER BY started_at ASC LIMIT 1000`
      )
      .bind(workspaceId, since)
      .all<Row>();
    const byDay = new Map<string, { total: number; passed: number; failed: number }>();
    for (const row of runRows) {
      const day = str(row, "started_at").slice(0, 10);
      const entry = byDay.get(day) ?? { total: 0, passed: 0, failed: 0 };
      entry.total += 1;
      const parsed = parseJson<Record<string, { passed?: number; failed?: number }>>(
        str(row, "totals"),
        {}
      );
      for (const totals of Object.values(parsed)) {
        entry.passed += totals.passed ?? 0;
        entry.failed += totals.failed ?? 0;
      }
      byDay.set(day, entry);
    }

    const severityRows = await this.db
      .prepare(
        `SELECT severity, COUNT(*) AS n FROM findings
         WHERE workspace_id = ? AND status = 'FAILED' AND detected_at >= ?
         GROUP BY severity`
      )
      .bind(workspaceId, since)
      .all<Row>();
    const severityCounts = severityRows.map((row) => ({
      severity: str(row, "severity"),
      count: num(row, "n"),
    }));

    const moduleRows = await this.db
      .prepare(`SELECT totals FROM test_runs WHERE workspace_id = ? AND started_at >= ? LIMIT 1000`)
      .bind(workspaceId, since)
      .all<Row>();
    const moduleMap = new Map<
      string,
      { passed: number; failed: number; warnings: number; total: number }
    >();
    for (const row of moduleRows) {
      const parsed = parseJson<
        Record<string, { passed?: number; failed?: number; warnings?: number; total?: number }>
      >(str(row, "totals"), {});
      for (const [moduleName, totals] of Object.entries(parsed)) {
        const entry = moduleMap.get(moduleName) ?? { passed: 0, failed: 0, warnings: 0, total: 0 };
        entry.passed += totals.passed ?? 0;
        entry.failed += totals.failed ?? 0;
        entry.warnings += totals.warnings ?? 0;
        entry.total += totals.total ?? 0;
        moduleMap.set(moduleName, entry);
      }
    }

    return {
      runsPerDay: [...byDay.entries()].map(([day, entry]) => ({ day, ...entry })),
      severityCounts,
      moduleTotals: [...moduleMap.entries()].map(([module, entry]) => ({ module, ...entry })),
      since,
    };
  }

  /**
   * The progression ledger: every run the workspace ever recorded, folded into
   * days, plus the modules covered and the fixes that were actually applied.
   *
   * It reads the same `test_runs` rows the overview reads; it counts them, it
   * never invents one. Bounded to 5000 runs — well past any plan's monthly
   * quota, and a cap keeps a very old workspace from loading forever.
   */
  async workspaceProgress(
    workspaceId: string
  ): Promise<ProgressInput & { days: ProgressDay[]; firstDay: string | null }> {
    const rows = await this.db
      .prepare(
        `SELECT started_at, totals FROM test_runs
         WHERE workspace_id = ? ORDER BY started_at ASC LIMIT 5000`
      )
      .bind(workspaceId)
      .all<Row>();

    const byDay = new Map<string, ProgressDay>();
    const modulesSeen = new Set<string>();
    let passedCases = 0;
    let firstDay: string | null = null;
    let sixthModuleDay: string | null = null;
    let cleanSweepDay: string | null = null;

    for (const row of rows) {
      const day = str(row, "started_at").slice(0, 10);
      if (firstDay === null) firstDay = day;
      const parsed = parseJson<
        Record<
          string,
          { passed?: number; failed?: number; warnings?: number; errors?: number; total?: number }
        >
      >(str(row, "totals"), {});

      const entry = byDay.get(day) ?? { day, runs: 0, passed: 0, failed: 0 };
      entry.runs += 1;

      let runPassed = 0;
      let runFailed = 0;
      let runErrors = 0;
      let covered = 0;
      for (const [moduleName, totals] of Object.entries(parsed)) {
        const total = totals.total ?? 0;
        if (total <= 0) continue;
        covered += 1;
        modulesSeen.add(moduleName);
        runPassed += totals.passed ?? 0;
        runFailed += totals.failed ?? 0;
        runErrors += totals.errors ?? 0;
      }
      entry.passed += runPassed;
      entry.failed += runFailed;
      byDay.set(day, entry);
      passedCases += runPassed;

      if (sixthModuleDay === null && modulesSeen.size >= 6) sixthModuleDay = day;
      // A clean sweep is a run that measured something and found nothing wrong:
      // at least one case ran, none failed, none errored, none warned.
      if (cleanSweepDay === null && covered > 0 && runFailed === 0 && runErrors === 0) {
        const warned = Object.values(parsed).some((totals) => (totals.warnings ?? 0) > 0);
        if (!warned) cleanSweepDay = day;
      }
    }

    const fixRow = await this.db
      .prepare(
        `SELECT COUNT(*) AS count FROM remediations
         WHERE workspace_id = ? AND status = 'applied'`
      )
      .bind(workspaceId)
      .first<Row>();

    return {
      days: [...byDay.values()],
      modulesSeen: [...modulesSeen],
      runs: rows.length,
      passedCases,
      fixesApplied: fixRow ? num(fixRow, "count") : 0,
      cleanSweepDay,
      firstDay,
      sixthModuleDay,
    };
  }

  async listFindings(
    workspaceId: string,
    projectId: string,
    limit = 100,
    offset = 0
  ): Promise<FindingRecord[]> {
    const rows = await this.db
      .prepare(
        `SELECT * FROM findings WHERE workspace_id = ? AND project_id = ?
         ORDER BY detected_at DESC LIMIT ? OFFSET ?`
      )
      .bind(workspaceId, projectId, limit, offset)
      .all<Row>();
    return rows.map(mapFinding);
  }

  async countFindings(workspaceId: string, projectId: string): Promise<number> {
    const row = await this.db
      .prepare("SELECT COUNT(*) AS count FROM findings WHERE workspace_id = ? AND project_id = ?")
      .bind(workspaceId, projectId)
      .first<Row>();
    return row ? num(row, "count") : 0;
  }

  // --------------------------------------------------------------- api keys

  async createApiKey(input: {
    workspaceId: string;
    projectId?: string;
    label: string;
    prefix: string;
    tokenHash: string;
    scopes: string[];
    expiresAt?: string;
  }): Promise<ApiKeyRecord> {
    const record: ApiKeyRecord = {
      id: `key_${uuid().replaceAll("-", "").slice(0, 20)}`,
      workspaceId: input.workspaceId,
      projectId: input.projectId ?? null,
      label: input.label,
      prefix: input.prefix,
      tokenHash: input.tokenHash,
      scopes: input.scopes,
      createdAt: iso(this.clock()),
      lastUsedAt: null,
      revokedAt: null,
      expiresAt: input.expiresAt ?? null,
    };
    await this.db
      .prepare(
        `INSERT INTO api_keys (id, workspace_id, project_id, label, prefix, token_hash, scopes,
                               created_at, last_used_at, revoked_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?)`
      )
      .bind(
        record.id,
        record.workspaceId,
        record.projectId,
        record.label,
        record.prefix,
        record.tokenHash,
        json(record.scopes),
        record.createdAt,
        record.expiresAt
      )
      .run();
    return record;
  }

  async findApiKeyByTokenHash(tokenHash: string): Promise<ApiKeyRecord | null> {
    const row = await this.db
      .prepare("SELECT * FROM api_keys WHERE token_hash = ?")
      .bind(tokenHash)
      .first<Row>();
    if (!row) return null;
    const key = mapApiKey(row);
    if (key.revokedAt || key.tokenHash !== tokenHash) return null;
    if (key.expiresAt && key.expiresAt <= iso(this.clock())) return null;
    return key;
  }

  async touchApiKey(id: string): Promise<void> {
    await this.db
      .prepare("UPDATE api_keys SET last_used_at = ? WHERE id = ?")
      .bind(iso(this.clock()), id)
      .run();
  }

  async listApiKeys(workspaceId: string): Promise<ApiKeyRecord[]> {
    const rows = await this.db
      .prepare("SELECT * FROM api_keys WHERE workspace_id = ? ORDER BY created_at DESC")
      .bind(workspaceId)
      .all<Row>();
    return rows.map(mapApiKey);
  }

  async revokeApiKey(workspaceId: string, id: string): Promise<boolean> {
    const result = await this.db
      .prepare(
        "UPDATE api_keys SET revoked_at = ? WHERE id = ? AND workspace_id = ? AND revoked_at IS NULL"
      )
      .bind(iso(this.clock()), id, workspaceId)
      .run();
    return result.changes > 0;
  }

  // ------------------------------------------------------------ idempotency

  async getIdempotentResponse(
    workspaceId: string,
    scope: string,
    key: string
  ): Promise<unknown | null> {
    const row = await this.db
      .prepare(
        "SELECT response FROM idempotency_keys WHERE workspace_id = ? AND scope = ? AND key = ?"
      )
      .bind(workspaceId, scope, key)
      .first<Row>();
    return row ? parseJson<unknown>(row.response, null) : null;
  }

  async saveIdempotentResponse(
    workspaceId: string,
    scope: string,
    key: string,
    response: unknown
  ): Promise<void> {
    await this.db
      .prepare(
        `INSERT OR IGNORE INTO idempotency_keys (key, workspace_id, scope, response, created_at)
         VALUES (?, ?, ?, ?, ?)`
      )
      .bind(key, workspaceId, scope, json(response), iso(this.clock()))
      .run();
  }

  // ----------------------------------------------------------- notifications

  /**
   * Insert one inbox row. A duplicate `dedupeKey` is a no-op, not an error: payment
   * finalisation and webhook replay can reach the same event from different paths.
   */
  async createNotification(input: {
    workspaceId: string;
    userId: string;
    kind: string;
    title: string;
    body: string;
    link?: string;
    dedupeKey: string;
  }): Promise<NotificationRecord | null> {
    const record: NotificationRecord = {
      id: `ntf_${uuid().replaceAll("-", "").slice(0, 20)}`,
      workspaceId: input.workspaceId,
      userId: input.userId,
      kind: input.kind,
      title: input.title,
      body: input.body,
      link: input.link ?? null,
      dedupeKey: input.dedupeKey,
      readAt: null,
      createdAt: iso(this.clock()),
    };
    const result = await this.db
      .prepare(
        `INSERT OR IGNORE INTO notifications (id, workspace_id, user_id, kind, title, body, link,
                                             dedupe_key, read_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`
      )
      .bind(
        record.id,
        record.workspaceId,
        record.userId,
        record.kind,
        record.title,
        record.body,
        record.link,
        record.dedupeKey,
        record.createdAt
      )
      .run();
    return result.changes > 0 ? record : null;
  }

  /**
   * Inbox of one member of one workspace. `unreadOnly` filters in SQL, so an unread
   * count is an exact `COUNT(*)` over the same predicate — never the length of a page.
   */
  async listNotifications(
    workspaceId: string,
    userId: string,
    options: { unreadOnly?: boolean; limit?: number; offset?: number } = {}
  ): Promise<NotificationRecord[]> {
    const rows = await this.db
      .prepare(
        `SELECT * FROM notifications WHERE workspace_id = ? AND user_id = ?
         ${options.unreadOnly ? "AND read_at IS NULL" : ""}
         ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`
      )
      .bind(workspaceId, userId, options.limit ?? 25, options.offset ?? 0)
      .all<Row>();
    return rows.map(mapNotification);
  }

  async countNotifications(
    workspaceId: string,
    userId: string,
    options: { unreadOnly?: boolean } = {}
  ): Promise<number> {
    const row = await this.db
      .prepare(
        `SELECT COUNT(*) AS count FROM notifications WHERE workspace_id = ? AND user_id = ?
         ${options.unreadOnly ? "AND read_at IS NULL" : ""}`
      )
      .bind(workspaceId, userId)
      .first<Row>();
    return row ? num(row, "count") : 0;
  }

  /** Mark one row read. The workspace and recipient are part of the predicate. */
  async markNotificationRead(
    workspaceId: string,
    userId: string,
    notificationId: string
  ): Promise<NotificationRecord | null> {
    const at = iso(this.clock());
    const result = await this.db
      .prepare(
        `UPDATE notifications SET read_at = ?
         WHERE id = ? AND workspace_id = ? AND user_id = ? AND read_at IS NULL`
      )
      .bind(at, notificationId, workspaceId, userId)
      .run();
    if (result.changes === 0) return null;
    const row = await this.db
      .prepare("SELECT * FROM notifications WHERE id = ?")
      .bind(notificationId)
      .first<Row>();
    return row ? mapNotification(row) : null;
  }

  /** Mark every unread row of this recipient in this workspace read. */
  async markAllNotificationsRead(workspaceId: string, userId: string): Promise<number> {
    const result = await this.db
      .prepare(
        `UPDATE notifications SET read_at = ?
         WHERE workspace_id = ? AND user_id = ? AND read_at IS NULL`
      )
      .bind(iso(this.clock()), workspaceId, userId)
      .run();
    return result.changes;
  }

  // ------------------------------------------------------------------ audit

  async appendAudit(entry: {
    workspaceId: string;
    actor: string;
    action: string;
    detail: Record<string, unknown>;
  }): Promise<void> {
    await this.db
      .prepare(
        "INSERT INTO audit_logs (id, workspace_id, actor, action, detail, at) VALUES (?, ?, ?, ?, ?, ?)"
      )
      .bind(
        uuid(),
        entry.workspaceId,
        entry.actor,
        entry.action,
        json(entry.detail),
        iso(this.clock())
      )
      .run();
  }

  /**
   * Append one onboarding event.
   *
   * Append-only by construction: there is no update path, so a corrected screen state
   * cannot rewrite what was observed. The columns are fixed rather than a JSON blob so
   * the funnel query stays readable and no caller can smuggle an unexpected field into
   * a report.
   */
  async appendOnboardingEvent(entry: {
    workspaceId: string;
    userId: string;
    sessionId: string;
    name: string;
    step: string | null;
    planKey: string | null;
    recommendedKey: string | null;
    period: string | null;
    currency: string | null;
    projectCount: number | null;
    /** Null for rows written before the column existed: those are onboarding rows. */
    surface: string | null;
  }): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO onboarding_events
           (id, workspace_id, user_id, session_id, name, step, plan_key, recommended_key, period, currency, project_count, surface, at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        uuid(),
        entry.workspaceId,
        entry.userId,
        entry.sessionId,
        entry.name,
        entry.step,
        entry.planKey,
        entry.recommendedKey,
        entry.period,
        entry.currency,
        entry.projectCount,
        entry.surface,
        iso(this.clock())
      )
      .run();
  }

  async listOnboardingEvents(
    workspaceId: string,
    sinceIso: string
  ): Promise<OnboardingEventRecord[]> {
    const rows = await this.db
      .prepare(
        `SELECT session_id, name, step, plan_key, recommended_key, surface, at
           FROM onboarding_events
          WHERE workspace_id = ? AND at >= ?
          ORDER BY at ASC`
      )
      .bind(workspaceId, sinceIso)
      .all<{
        session_id: string;
        name: string;
        step: string | null;
        plan_key: string | null;
        recommended_key: string | null;
        surface: string | null;
        at: string;
      }>();
    return rows.map((row) => ({
      sessionId: row.session_id,
      name: row.name,
      step: row.step,
      planKey: row.plan_key,
      recommendedKey: row.recommended_key,
      surface: row.surface,
      at: row.at,
    }));
  }
}

// -------------------------------------------------------------------- mappers

function mapNotification(row: Row): NotificationRecord {
  return {
    id: str(row, "id"),
    workspaceId: str(row, "workspace_id"),
    userId: str(row, "user_id"),
    kind: str(row, "kind"),
    title: str(row, "title"),
    body: str(row, "body"),
    link: nullableStr(row, "link"),
    dedupeKey: str(row, "dedupe_key"),
    readAt: nullableStr(row, "read_at"),
    createdAt: str(row, "created_at"),
  };
}

function mapUser(row: Row): UserRecord {
  return {
    id: str(row, "id"),
    email: str(row, "email"),
    emailNormalized: str(row, "email_normalized"),
    name: str(row, "name"),
    passwordHash: str(row, "password_hash"),
    createdAt: str(row, "created_at"),
    emailVerifiedAt: nullableStr(row, "email_verified_at"),
    hapticsEnabled: Number(row.haptics_enabled) === 1,
    locale: nullableStr(row, "locale"),
  };
}

function mapWorkspaceMemory(row: Row): WorkspaceMemoryRecord {
  const projectId = row.project_id;
  return {
    id: str(row, "id"),
    workspaceId: str(row, "workspace_id"),
    projectId: typeof projectId === "string" && projectId.length > 0 ? projectId : null,
    kind: str(row, "kind"),
    text: str(row, "text"),
    source: str(row, "source"),
    createdAt: str(row, "created_at"),
    updatedAt: str(row, "updated_at"),
  };
}

function mapAiConversation(row: Row): AiConversationRecord {
  return {
    id: str(row, "id"),
    userId: str(row, "user_id"),
    workspaceId: str(row, "workspace_id"),
    title: str(row, "title"),
    effort: str(row, "effort"),
    messages: parseJson<unknown[]>(str(row, "messages"), []),
    createdAt: str(row, "created_at"),
    updatedAt: str(row, "updated_at"),
  };
}

function mapWorkspaceWebhook(row: Row): WorkspaceWebhookRecord {
  return {
    id: str(row, "id"),
    workspaceId: str(row, "workspace_id"),
    url: str(row, "url"),
    secret: str(row, "secret"),
    secretPrefix: str(row, "secret_prefix"),
    events: str(row, "events").split(",").filter(Boolean),
    disabled: Number(row.disabled) === 1,
    createdAt: str(row, "created_at"),
    lastStatus: typeof row.last_status === "number" ? row.last_status : null,
    lastStatusAt: nullableStr(row, "last_status_at"),
    lastError: nullableStr(row, "last_error"),
  };
}

function mapInvitation(row: Row): InvitationRecord {
  return {
    id: str(row, "id"),
    workspaceId: str(row, "workspace_id"),
    invitedUserId: str(row, "invited_user_id"),
    invitedByUserId: str(row, "invited_by_user_id"),
    role: str(row, "role") as Role,
    status: str(row, "status") as InvitationRecord["status"],
    createdAt: str(row, "created_at"),
    respondedAt: nullableStr(row, "responded_at"),
  };
}

function mapSession(row: Row): SessionRecord {
  return {
    id: str(row, "id"),
    userId: str(row, "user_id"),
    tokenHash: str(row, "token_hash"),
    createdAt: str(row, "created_at"),
    expiresAt: str(row, "expires_at"),
    lastSeenAt: nullableStr(row, "last_seen_at"),
    userAgent: nullableStr(row, "user_agent"),
    ip: nullableStr(row, "ip"),
  };
}

function mapDeviceGrant(row: Row): DeviceGrantRecord {
  return {
    id: str(row, "id"),
    deviceCodeHash: str(row, "device_code_hash"),
    userCode: str(row, "user_code"),
    status: str(row, "status") as DeviceGrantRecord["status"],
    userId: nullableStr(row, "user_id"),
    createdAt: str(row, "created_at"),
    expiresAt: str(row, "expires_at"),
    decidedAt: nullableStr(row, "decided_at"),
    consumedAt: nullableStr(row, "consumed_at"),
    pollCount: typeof row.poll_count === "number" ? row.poll_count : 0,
    clientName: nullableStr(row, "client_name"),
    ip: nullableStr(row, "ip"),
  };
}

function mapOnboarding(row: Row): OnboardingRecord {
  return {
    workspaceId: str(row, "workspace_id"),
    experience: str(row, "experience") === "studio" ? "studio" : "simple",
    projectType: nullableStr(row, "project_type"),
    goal: nullableStr(row, "goal"),
    level: nullableStr(row, "level"),
    target: nullableStr(row, "target"),
    teamScale: nullableStr(row, "team_scale"),
    role: nullableStr(row, "role"),
    risk: nullableStr(row, "risk"),
    deadline: nullableStr(row, "deadline"),
    completed: Number(row.completed) === 1,
    completedAt: nullableStr(row, "completed_at"),
    updatedBy: nullableStr(row, "updated_by"),
    createdAt: str(row, "created_at"),
    updatedAt: str(row, "updated_at"),
  };
}

export function mapWorkspace(row: Row): WorkspaceRecord {
  return {
    id: str(row, "id"),
    name: str(row, "name"),
    slug: str(row, "slug"),
    createdAt: str(row, "created_at"),
  };
}

function mapProject(row: Row): ProjectRecord {
  return {
    id: str(row, "id"),
    workspaceId: str(row, "workspace_id"),
    name: str(row, "name"),
    baseUrl: str(row, "base_url"),
    stack: nullableStr(row, "stack"),
    environment: str(row, "environment") as EnvironmentKind,
    enabledModules: parseJson<ModuleId[]>(row.enabled_modules, []),
    moduleConfig: nullableStr(row, "module_config"),
    createdAt: str(row, "created_at"),
    updatedAt: str(row, "updated_at"),
    lastRunAt: nullableStr(row, "last_run_at"),
    lastRunStatus: (nullableStr(row, "last_run_status") as RunStatus | null) ?? null,
  };
}

function mapRun(row: Row): RunRecord {
  return {
    id: str(row, "id"),
    workspaceId: str(row, "workspace_id"),
    projectId: str(row, "project_id"),
    status: str(row, "status") as RunStatus,
    startedAt: str(row, "started_at"),
    endedAt: str(row, "ended_at"),
    durationMs: num(row, "duration_ms"),
    environment: str(row, "environment") as EnvironmentKind,
    revision: nullableStr(row, "revision"),
    totals: parseJson<Record<string, RunTotals>>(row.totals, {}),
    createdAt: str(row, "created_at"),
    reportId: nullableStr(row, "report_id"),
  };
}

function mapFinding(row: Row): FindingRecord {
  return {
    id: str(row, "id"),
    reportId: str(row, "report_id"),
    projectId: str(row, "project_id"),
    module: str(row, "module") as ModuleId,
    title: str(row, "title"),
    severity: str(row, "severity") as Severity,
    status: str(row, "status") as TestStatus,
    code: nullableStr(row, "code"),
    fingerprint: nullableStr(row, "fingerprint"),
    detectedAt: str(row, "detected_at"),
  };
}

function mapApiKey(row: Row): ApiKeyRecord {
  return {
    id: str(row, "id"),
    workspaceId: str(row, "workspace_id"),
    projectId: nullableStr(row, "project_id"),
    label: str(row, "label"),
    prefix: str(row, "prefix"),
    tokenHash: str(row, "token_hash"),
    scopes: parseJson<string[]>(row.scopes, []),
    createdAt: str(row, "created_at"),
    lastUsedAt: nullableStr(row, "last_used_at"),
    revokedAt: nullableStr(row, "revoked_at"),
    expiresAt: nullableStr(row, "expires_at"),
  };
}

function isUniqueViolation(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /UNIQUE constraint failed|SQLITE_CONSTRAINT_UNIQUE|constraint failed: users\.email_normalized/i.test(
    message
  );
}

export { bool };
