/**
 * The manual, inside the hub.
 *
 * A manual that lives only in a Markdown file is not read by the person looking at the
 * CLI. This one is a real view of the hub: chapters to click, examples, coloured results
 * and buttons that run the command they describe. The content is data, so the renderer
 * stays pure and the same chapters print as text for `proofcore manual`.
 */

import type { HubView } from "./hub.js";
import { truncateVisible, visibleWidth } from "./hub-ansi.js";
import type { HubTheme } from "./hub-render.js";

export type ManualAction =
  | { kind: "view"; view: HubView }
  | { kind: "line"; line: string }
  | { kind: "focusScan" }
  | { kind: "help" }
  | { kind: "palette" }
  | { kind: "tab"; chapter: number };

type Tone = "ok" | "warn" | "error" | "info" | "accent";

type ManualBlock =
  | { kind: "text"; text: string }
  | { kind: "bullet"; tone: Tone; label: string; text: string }
  | { kind: "code"; lines: string[] }
  | { kind: "tip"; tone: Tone; text: string }
  | { kind: "status"; status: "PASS" | "WARN" | "FAIL" | "SKIPPED"; text: string }
  | { kind: "art"; lines: string[] }
  | { kind: "actions"; items: { label: string; action: ManualAction }[] };

export interface ManualChapter {
  id: string;
  title: string;
  subtitle: string;
  blocks: ManualBlock[];
}

export interface ManualHit {
  /** 0-based row inside the manual body, 1-based visible columns inside the main area. */
  row: number;
  col1: number;
  col2: number;
  action: ManualAction;
}

