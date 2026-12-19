import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { migrate } from "../src/db/d1.js";
import { migrationFiles, NodeSqliteDatabase } from "../src/db/node-sqlite.js";
import { parseRepository, writablePath } from "../src/github.js";
import type { Services } from "../src/http/services.js";

/**
 * GitHub, connected to a workspace, and the assistant fixing a project through it.
 *
 * GitHub itself is a fake here (what it really answers stays unproven without an account):
 * the fake records every write, so the tests can say what the assistant changed, and above
 * all what it never touched.
 */

const TOKEN = "github_pat_0123456789abcdefghijklmnop";
const ENV = {
  NODE_ENV: "test",
  WEB_ORIGIN: "http://localhost:5173",
  API_ORIGIN: "http://localhost:8787",
  AI_KEYS_SECRET: "0123456789abcdef0123456789abcdef",
};

interface Write {
  method: string;
  path: string;
  body: Record<string, unknown>;
}

function fakeGitHub() {
  const writes: Write[] = [];
  const handle = async (url: URL, init: RequestInit = {}): Promise<Response> => {
    const method = (init.method ?? "GET").toUpperCase();
    const auth = new Headers(init.headers).get("authorization");
    if (auth !== `Bearer ${TOKEN}`)
      return Response.json({ message: "Bad credentials" }, { status: 401 });
    const path = url.pathname;
    const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    if (method !== "GET") writes.push({ method, path, body });
    if (path === "/user") return Response.json({ login: "ada-dev" });
    if (path === "/repos/acme/readonly") {
      return Response.json({
        full_name: "acme/readonly",
        default_branch: "main",
        permissions: { push: false },
      });
    }
    if (path === "/repos/acme/shop") {
      return Response.json({
        full_name: "acme/shop",
        default_branch: "main",
        private: true,
        permissions: { push: true },
      });
    }
    if (path === "/repos/acme/shop/git/trees/main") {
      return Response.json({
        tree: [
          { path: "src/app.js", type: "blob", size: 31 },
          { path: "src", type: "tree" },
        ],
      });
    }
    if (path === "/repos/acme/shop/contents/src/app.js") {
      return Response.json({
        type: "file",
        encoding: "base64",
        size: 31,
        content: Buffer.from("document.write(location.hash);\n").toString("base64"),
      });
    }
    if (path === "/repos/acme/shop/git/ref/heads/main")
      return Response.json({ object: { sha: "c0" } });
    if (path === "/repos/acme/shop/git/commits/c0") return Response.json({ tree: { sha: "t0" } });
    if (path === "/repos/acme/shop/git/trees" && method === "POST")
      return Response.json({ sha: "t1" });
    if (path === "/repos/acme/shop/git/commits" && method === "POST")
      return Response.json({ sha: "c1" });
    if (path === "/repos/acme/shop/git/refs" && method === "POST")
      return Response.json({}, { status: 201 });
    if (path === "/repos/acme/shop/pulls" && method === "POST") {
      return Response.json(
        { number: 7, html_url: "https://github.com/acme/shop/pull/7" },
        { status: 201 }
      );
    }
    return Response.json({ message: "Not Found" }, { status: 404 });
  };
  return { writes, handle };
}

// ------------------------------------------------------------------ fake model

type Reply = { status: number; body: Record<string, unknown> };
const model: { calls: number; respond: (attempt: number, body: Record<string, unknown>) => Reply } =
  {
    calls: 0,
    respond: () => answer("rien"),
  };
const toolCall = (name: string, args: unknown): Reply => ({
  status: 200,
  body: {
    choices: [
      {
        message: {
          role: "assistant",
          content: null,
          tool_calls: [
            {
              id: `call_${name}`,
              type: "function",
              function: { name, arguments: JSON.stringify(args) },
            },
          ],
        },
      },
    ],
  },
});
const answer = (text: string): Reply => ({
  status: 200,
  body: { choices: [{ message: { role: "assistant", content: text } }] },
});

