import { ArrowRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { PaintedShape } from "../components/brand/PaintedShape.js";
import { PaintMorph } from "../components/marketing/PaintMorph.js";
import { Band, ClosingBand, SiteHero, SitePage } from "../components/marketing/Site.js";
import { VisitLoop } from "../components/marketing/VisitLoop.js";
import { VisitSample } from "../components/marketing/VisitSample.js";
import { GESTURES, SAMPLE_JOURNEYS } from "../components/marketing/visit.js";
import { StatusIcon, StatusMark } from "../components/v2/StatusMark.js";
import { useI18n } from "../i18n/index.js";
import { LEAD_MODULES, type LeadModule, MODULE_COPY } from "../lib/modules.js";

const COPY = {
  fr: {
    title: "Un navigateur visite votre page comme une personne",
    lede: "Il défile, écrit, appuie, passe au téléphone. PROOFCORE note ce qui casse et vous dit comment le corriger.",
    prices: "Voir les tarifs",
    visitFoot: "Extrait d'une visite réelle de notre site, le 14 décembre 2026, en 24 secondes.",
    loopTitle: "Il se sert de votre site, comme vos visiteurs",
    loopLede:
      "Reconstitution sur un site d'exemple. La visite au navigateur se lance depuis votre compte ; sans compte, le premier scan lit la page.",
    modulesTitle: "Cinq contrôles, cinq questions",
    modulesLede:
      "Chaque module lit la page, puis envoie le navigateur faire ce que la lecture ne peut pas montrer.",
    aiTitle: ["L'IA propose,", "le navigateur mesure"],
    aiLede:
      "L'IA choisit jusqu'à cinq parcours parmi les boutons que le navigateur a lus. Le navigateur appuie, et c'est ce qu'il voit qui décide du résultat.",
    columns: ["Ce que veut le visiteur", "Bouton pressé", "Ce que le navigateur a vu"],
    aiFoot:
      "Même visite de notre site. Ici, les parcours ont été choisis d'après les libellés, sans IA : c'est ce qui se passe quand aucun modèle n'est disponible. La mesure est la même.",
    rules: [
      [
        "Rien n'est envoyé",
        "Avant d'appuyer ou d'écrire sur la page, le navigateur bloque toute requête qui modifierait quelque chose chez vous.",
      ],
      [
        "Certains boutons restent intouchés",
        "Déconnexion, suppression, annulation : jamais pressés, même si l'IA le demande.",
      ],
      ["Pas de vert par défaut", "Un geste impossible s'affiche « non testé », avec la raison."],
    ],
    reportTitle: "Un rapport que vous pouvez transmettre",
    reportLede:
      "Chaque problème dit ce qui a été vu, ce que cela coûte à vos visiteurs et comment le corriger.",
    formats: [
      ["PDF", "pour un client ou une direction"],
      ["Markdown", "pour un dépôt ou un ticket"],
      ["JSON", "pour vos propres outils"],
    ],
    finding: {
      name: "Politique de sécurité du contenu",
      rows: [
        ["Observé", "absente"],
        [
          "Conséquence",
          "Un script injecté par une dépendance ou un champ mal filtré s'exécute avec tous les droits de la page.",
        ],
        ["Correction", "Publier une politique qui n'autorise que vos propres origines."],
      ],
      foot: "Relevé sur example.com le 14 décembre 2026.",
    },
    machineTitle: "Les mêmes contrôles sur votre machine",
    machineLede:
      "L'application de bureau ajoute un navigateur, un terminal et un assistant qui montre chaque modification de fichier avant de l'écrire. La ligne de commande lance les contrôles dans votre intégration continue.",
    machine: "Installer l'application ou la CLI",
  },
  en: {
    title: "A browser visits your page the way a person would",
    lede: "It scrolls, types, presses, switches to a phone. PROOFCORE records what breaks and tells you how to fix it.",
    prices: "See the prices",
    visitFoot: "Extract from a real visit to our own site, 14 December 2026, in 24 seconds.",
    loopTitle: "It uses your site the way your visitors do",
    loopLede:
      "Reconstruction on an example site. The browser visit starts from your account; without an account, the first scan reads the page.",
    modulesTitle: "Five checks, five questions",
    modulesLede:
      "Each module reads the page, then sends the browser to do what reading cannot show.",
    aiTitle: ["The AI proposes,", "the browser measures"],
    aiLede:
      "The AI picks up to five journeys from the buttons the browser has read. The browser presses them, and what it sees decides the result.",
    columns: ["What the visitor wants", "Button pressed", "What the browser saw"],
    aiFoot:
      "Same visit to our site. Here the journeys were chosen from the labels, without AI: that is what happens when no model is available. The measurement is the same.",
    rules: [
      [
        "Nothing is sent",
        "Before it presses or types anything, the browser blocks every request that would change something on your side.",
      ],
      [
        "Some buttons are left alone",
        "Sign out, delete, cancel: never pressed, even when the AI asks.",
      ],
      ["No green by default", "A gesture that cannot be made reads “not tested”, with the reason."],
    ],
    reportTitle: "A report you can hand over",
    reportLede: "Each problem says what was seen, what it costs your visitors and how to fix it.",
    formats: [
      ["PDF", "for a client or a manager"],
      ["Markdown", "for a repository or a ticket"],
      ["JSON", "for your own tools"],
    ],
    finding: {
      name: "Content Security Policy",
      rows: [
        ["Observed", "absent"],
        [
          "Consequence",
          "A script injected through a dependency or a poorly filtered field runs with every right the page has.",
        ],
        ["Fix", "Publish a policy that only allows your own origins."],
      ],
      foot: "Recorded on example.com on 14 December 2026.",
    },
    machineTitle: "The same checks on your machine",
    machineLede:
      "The desktop app adds a browser, a terminal and an assistant that shows every file change before writing it. The command line runs the checks in your continuous integration.",
    machine: "Install the app or the CLI",
  },
} as const;

/** What the product does, told with pieces of the product. */
export function Product() {
  const { t, locale } = useI18n();
  const copy = COPY[locale];
  const list = useRef<HTMLUListElement | null>(null);
  const [read, setRead] = useState<LeadModule>("world");

  // The check on the reader's eye line gives its shape to the painted object beside the list.
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries)
          if (entry.isIntersecting)
            setRead((entry.target as HTMLElement).dataset.module as LeadModule);
      },
      { rootMargin: "-45% 0px -55% 0px" }
    );
    for (const item of list.current?.querySelectorAll("[data-module]") ?? [])
      observer.observe(item);
    return () => observer.disconnect();
  }, []);
  return (
    <SitePage>
      <SiteHero
        pose="hero"
        title={copy.title}
        lede={copy.lede}
        aside={<VisitSample foot={copy.visitFoot} />}
      >
        <div className="st-actions">
          <Link to="/signup" className="v2-btn v2-btn-primary">
            {t("nav.cta")}
            <ArrowRight size={18} aria-hidden="true" />
          </Link>
          <Link to="/pricing" className="v2-link">
            {copy.prices}
          </Link>
        </div>
      </SiteHero>

      <Band tone="paper" id="modules">
        <div className="st-split">
          <div className="st-pin">
            <h2 className="v2-title" data-rise="0">
              {copy.modulesTitle}
            </h2>
            <p className="st-lede" data-rise="1">
              {copy.modulesLede}
            </p>
            <PaintMorph module={read} />
          </div>
          <ul className="st-modules" ref={list}>
            {LEAD_MODULES.map((module) => (
              <li key={module} data-module={module}>
                <Link to={`/${module}`}>
                  <PaintedShape module={module} size={92} />
                  <div>
                    <p>{module.toUpperCase()}</p>
                    <h3 className="v2-heading">{MODULE_COPY[module].question[locale]}</h3>
                    <ul>
                      {GESTURES[module][locale].map((gesture) => (
                        <li key={gesture}>{gesture}</li>
                      ))}
                    </ul>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </Band>

      <Band>
        <h2 className="v2-title" data-rise="0">
          {copy.loopTitle}
        </h2>
        <p className="st-lede st-wide" data-rise="1">
          {copy.loopLede}
        </p>
        <VisitLoop />
      </Band>

      <Band>
        <h2 className="v2-title" data-rise="0">
          <span className="st-line">{copy.aiTitle[0]}</span>{" "}
          <span className="st-line">{copy.aiTitle[1]}</span>
        </h2>
        <p className="st-lede st-wide" data-rise="1">
          {copy.aiLede}
        </p>
        <table className="st-journeys">
          <thead>
            <tr>
              {copy.columns.map((column) => (
                <th key={column} scope="col">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {SAMPLE_JOURNEYS.map((journey) => (
              <tr key={journey.control}>
                <td>{journey.goal[locale]}</td>
                <td>
                  <span className="st-pressed">{journey.control}</span>
                </td>
                <td data-verdict="pass">
                  <StatusIcon verdict="pass" size={16} />
                  {journey.seen[locale]}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="st-foot-note">{copy.aiFoot}</p>
        <dl className="st-rules">
          {copy.rules.map(([term, text], index) => (
            <div key={term} data-rise={index}>
              <dt>{term}</dt>
              <dd>{text}</dd>
            </div>
          ))}
        </dl>
      </Band>

      <Band tone="paper">
        <div className="st-report">
          <div>
            <h2 className="v2-title" data-rise="0">
              {copy.reportTitle}
            </h2>
            <p className="st-lede" data-rise="1">
              {copy.reportLede}
            </p>
            <dl className="st-formats" data-rise="2">
              {copy.formats.map(([name, use]) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>{use}</dd>
                </div>
              ))}
            </dl>
          </div>
          <article className="st-finding" data-rise="1">
            <header>
              <h3 className="v2-heading">{copy.finding.name}</h3>
              <StatusMark verdict="fail" locale={locale} />
            </header>
            <dl>
              {copy.finding.rows.map(([term, text]) => (
                <div key={term}>
                  <dt>{term}</dt>
                  <dd>{text}</dd>
                </div>
              ))}
            </dl>
            <pre>
              <code>
                {
                  "add_header Content-Security-Policy\n  \"default-src 'self'; img-src 'self' data:;\n   object-src 'none'; base-uri 'self'\" always;"
                }
              </code>
            </pre>
            <p>{copy.finding.foot}</p>
          </article>
        </div>
      </Band>

      <Band>
        <div className="st-machine">
          <h2 className="v2-title" data-rise="0">
            {copy.machineTitle}
          </h2>
          <div data-rise="1">
            <p className="st-lede">{copy.machineLede}</p>
            <Link to="/download" className="v2-link">
              {copy.machine}
            </Link>
          </div>
        </div>
      </Band>

      <ClosingBand />
    </SitePage>
  );
}
