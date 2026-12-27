import { uuid } from "@proofcore/core";

/**
 * Project intelligence storage (Supabase, API REST).
 *
 * D1 remains the system of record for identity, billing and test runs. This store owns
 * only the material a person explicitly imports for an AI code audit: sources, text
 * files and the audit results. Keeping it separate avoids a risky rewrite of the whole
 * tenant database while still giving file/project audits a real relational home.
 *
 * The transport is Supabase REST (PostgREST) over fetch, which runs in Workers and Node without a socket
 * pool. Every filter value is URL-encoded; no file path or file content is interpolated into a query string.
 */

export interface ProjectFileInput {
  path: string;
  content: string;
  language?: string;
}

export interface ProjectSourceRecord {
  id: string;
  workspaceId: string;
  projectId: string;
  name: string;
  kind: "folder" | "repo";
  ref: string | null;
  fileCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectFileRecord {
  id: string;
  path: string;
  language: string | null;
  size: number;
  sha256: string;
}

export interface ProjectAuditFinding {
  severity: "critical" | "high" | "medium" | "low";
  file: string;
  line?: number | null;
  title: string;
  evidence: string;
  fix: string;
}

export interface ProjectAuditFileResult {
  path: string;
  score: number | null;
  summary: string | null;
  status: "done" | "failed";
  findings: ProjectAuditFinding[];
  error: string | null;
  /** True when the file exceeded the per-file limit and was not sent to the model. */
  oversized: boolean;
}

export interface ProjectAiAuditRecord {
  id: string;
  workspaceId: string;
  projectId: string;
  sourceId: string | null;
  scope: string;
  mode: "file" | "folder" | "project";
  status: "done" | "failed";
  score: number | null;
  summary: string | null;
  model: string | null;
  provider: string | null;
  filesAnalyzed: number;
  findings: ProjectAuditFinding[];
  /** One row per file actually sent to the provider, including its own score. */
  files: ProjectAuditFileResult[];
  error: string | null;
  createdAt: string;
}

export interface ProjectIntelligenceMetrics {
  sources: number;
  files: number;
  audits: number;
  averageScore: number | null;
  findingsBySeverity: { severity: string; count: number }[];
  scoreTrend: { id: string; createdAt: string; score: number; scope: string }[];
}

export interface ProjectKnowledge {
  readonly configured: true;
  /** One round trip, so /health can say whether this store answers. */
  ping(): Promise<boolean>;
  createSource(input: {
    workspaceId: string;
    projectId: string;
    name: string;
    kind: "folder" | "repo";
    ref?: string | null;
    files: { path: string; content: string; language: string | null; sha256: string }[];
  }): Promise<ProjectSourceRecord>;
  listSources(workspaceId: string, projectId: string): Promise<ProjectSourceRecord[]>;
  deleteSource(workspaceId: string, projectId: string, sourceId: string): Promise<boolean>;
  /** Every imported file and code audit of a workspace that is being deleted. */
  deleteWorkspace(workspaceId: string): Promise<void>;
  listFiles(workspaceId: string, projectId: string, sourceId: string): Promise<ProjectFileRecord[]>;
  readFile(
    workspaceId: string,
    projectId: string,
    sourceId: string,
    path: string
  ): Promise<{ path: string; content: string } | null>;
  readFiles(
    workspaceId: string,
    projectId: string,
    sourceId: string
  ): Promise<{ path: string; content: string }[]>;
  createAudit(input: {
    workspaceId: string;
    projectId: string;
    sourceId: string | null;
    scope: string;
    mode: "file" | "folder" | "project";
    status: "done" | "failed";
    score?: number | null;
    summary?: string | null;
    model?: string | null;
    provider?: string | null;
    filesAnalyzed: number;
    findings?: ProjectAuditFinding[];
    files?: ProjectAuditFileResult[];
    error?: string | null;
  }): Promise<ProjectAiAuditRecord>;
  listAudits(
    workspaceId: string,
    projectId: string,
    limit?: number
  ): Promise<ProjectAiAuditRecord[]>;
  metrics(workspaceId: string, projectId: string): Promise<ProjectIntelligenceMetrics>;
}

type Row = Record<string, unknown>;

const str = (row: Row, key: string): string => {
  const value = row[key];
  // The Neon driver returns timestamptz as Date on Node and as an ISO string over HTTP.
  // Normalise both so the API shape never depends on the transport.
  if (value instanceof Date) return value.toISOString();
  return String(value ?? "");
};
const nullable = (row: Row, key: string): string | null => {
  const value = row[key];
  return value === null || value === undefined ? null : String(value);
};
const number = (row: Row, key: string): number => Number(row[key] ?? 0);

function sourceFrom(row: Row): ProjectSourceRecord {
  return {
    id: str(row, "id"),
    workspaceId: str(row, "workspace_id"),
    projectId: str(row, "project_id"),
    name: str(row, "name"),
    kind: str(row, "kind") === "repo" ? "repo" : "folder",
    ref: nullable(row, "ref"),
    fileCount: number(row, "file_count"),
    createdAt: str(row, "created_at"),
    updatedAt: str(row, "updated_at"),
  };
}

function fileFrom(row: Row): ProjectAuditFileResult {
  return {
    path: str(row, "path"),
    score: row.score === null || row.score === undefined ? null : Number(row.score),
    summary: nullable(row, "summary"),
    status: str(row, "status") === "failed" ? "failed" : "done",
    findings: Array.isArray(row.findings) ? (row.findings as ProjectAuditFinding[]) : [],
    error: nullable(row, "error"),
    oversized: row.oversized === true,
  };
}

function auditFrom(row: Row): ProjectAiAuditRecord {
  const findings = Array.isArray(row.findings) ? row.findings : [];
  return {
    id: str(row, "id"),
    workspaceId: str(row, "workspace_id"),
    projectId: str(row, "project_id"),
    sourceId: nullable(row, "source_id"),
    scope: str(row, "scope"),
    mode:
      str(row, "mode") === "file" ? "file" : str(row, "mode") === "folder" ? "folder" : "project",
    status: str(row, "status") === "failed" ? "failed" : "done",
    score: row.score === null || row.score === undefined ? null : Number(row.score),
    summary: nullable(row, "summary"),
    model: nullable(row, "model"),
    provider: nullable(row, "provider"),
    filesAnalyzed: number(row, "files_analyzed"),
    findings: findings as ProjectAuditFinding[],
    files: [],
    error: nullable(row, "error"),
    createdAt: str(row, "created_at"),
  };
}

export function createProjectKnowledge(
  options: { url?: string; key?: string } | string | undefined
): ProjectKnowledge | null {
  const url = typeof options === "string" ? undefined : options?.url?.trim();
  const key = typeof options === "string" ? undefined : options?.key?.trim();
  if (!url || !key) return null;
  const base = `${url.replace(/\/+$/, "")}/rest/v1`;
  const headers: Record<string, string> = {
    apikey: key,
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
  };
  // biome-ignore lint/suspicious/noExplicitAny: PostgREST rows; every caller checks their shape.
  const req = async (path: string, init: RequestInit = {}): Promise<any> => {
    const res = await fetch(`${base}${path}`, {
      ...init,
      headers: { ...headers, ...((init.headers as Record<string, string> | undefined) ?? {}) },
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`Supabase ${res.status}: ${text.slice(0, 200)}`);
    }
    if (res.status === 204) return null;
    const txt = await res.text();
    return txt ? JSON.parse(txt) : null;
  };
  const enc = encodeURIComponent;
  const filtre = (workspaceId: string, projectId: string) =>
    `workspace_id=eq.${enc(workspaceId)}&project_id=eq.${enc(projectId)}`;

  return {
    configured: true,

    async ping() {
      try {
        await req("/pc_project_sources?select=id&limit=1");
        return true;
      } catch {
        return false;
      }
    },

    async createSource(input) {
      const id = `src_${uuid().replaceAll("-", "").slice(0, 20)}`;
      const created = await req("/pc_project_sources", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({
          id,
          workspace_id: input.workspaceId,
          project_id: input.projectId,
          name: input.name,
          kind: input.kind,
          ref: input.ref ?? null,
          file_count: input.files.length,
        }),
      });
      const row = Array.isArray(created) ? created[0] : created;
      if (!row) throw new Error("Supabase n'a pas rendu la source créée");

      if (input.files.length > 0) {
        const files = input.files.map((file) => ({
          id: `fil_${uuid().replaceAll("-", "").slice(0, 20)}`,
          source_id: id,
          workspace_id: input.workspaceId,
          project_id: input.projectId,
          path: file.path,
          language: file.language,
          size: file.content.length,
          sha256: file.sha256,
          content: file.content,
        }));
        const batch = 100;
        for (let i = 0; i < files.length; i += batch) {
          await req("/pc_project_files", {
            method: "POST",
            body: JSON.stringify(files.slice(i, i + batch)),
          });
        }
      }

      return sourceFrom(row);
    },

    async listSources(workspaceId, projectId) {
      const rows = await req(
        `/pc_project_sources?${filtre(workspaceId, projectId)}&select=*&order=created_at.desc`
      );
      return (Array.isArray(rows) ? rows : []).map((row) => sourceFrom(row));
    },

    async deleteSource(workspaceId, projectId, sourceId) {
      const rows = await req(
        `/pc_project_sources?id=eq.${enc(sourceId)}&${filtre(workspaceId, projectId)}`,
        { method: "DELETE", headers: { Prefer: "return=representation" } }
      );
      return Array.isArray(rows) && rows.length > 0;
    },

    async deleteWorkspace(workspaceId) {
      for (const table of ["pc_ai_audits", "pc_project_files", "pc_project_sources"]) {
        await req(`/${table}?workspace_id=eq.${enc(workspaceId)}`, { method: "DELETE" });
      }
    },

    async listFiles(workspaceId, projectId, sourceId) {
      const rows = await req(
        `/pc_project_files?${filtre(workspaceId, projectId)}&source_id=eq.${enc(sourceId)}&select=id,path,language,size,sha256&order=path.asc`
      );
      return (Array.isArray(rows) ? rows : []).map((row) => ({
        id: str(row, "id"),
        path: str(row, "path"),
        language: nullable(row, "language"),
        size: number(row, "size"),
        sha256: str(row, "sha256"),
      }));
    },

    async readFile(workspaceId, projectId, sourceId, path) {
      const rows = await req(
        `/pc_project_files?${filtre(workspaceId, projectId)}&source_id=eq.${enc(sourceId)}&path=eq.${enc(path)}&select=path,content&limit=1`
      );
      const row = Array.isArray(rows) ? rows[0] : null;
      return row ? { path: str(row, "path"), content: str(row, "content") } : null;
    },

    async readFiles(workspaceId, projectId, sourceId) {
      const rows = await req(
        `/pc_project_files?${filtre(workspaceId, projectId)}&source_id=eq.${enc(sourceId)}&select=path,content&order=path.asc`
      );
      return (Array.isArray(rows) ? rows : []).map((row) => ({
        path: str(row, "path"),
        content: str(row, "content"),
      }));
    },

    async createAudit(input) {
      const id = `aia_${uuid().replaceAll("-", "").slice(0, 20)}`;
      const created = await req("/pc_ai_audits", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({
          id,
          workspace_id: input.workspaceId,
          project_id: input.projectId,
          source_id: input.sourceId,
          scope: input.scope,
          mode: input.mode,
          status: input.status,
          score: input.score ?? null,
          summary: input.summary ?? null,
          model: input.model ?? null,
          provider: input.provider ?? null,
          files_analyzed: input.filesAnalyzed,
          findings: input.findings ?? [],
          error: input.error ?? null,
        }),
      });
      const row = Array.isArray(created) ? created[0] : created;
      if (!row) throw new Error("Supabase n'a pas rendu l'audit créé");
      const files = input.files ?? [];
      if (files.length > 0) {
        const payload = files.map((file) => ({
          id: `fia_${uuid().replaceAll("-", "").slice(0, 20)}`,
          audit_id: id,
          workspace_id: input.workspaceId,
          project_id: input.projectId,
          path: file.path,
          score: file.score,
          summary: file.summary,
          status: file.status,
          findings: file.findings,
          error: file.error,
          oversized: file.oversized,
        }));
        const batch = 100;
        for (let i = 0; i < payload.length; i += batch) {
          await req("/pc_ai_audit_files", {
            method: "POST",
            body: JSON.stringify(payload.slice(i, i + batch)),
          });
        }
      }
      return { ...auditFrom(row), files };
    },