export const MANUAL_CHAPTERS: ManualChapter[] = [
  {
    id: "start",
    title: "Démarrer",
    subtitle: "un premier résultat en trois étapes",
    blocks: [
      { kind: "text", text: "Trois étapes suffisent pour obtenir un premier résultat." },
      {
        kind: "art",
        lines: [
          "  Vous             PROOFCORE                Résultat",
          "   │   adresse        │  scan des 6 familles   │",
          "   └────────────────▶ └──────────────────────▶ Console",
          "    tapez / collez     PASS · WARN · FAIL      rapport lisible",
        ],
      },
      {
        kind: "text",
        text: "1. Lancez proofcore : le hub prend tout l'écran.",
      },
      {
        kind: "text",
        text: "2. En haut de l'accueil, cliquez la ligne URL (ou appuyez sur Entrée sur une ligne vide).",
      },
      { kind: "text", text: "3. Tapez l'adresse du site, puis Entrée." },
      {
        kind: "actions",
        items: [
          { label: "Ouvrir le champ URL", action: { kind: "focusScan" } },
          {
            label: "Scanner example.com",
            action: { kind: "line", line: "/scan https://example.com" },
          },
          { label: "Aide des touches", action: { kind: "help" } },
        ],
      },
      {
        kind: "tip",
        tone: "info",
        text: "Une ligne vide + Entrée met le curseur dans le champ URL. Échap quitte le champ.",
      },
    ],
  },
  {
    id: "scan",
    title: "Scanner",
    subtitle: "quoi taper, où, et ce qui est accepté",
    blocks: [
      {
        kind: "text",
        text: "Le scanner s'ouvre depuis l'accueil, la console ou n'importe quelle vue : tapez une adresse, puis Entrée.",
      },
      {
        kind: "code",
        lines: [
          "https://exemple.fr        →  https://exemple.fr",
          "exemple.fr               →  https://exemple.fr",
          "localhost:3000           →  http://localhost:3000",
          "127.0.0.1:5173/app       →  http://127.0.0.1:5173/app",
        ],
      },
      {
        kind: "text",
        text: "Le schéma manquant est ajouté seul : https:// pour un site, http:// pour localhost ou une adresse IP.",
      },
      {
        kind: "bullet",
        tone: "warn",
        label: "Phrase",
        text: "Sur l'accueil, une phrase affiche un message et ne lance pas l'agent. Pour l'agent : /agent <texte>.",
      },
      {
        kind: "bullet",
        tone: "info",
        label: "Coller",
        text: "Ctrl+V ou clic droit colle l'adresse sans l'envoyer. Entrée lance le scan.",
      },
      {
        kind: "bullet",
        tone: "ok",
        label: "Familles",
        text: "--only fail ne lance qu'une famille ; --crawl lit tout le site ; --verify-token débloque les localisations.",
      },
      {
        kind: "actions",
        items: [
          {
            label: "Scanner example.com",
            action: { kind: "line", line: "/scan https://example.com" },
          },
          { label: "Champ URL", action: { kind: "focusScan" } },
          { label: "Retour à l'accueil", action: { kind: "view", view: "home" } },
        ],
      },
      {
        kind: "tip",
        tone: "info",
        text: "Offre gratuite : 2 analyses par compte, 60 % des tests montrés. Le reste est retenu sur le serveur.",
      },
    ],
  },
  {
    id: "hub",
    title: "Le hub",
    subtitle: "les zones de l'écran",
    blocks: [
      {
        kind: "art",
        lines: [
          "  ┌─────────────────────────────────────────────────────────┐",
          "  │ PROOFCORE CONSOLE                           Ctrl+K      │",
          "  │ dossier · configuration · modules · compte              │",
          "  ├──────────────┬──────────────────────────────────────────┤",
          "  │ Accueil      │  VÉRIFIER UN SITE [champ URL] [ Vérifier]│",
          "  │ Modules      │  état du projet, modules, activité       │",
          "  │ Résultats    │                                          │",
          "  │ Envoi        │                                          │",
          "  │ Compte       │                                          │",
          "  │ Manuel       │  ce manuel                               │",
          "  ├──────────────┴──────────────────────────────────────────┤",
          "  │ ❯ prompt : tapez une adresse, /commande ou /agent texte │",
          "  └─────────────────────────────────────────────────────────┘",
        ],
      },
      {
        kind: "bullet",
        tone: "accent",
        label: "Barre latérale",
        text: "Accueil, Modules, Résultats, Envoi, Compte, Manuel. Un clic ouvre la vue.",
      },
      {
        kind: "bullet",
        tone: "accent",
        label: "Palette",
        text: "Ctrl+K : toutes les commandes, groupées et filtrables. Entrée lance.",
      },
      {
        kind: "bullet",
        tone: "accent",
        label: "Aide",
        text: "? ouvre l'aide des touches et des commandes. Échap la ferme.",
      },
      {
        kind: "bullet",
        tone: "accent",
        label: "Ligne d'état",
        text: "En bas : vue courante, sync, dernier run, compte, fraîcheur des données.",
      },
      {
        kind: "actions",
        items: [
          { label: "Ouvrir la palette", action: { kind: "palette" } },
          { label: "Ouvrir le board", action: { kind: "view", view: "board" } },
          { label: "Ouvrir Résultats", action: { kind: "view", view: "activity" } },
        ],
      },
    ],
  },
  {
    id: "mouse-keys",
    title: "Souris et clavier",
    subtitle: "copier, coller, cliquer",
    blocks: [
      {
        kind: "bullet",
        tone: "ok",
        label: "Cliquer",
        text: "Barre latérale, cartes, board, palette, boutons du manuel, ligne URL, prompt, lignes de commande.",
      },
      {
        kind: "bullet",
        tone: "ok",
        label: "Molette",
        text: "Défile palette, aide, console et manuel.",
      },
      {
        kind: "bullet",
        tone: "ok",
        label: "Copier",
        text: "Glissez sur le texte : la zone passe en vidéo inversée et part au presse-papiers (OSC 52).",
      },
      {
        kind: "bullet",
        tone: "ok",
        label: "Copier tout",
        text: "/copy copie le texte de la console. Maj+glisser garde la sélection native du terminal.",
      },
      {
        kind: "code",
        lines: [
          "Ctrl+K / Ctrl+P   palette de commandes",
          "Ctrl+R            rafraîchit projet et cloud",
          "Ctrl+B            masque la barre latérale",
          "Ctrl+L            vide la console",
          "Ctrl+V            colle une adresse ou un texte",
          "PgUp / PgDn       défile la console, l'aide, le manuel",
          "↑ / ↓             chapitre du manuel, historique, board",
          "Tab               complète la commande",
          "?                 aide complète",
          "Esc               ferme, quitte le champ, revient à l'accueil",
          "Ctrl+C ×2         quitte le hub",
        ],
      },
      {
        kind: "actions",
        items: [
          { label: "Copier la console (/copy)", action: { kind: "line", line: "/copy" } },
          { label: "Aide complète", action: { kind: "help" } },
        ],
      },
      {
        kind: "tip",
        tone: "info",
        text: "Si le collage reste vide après un glisser : le terminal refuse OSC 52. Utilisez /copy ou Maj+glisser.",
      },
    ],
  },
  {
    id: "results",
    title: "Résultats",
    subtitle: "lire les statuts et le rapport",
    blocks: [
      { kind: "text", text: "Chaque contrôle a un statut. Un contrôle sauté n'est pas un succès." },
      { kind: "status", status: "PASS", text: "le contrôle a réussi" },
      { kind: "status", status: "WARN", text: "un point à corriger, sans blocage" },
      { kind: "status", status: "FAIL", text: "un défaut bloquant" },
      {
        kind: "status",
        status: "SKIPPED",
        text: "le contrôle n'a pas tourné : ce n'est pas un succès",
      },
      {
        kind: "code",
        lines: [
          "FAIL WORLD  3 échec(s) · 12 réussi(s)",
          "  ✗ viewport_meta     page sans balise viewport",
          "  ✓ lang_attribute    langue déclarée : fr",
          "WARN CLEAN  1 avertissement(s)",
          "  ! heading_order     deux titres h1 sur la page",
        ],
      },
      {
        kind: "text",
        text: "Rapport de la dernière exécution : proofcore report text|json|junit|html (dossier .proofcore/reports).",
      },
      {
        kind: "actions",
        items: [
          { label: "Rapport texte", action: { kind: "line", line: "/report text" } },
          { label: "Rapport JSON", action: { kind: "line", line: "/report json" } },
          { label: "Voir Résultats", action: { kind: "view", view: "activity" } },
        ],
      },
    ],
  },
  {
    id: "modules",
    title: "Les 6 familles",
    subtitle: "ce que chaque module mesure",
    blocks: [
      { kind: "bullet", tone: "error", label: "FAIL", text: "protections et sécurité de la page." },
      { kind: "bullet", tone: "ok", label: "CLEAN", text: "lisibilité et qualité de l'interface." },
      {
        kind: "bullet",
        tone: "accent",
        label: "FLOW",
        text: "parcours : formulaires, liens, étapes.",
      },
      {
        kind: "bullet",
        tone: "info",
        label: "WORLD",
        text: "affichage sur plusieurs tailles et langues.",
      },
      {
        kind: "bullet",
        tone: "warn",
        label: "EXIT",
        text: "sortie : exports, permissions, intégrations.",
      },
      { kind: "bullet", tone: "accent", label: "OFFENSE", text: "surface d'attaque visible." },
      {
        kind: "text",
        text: "Sur votre dépôt, proofcore test --module world,flow,exit lance les modules activés. proofcore doctor dit ce qui manque.",
      },
      {
        kind: "actions",
        items: [
          { label: "Ouvrir le board", action: { kind: "view", view: "board" } },
          { label: "Lister les modules", action: { kind: "line", line: "/modules" } },
          { label: "Voir Résultats", action: { kind: "view", view: "activity" } },
        ],
      },
    ],
  },
  {
    id: "cloud",
    title: "Compte et cloud",
    subtitle: "connexion, envoi, état",
    blocks: [
      {
        kind: "code",
        lines: [
          "proofcore login      connexion par navigateur (session 0600)",
          "proofcore logout     retire la session",
          "proofcore whoami     compte et modèle utilisés",
          "proofcore status     état cloud en une ligne",
          "proofcore sync       envoie le dernier run à l'API",
          "proofcore ui         console plein écran (alias dashboard)",
        ],
      },
      {
        kind: "bullet",
        tone: "info",
        label: "API",
        text: "L'URL se règle avec PROOFCORE_API_URL ou --api.",
      },
      {
        kind: "bullet",
        tone: "info",
        label: "CI",
        text: "PROOFCORE_SESSION_COOKIE doit contenir l'en-tête complet ps_session=<valeur>.",
      },
      {
        kind: "actions",
        items: [
          { label: "Voir Account", action: { kind: "view", view: "account" } },
          { label: "Voir Sync", action: { kind: "view", view: "sync" } },
          { label: "Qui suis-je ? (/whoami)", action: { kind: "line", line: "/whoami" } },
        ],
      },
    ],
  },
  {
    id: "help",
    title: "Dépannage",
    subtitle: "quand quelque chose bloque",
    blocks: [
      {
        kind: "bullet",
        tone: "warn",
        label: "Le hub ne s'ouvre pas",
        text: "Il faut un terminal interactif. Utilisez une commande directe : proofcore scan <url>.",
      },
      {
        kind: "bullet",
        tone: "warn",
        label: "Tout est SKIPPED",
        text: "Aucune cible n'est configurée. Ce n'est pas un succès : proofcore doctor donne la liste.",
      },
      {
        kind: "bullet",
        tone: "warn",
        label: "Scan refusé",
        text: "L'API hébergée refuse les adresses internes. Le CLI accepte localhost sur votre machine.",
      },
      {
        kind: "bullet",
        tone: "warn",
        label: "Copie impossible",
        text: "Glissez sur le texte (OSC 52), ou /copy, ou Maj+glisser pour la sélection native.",
      },
      {
        kind: "bullet",
        tone: "warn",
        label: "Une phrase ne scanne pas",
        text: "Une adresse est https://exemple.fr, exemple.fr ou localhost:3000. L'agent s'appelle avec /agent texte.",
      },
      {
        kind: "code",
        lines: [
          "proofcore help              toutes les commandes",
          "proofcore <commande> --help aide d'une commande",
          "proofcore manual            ce manuel en texte",
          "Docs/guides/MANUEL_CLI.md   le manuel complet en fichier",
        ],
      },
      {
        kind: "actions",
        items: [
          { label: "Aide complète", action: { kind: "help" } },
          { label: "Ouvrir la palette", action: { kind: "palette" } },
          { label: "Retour à l'accueil", action: { kind: "view", view: "home" } },
        ],
      },
    ],
  },
];

