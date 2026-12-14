import {
  Activity,
  BookOpen,
  ClipboardCheck,
  CreditCard,
  FileCode2,
  FolderKanban,
  LayoutDashboard,
  type LucideIcon,
  MessagesSquare,
  ScanLine,
  Settings,
  Terminal,
} from "lucide-react";
import { NavLink } from "react-router";
import { useI18n } from "../../i18n/index.js";
import { LEAD_MODULES } from "../../lib/modules.js";
import { ModuleShape } from "../brand/ModuleShape.js";

type Entry = { to: string; icon: LucideIcon; fr: string; en: string; expert?: boolean };

const WORK: Entry[] = [
  { to: "/app", icon: LayoutDashboard, fr: "Vue d'ensemble", en: "Overview" },
  { to: "/app/start", icon: ScanLine, fr: "Analyser", en: "Scan" },
  { to: "/app/projects", icon: FolderKanban, fr: "Projets", en: "Projects" },
  { to: "/app/analyses", icon: Activity, fr: "Analyses", en: "Analyses" },
  { to: "/app/remediations", icon: ClipboardCheck, fr: "Corrections", en: "Fixes" },
];

const TOOLS: Entry[] = [
  { to: "/app/files", icon: FileCode2, fr: "Fichiers", en: "Files" },
  { to: "/app/ai", icon: MessagesSquare, fr: "Assistant", en: "Assistant", expert: true },
  { to: "/app/cli", icon: Terminal, fr: "CLI", en: "CLI", expert: true },
  { to: "/app/guide", icon: BookOpen, fr: "Guide", en: "Guide" },
];

const ACCOUNT: Entry[] = [
  { to: "/app/billing", icon: CreditCard, fr: "Facturation", en: "Billing" },
  { to: "/app/settings", icon: Settings, fr: "Paramètres", en: "Settings" },
];

/**
 * The workspace navigation, always on screen from 1024 px.
 *
 * It replaces a dock that hid itself: finding your way must not be the first thing the
 * product asks of you. Below 1024 px the tab bar and the menu sheet do the same job.
 */
export function AppSidebar({ expert }: { expert: boolean }) {
  const { locale } = useI18n();
  const fr = locale === "fr";
  const links = (entries: Entry[]) =>
    entries
      .filter((entry) => expert || !entry.expert)
      .map((entry) => (
        <li key={entry.to}>
          <NavLink to={entry.to} end={entry.to === "/app"} className="side-link">
            <entry.icon size={18} strokeWidth={1.75} aria-hidden="true" />
            {entry[locale]}
          </NavLink>
        </li>
      ));

  return (
    <nav className="app-sidebar" aria-label={fr ? "Navigation principale" : "Main navigation"}>
      <ul>{links(WORK)}</ul>
      <div>
        <NavLink to="/app/modules" end className="side-heading">
          Modules
        </NavLink>
        <ul>
          {LEAD_MODULES.map((module) => (
            <li key={module}>
              <NavLink to={`/app/modules/${module}`} className="side-link">
                <ModuleShape module={module} size={16} />
                {module.toUpperCase()}
              </NavLink>
            </li>
          ))}
        </ul>
      </div>
      <ul>{links(TOOLS)}</ul>
      <ul className="side-end">{links(ACCOUNT)}</ul>
    </nav>
  );
}