async function startModel(): Promise<{ base: string; close: () => void }> {
  const server = createServer((req, res) => {
    if ((req.url ?? "").endsWith("/models")) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ data: [{ id: "test-model" }] }));
      return;
    }
    let raw = "";
    req.on("data", (chunk: Buffer) => {
      raw += String(chunk);
    });
    req.on("end", () => {
      model.calls += 1;
      const reply = model.respond(model.calls, JSON.parse(raw) as Record<string, unknown>);
      res.writeHead(reply.status, { "content-type": "application/json" });
      res.end(JSON.stringify(reply.body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    base: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
    close: () => server.close(),
  };
}

// --------------------------------------------------------------------- harness

let services: Services;
let request: (path: string, init?: RequestInit & { cookie?: string }) => Promise<Response>;
let github: ReturnType<typeof fakeGitHub>;
let modelServer: { base: string; close: () => void };

beforeEach(async () => {
  github = fakeGitHub();
  const realFetch = globalThis.fetch;
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    return url.hostname === "api.github.com" ? github.handle(url, init) : realFetch(input, init);
  });
  const db = NodeSqliteDatabase.open(":memory:");
  await migrate(db, migrationFiles());
  const built = createApp({ db, env: ENV });
  services = built.services;
  request = async (path, init = {}) => {
    const headers = new Headers(init.headers);
    if (init.cookie) headers.set("cookie", init.cookie);
    if (init.body && !headers.has("content-type")) headers.set("content-type", "application/json");
    return built.app.request(path, { ...init, headers });
  };
  model.calls = 0;
  modelServer = await startModel();
});

afterEach(() => {
  vi.unstubAllGlobals();
  modelServer.close();
});

async function signUp(email: string) {
  const response = await request("/api/auth/sign-up/email", {
    method: "POST",
    body: JSON.stringify({ email, password: "correct horse battery", name: "Owner" }),
  });
  expect(response.status).toBe(201);
  const body = (await response.json()) as { workspace: { id: string } };
  return {
    cookie: (response.headers.get("set-cookie") ?? "").split(";")[0] ?? "",
    workspaceId: body.workspace.id,
  };
}

async function project(cookie: string, workspaceId: string) {
  const created = await request("/api/v1/projects", {
    method: "POST",
    cookie,
    body: JSON.stringify({
      workspaceId,
      name: "Shop",
      baseUrl: "https://shop.example",
      environment: "staging",
    }),
  });
  return ((await created.json()) as { project: { id: string } }).project.id;
}

const connect = (cookie: string, workspaceId: string, token = TOKEN) =>
  request(`/api/v1/workspaces/${workspaceId}/github`, {
    method: "PUT",
    cookie,
    body: JSON.stringify({ token }),
  });

const link = (cookie: string, workspaceId: string, projectId: string, url: string) =>
  request(`/api/v1/workspaces/${workspaceId}/projects/${projectId}/repository`, {
    method: "PUT",
    cookie,
    body: JSON.stringify({ url }),
  });

// ------------------------------------------------------------------------ tests

describe("the addresses and paths the assistant may use", () => {
  it("reads a GitHub repository from its usual forms only", () => {
    expect(parseRepository("https://github.com/acme/shop")).toEqual({
      owner: "acme",
      repo: "shop",
    });
    expect(parseRepository("git@github.com:acme/shop.git")).toEqual({
      owner: "acme",
      repo: "shop",
    });
    expect(parseRepository("acme/shop")).toEqual({ owner: "acme", repo: "shop" });
    expect(parseRepository("https://evil.example/acme/shop")).toBeNull();
    expect(parseRepository("http://github.com/acme/shop")).toBeNull();
  });

  it("never writes outside the repository, in .git, or in the workflows", () => {
    expect(writablePath("src/app.js")).toBe("src/app.js");
    for (const path of ["../x", "/etc/passwd", ".git/config", ".github/workflows/ci.yml", "a//b"]) {
      expect(writablePath(path), path).toBeNull();
    }
  });
});

describe("GitHub connected to a workspace", () => {
  it("keeps the token encrypted and never sends it back", async () => {
    const { cookie, workspaceId } = await signUp("gh-owner@example.com");
    expect((await connect(cookie, workspaceId, "github_pat_wrong_wrong_wrong_wrong")).status).toBe(
      409
    );
    const connected = await connect(cookie, workspaceId);
    expect(connected.status).toBe(200);
    expect(await connected.json()).toMatchObject({ connected: true, login: "ada-dev" });

    const status = await request(`/api/v1/workspaces/${workspaceId}/github`, { cookie });
    const text = await status.text();
    expect(JSON.parse(text)).toMatchObject({ connected: true, login: "ada-dev", method: "token" });
    expect(text).not.toContain(TOKEN);
    const row = await services.db
      .prepare("SELECT token_cipher FROM github_connections WHERE workspace_id = ?")
      .bind(workspaceId)
      .first<{ token_cipher: string }>();
    expect(row?.token_cipher).toMatch(/^v1\./);
    expect(row?.token_cipher).not.toContain(TOKEN);
  });

  it("is invisible to another workspace", async () => {
    const owner = await signUp("gh-a@example.com");
    const stranger = await signUp("gh-b@example.com");
    await connect(owner.cookie, owner.workspaceId);
    const peek = await request(`/api/v1/workspaces/${owner.workspaceId}/github`, {
      cookie: stranger.cookie,
    });
    expect(peek.status).toBe(404);
    const steal = await request(`/api/v1/workspaces/${owner.workspaceId}/github`, {
      method: "DELETE",
      cookie: stranger.cookie,
    });
    expect(steal.status).toBe(404);
  });

  it("links a project only to a repository the account can write to", async () => {
    const { cookie, workspaceId } = await signUp("gh-link@example.com");
    const projectId = await project(cookie, workspaceId);
    expect(
      (await link(cookie, workspaceId, projectId, "https://github.com/acme/shop")).status
    ).toBe(409);
    await connect(cookie, workspaceId);
    expect(
      (await link(cookie, workspaceId, projectId, "https://github.com/acme/readonly")).status
    ).toBe(403);
    expect(
      (await link(cookie, workspaceId, projectId, "https://example.com/acme/shop")).status
    ).toBe(400);
    const linked = await link(cookie, workspaceId, projectId, "https://github.com/acme/shop");
    expect(await linked.json()).toMatchObject({
      repository: { owner: "acme", repo: "shop", defaultBranch: "main" },
    });
  });
});

