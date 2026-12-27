import {
  Bell,
  Boxes,
  ChevronDown,
  CloudOff,
  Command,
  Compass,
  CreditCard,
  FolderKanban,
  LogOut,
  Menu,
  MessageSquareText,
  RotateCw,
  ScanLine,
  Search,
  Settings as SettingsIcon,
  ShieldCheck,
  SlidersHorizontal,
  Terminal,
  TrendingUp,
  Wifi,
  X,
} from "lucide-react";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  ViewTransition,
} from "react";
import { Navigate, NavLink, Outlet, useLocation, useNavigate } from "react-router";
import {
  AppSidebar,
  NAV_ACCOUNT,
  NAV_TOOLS,
  NAV_WORK,
  type NavEntry,
} from "../components/app/AppSidebar.js";
import { AssistantPanel } from "../components/app/AssistantPanel.js";
import { CookieConsent } from "../components/app/CookieConsent.js";
import { DesktopTools } from "../components/app/DesktopTools.js";
import { InvitationBanner } from "../components/app/InvitationBanner.js";
import { WindowControls } from "../components/app/WindowControls.js";
import { Wordmark } from "../components/brand/Logo.js";
import { LogoMotion } from "../components/brand/LogoMotion.js";
import { ModuleShape } from "../components/brand/ModuleShape.js";
import { useI18n } from "../i18n/index.js";
import { API_BASE, apiFetch } from "../lib/api.js";
import { onAssistantRequest, openAssistant } from "../lib/assistant.js";
import { addressIn, fold } from "../lib/commandQuery.js";
import { ALL_MODULES, MODULE_COPY, scanPath } from "../lib/modules.js";
import { useAppTitle } from "../lib/page-meta.js";
import { initReveals, teardownReveals } from "../lib/reveal.js";
import { useSession } from "../lib/session.js";
import { installShellMotion, openedByKey } from "../lib/shell-motion.js";
import { useReconnectNotice } from "../lib/useReconnectNotice.js";

interface ShellProject {
  id: string;
  name: string;
}

interface CommandEntry {
  label: string;
  group: "actions" | "routes" | "projects";
  to: string;
  icon: ReactNode;
  /** An action that is not a screen to open. */
  run?: () => void;
}

/**
 * Authenticated shell.
 *
 * The workspace is a paper instrument inside a bordered frame; the dock is its
 * physical index — a black plate whose tiles grow under the pointer. Three honest
 * session states remain: loading, signed out (redirect preserving the destination),
 * and API unreachable with retry.
 */
/** The shortcut as it is printed on this keyboard. */
const SEARCH_KEY = /Mac|iPhone|iPad/.test(navigator.userAgent) ? "⌘K" : "Ctrl K";

/** The logo builds itself once per visit; on every later page load it is simply there. */
const firstLook = (() => {
  try {
    const seen = sessionStorage.getItem("proofcore.logo") !== null;
    sessionStorage.setItem("proofcore.logo", "1");
    return !seen;
  } catch {
    return false;
  }
})();

