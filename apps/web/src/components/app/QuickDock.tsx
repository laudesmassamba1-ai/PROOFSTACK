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
  Pin,
  PinOff,
  Route as RouteIcon,
  ScanLine,
  Settings,
  ShieldAlert,
  Terminal,
} from "lucide-react";
import type React from "react";
import { useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { useI18n } from "../../i18n/index.js";
import Dock from "./Dock.js";

/**
 * QuickDock — React Bits Dock (MIT), la navigation de bureau.
 *
 * Les tuiles grossissent avec une vraie physique à ressort quand le pointeur
 * les approche ; Modules et Espaces portent un sous-menu qui se déplie au
 * survol — le clic bascule le menu fermé, un clic dans le menu navigue.
 * Toutes les sections de l'application sont joignables depuis ici, quel que
 * soit le mode (simple ou expert).
 *
 * Il est peint comme le reste de l'instrument : plaque noire, angle droit,
 * filet clair, un seul rouge qui marque la section ouverte. Il ne s'escamote
 * plus : une navigation qui disparaît au premier mouvement du pointeur oblige
 * à la retrouver avant de s'en servir.
 */
export function QuickDock() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { locale } = useI18n();
  const fr = locale === "fr";
  /* Épingler le dock : la plaque s'efface quand le pointeur la quitte, la
     poignée la retient. Un visiteur qui travaille garde ses accès sous la
     main, et celui qui lit garde la page. */
  const [pinned, setPinned] = useState(false);

  const go = (to: string) => () => navigate(to);
  const at = (to: string) => (to === "/app" ? pathname === "/app" : pathname.startsWith(to));

  const items = [
    {
      icon: <LayoutDashboard size={20} />,
      label: fr ? "Vue d'ensemble" : "Overview",
      onClick: go("/app"),
      active: at("/app"),
    },
    {
      icon: <FolderPlus size={20} />,
      label: fr ? "Projets" : "Projects",
      onClick: go("/app/projects"),
      active: at("/app/projects"),
    },
    {
      icon: <ScanLine size={20} />,
      label: fr ? "Analyser une adresse" : "Scan an address",
      onClick: go("/app/start"),
      active: at("/app/start"),
    },
    {
      icon: <Activity size={20} />,
      label: "Analyses",
      onClick: go("/app/analyses"),
      active: at("/app/analyses"),
    },
    {
      icon: <ClipboardCheck size={20} />,
      label: fr ? "Remédiations" : "Remediations",
      onClick: go("/app/remediations"),
      active: at("/app/remediations"),
    },
    {
      icon: <LayoutGrid size={20} />,
      label: fr ? "Modules" : "Modules",
      onClick: go("/app/modules"),
      active: at("/app/modules"),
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
          onClick: go("/app/start"),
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
      active: at("/app/ai"),
    },
    {
      icon: <Terminal size={20} />,
      label: fr ? "Terminal / CLI" : "Terminal / CLI",
      onClick: go("/app/cli"),
      active: at("/app/cli"),
    },
    {
      icon: <BookOpen size={20} />,
      label: fr ? "Guide" : "Guide",
      onClick: go("/app/guide"),
      active: at("/app/guide"),
    },
    {
      icon: <Boxes size={20} />,
      label: fr ? "Espaces" : "Workspaces",
      onClick: go("/app/workspace"),
      active: at("/app/workspace") || at("/app/settings") || at("/app/billing"),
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

  /* Sous 1024 px la navigation redevient la barre d'onglets et la feuille :
     le dock n'a rien à y faire (voir global.css). */
  return (
    <>
      <button
        type="button"
        className={`quick-dock-handle quick-dock-handle--left${pinned ? " is-pinned" : ""}`}
        aria-label={
          pinned
            ? fr
              ? "Libérer le dock"
              : "Release the dock"
            : fr
              ? "Épingler le dock"
              : "Pin the dock"
        }
        aria-pressed={pinned}
        title={pinned ? (fr ? "Le dock reste ouvert" : "Dock stays open") : undefined}
        onClick={() => setPinned((value) => !value)}
      >
        {pinned ? <Pin size={15} aria-hidden /> : <PinOff size={15} aria-hidden />}
      </button>
      <Dock
        items={items}
        position="left"
        theme="noir"
        accentColor="#FF7059"
        baseItemSize={42}
        magnification={64}
        panelHeight={56}
        distance={140}
        gap={8}
        roundness={0}
        showIndicators
        autoHide={!pinned}
        className="quick-dock"
        /* Verre poli : la plaque est un panneau translucide, les tuiles un
           dépôt clair. Les jetons de Dock.css prennent ces valeurs-là. */
        style={
          {
            "--dock-panel": "rgba(8, 8, 10, 0.68)",
            "--dock-panel-edge": "rgba(255, 255, 255, 0.2)",
            "--dock-tile": "rgba(255, 255, 255, 0.1)",
            "--dock-tile-edge": "rgba(255, 255, 255, 0.15)",
            "--dock-ink": "#F4F4F0",
            "--dock-label": "#0B0B0B",
            "--dock-label-ink": "#EFEAE0",
          } as React.CSSProperties
        }
      />
    </>
  );
}