function paint(theme: HubTheme, tone: Tone, text: string): string {
  switch (tone) {
    case "ok":
      return theme.ok(text);
    case "warn":
      return theme.warn(text);
    case "error":
      return theme.error(text);
    case "info":
      return theme.info(text);
    default:
      return theme.accent(text);
  }
}

function toneOfStatus(status: "PASS" | "WARN" | "FAIL" | "SKIPPED"): Tone {
  if (status === "PASS") return "ok";
  if (status === "WARN") return "warn";
  if (status === "FAIL") return "error";
  return "info";
}

function glyphOfStatus(status: "PASS" | "WARN" | "FAIL" | "SKIPPED"): string {
  if (status === "PASS") return "✓";
  if (status === "WARN") return "!";
  if (status === "FAIL") return "✗";
  return "○";
}

/** Word wrap for plain text, keeping every line within `width` visible cells. */
export function wrapPlain(text: string, width: number): string[] {
  const limit = Math.max(8, width);
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    if (!current) {
      current = word;
      continue;
    }
    if (visibleWidth(`${current} ${word}`) <= limit) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [""];
}

interface ContentLine {
  text: string;
  hits: { col1: number; col2: number; action: ManualAction }[];
}

function contentLines(chapter: ManualChapter, width: number, theme: HubTheme): ContentLine[] {
  const lines: ContentLine[] = [];
  const push = (text: string, hits: ContentLine["hits"] = []): void => {
    lines.push({ text, hits });
  };
  const inner = Math.max(20, width - 6);
  for (const block of chapter.blocks) {
    switch (block.kind) {
      case "text": {
        for (const line of wrapPlain(block.text, inner)) push(`  ${line}`);
        push("");
        break;
      }
      case "bullet": {
        const wrapped = wrapPlain(`${block.label} — ${block.text}`, inner);
        wrapped.forEach((line, index) => {
          const head = index === 0 ? `  ${paint(theme, block.tone, "●")} ` : "    ";
          push(`${head}${line}`);
        });
        push("");
        break;
      }
      case "tip": {
        const wrapped = wrapPlain(block.text, inner);
        const color = (text: string) => paint(theme, block.tone, text);
        push(`  ${color("╭─")}${color("─".repeat(Math.max(2, inner)))}${color("╮")}`);
        for (const line of wrapped) {
          push(`  ${color("│")} ${line}`);
        }
        push(`  ${color("╰─")}${color("─".repeat(Math.max(2, inner)))}${color("╯")}`);
        push("");
        break;
      }
      case "status": {
        const tone = toneOfStatus(block.status);
        const badge = `${glyphOfStatus(block.status)} ${block.status.padEnd(7)}`;
        push(`  ${theme.bold(paint(theme, tone, badge))} ${theme.dim(block.text)}`);
        break;
      }
      case "code": {
        push(`  ${theme.dim(`┌${"─".repeat(Math.max(2, inner))}┐`)}`);
        for (const line of block.lines) {
          push(`  ${theme.dim("│")} ${truncateVisible(line, inner)}`);
        }
        push(`  ${theme.dim(`└${"─".repeat(Math.max(2, inner))}┘`)}`);
        push("");
        break;
      }
      case "art": {
        for (const line of block.lines) push(`  ${theme.dim(line)}`);
        push("");
        break;
      }
      case "actions": {
        // Buttons wrapped like words; each one records where it sits for the hit map.
        let text = "  ";
        let used = 2;
        let hits: ContentLine["hits"] = [];
        const flush = () => {
          push(text, hits);
          text = "  ";
          used = 2;
          hits = [];
        };
        for (const item of block.items) {
          const token = `[ ${item.label} ]`;
          const length = visibleWidth(token);
          if (used > 2 && used + length + 2 > width) flush();
          const col1 = used + 1;
          const painted = theme.accent(token);
          text += `${painted}  `;
          hits.push({ col1, col2: col1 + length - 1, action: item.action });
          used += length + 2;
        }
        flush();
        push("");
        break;
      }
    }
  }
  // Collapse the final blank so the scrollbar does not show an empty last page.
  while (lines.length > 0 && lines[lines.length - 1]?.text === "") lines.pop();
  return lines;
}