export function AppLayout() {
  const session = useSession();
  const { locale, t } = useI18n();
  const location = useLocation();
  const navigate = useNavigate();
  const showReconnected = useReconnectNotice(session.offline);
  const [projects, setProjects] = useState<ShellProject[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [chatImmersive, setChatImmersive] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const closeAssistant = useCallback(() => setAssistantOpen(false), []);
  useEffect(() => onAssistantRequest(() => setAssistantOpen(true)), []);
  // The conversation fills the window. The local console is an ordinary page beside it.
  const chatScreen = /^\/app\/ai\/?$/.test(location.pathname);
  // The welcome has no menus. Known from the address, so nothing moves once it is loaded.
  const bare = /^\/app\/onboarding\/?$/.test(location.pathname);
  const paletteRef = useRef<HTMLDialogElement>(null);
  const paletteInputRef = useRef<HTMLInputElement>(null);
  const mobileRef = useRef<HTMLDivElement>(null);
  const accountRef = useRef<HTMLDivElement>(null);

  // The local engine can open a native tab before the panel exists (the assistant started
  // browsing from another page). Bring the person to the chat and let its panel attach to
  // that tab, instead of driving a hidden page.
  useEffect(() => {
    const api = (
      window as {
        proofcoreDesktop?: {
          browser?: {
            onAutoOpen?: (callback: (payload: { tabId?: string }) => void) => () => void;
          };
        };
      }
    ).proofcoreDesktop?.browser;
    if (!api?.onAutoOpen) return;
    return api.onAutoOpen((payload) => {
      const params = new URLSearchParams({ browser: "1" });
      if (payload.tabId) params.set("tab", payload.tabId);
      navigate(`/app/ai?${params.toString()}`);
    });
  }, [navigate]);

  useEffect(() => {
    // Read through a local so `noUncheckedIndexedAccess` is satisfied honestly: an empty
    // list has nothing to select, and we do nothing rather than assert a value exists.
    const first = session.workspaces[0];
    if (session.status === "ready" && !session.workspaceId && first) {
      session.setWorkspaceId(first.id);
    }
  }, [session.status, session.workspaceId, session.workspaces, session.setWorkspaceId]);

  useEffect(() => {
    if (!session.workspaceId) {
      setProjects([]);
      return;
    }
    let alive = true;
    void apiFetch<{ items: ShellProject[] }>(`/api/v1/projects?workspaceId=${session.workspaceId}`)
      .then((body) => {
        if (alive) setProjects(body.items);
      })
      .catch(() => {
        if (alive) setProjects([]);
      });
    return () => {
      alive = false;
    };
  }, [session.workspaceId]);

  // Close transient overlays on navigation. pathname is the trigger by design.
  // biome-ignore lint/correctness/useExhaustiveDependencies: pathname IS the dependency
  useEffect(() => {
    setMobileOpen(false);
    setAccountOpen(false);
    // Not the search: it is modal, so only its own choice changes the screen, and that
    // choice closes it. Closing it here ran late and shut a search opened right after.
  }, [location.pathname]);

  /* Le chat IA peut demander le plein écran (bandeau d'outils, longue rédaction) :
     la topbar et le pied s'effacent, le chat prend toute la hauteur. */
  useEffect(() => {
    const onImmersive = (event: Event) => {
      setChatImmersive(Boolean((event as CustomEvent<boolean>).detail));
    };
    window.addEventListener("proofcore.chat.immersive", onImmersive);
    return () => window.removeEventListener("proofcore.chat.immersive", onImmersive);
  }, []);

  useEffect(installShellMotion, []);

  // Decided once per screen and kept while it is open: an attribute that changed later
  // would start the entrance again.
  // biome-ignore lint/correctness/useExhaustiveDependencies: pathname IS the dependency
  const quietScreen = useMemo(() => openedByKey() || undefined, [location.pathname]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: each opening decides again
  const quietMenu = useMemo(() => openedByKey() || undefined, [accountOpen, mobileOpen]);

  // Scroll-choreographed reveals, re-armed per route.
  // biome-ignore lint/correctness/useExhaustiveDependencies: pathname IS the dependency
  useEffect(() => {
    const timer = window.setTimeout(initReveals, 60);
    return () => {
      window.clearTimeout(timer);
      teardownReveals();
    };
  }, [location.pathname]);

  useEffect(() => {
    const bridge = window.proofcoreDesktop;
    if (!bridge) return;
    return bridge.onNavigate((path) => {
      if (path.startsWith("/app/")) navigate(path);
    });
  }, [navigate]);

  /**
   * Opens the search with an empty field, at once. The field is the DOM's, not React's:
   * after a screen change React applies its updates late, and a reset that went through
   * the state could land after the first letters and erase them.
   */
  const openPalette = useCallback((dialog: HTMLDialogElement) => {
    const field = paletteInputRef.current;
    if (field) field.value = "";
    setQuery("");
    setSelected(0);
    dialog.showModal();
    field?.focus();
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        // The search is opened and closed on the dialog itself, never through state: state
        // applied after a screen change closed a search that had just been opened.
        const dialog = paletteRef.current;
        if (dialog && !dialog.open) openPalette(dialog);
        else dialog?.close();
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "j") {
        event.preventDefault();
        setAssistantOpen((value) => !value);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openPalette]);

  // The title bar is a native drag region: double-clicking it toggles maximize. Listening
  // at document level keeps the header a static element for accessibility linters and
  // covers both the normal shell and the offline shell.
  useEffect(() => {
    const onDoubleClick = (event: globalThis.MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target?.closest(".app-topbar")) return;
      if (target.closest("button, a, select, input, label")) return;
      void window.proofcoreDesktop?.window("maximize");
    };
    document.addEventListener("dblclick", onDoubleClick);
    return () => document.removeEventListener("dblclick", onDoubleClick);
  }, []);

  // A read action in the inbox changes the count; refresh without a page reload.
  useEffect(() => {
    const onChange = (event: Event) => {
      const detail = (event as CustomEvent<{ unreadCount?: number }>).detail;
      if (typeof detail?.unreadCount === "number") {
        setUnreadCount(detail.unreadCount);
      }
    };
    window.addEventListener("proofcore:notifications-changed", onChange);
    return () => window.removeEventListener("proofcore:notifications-changed", onChange);
  }, []);

  // The badge and the inbox page read the same endpoint, so they cannot disagree.
  useEffect(() => {
    if (!session.workspaceId) {
      setUnreadCount(0);
      return;
    }
    let active = true;
    apiFetch<{ unreadCount: number }>(
      `/api/v1/notifications?workspaceId=${encodeURIComponent(session.workspaceId)}&limit=1`
    )
      .then((body) => {
        if (active) setUnreadCount(body.unreadCount);
      })
      .catch(() => {
        // An unreachable API is not "zero notifications"; keep the last known value.
      });
    return () => {
      active = false;
    };
  }, [session.workspaceId]);

  useEffect(() => {
    if (!accountOpen) return;
    const onDown = (event: PointerEvent) => {
      if (!accountRef.current?.contains(event.target as Node)) setAccountOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [accountOpen]);

  useEffect(() => {
    if (!mobileOpen) return;
    const previous = document.activeElement as HTMLElement | null;
    const node = mobileRef.current;
    document.body.style.overflow = "hidden";
    const focusables = () =>
      Array.from(
        node?.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
        ) ?? []
      );
    focusables()[0]?.focus();

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setMobileOpen(false);
        return;
      }
      if (event.key !== "Tab") return;
      const list = focusables();
      if (list.length === 0) return;
      // list.length > 0 is checked above; use at() so no assertion is needed.
      const first = list[0];
      const last = list.at(-1);
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
      previous?.focus();
    };
  }, [mobileOpen]);

  // Simple is the default: a first-time user gets three doors, not the whole expert shell.
  // The choice is remembered per browser; the account, projects and results are untouched,
  // so switching never moves or hides any data.
  const [uiMode, setUiMode] = useState<"simple" | "studio">(() => {
    try {
      return window.localStorage.getItem("proofcore.ui-mode.v1") === "studio" ? "studio" : "simple";
    } catch {
      return "simple";
    }
  });
  const toggleMode = useCallback(() => {
    setUiMode((current) => {
      const next = current === "simple" ? "studio" : "simple";
      try {
        window.localStorage.setItem("proofcore.ui-mode.v1", next);
      } catch {
        /* private mode: the choice applies for this visit */
      }
      return next;
    });
  }, []);

  const routes = useMemo<CommandEntry[]>(() => {
    const entry = (item: NavEntry): [string, string, ReactNode] => [
      item[locale],
      item.to,
      <item.icon key={item.to} size={17} strokeWidth={1.75} />,
    ];
    const expert = uiMode === "studio";
    const list: Array<[string, string, ReactNode]> = [
      ...NAV_WORK.map(entry),
      ...ALL_MODULES.filter((module) => expert || module !== "offense").map(
        (module): [string, string, ReactNode] => [
          `${MODULE_COPY[module].name[locale]} (${module.toUpperCase()})`,
          `/app/modules/${module}`,
          <ModuleShape key={module} module={module} size={16} />,
        ]
      ),
      ...NAV_TOOLS.filter((item) => expert || !item.expert).map(entry),
      ...NAV_ACCOUNT.map(entry),
      [
        locale === "fr" ? "Refaire la présentation" : "Replay the introduction",
        "/app/onboarding",
        <Compass key="onboarding" size={17} strokeWidth={1.75} />,
      ],
      ...(expert
        ? [
            [
              t("ws.nav.workspace"),
              "/app/workspace",
              <Boxes key="workspace" size={17} strokeWidth={1.75} />,
            ] as [string, string, ReactNode],
          ]
        : []),
    ];
    // The funnel is owner/admin-only on the server, so the link follows the same rule:
    // a nav entry that answers 403 teaches people the product is broken.
    const canReadFunnel =
      session.workspaces.find((item) => item.id === session.workspaceId)?.role === "owner" ||
      session.workspaces.find((item) => item.id === session.workspaceId)?.role === "admin";
    if (canReadFunnel && expert) {
      list.push([
        locale === "fr" ? "Tunnel" : "Funnel",
        "/app/funnel",
        <TrendingUp key="funnel" size={15} />,
      ]);
    }
    if (window.proofcoreDesktop) {
      list.push(["Terminal", "/app/terminal", <Terminal key="terminal" size={15} />]);
    }
    if (session.isAdmin) {
      list.push([t("ws.nav.operations"), "/app/admin", <ShieldCheck key="admin" size={15} />]);
    }
    return list.map(([label, to, icon]) => ({ label, to, icon, group: "routes" as const }));
  }, [session.isAdmin, session.workspaceId, session.workspaces, t, uiMode, locale]);

  /**
   * The tab title, from the route.
   *
   * Every screen under /app used to inherit the marketing title, so eight open tabs read
   * as eight copies of "Make Software Work Everywhere". The label is the same string the
   * navigation already uses, so the tab and the menu cannot disagree, and a dynamic route
   * (a project, a module) falls back to its section name rather than to nothing.
   */
  const screenTitle = useMemo(() => {
    const path = location.pathname.replace(/\/$/, "") || "/app";
    // The full list, not the filtered one: Billing and Settings are hidden in simple
    // mode but they are still real screens with a real name, and a tab that says
    // "Workspace" on the billing page is a tab you cannot find again.
    const all = [
      ...[...NAV_WORK, ...NAV_TOOLS, ...NAV_ACCOUNT].map((item) => ({
        to: item.to,
        label: item[locale],
      })),
      { to: "/app/scan", label: locale === "fr" ? "Rapport" : "Report" },
      { to: "/app/interact", label: locale === "fr" ? "Interaction navigateur" : "Browser visit" },
      { to: "/app/flow", label: locale === "fr" ? "Parcours" : "Journeys" },
      { to: "/app/ai/local", label: locale === "fr" ? "Console locale" : "Local console" },
      { to: "/app/onboarding", label: locale === "fr" ? "Bienvenue" : "Welcome" },
      { to: "/app/modules", label: locale === "fr" ? "Contrôles" : "Checks" },
      { to: "/app/workspace", label: t("ws.nav.workspace") },
      { to: "/app/notifications", label: t("app.nav.notifications") },
      { to: "/app/funnel", label: locale === "fr" ? "Tunnel" : "Funnel" },
      { to: "/app/terminal", label: "Terminal" },
      { to: "/app/admin", label: t("ws.nav.operations") },
      { to: "/app/admin/emails", label: t("admin.emails") },
    ];
    const exact = all.find((entry) => entry.to === path);
    if (exact) return exact.label;
    // Longest prefix wins: /app/projects/prj_x is "Projects", not "Overview".
    const byPrefix = all
      .filter((entry) => entry.to !== "/app" && path.startsWith(entry.to))
      .sort((a, b) => b.to.length - a.to.length)[0];
    return byPrefix?.label ?? (locale === "fr" ? "Espace de travail" : "Workspace");
  }, [location.pathname, t, locale]);

  useAppTitle(screenTitle, locale);

  const commands = useMemo<CommandEntry[]>(
    () => [
      ...routes,
      ...projects.map((project) => ({
        label: project.name,
        group: "projects" as const,
        to: `/app/projects/${project.id}`,
        icon: <FolderKanban key={project.id} size={15} />,
      })),
    ],
    [projects, routes]
  );

  /** The results for a text, wherever it is read from. */
  const search = useCallback(
    (text: string): CommandEntry[] => {
      const query = text;
      const needle = fold(query.trim());
      if (!needle) return commands;
      const found = commands.filter(
        (entry) => fold(entry.label).includes(needle) || entry.to.toLowerCase().includes(needle)
      );
      const asked = query.trim();
      const address = addressIn(asked);
      const actions: CommandEntry[] = [];
      if (address) {
        actions.push({
          label: locale === "fr" ? `Scanner ${asked}` : `Scan ${asked}`,
          group: "actions",
          to: scanPath(address),
          icon: <ScanLine size={17} strokeWidth={1.75} />,
          run: () => navigate(scanPath(address), { state: { run: true } }),
        });
      } else if (asked.length > 2) {
        // Last when a screen already answers, first when nothing does.
        actions.push({
          label:
            locale === "fr" ? `Demander à l'assistant : ${asked}` : `Ask the assistant: ${asked}`,
          group: "actions",
          to: "#assistant",
          icon: <MessageSquareText size={17} strokeWidth={1.75} />,
          run: () => openAssistant({ message: asked }),
        });
      }
      return address ? [...actions, ...found] : [...found, ...actions];
    },
    [commands, locale, navigate]
  );
  const filtered = useMemo(() => search(query), [search, query]);

  const activate = useCallback(
    (entry: CommandEntry) => {
      paletteRef.current?.close();
      if (entry.run) entry.run();
      else navigate(entry.to);
    },
    [navigate]
  );

  if (session.status === "loading") {
    return (
      <div className="app-shell app-centered-shell">
        <WindowControls floating />
        <div className="app-frame app-loading-frame">
          <div className="pc-wait">
            <LogoMotion state="loading" on="ink" size={64} status={t("ws.loading")} />
            <p className="app-eyebrow" aria-hidden="true">
              {t("ws.loading")}
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (session.status === "signed_out") {
    return <Navigate to={`/signin?next=${encodeURIComponent(location.pathname)}`} replace />;
  }

  // The local agent does not need the site: when the session cannot be resolved,
  // this route still runs against the engine on loopback instead of hiding behind
  // the offline screen. It is reachable from that screen's local console action.
  if (
    session.status === "unreachable" &&
    location.pathname.startsWith("/app/ai/local") &&
    window.proofcoreDesktop
  ) {
    return (
      <div className="app-shell">
        <div className="app-frame">
          <header className="app-topbar">
            <NavLink
              to="/app"
              className="app-brand-lockup"
              aria-label={`${locale === "fr" ? "PROOFCORE espace de travail" : "PROOFCORE workspace"} ${t("ws.shell.beta")}`}
            >
              <Wordmark className="app-brand-word" size={17} animate={firstLook} />
              <span className="app-beta" aria-hidden="true">
                {t("ws.shell.beta")}
              </span>
            </NavLink>
            <div className="app-top-actions">
              <span className="app-offline-chip">
                <CloudOff size={13} /> {t("ws.offline.banner")}
              </span>
              <button
                type="button"
                className="app-btn app-btn-sm"
                data-haptic="light"
                onClick={() => void session.refresh()}
              >
                <RotateCw size={13} /> {t("ws.offline.retry")}
              </button>
              <WindowControls />
            </div>
          </header>
          <main id="main" className={`app-main${chatScreen ? " app-main-chat" : ""}`}>
            <Outlet />
          </main>
        </div>
      </div>
    );
  }

  if (session.status === "unreachable") {
    return (
      <div className="app-shell app-centered-shell">
        <WindowControls floating />
        <div className="app-frame app-service-frame">
          <div className="app-service-mark" aria-hidden>
            <CloudOff size={34} strokeWidth={1.35} />
          </div>
          <p className="app-eyebrow">PROOFCORE / OFFLINE</p>
          <h1 className="app-display app-service-title">{t("ws.service.title")}</h1>
          <p className="app-support">{t("ws.service.body")}</p>
          <div className="app-service-actions">
            <button
              type="button"
              className="app-btn app-btn-primary"
              data-haptic="light"
              onClick={() => void session.refresh()}
            >
              <RotateCw size={14} /> {t("ws.service.retry")}
            </button>
            {window.proofcoreDesktop ? (
              <button
                type="button"
                className="app-btn"
                data-haptic="light"
                onClick={() => void window.proofcoreDesktop?.action("open-agent")}
              >
                {t("ws.service.openLocal")}
              </button>
            ) : null}
          </div>
          <p className="app-service-note">{t("ws.service.note")}</p>
          {import.meta.env.DEV ? (
            <details className="app-service-details">
              <summary>{t("ws.service.diagnostic")}</summary>
              <code className="app-mono">{API_BASE}</code>
            </details>
          ) : null}
        </div>
      </div>
    );
  }

  const workspace = session.workspaces.find((item) => item.id === session.workspaceId);
  const initials = (session.user?.name ?? "?")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <div
      className={`app-shell${chatImmersive ? " app-chat-immersive" : ""}`}
      data-bare={bare || undefined}
    >
      <div className="app-frame">
        <header className="app-topbar">
          <NavLink to="/app" className="app-brand-lockup">
            <Wordmark className="app-brand-word" size={17} animate={firstLook} />
            <span className="app-beta" aria-hidden="true">
              {t("ws.shell.beta")}
            </span>
          </NavLink>

          <div className="app-top-actions">
            <label className="sr-only" htmlFor="workspace-switcher">
              {t("ws.shell.workspace")}
            </label>
            <div className="app-shell-select-wrap">
              <select
                id="workspace-switcher"
                className="app-shell-pill app-shell-select"
                data-haptic="selection"
                value={session.workspaceId ?? ""}
                onChange={(event) => session.setWorkspaceId(event.target.value)}
              >
                {session.workspaces.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
              <ChevronDown size={13} aria-hidden />
            </div>

            <NavLink
              to="/app/notifications"
              className="notif-button"
              aria-label={t("app.nav.notifications")}
              data-haptic="light"
            >
              <Bell size={18} strokeWidth={1.75} aria-hidden="true" />
              {unreadCount > 0 ? (
                <span className="notif-badge" aria-hidden="true">
                  {unreadCount > 9 ? "9+" : unreadCount}
                </span>
              ) : null}
            </NavLink>

            <button
              type="button"
              className="app-command-trigger"
              data-haptic="light"
              onClick={() => {
                if (paletteRef.current) openPalette(paletteRef.current);
              }}
              // The visible words are the name; the shortcut is announced as a shortcut.
              aria-keyshortcuts="Meta+K Control+K"
            >
              <Search size={14} aria-hidden="true" />
              <span>{t("ws.shell.command")}</span>
              <kbd>{SEARCH_KEY}</kbd>
            </button>

            {chatScreen ? null : (
              <button
                type="button"
                className="app-btn ws-ask"
                aria-label={locale === "fr" ? "Demander à l'assistant" : "Ask the assistant"}
                onClick={() => openAssistant()}
                aria-expanded={assistantOpen}
                aria-keyshortcuts="Meta+J Control+J"
              >
                <MessageSquareText size={17} strokeWidth={1.75} aria-hidden="true" />
                <span>{locale === "fr" ? "Demander" : "Ask"}</span>
              </button>
            )}

            <DesktopTools />

            <div className="app-account-wrap" ref={accountRef}>
              <button
                type="button"
                className="app-account"
                aria-label={`${t("ws.shell.account")} ${initials || "PS"}`}
                aria-expanded={accountOpen}
                data-haptic="light"
                onClick={() => setAccountOpen((value) => !value)}
              >
                {/* Initials are decoration; the accessible name is the label. */}
                <span aria-hidden="true">{initials || "PS"}</span>
              </button>
              {accountOpen ? (
                <div className="app-account-menu" data-quiet={quietMenu}>
                  <div className="app-account-menu-head">
                    <span className="app-account app-account-large">{initials || "PS"}</span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{session.user?.name}</p>
                      <p className="truncate text-xs text-muted">{session.user?.email}</p>
                    </div>
                  </div>
                  <p className="app-account-meta">
                    {workspace
                      ? `${workspace.name} · ${
                          locale === "fr"
                            ? ((
                                {
                                  owner: "propriétaire",
                                  admin: "administrateur",
                                  member: "membre",
                                } as Record<string, string>
                              )[workspace.role] ?? workspace.role)
                            : workspace.role
                        }`
                      : locale === "fr"
                        ? "Aucun espace"
                        : "No workspace"}
                  </p>
                  <NavLink to="/app/settings" className="app-account-link" data-haptic="light">
                    <SettingsIcon size={14} /> {t("ws.nav.settings")}
                  </NavLink>
                  <NavLink to="/app/billing" className="app-account-link" data-haptic="light">
                    <CreditCard size={14} /> {t("ws.nav.billing")}
                  </NavLink>
                  <button
                    type="button"
                    className="app-account-link"
                    aria-pressed={uiMode === "studio"}
                    onClick={toggleMode}
                  >
                    <SlidersHorizontal size={14} />
                    {uiMode === "simple"
                      ? locale === "fr"
                        ? "Afficher les outils avancés"
                        : "Show advanced tools"
                      : locale === "fr"
                        ? "Masquer les outils avancés"
                        : "Hide advanced tools"}
                  </button>
                  <button
                    type="button"
                    className="app-account-link app-account-signout"
                    data-haptic="light"
                    onClick={() => void session.signOut()}
                  >
                    <LogOut size={14} /> {t("ws.shell.signOut")}
                  </button>
                </div>
              ) : null}
            </div>

            <button
              type="button"
              className="app-menu-trigger"
              aria-label={t("ws.nav.menu")}
              aria-expanded={mobileOpen}
              data-haptic="medium"
              onClick={() => setMobileOpen(true)}
            >
              <Menu size={19} />
            </button>
            <WindowControls />
          </div>
        </header>

        <div className="app-body">
          <AppSidebar expert={uiMode === "studio"} />
          <div className="app-column">
            {session.offline ? (
              <div className="app-offline-banner" role="status" aria-live="polite">
                <CloudOff size={15} aria-hidden />
                <span>
                  <strong>{t("ws.offline.banner")}</strong> {t("ws.offline.bannerBody")}
                </span>
                <button type="button" data-haptic="light" onClick={() => void session.refresh()}>
                  <RotateCw size={13} /> {t("ws.offline.retry")}
                </button>
              </div>
            ) : null}

            {showReconnected ? (
              <div className="app-online-banner" role="status" aria-live="polite">
                <Wifi size={15} aria-hidden />
                <span>
                  <strong>{t("ws.online.restored")}</strong> {t("ws.online.restoredBody")}
                </span>
              </div>
            ) : null}

            <InvitationBanner />

            <ViewTransition
              key={location.pathname}
              default="none"
              enter="ws-screen"
              exit="ws-screen"
            >
              <main
                id="main"
                className={`app-main${chatScreen ? " app-main-chat" : ""}`}
                data-quiet={quietScreen}
              >
                <Outlet />
              </main>
            </ViewTransition>
          </div>
        </div>

        <AssistantPanel open={assistantOpen} onClose={closeAssistant} />
        <CookieConsent />

        <nav className="app-tabbar" aria-label={t("ws.nav.menu")}>
          {[NAV_WORK[0], NAV_WORK[2], NAV_WORK[1], NAV_WORK[5]].map((entry) =>
            entry ? (
              <NavLink
                key={entry.to}
                to={entry.to}
                end={entry.to === "/app"}
                className="app-tabbar-link"
                data-primary={entry.to === "/app/start" || undefined}
                data-haptic="medium"
              >
                <entry.icon size={20} strokeWidth={1.75} aria-hidden="true" />
                <span>
                  {entry.to === "/app/start"
                    ? locale === "fr"
                      ? "Scanner"
                      : "Scan"
                    : entry[locale]}
                </span>
              </NavLink>
            ) : null
          )}
          <button
            type="button"
            className="app-tabbar-link"
            data-haptic="medium"
            onClick={() => setMobileOpen(true)}
            aria-expanded={mobileOpen}
          >
            <Menu size={20} strokeWidth={1.75} aria-hidden="true" />
            <span>{t("ws.nav.menu")}</span>
          </button>
        </nav>
      </div>

      {mobileOpen ? (
        <div
          className="app-mobile-sheet"
          data-quiet={quietMenu}
          role="dialog"
          aria-modal="true"
          aria-label={t("ws.nav.menu")}
          ref={mobileRef}
        >
          <div className="app-mobile-head">
            <div className="app-brand-lockup">
              <Wordmark className="app-brand-word" size={17} animate={firstLook} />
            </div>
            <button
              type="button"
              className="app-mobile-close"
              onClick={() => setMobileOpen(false)}
              aria-label={t("ws.nav.close")}
              data-haptic="light"
            >
              <X size={22} />
            </button>
          </div>
          <nav className="app-mobile-nav" aria-label={t("ws.nav.menu")}>
            {routes.map((entry) => (
              <NavLink
                key={entry.to}
                to={entry.to}
                end={entry.to === "/app"}
                className="app-mobile-link"
                data-haptic="medium"
              >
                <span className="ws-mobile-icon">{entry.icon}</span>
                {entry.label}
              </NavLink>
            ))}
          </nav>
          <div className="app-mobile-foot">
            <button
              type="button"
              className="app-btn app-btn-sm"
              data-haptic="light"
              onClick={toggleMode}
            >
              {uiMode === "simple"
                ? locale === "fr"
                  ? "Afficher les outils avancés"
                  : "Show advanced tools"
                : locale === "fr"
                  ? "Masquer les outils avancés"
                  : "Hide advanced tools"}
            </button>
            <div className="app-mobile-select-wrap">
              <label className="app-eyebrow" htmlFor="mobile-workspace">
                {t("ws.shell.workspace")}
              </label>
              <select
                id="mobile-workspace"
                className="app-shell-pill app-shell-select"
                data-haptic="selection"
                value={session.workspaceId ?? ""}
                onChange={(event) => session.setWorkspaceId(event.target.value)}
              >
                {session.workspaces.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              className="app-btn"
              data-haptic="light"
              onClick={() => void session.signOut()}
            >
              <LogOut size={14} /> {t("ws.shell.signOut")}
            </button>
          </div>
        </div>
      ) : null}

      <dialog
        ref={paletteRef}
        className="app-command-dialog"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
      >
        <div className="app-command">
          <div className="app-command-search">
            <Search size={17} aria-hidden />
            <input
              ref={paletteInputRef}
              defaultValue=""
              onChange={(event) => {
                setQuery(event.target.value);
                setSelected(0);
              }}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  setSelected((value) => Math.min(filtered.length - 1, value + 1));
                } else if (event.key === "ArrowUp") {
                  event.preventDefault();
                  setSelected((value) => Math.max(0, value - 1));
                } else if (event.key === "Enter") {
                  // The field itself: Enter pressed right after typing can arrive before the
                  // list was drawn for those letters, and must not choose an older result.
                  const typed = event.currentTarget.value;
                  const command = typed === query ? filtered[selected] : search(typed)[0];
                  if (!command) return;
                  event.preventDefault();
                  activate(command);
                }
              }}
              placeholder={t("ws.search.placeholder")}
              aria-label={t("ws.search.placeholder")}
            />
            <Command size={15} aria-hidden />
          </div>
          <div className="app-command-results">
            {filtered.length === 0 ? (
              <p className="app-command-empty">{t("ws.search.empty")}</p>
            ) : (
              (addressIn(query)
                ? (["actions", "routes", "projects"] as const)
                : (["routes", "projects", "actions"] as const)
              ).map((group) => {
                const entries = filtered.filter((entry) => entry.group === group);
                if (entries.length === 0) return null;
                return (
                  <section key={group} className="app-command-group">
                    <p className="app-eyebrow">
                      {group === "actions"
                        ? locale === "fr"
                          ? "Agir"
                          : "Act"
                        : group === "routes"
                          ? t("ws.search.routes")
                          : t("ws.search.projects")}
                    </p>
                    {entries.map((entry) => {
                      const index = filtered.indexOf(entry);
                      return (
                        <button
                          key={`${group}-${entry.to}`}
                          type="button"
                          className={`app-command-item ${index === selected ? "is-selected" : ""}`}
                          data-haptic="selection"
                          onMouseEnter={() => setSelected(index)}
                          onClick={() => activate(entry)}
                        >
                          <span className="app-command-icon">{entry.icon}</span>
                          <span>{entry.label}</span>
                        </button>
                      );
                    })}
                  </section>
                );
              })
            )}
          </div>
          <p className="app-command-hint">{t("ws.search.hint")}</p>
        </div>
      </dialog>
    </div>
  );
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  /** Kept for callers; a path above the title repeated what the navigation shows. */
  eyebrow?: string;
}) {
  return (
    <header className="app-page-head">
      <div className="app-page-head-row">
        <h1 className="app-page-title">{title}</h1>
        {actions ? <div className="app-page-actions">{actions}</div> : null}
      </div>
      {description ? <p className="app-page-description">{description}</p> : null}
    </header>
  );
}
