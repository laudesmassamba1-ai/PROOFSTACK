import { ArrowRight, ChevronDown, FolderKanban, ScanLine, Terminal } from "lucide-react";
import { Link } from "react-router";
import { PaintedShape } from "../../components/brand/PaintedShape.js";
import { useI18n } from "../../i18n/index.js";
import { PageHeader } from "../../layouts/AppLayout.js";
import { MODULE_COPY } from "../../lib/modules.js";

/**
 * The in-app guide: where to start, what each check looks at, how to read a result, and
 * what the product does not do.
 *
 * Names, questions and limits come from `MODULE_COPY`, the same text as the home page and
 * the module screens, so the guide cannot describe a check differently from the check.
 */

type Copy = { fr: string; en: string };

const START_PATHS: { icon: typeof ScanLine; title: Copy; body: Copy; to: string }[] = [
  {
    icon: ScanLine,
    title: { fr: "Vérifier une adresse", en: "Check an address" },
    body: {
      fr: "Collez une URL. Pas de projet à créer, rien à installer.",
      en: "Paste a URL. No project to create, nothing to install.",
    },
    to: "/app/start",
  },
  {
    icon: FolderKanban,
    title: { fr: "Suivre un site", en: "Track a site" },
    body: {
      fr: "Créez un projet pour garder l'historique et les corrections au même endroit.",
      en: "Create a project to keep its history and fixes in one place.",
    },
    to: "/app/projects",
  },
  {
    icon: Terminal,
    title: { fr: "Automatiser dans la CI", en: "Automate in CI" },
    body: {
      fr: "Le CLI lance les contrôles sur votre machine. Vous décidez quand envoyer le rapport.",
      en: "The CLI runs the checks on your machine. You decide when to send the report.",
    },
    to: "/app/cli",
  },
];

const MODULES = ["world", "flow", "exit", "fail", "clean"] as const;

const STATUSES: { tone: string; label: Copy; body: Copy }[] = [
  {
    tone: "app-badge-success",
    label: { fr: "Réussi", en: "Passed" },
    body: {
      fr: "Le contrôle a tourné. Ce qu'il a vu respecte la règle.",
      en: "The check ran. What it saw follows the rule.",
    },
  },
  {
    tone: "app-badge-danger",
    label: { fr: "Échec", en: "Failed" },
    body: {
      fr: "La règle n'est pas respectée. Corrigez d'abord ceux‑là.",
      en: "The rule is not met. Fix these first.",
    },
  },
  {
    tone: "app-badge-warning",
    label: { fr: "Avertissement", en: "Warning" },
    body: {
      fr: "Rien de bloquant, mais un choix à faire.",
      en: "Nothing blocking, but a choice to make.",
    },
  },
  {
    tone: "",
    label: { fr: "Ignoré", en: "Skipped" },
    body: {
      fr: "Le contrôle n'a pas pu tourner. La raison est écrite à côté.",
      en: "The check could not run. The reason is written next to it.",
    },
  },
  {
    tone: "",
    label: { fr: "Non mesuré", en: "Not measured" },
    body: {
      fr: "Personne n'a encore regardé. Aucun score n'est affiché.",
      en: "Nobody has looked yet. No score is shown.",
    },
  },
];

const LIMITS: Copy[] = [
  {
    fr: "Pendant un scan d'adresse, le navigateur bloque tout envoi : aucun formulaire ne part, aucun paiement n'est déclenché.",
    en: "During an address scan the browser blocks every write: no form is sent, no payment is triggered.",
  },
  {
    fr: "Un contrôle ignoré n'est jamais compté comme réussi.",
    en: "A skipped check is never counted as passed.",
  },
  {
    fr: "Un rapport sans échec ne prouve pas que le site est sans défaut.",
    en: "A report with no failure does not prove the site is free of defects.",
  },
  {
    fr: "L'assistant explique et propose. Le verdict vient des contrôles.",
    en: "The assistant explains and suggests. The verdict comes from the checks.",
  },
];

const GLOSSARY: { term: Copy; body: Copy }[] = [
  {
    term: { fr: "Espace de travail", en: "Workspace" },
    body: {
      fr: "Contient vos projets, vos résultats et votre équipe, séparés des autres comptes.",
      en: "Holds your projects, results and team, separate from other accounts.",
    },
  },
  {
    term: { fr: "Projet", en: "Project" },
    body: {
      fr: "Un site suivi : son adresse, son environnement, les contrôles autorisés.",
      en: "A tracked site: its address, its environment, the checks you allow.",
    },
  },
  {
    term: { fr: "Exécution", en: "Run" },
    body: {
      fr: "Un passage de contrôles, avec sa date, sa durée et ses constats.",
      en: "One pass of checks, with its date, duration and findings.",
    },
  },
  {
    term: { fr: "Constat", en: "Finding" },
    body: {
      fr: "Ce qui a été vu, la règle, et ce que cela change pour un visiteur.",
      en: "What was seen, the rule, and what it changes for a visitor.",
    },
  },
  {
    term: { fr: "Jeton de projet", en: "Project token" },
    body: {
      fr: "Un accès limité à un projet, affiché une fois, pour le CLI ou la CI.",
      en: "Access limited to one project, shown once, for the CLI or CI.",
    },
  },
];