export interface ManualRender {
  lines: string[];
  hits: ManualHit[];
  maxScroll: number;
  page: number;
  chapter: number;
}

/**
 * Renders the manual body for one chapter at a given scroll.
 *
 * Pure: same inputs, same frame, so the tests assert on what a person reads and on where
 * each button lands, without a terminal.
 */
export function renderManual(
  chapterIndex: number,
  width: number,
  height: number,
  scroll: number,
  theme: HubTheme
): ManualRender {
  const total = MANUAL_CHAPTERS.length;
  const index = Math.max(0, Math.min(chapterIndex, total - 1));
  const chapter = MANUAL_CHAPTERS[index] as ManualChapter;
  const lines: string[] = [];
  const hits: ManualHit[] = [];

  lines.push(
    truncateVisible(
      `◆ MANUEL  ${index + 1}/${total}  ${theme.bold(chapter.title)}  ${theme.dim(chapter.subtitle)}`,
      width
    )
  );
  lines.push("");

  // Chapter tabs: `[1 Démarrer] [2 Scanner] ...`, wrapped to the width.
  let tabText = "  ";
  let tabUsed = 2;
  const tabRows: { col1: number; col2: number; chapter: number; token: string }[] = [];
  for (let position = 0; position < total; position += 1) {
    const item = MANUAL_CHAPTERS[position] as ManualChapter;
    const token = `[${position + 1} ${item.title}]`;
    const length = visibleWidth(token);
    if (tabUsed > 2 && tabUsed + length + 1 > width) {
      lines.push(tabText);
      tabText = "  ";
      tabUsed = 2;
    }
    const col1 = tabUsed + 1;
    tabRows.push({ col1, col2: col1 + length - 1, chapter: position, token });
    tabText += `${position === index ? theme.bold(theme.accent(token)) : theme.dim(token)} `;
    tabUsed += length + 1;
  }
  lines.push(tabText);
  const tabsHeight = lines.length - 2;

  const content = contentLines(chapter, width, theme);
  const area = Math.max(1, height - lines.length);
  const maxScroll = Math.max(0, content.length - area);
  const from = Math.max(0, Math.min(scroll, maxScroll));
  const visible = content.slice(from, from + area);
  while (visible.length < area) visible.push({ text: "", hits: [] });
  for (const line of visible) lines.push(line.text);

  // Tabs hit rows: the first tab row sits at index 2.
  let tabLineIndex = 2;
  let lastRow = -1;
  for (const tab of tabRows) {
    if (tab.col1 === 3) {
      lastRow += 1;
      tabLineIndex = 2 + lastRow;
    }
    hits.push({
      row: tabLineIndex,
      col1: tab.col1,
      col2: tab.col2,
      action: { kind: "tab", chapter: tab.chapter },
    });
  }
  const contentStart = 2 + tabsHeight;
  visible.forEach((line, offset) => {
    for (const hit of line.hits) {
      hits.push({
        row: contentStart + offset,
        col1: hit.col1,
        col2: hit.col2,
        action: hit.action,
      });
    }
  });

  return {
    lines: lines.slice(0, height),
    hits: hits.filter((hit) => hit.row >= 0 && hit.row < height),
    maxScroll,
    page: from,
    chapter: index,
  };
}

/** The manual as plain text, for `proofcore manual` outside the hub. */
export function manualPlainText(): string {
  const out: string[] = [];
  MANUAL_CHAPTERS.forEach((chapter, index) => {
    out.push(`${index + 1}. ${chapter.title} — ${chapter.subtitle}`);
    out.push("");
    for (const block of chapter.blocks) {
      switch (block.kind) {
        case "text":
          out.push(`  ${block.text}`);
          out.push("");
          break;
        case "bullet":
          out.push(`  ● ${block.label} — ${block.text}`);
          out.push("");
          break;
        case "tip":
          out.push(`  [${block.text}]`);
          out.push("");
          break;
        case "status":
          out.push(`  ${block.status.padEnd(7)} ${block.text}`);
          break;
        case "code":
        case "art":
          for (const line of block.lines) out.push(`  ${line}`);
          out.push("");
          break;
        case "actions":
          out.push(`  Essayer : ${block.items.map((item) => `[ ${item.label} ]`).join("  ")}`);
          out.push("");
          break;
      }
    }
  });
  return out.join("\n").trimEnd();
}