describe("the assistant fixing a linked project", () => {
  it("reads the code, then proposes the fix as a pull request on a new branch", async () => {
    const { cookie, workspaceId } = await signUp("gh-fix@example.com");
    const projectId = await project(cookie, workspaceId);
    await connect(cookie, workspaceId);
    await link(cookie, workspaceId, projectId, "acme/shop");
    const profile = await request("/api/v1/ai/profile", {
      method: "PUT",
      cookie,
      body: JSON.stringify({
        providerId: "custom",
        baseUrl: modelServer.base,
        model: "test-model",
        apiKey: "sk-test-github-1234",
      }),
    });
    expect(profile.status).toBe(200);

    const fix = { path: "src/app.js", content: "document.body.textContent = location.hash;\n" };
    model.respond = (attempt) => {
      if (attempt === 1) return toolCall("project_code_read", { projectId });
      if (attempt === 2) return toolCall("project_code_read", { projectId, path: "src/app.js" });
      // Without confirmation, nothing leaves.
      if (attempt === 3) {
        return toolCall("project_code_change", {
          projectId,
          title: "Fix XSS",
          summary: "s",
          files: [fix],
          confirm: false,
        });
      }
      // A workflow is a person's decision: refused before GitHub is called.
      if (attempt === 4) {
        return toolCall("project_code_change", {
          projectId,
          title: "Fix XSS",
          summary: "s",
          files: [{ path: ".github/workflows/ci.yml", content: "on: push" }],
          confirm: true,
        });
      }
      if (attempt === 5) {
        return toolCall("project_code_change", {
          projectId,
          title: "Échapper le fragment d'URL",
          summary: "document.write recevait location.hash.",
          files: [fix],
          confirm: true,
        });
      }
      return answer("Correction proposée.");
    };

    const chat = await request("/api/v1/ai/chat", {
      method: "POST",
      cookie,
      body: JSON.stringify({
        workspaceId,
        message: "Corrige la faille XSS du projet Shop.",
        effort: "deep",
      }),
    });
    expect(chat.status).toBe(200);
    const body = (await chat.json()) as { trace: { tool: string; summary: string }[] };
    expect(body.trace.map((step) => step.tool)).toEqual([
      "project_code_read",
      "project_code_read",
      "project_code_change",
      "project_code_change",
      "project_code_change",
    ]);
    expect(body.trace[0]?.summary).toContain("1 fichier");
    expect(body.trace[2]?.summary).toBe("not confirmed");
    expect(body.trace[3]?.summary).toMatch(/cannot be written/);
    expect(body.trace[4]?.summary).toBe("pull request #7 ouverte");

    // What reached GitHub: one tree, one commit, one NEW branch, one pull request into main.
    expect(github.writes.map((write) => `${write.method} ${write.path}`)).toEqual([
      "POST /repos/acme/shop/git/trees",
      "POST /repos/acme/shop/git/commits",
      "POST /repos/acme/shop/git/refs",
      "POST /repos/acme/shop/pulls",
    ]);
    const ref = String(github.writes[2]?.body.ref);
    expect(ref).toMatch(/^refs\/heads\/proofcore\/echapper-le-fragment-d-url-[0-9a-f]{6}$/);
    expect(github.writes[3]?.body).toMatchObject({
      base: "main",
      head: ref.replace("refs/heads/", ""),
    });
    expect(github.writes[1]?.body).toMatchObject({ parents: ["c0"] });

    const listed = await request(
      `/api/v1/workspaces/${workspaceId}/projects/${projectId}/repository`,
      { cookie }
    );
    expect(await listed.json()).toMatchObject({
      changes: [{ number: 7, url: "https://github.com/acme/shop/pull/7", files: 1 }],
    });
  });
});
