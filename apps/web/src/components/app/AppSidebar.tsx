import {
  CircleHelp,
  CreditCard,
  FileCode2,
  Globe,
  House,
  ListChecks,
  type LucideIcon,
  MessageSquareText,
  ScanLine,
  ScrollText,
  Settings,
  SquareTerminal,
  Workflow,
} from "lucide-react";
import { NavLink } from "react-router";
import { useI18n } from "../../i18n/index.js";
import { LEAD_MODULES, MODULE_COPY } from "../../lib/modules.js";
import { ModuleShape } from "../brand/ModuleShape.js";

export type NavEntry = { to: string; icon: LucideIcon; fr: string; en: string; expert?: boolean };

/** Every screen is named after what the person finds there, in the same words everywhere. */
export const NAV_WORK: NavEntry[] = [
  { to: "/app", icon: House, fr: "Accueil", en: "Home" },
  { to: "/app/start", icon: ScanLine, fr: "Nouveau scan", en: "New scan" },
  { to: "/app/analyses", icon: ScrollText, fr: "Rapports", en: "Reports" },
  { to: "/app/remediations", icon: ListChecks, fr: "À corriger", en: "To fix" },
  { to: "/app/projects", icon: Globe, fr: "Mes sites", en: "My sites" },
  { to: "/app/ai", icon: MessageSquareText, fr: "Assistant", en: "Assistant" },
];

export const NAV_TOOLS: NavEntry[] = [
  { to: "/app/files", icon: FileCode2, fr: "Fichiers de code", en: "Code files" },
  {
    to: "/app/flow",
    icon: Workflow,
    fr: "Éditeur de parcours",
    en: "Journey editor",
    expert: true,
  },
  {
    to: "/app/cli",
    icon: SquareTerminal,
    fr: "Ligne de commande",
    en: "Command line",
    expert: true,
  },
];

export const NAV_ACCOUNT: NavEntry[] = [
  { to: "/app/guide", icon: CircleHelp, fr: "Aide", en: "Help" },
  { to: "/app/billing", icon: CreditCard, fr: "Abonnement", en: "Subscription" },
  { to: "/app/settings", icon: Settings, fr: "Réglages", en: "Settings" },
];

/**
 * The workspace navigation, always on screen from 1024 px. Below that, the tab bar and the
 * menu sheet do the same job.
 */
export function AppSidebar({ expert }: { expert: boolean }) {
  const { locale } = useI18n();
  const fr = locale === "fr";
  const links = (entries: NavEntry[]) => (
    <ul>
      {entries
        .filter((entry) => expert || !entry.expert)
        .map((entry) => (
          <li key={entry.to}>
            <NavLink to={entry.to} end={entry.to === "/app"} className="side-link">
              <entry.icon size={18} strokeWidth={1.75} aria-hidden="true" />
              {entry[locale]}
            </NavLink>
          </li>
        ))}
    </ul>
  );

  return (
    <nav
      className="app-sidebar"
      aria-label={fr ? "Navigation de l'espace" : "Workspace navigation"}
    >
      {links(NAV_WORK)}
      <div>
        <NavLink to="/app/modules" end className="side-heading">
          {fr ? "Contrôles" : "Checks"}
        </NavLink>
        <ul>
          {LEAD_MODULES.map((module) => (
            <li key={module}>
              <NavLink to={`/app/modules/${module}`} className="side-link">
                <ModuleShape module={module} size={16} />
                {MODULE_COPY[module].name[locale]}
              </NavLink>
            </li>
          ))}
        </ul>
      </div>
      <div>
        <p className="side-heading">{fr ? "Outils" : "Tools"}</p>
        {links(NAV_TOOLS)}
      </div>
      <div className="side-end">{links(NAV_ACCOUNT)}</div>
    </nav>
  );
}
