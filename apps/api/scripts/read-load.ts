import { spawn } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { Agent, request } from "undici";
import { createApp } from "../src/app.js";
import { migrate } from "../src/db/d1.js";
import { migrationFiles, NodeSqliteDatabase } from "../src/db/node-sqlite.js";

/**
 * Requests per second of the light read paths, over real HTTP.
 *
 * The server runs in a child process, the generator here. Both share this machine's
 * processors, so every figure is a lower bound for the server and says nothing about
 * Cloudflare or about 500,000 people.
 *
 * Usage, from apps/api:
 *   node --experimental-sqlite --import tsx scripts/read-load.ts
 *
 * Env: LOAD_SECONDS=4 per class, LOAD_CONNECTIONS=32.
 */

const seconds = Number(process.env.LOAD_SECONDS ?? 4);
const connections = Number(process.env.LOAD_CONNECTIONS ?? 32);
const self = fileURLToPath(import.meta.url);

if (process.env.LOAD_ROLE === "server") {
  const db = NodeSqliteDatabase.open(process.env.LOAD_DB as string);
  await migrate(db, migrationFiles());
  const { app } = createApp({
    db,
    env: { NODE_ENV: "test", WEB_ORIGIN: "http://localhost:5173" },
  });
  // Port 0: never collides with a development stack that is already running.
  serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" }, (info) => {
    process.send?.({ port: info.port });
  });
} else {
  const root = join(dirname(self), "..", "..", "..");
  const dbPath = join(root, ".tmp", "bench", `read-load-${process.pid}.db`);
  mkdirSync(dirname(dbPath), { recursive: true });
  const child = spawn(
    process.execPath,
    ["--experimental-sqlite", "--no-warnings", "--import", "tsx", self],
    {
      env: { ...process.env, LOAD_ROLE: "server", LOAD_DB: dbPath },
      stdio: ["ignore", "ignore", "inherit", "ipc"],
    }
  );
  try {
    const port = await new Promise<number>((resolve, reject) => {
      child.once("message", (message) => resolve((message as { port: number }).port));
      child.once("exit", (code) => reject(new Error(`server exited with ${code}`)));
    });
    const base = `http://127.0.0.1:${port}`;

    const signUp = await fetch(`${base}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: "load@example.test",
        password: "correct horse battery",
        name: "Load",
        workspace: "Load",
      }),
    });
    if (signUp.status !== 201) throw new Error(`sign-up answered ${signUp.status}`);
    const cookie = signUp.headers.get("set-cookie")?.split(";")[0] ?? "";
    const { workspace } = (await signUp.json()) as { workspace: { id: string } };
    const etag = (await fetch(`${base}/api/v1/controls`)).headers.get("etag");

    const classes: { name: string; path: string; headers: Record<string, string> }[] = [
      { name: "health", path: "/health", headers: {} },
      { name: "public catalogue, 200", path: "/api/v1/controls", headers: {} },
      ...(etag
        ? [
            {
              name: "public catalogue, revalidation",
              path: "/api/v1/controls",
              headers: { "if-none-match": etag },
            },
          ]
        : []),
      {
        name: "signed-in read (findings page)",
        path: `/api/v1/findings?workspaceId=${workspace.id}`,
        headers: { cookie },
      },
    ];

    const agent = new Agent({ connections, pipelining: 1 });
    const results = [];
    for (const target of classes) {
      const latencies: number[] = [];
      const statuses: Record<string, number> = {};
      let bytes = 0;
      const started = performance.now();
      const until = started + seconds * 1000;
      await Promise.all(
        Array.from({ length: connections }, async () => {
          while (performance.now() < until) {
            const sent = performance.now();
            const response = await request(`${base}${target.path}`, {
              dispatcher: agent,
              headers: target.headers,
            });
            bytes += (await response.body.arrayBuffer()).byteLength;
            latencies.push(performance.now() - sent);
            statuses[response.statusCode] = (statuses[response.statusCode] ?? 0) + 1;
          }
        })
      );
      const elapsed = (performance.now() - started) / 1000;
      latencies.sort((a, b) => a - b);
      const at = (q: number) =>
        Number((latencies[Math.floor(q * (latencies.length - 1))] ?? 0).toFixed(1));
      results.push({
        class: target.name,
        requestsPerSecond: Math.round(latencies.length / elapsed),
        p50ms: at(0.5),
        p95ms: at(0.95),
        bytesPerResponse: Math.round(bytes / Math.max(1, latencies.length)),
        statuses,
      });
    }
    await agent.close();
    console.log(JSON.stringify({ connections, seconds, results }, null, 2));
  } finally {
    child.kill();
    for (const suffix of ["", "-wal", "-shm"]) rmSync(`${dbPath}${suffix}`, { force: true });
  }
}