    async listAudits(workspaceId, projectId, limit = 20) {
      const max = Math.min(100, Math.max(1, limit));
      const rows = await req(
        `/pc_ai_audits?${filtre(workspaceId, projectId)}&select=*&order=created_at.desc&limit=${max}`
      );
      const audits = (Array.isArray(rows) ? rows : []).map((row) => auditFrom(row));
      if (audits.length === 0) return audits;
      const fileRows = await req(
        `/pc_ai_audit_files?${filtre(workspaceId, projectId)}&select=*&order=created_at.asc,path.asc`
      );
      const filesByAudit = new Map<string, ProjectAuditFileResult[]>();
      for (const row of Array.isArray(fileRows) ? fileRows : []) {
        const auditId = str(row, "audit_id");
        const list = filesByAudit.get(auditId) ?? [];
        list.push(fileFrom(row));
        filesByAudit.set(auditId, list);
      }
      return audits.map((audit) => ({ ...audit, files: filesByAudit.get(audit.id) ?? [] }));
    },

    async metrics(workspaceId, projectId) {
      const [sourcesRows, filesRows, auditRows] = await Promise.all([
        req(`/pc_project_sources?${filtre(workspaceId, projectId)}&select=id`),
        req(`/pc_project_files?${filtre(workspaceId, projectId)}&select=id`),
        req(
          `/pc_ai_audits?${filtre(workspaceId, projectId)}&select=id,score,scope,created_at,status,findings`
        ),
      ]);
      const audits: Row[] = Array.isArray(auditRows) ? auditRows : [];
      const done = audits.filter(
        (a) => str(a, "status") === "done" && a.score !== null && a.score !== undefined
      );
      const scores = done.map((a) => number(a, "score"));
      const parSeverite = new Map<string, number>();
      for (const audit of audits) {
        const findings = Array.isArray(audit.findings) ? audit.findings : [];
        for (const f of findings) {
          const sev = String((f as { severity?: unknown })?.severity ?? "unknown");
          parSeverite.set(sev, (parSeverite.get(sev) ?? 0) + 1);
        }
      }
      return {
        sources: Array.isArray(sourcesRows) ? sourcesRows.length : 0,
        files: Array.isArray(filesRows) ? filesRows.length : 0,
        audits: audits.length,
        averageScore:
          scores.length > 0 ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null,
        findingsBySeverity: [...parSeverite.entries()]
          .map(([severity, count]) => ({ severity, count }))
          .sort((a, b) => b.count - a.count),
        scoreTrend: [...done]
          .sort((a, b) => str(a, "created_at").localeCompare(str(b, "created_at")))
          .slice(0, 30)
          .map((a) => ({
            id: str(a, "id"),
            createdAt: str(a, "created_at"),
            score: number(a, "score"),
            scope: str(a, "scope"),
          })),
      };
    },
  };
}
