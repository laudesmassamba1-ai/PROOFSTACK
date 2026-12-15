import { readFileSync } from "node:fs";
import { BrowserManager, type BrowserPage, browsers } from "@proofcore/adapter-browser";
import { ProofCoreError, shortId } from "@proofcore/core";
import {
  AGENT_VIEWPORT,
  type AgentAction,
  type AgentController,
  type AgentView,
  type BrowserAgent,
  SNAPSHOT_SCRIPT,
} from "./browser-agent.js";

/**
 * The same browser tool on the Node server, driving the machine's Chromium over CDP.
 *
 * Sessions are process-local and expire after ten idle minutes: the local server is a
 * single process, and a forgotten tab should not hold a Chromium page forever.
 */
const IDLE_MS = 10 * 60_000;

interface LocalSession {
  page: BrowserPage;
  pageId: string;
  userId: string;
  lastUsed: number;
  controller: AgentController;
  manager: BrowserManager;
  engine: "local-chromium" | "desktop-native";
}

export function createLocalBrowserAgent(): BrowserAgent {
  const sessions = new Map<string, LocalSession>();
  // The desktop's native browser is a different Chromium from the one this server may
  // launch for itself. It gets its own manager so attaching never creates a tab and the
  // person's page is detached, not closed, when the assistant is done.
  const native = new BrowserManager();

  const nativeEndpoint = (): string | null => {
    const file = process.env.PROOFCORE_NATIVE_CDP_FILE;
    if (!file) return null;
    try {
      const port = readFileSync(file, "utf8").split(/\r?\n/)[0]?.trim();
      return port && /^\d+$/.test(port) ? `http://127.0.0.1:${port}` : null;
    } catch {
      return null;
    }
  };

  const reap = () => {
    const now = Date.now();
    for (const [id, session] of sessions) {
      if (now - session.lastUsed > IDLE_MS) {
        sessions.delete(id);
        void session.manager.close(session.pageId).catch(() => undefined);
      }
    }
  };

  const nativeTab = async (wanted: string): Promise<string | null> => {
    const base = process.env.PROOFCORE_NATIVE_BRIDGE_URL;
    const token = process.env.PROOFCORE_NATIVE_BRIDGE_TOKEN;
    if (!base || !token) return null;
    const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
    const readState = async () => {
      const response = await fetch(`${base}/browser/state`, { headers });
      if (!response.ok) return null;
      return (await response.json()) as {
        activeTabId?: string | null;
        tabs?: { id: string; url: string }[];
      };
    };
    const active = (state: Awaited<ReturnType<typeof readState>>) => {
      const tabs = state?.tabs ?? [];
      return tabs.find((tab) => tab.id === state?.activeTabId) ?? tabs[0] ?? null;
    };
    let tab = active(await readState().catch(() => null));
    if (!tab) {
      // No native tab yet: ask Electron to open one. The interface is notified and shows
      // the panel, so the assistant is not driving an invisible page.
      await fetch(`${base}/browser/open`, {
        method: "POST",
        headers,
        body: JSON.stringify({ url: wanted }),
      }).catch(() => undefined);
      for (let attempt = 0; attempt < 25 && !tab; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 120));
        tab = active(await readState().catch(() => null));
      }
    }
    return tab?.url ?? null;
  };

  const owned = (userId: string, id: string): LocalSession => {
    reap();
    const session = sessions.get(id);
    if (!session || session.userId !== userId) {
      throw new ProofCoreError({
        message: "Browser session not found. Open the page again with browser_open.",
        category: "VALIDATION",
        code: "browser_session_not_found",
      });
    }
    session.lastUsed = Date.now();
    return session;
  };

  const view = async (session: LocalSession, sessionId: string): Promise<AgentView> => {
    const raw = await session.page.evaluateScript(SNAPSHOT_SCRIPT);
    const shot = await session.page.screenshot({ format: "jpeg", quality: 60 });
    return {
      sessionId,
      url: String((raw as { url?: string }).url ?? session.page.url),
      title: String((raw as { title?: string }).title ?? "").slice(0, 300),
      text: String((raw as { text?: string }).text ?? "").slice(0, 6_000),
      elements: ((raw as { elements?: AgentView["elements"] }).elements ?? []).slice(0, 80),
      screenshot: `data:${shot.mimeType};base64,${shot.data.toString("base64")}`,
      engine: session.engine,
      controller: session.controller,
    };
  };

  return {
    async open({ userId, url, controller }) {
      reap();
      const owner = controller ?? "ai";
      const endpoint = nativeEndpoint();
      if (endpoint) {
        // The desktop's native browser is already a real Chromium. Attaching to its tab
        // means the assistant sees exactly what the person sees, with their cookies and
        // their input, instead of driving a second invisible window.
        try {
          const matchUrl = await nativeTab(url);
          if (!matchUrl) throw new Error("no native tab");
          const attached = await native.attach({ endpoint, url, matchUrl });
          const sessionId = `bas_${shortId(18)}`;
          const session: LocalSession = {
            page: attached.page,
            pageId: attached.id,
            userId,
            lastUsed: Date.now(),
            controller: owner,
            manager: native,
            engine: "desktop-native",
          };
          sessions.set(sessionId, session);
          return view(session, sessionId);
        } catch {
          // No native tab is open yet (the panel was never shown) or the page is gone.
          // The local Chromium below keeps the tool useful instead of failing the task.
        }
      }
      const opened = await browsers.open({
        url,
        // Cookies and storage of their own: one server serves many people, and what one of
        // them signs in to must never be open for the next.
        isolated: true,
        width: AGENT_VIEWPORT.width,
        height: AGENT_VIEWPORT.height,
      });
      const sessionId = `bas_${shortId(18)}`;
      const session: LocalSession = {
        page: opened.page,
        pageId: opened.id,
        userId,
        lastUsed: Date.now(),
        controller: owner,
        manager: browsers,
        engine: "local-chromium",
      };
      sessions.set(sessionId, session);
      return view(session, sessionId);
    },

    async act({ userId, sessionId, action, actor }) {
      const session = owned(userId, sessionId);
      const who = actor ?? "ai";
      if (who === "ai" && session.controller === "user") {
        throw new ProofCoreError({
          message:
            "The person took control of this browser. Wait for them to hand it back to the assistant, or ask them to do it.",
          category: "VALIDATION",
          code: "browser_control_user",
        });
      }
      if (who === "user") session.controller = "user";
      await applyLocalAction(session.page, action);
      return view(session, sessionId);
    },

    async read({ userId, sessionId }) {
      return view(owned(userId, sessionId), sessionId);
    },

    async control({ userId, sessionId, controller }) {
      const session = owned(userId, sessionId);
      session.controller = controller;
    },

    async close({ userId, sessionId }) {
      const session = sessions.get(sessionId);
      if (!session || session.userId !== userId) return;
      sessions.delete(sessionId);
      await session.manager.close(session.pageId).catch(() => undefined);
    },
  };
}

async function applyLocalAction(page: BrowserPage, action: AgentAction): Promise<void> {
  switch (action.kind) {
    case "navigate":
      await page.navigate(action.url, { settle: true });
      return;
    case "click":
      if (action.selector) await page.click({ selector: action.selector });
      else if (typeof action.x === "number" && typeof action.y === "number") {
        await page.click({ x: action.x, y: action.y });
      } else {
        throw new ProofCoreError({
          message: "A click needs a selector or a point.",
          category: "VALIDATION",
          code: "browser_click_target",
        });
      }
      return;
    case "type":
      await page.type(action.selector ? { selector: action.selector } : undefined, action.text, {
        submit: action.submit,
      });
      return;
    case "press":
      await page.press(action.key);
      return;
    case "scroll":
      await page.scroll({ dy: action.dy });
      return;
    case "back":
      await page.goBack();
      return;
    case "forward":
      await page.goForward();
      return;
    case "reload":
      await page.reload();
  }
}
