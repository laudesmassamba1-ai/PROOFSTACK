import {
  Activity,
  BadgeCheck,
  BookOpen,
  Boxes,
  ClipboardCheck,
  CreditCard,
  Crosshair,
  FolderPlus,
  Globe2,
  LayoutDashboard,
  LayoutGrid,
  MessagesSquare,
  PackageOpen,
  Route as RouteIcon,
  ScanLine,
  Settings,
  ShieldAlert,
  Terminal,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { useI18n } from "../../i18n/index.js";
import { useTheme } from "../../lib/theme.js";
import Dock from "./Dock.js";

/**
 * QuickDock — React Bits Dock (MIT), la navigation de bureau.
 *
 * Les tuiles grossissent avec une vraie physique à ressort quand le pointeur
 * les approche ; Modules et Espaces portent un sous-menu qui se déplie au
 * survol — le clic bascule le menu fermé, un clic dans le menu navigue.
 * Toutes les sections de l'application sont joignables depuis ici, quel que
 * soit le mode (simple ou expert).
 */
export function QuickDock() {
  const navigate = useNavigate();
  const { locale } = useI18n();
  const { theme } = useTheme();
  const fr = locale === "fr";
  // On desktop the dock is a left rail, not a floating bottom bar: navigation stays
  // reachable without covering the report. Phones keep the hamburger sheet.
  // Pinning the dock open is a deliberate choice: auto-hide is the default, and the
  // handle lets a visitor keep it visible while they work.
  const [dockOpen, setDockOpen] = useState(false);
  const [position, setPosition] = useState<"left" | "bottom">(() =>
    typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches
      ? "left"
      : "bottom"
  );
  useEffect(() => {
    const query = window.matchMedia("(min-width: 1024px)");
    const update = () => setPosition(query.matches ? "left" : "bottom");
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  const go = (to: string) => () => navigate(to);

  const items = [
    {
      icon: <LayoutDashboard size={20} />,
      label: fr ? "Vue d'ensemble" : "Overview",
      onClick: go("/app"),
    },
    {
      icon: <FolderPlus size={20} />,
      label: fr ? "Projets" : "Projects",
      onClick: go("/app/projects"),
    },
    {
      icon: <ScanLine size={20} />,
      label: fr ? "Analyser une adresse" : "Scan an address",
      onClick: go("/app/start"),
    },
    {
      icon: <Activity size={20} />,
      label: "Analyses",
      onClick: go("/app/analyses"),
    },
    {
      icon: <ClipboardCheck size={20} />,
      label: fr ? "Remédiations" : "Remediations",
      onClick: go("/app/remediations"),
    },
    {
      icon: <LayoutGrid size={20} />,
      label: fr ? "Modules" : "Modules",
      onClick: go("/app/modules"),
      menu: [
        {
          icon: <LayoutGrid size={15} />,
          label: fr ? "Vue d'ensemble" : "Overview",
          onClick: go("/app/modules"),
        },
        { icon: <Globe2 size={15} />, label: "WORLD", onClick: go("/app/modules/world") },
        { icon: <RouteIcon size={15} />, label: "FLOW", onClick: go("/app/modules/flow") },
        { icon: <PackageOpen size={15} />, label: "EXIT", onClick: go("/app/modules/exit") },
        { icon: <ShieldAlert size={15} />, label: "FAIL", onClick: go("/app/modules/fail") },
        { icon: <BadgeCheck size={15} />, label: "CLEAN", onClick: go("/app/modules/clean") },
        { icon: <Crosshair size={15} />, label: "OFFENSE", onClick: go("/app/modules/offense") },
        {
          icon: <ScanLine size={15} />,
          label: fr ? "Scanner une adresse" : "Scan an address",
          onClick: go("/app/scan"),
        },
        {
          icon: <Boxes size={15} />,
          label: fr ? "Interaction navigateur" : "Browser interaction",
          onClick: go("/app/interact"),
        },
      ],
    },
    {
      icon: <MessagesSquare size={20} />,
      label: "IA",
      onClick: go("/app/ai"),
    },
    {
      icon: <Terminal size={20} />,
      label: fr ? "Terminal / CLI" : "Terminal / CLI",
      onClick: go("/app/cli"),
    },
    {
      icon: <BookOpen size={20} />,
      label: fr ? "Guide" : "Guide",
      onClick: go("/app/guide"),
    },
    {
      icon: <Boxes size={20} />,
      label: fr ? "Espaces" : "Workspaces",
      onClick: go("/app/workspace"),
      menu: [
        {
          icon: <Boxes size={15} />,
          label: fr ? "Espaces de travail" : "Workspaces",
          onClick: go("/app/workspace"),
        },
        {
          icon: <CreditCard size={15} />,
          label: fr ? "Facturation" : "Billing",
          onClick: go("/app/billing"),
        },
        {
          icon: <Settings size={15} />,
          label: fr ? "Paramètres" : "Settings",
          onClick: go("/app/settings"),
        },
      ],
    },
  ];

  return (
    <>
      {/* The dock hides itself once the pointer leaves, so a thin handle stays on the
          edge: without it a visitor who never finds the hover zone loses the whole
          navigation. It is a real button, reachable by keyboard. */}
      <button
        type="button"
        className={`quick-dock-handle quick-dock-handle--${position}`}
        aria-label={fr ? "Afficher la navigation" : "Show navigation"}
        onClick={() => setDockOpen((open) => !open)}
        aria-expanded={dockOpen}
      >
        <span aria-hidden>{dockOpen ? "\u00d7" : "\u2630"}</span>
      </button>
      <Dock
        items={items}
        position={position}
        theme={theme === "dark" ? "noir" : "paper"}
        accentColor="#e4381f"
        baseItemSize={42}
        magnification={64}
        panelHeight={56}
        distance={140}
        gap={8}
        showIndicators={false}
        autoHide={!dockOpen}
        className="quick-dock"
      />
    </>
  );
}