export function GuidePage() {
  const { locale } = useI18n();
  const fr = locale === "fr";
  const pick = (copy: Copy) => (fr ? copy.fr : copy.en);

  return (
    <div className="app-page scr scr-guide ws-enter">
      <PageHeader
        title={fr ? "Aide" : "Help"}
        description={
          fr
            ? "PROOFCORE utilise votre site comme un visiteur et montre ce qui casse. Voici par où commencer et comment lire ce qu'il trouve."
            : "PROOFCORE uses your site like a visitor and shows what breaks. Here is where to start and how to read what it finds."
        }
      />

      <nav className="ws-panel scr-flush scr-doors" aria-label={fr ? "Par où commencer" : "Start"}>
        {START_PATHS.map((path) => {
          const Icon = path.icon;
          return (
            <Link key={path.to} to={path.to}>
              <Icon size={20} aria-hidden />
              <span>
                <strong>{pick(path.title)}</strong>
                <small>{pick(path.body)}</small>
              </span>
              <ArrowRight size={18} aria-hidden />
            </Link>
          );
        })}
      </nav>

      <section className="scr-section" aria-labelledby="guide-checks-title">
        <header className="scr-head">
          <h2 id="guide-checks-title">{fr ? "Cinq contrôles" : "Five checks"}</h2>
          <p>
            {fr
              ? "Chacun répond à une question. Sa forme est pleine quand il a mesuré, pointillée quand il n'a pas encore tourné."
              : "Each answers one question. Its shape is solid once it has measured, dotted while it has not run yet."}
          </p>
        </header>
        <ul className="scr-checklist">
          {MODULES.map((id) => {
            const info = MODULE_COPY[id];
            return (
              <li key={id}>
                <PaintedShape module={id} size={64} />
                <div>
                  <h3>
                    <Link to={`/app/modules/${id}`}>{pick(info.name)}</Link>
                  </h3>
                  <p>{pick(info.question)}</p>
                </div>
                <div>
                  <p>{pick(info.body)}</p>
                  {/* CLEAN's note about contrast predates the browser visit; the module
                      screen carries its own limits, so the guide does not repeat it. */}
                  {id === "clean" ? null : <small>{pick(info.deeper)}</small>}
                </div>
              </li>
            );
          })}
        </ul>
        <p className="scr-foot-note">
          {fr ? "Un sixième module, " : "A sixth module, "}
          <Link className="ws-link" to="/app/modules/offense">
            {pick(MODULE_COPY.offense.name)}
          </Link>
          {fr
            ? ", lit ce que votre code public révèle. Ses sondes actives demandent de prouver que le site est à vous."
            : ", reads what your public code gives away. Its active probes require proof that the site is yours."}
        </p>
      </section>

      <div className="scr-pair">
        <section className="scr-section" aria-labelledby="guide-status-title">
          <header className="scr-head">
            <h2 id="guide-status-title">{fr ? "Lire un résultat" : "Reading a result"}</h2>
          </header>
          <dl className="scr-legend">
            {STATUSES.map((status) => (
              <div key={status.label.fr}>
                <dt>
                  <span className={`app-badge ${status.tone}`}>{pick(status.label)}</span>
                </dt>
                <dd>{pick(status.body)}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="scr-section" aria-labelledby="guide-limits-title">
          <header className="scr-head">
            <h2 id="guide-limits-title">{fr ? "Ce qu'il faut savoir" : "Good to know"}</h2>
          </header>
          <ul className="scr-limits">
            {LIMITS.map((limit) => (
              <li key={limit.fr}>{pick(limit)}</li>
            ))}
          </ul>
        </section>
      </div>

      <details className="scr-more scr-foot scr-section">
        <summary>
          {fr ? "Les mots de l'application" : "Words used in the app"}
          <ChevronDown size={18} aria-hidden />
        </summary>
        <dl className="scr-legend scr-legend-words">
          {GLOSSARY.map((entry) => (
            <div key={entry.term.fr}>
              <dt>{pick(entry.term)}</dt>
              <dd>{pick(entry.body)}</dd>
            </div>
          ))}
        </dl>
      </details>
    </div>
  );
}
