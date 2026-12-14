import { ArrowLeft, Check, Copy } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { useI18n } from "../../i18n/index.js";
import { PageHeader } from "../../layouts/AppLayout.js";

const COMMANDS = [
  { command: "proofcore", fr: "Ouvre le hub plein écran.", en: "Opens the full-screen hub." },
  {
    command: "proofcore login",
    fr: "Connecte ce poste au compte et reprend le modèle IA du site.",
    en: "Connects this machine to the account and pulls the site AI model.",
  },
  {
    command: "proofcore doctor",
    fr: "Vérifie le poste, les conflits et les permissions.",
    en: "Checks the machine, conflicts and permissions.",
  },
  {
    command: "proofcore test --module world,flow,exit",
    fr: "Exécute les trois modules choisis, en local.",
    en: "Runs the three selected modules locally.",
  },
  {
    command: "proofcore audit fail https://example.com",
    fr: "Audite une URL réelle sans quitter la machine.",
    en: "Audits a real URL without leaving this machine.",
  },
  {
    command: "proofcore sync",
    fr: "Envoie les résultats au compte, jamais le code source.",
    en: "Sends results to the account, never the source code.",
  },
  {
    command: "proofcore update",
    fr: "Vérifie une release et remplace le moteur après validation.",
    en: "Checks a release and replaces the engine after verification.",
  },
];

const SHORTCUTS = [
  { keys: "↑ / ↓", fr: "Historique des commandes", en: "Command history" },
  { keys: "Tab", fr: "Complète une commande", en: "Completes a command" },
  { keys: "PgUp / PgDn", fr: "Fait défiler la sortie", en: "Scrolls the output" },
  { keys: "Ctrl+C", fr: "Interrompt le tour en cours", en: "Interrupts the current turn" },
  { keys: "Ctrl+D", fr: "Quitte le hub", en: "Leaves the hub" },
];

/** The CLI guide lives inside the app shell: opening /docs used to drop the user on the marketing site. */
export function CliDocs() {
  const { locale } = useI18n();
  const fr = locale === "fr";
  const [copied, setCopied] = useState<string | null>(null);

  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(value);
      window.setTimeout(() => setCopied(null), 1400);
    } catch {
      setCopied(null);
    }
  };

  return (
    <div className="scr ws-enter">
      <PageHeader
        title={fr ? "Le moteur dans le terminal" : "The engine in the terminal"}
        description={
          fr
            ? "Les commandes de tous les jours. Copiez, puis collez dans un terminal à la racine de votre projet."
            : "The everyday commands. Copy one, then paste it in a terminal at the root of your project."
        }
        actions={
          <Link to="/app/cli" className="app-btn">
            <ArrowLeft size={16} /> {fr ? "Retour au CLI" : "Back to CLI"}
          </Link>
        }
      />

      <section className="ws-panel scr-flush" aria-label={fr ? "Commandes" : "Commands"}>
        <ul className="scr-commands">
          {COMMANDS.map((entry) => (
            <li key={entry.command}>
              <code>{entry.command}</code>
              <p>{fr ? entry.fr : entry.en}</p>
              <button
                type="button"
                className="ws-icon"
                onClick={() => void copy(entry.command)}
                aria-label={fr ? `Copier ${entry.command}` : `Copy ${entry.command}`}
              >
                {copied === entry.command ? <Check size={18} /> : <Copy size={18} />}
              </button>
            </li>
          ))}
        </ul>
      </section>
      <p className="sr-only" role="status">
        {copied ? (fr ? "Copié" : "Copied") : ""}
      </p>

      <div className="scr-pair">
        <section className="scr-section" aria-labelledby="cli-hub-title">
          <header className="scr-head">
            <h2 id="cli-hub-title">{fr ? "Le hub plein écran" : "The full-screen hub"}</h2>
            <p>
              {fr
                ? "Tapez proofcore sans rien d'autre. Il fonctionne aussi dans un terminal distant ou dans la CI."
                : "Type proofcore and nothing else. It also works in a remote terminal or in CI."}
            </p>
          </header>
          <dl className="scr-facts">
            {SHORTCUTS.map((entry) => (
              <div key={entry.keys}>
                <dt>{fr ? entry.fr : entry.en}</dt>
                <dd>
                  <kbd>{entry.keys}</kbd>
                </dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="scr-section" aria-labelledby="cli-local-title">
          <header className="scr-head">
            <h2 id="cli-local-title">{fr ? "Ce qui reste chez vous" : "What stays with you"}</h2>
          </header>
          <ul className="scr-limits">
            <li>
              {fr
                ? "Lecture, modification, tests et audits tournent sur votre machine. La synchronisation n'envoie pas le code source."
                : "Reads, edits, tests and audits run on your machine. Sync does not send the source code."}
            </li>
            <li>
              {fr
                ? "La clé du modèle reste chiffrée sur le site. Le moteur passe par votre session."
                : "The model key stays encrypted on the site. The engine goes through your session."}
            </li>
            <li>
              {fr
                ? "La session est lue dans ~/.config/proofcore/session.json, lisible par vous seul (mode 0600)."
                : "The session is read from ~/.config/proofcore/session.json, readable only by you (mode 0600)."}
            </li>
          </ul>
        </section>
      </div>
    </div>
  );
}
