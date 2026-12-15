import { type ReactNode, useEffect } from "react";
import { Link, useLocation } from "react-router";
import { Band, ClosingBand, Rows, SiteHero, SitePage } from "../components/marketing/Site.js";
import { useI18n } from "../i18n/index.js";

/**
 * How to use what exists today. Every command below is one `proofcore --help` lists, and
 * the last chapter says what does not exist, so that nobody looks for it.
 */
interface Chapter {
  id: string;
  title: string;
  body: ReactNode;
}

function Code({ children }: { children: string }) {
  return (
    <pre className="st-code">
      <code>{children}</code>
    </pre>
  );
}

const WORKFLOW = `jobs:
  proofcore:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: npm i -g proofcore
      - run: proofcore test --format junit,html`;

const MCP = `{
  "mcpServers": {
    "proofcore": { "command": "proofcore", "args": ["mcp"] }
  }
}`;

function chapters(fr: boolean): Chapter[] {
  return [
    {
      id: "site",
      title: fr ? "Analyser un site" : "Analyse a site",
      body: (
        <>
          <ol className="st-steps">
            {(fr
              ? [
                  "Donnez une adresse publique, depuis l'accueil ou votre espace.",
                  "Choisissez les contrôles à lancer. Les cinq sont cochés.",
                  "Suivez la visite image par image, puis lisez le rapport.",
                ]
              : [
                  "Give a public address, from the home page or your workspace.",
                  "Choose the checks to run. All five are ticked.",
                  "Follow the visit picture by picture, then read the report.",
                ]
            ).map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <p>
            {fr
              ? "Un compte gratuit donne deux analyses d'une page, avec une partie du rapport. L'exploration de tout le site et les pages derrière une connexion demandent "
              : "A free account gives two one-page analyses, with part of the report. Reading the whole site and the pages behind a sign-in need "}
            <Link to="/pricing">{fr ? "une offre payante" : "a paid plan"}</Link>.
          </p>
        </>
      ),
    },
    {
      id: "report",
      title: fr ? "Lire le rapport" : "Read the report",
      body: (
        <Rows
          items={
            fr
              ? [
                  ["Réussi", "Le contrôle a été mesuré et rien ne gêne vos visiteurs."],
                  ["Alerte", "Un défaut réel, sans conséquence immédiate."],
                  [
                    "Échec",
                    "Un défaut à corriger. Le rapport donne la correction et la façon de vérifier.",
                  ],
                  [
                    "Non testé",
                    "Le geste était impossible. La raison est écrite, et il ne compte pas comme réussi.",
                  ],
                ]
              : [
                  ["Passed", "The check was measured and nothing hinders your visitors."],
                  ["Warning", "A real defect, with no immediate consequence."],
                  ["Failed", "A defect to fix. The report gives the fix and the way to verify it."],
                  [
                    "Not tested",
                    "The gesture could not be made. The reason is written, and it does not count as passed.",
                  ],
                ]
          }
        />
      ),
    },
    {
      id: "cli",
      title: fr ? "Installer la ligne de commande" : "Install the command line",
      body: (
        <>
          <p>{fr ? "Il faut Node 22 ou plus récent." : "You need Node 22 or newer."}</p>
          <Code>{"npm i -g proofcore\nproofcore doctor"}</Code>
          <p>
            {fr
              ? "« doctor » vérifie votre machine et dit ce qui manque. Des installateurs sans Node sont sur la page "
              : "“doctor” checks your machine and says what is missing. Installers that need no Node are on the "}
            <Link to="/download">{fr ? "Télécharger" : "Download page"}</Link>.
          </p>
        </>
      ),
    },
    {
      id: "url",
      title: fr ? "Contrôler une adresse" : "Check an address",
      body: (
        <>
          <Code>
            {
              "proofcore check https://example.com\nproofcore scan https://example.com --crawl --max-pages 50"
            }
          </Code>
          <Rows
            items={
              fr
                ? [
                    ["check", "La sécurité et la qualité d'une page."],
                    ["scan", "Tous les contrôles. Avec --crawl, sur tout le site."],
                    [
                      "--login-url",
                      "Se connecte avant de lire. Utilisez un compte créé pour cela, en lecture seule.",
                    ],
                  ]
                : [
                    ["check", "The security and the quality of one page."],
                    ["scan", "Every check. With --crawl, on the whole site."],
                    [
                      "--login-url",
                      "Signs in before reading. Use an account made for this, read-only.",
                    ],
                  ]
            }
          />
        </>
      ),
    },
    {
      id: "project",
      title: fr ? "Tester votre projet" : "Test your project",
      body: (
        <>
          <Code>
            {
              "proofcore init\nproofcore validate\nproofcore test --module world,flow,exit\nproofcore report html"
            }
          </Code>
          <p>
            {fr
              ? "« init » crée proofcore.config.ts et vous guide. Les rapports s'écrivent dans .proofcore/reports. « proofcore sync » les envoie à votre espace, seulement quand vous le lancez."
              : "“init” creates proofcore.config.ts and guides you. Reports are written to .proofcore/reports. “proofcore sync” sends them to your workspace, only when you run it."}
          </p>
        </>
      ),
    },
    {
      id: "ci",
      title: fr ? "Bloquer une livraison défectueuse" : "Stop a faulty release",
      body: (
        <>
          <p>
            {fr
              ? "La commande échoue quand un défaut est trouvé, et votre intégration continue s'arrête avec elle. Exemple avec GitHub Actions :"
              : "The command fails when a defect is found, and your continuous integration stops with it. Example with GitHub Actions:"}
          </p>
          <Code>{WORKFLOW}</Code>
          <Rows
            items={
              fr
                ? [
                    ["Code 0", "Tout est passé."],
                    ["Code 1", "Au moins un défaut."],
                    ["Code 2", "L'outil n'a pas pu faire son travail."],
                    ["Code 3", "Exécution annulée."],
                    ["Code 64", "Commande mal écrite."],
                  ]
                : [
                    ["Code 0", "Everything passed."],
                    ["Code 1", "At least one defect."],
                    ["Code 2", "The tool could not do its work."],
                    ["Code 3", "Run cancelled."],
                    ["Code 64", "The command is written wrongly."],
                  ]
            }
          />
        </>
      ),
    },
    {
      id: "ai",
      title: fr ? "Connecter une IA" : "Connect an AI",
      body: (
        <>
          <p>
            {fr
              ? "PROOFCORE fonctionne sans IA : les contrôles sont mesurés, et le navigateur choisit ses parcours d'après le nom des boutons. Une IA ajoute deux choses, selon la façon dont vous la connectez."
              : "PROOFCORE works without AI: the checks are measured, and the browser chooses its journeys from the names of the buttons. An AI adds two things, depending on how you connect it."}
          </p>
          <h3>
            {fr ? "Avec une clé d'API, dans votre espace" : "With an API key, in your workspace"}
          </h3>
          <p>
            {fr
              ? "Ouvrez l'assistant et enregistrez la clé de votre fournisseur. L'IA propose alors les parcours de la visite, explique chaque problème et prépare sa correction. Le résultat reste celui que le navigateur a mesuré."
              : "Open the assistant and save your provider's key. The AI then proposes the journeys of the visit, explains each problem and prepares its fix. The result stays the one the browser measured."}{" "}
            <Link to="/app/ai">{fr ? "Ouvrir l'assistant" : "Open the assistant"}</Link>
          </p>
          <h3>{fr ? "Avec MCP, sur votre machine" : "With MCP, on your machine"}</h3>
          <p>
            {fr
              ? "La CLI contient un serveur MCP local. Claude Code, Gemini CLI et les autres clients MCP peuvent lancer les contrôles et lire le dernier rapport. Il tourne sur votre machine : il n'existe pas de version hébergée."
              : "The CLI contains a local MCP server. Claude Code, Gemini CLI and other MCP clients can run the checks and read the last report. It runs on your machine: there is no hosted version."}
          </p>
          <Code>{MCP}</Code>
          <p>
            {fr
              ? "« proofcore ai integrate --write » écrit ce fichier pour vous."
              : "“proofcore ai integrate --write” writes this file for you."}
          </p>
        </>
      ),
    },
    {
      id: "limits",
      title: fr ? "Ce qui n'existe pas encore" : "What does not exist yet",
      body: (
        <Rows
          items={
            fr
              ? [
                  [
                    "Synchronisation GitHub",
                    "La CLI fonctionne dans GitHub Actions, mais PROOFCORE ne se connecte pas à un dépôt.",
                  ],
                  [
                    "Partage avec un client",
                    "Exportez le rapport en PDF ou en Markdown, puis envoyez-le.",
                  ],
                  [
                    "Application macOS signée",
                    "Au premier lancement, faites un clic droit puis Ouvrir.",
                  ],
                ]
              : [
                  [
                    "GitHub sync",
                    "The CLI works in GitHub Actions, but PROOFCORE does not connect to a repository.",
                  ],
                  ["Sharing with a client", "Export the report as PDF or Markdown, then send it."],
                  ["Signed macOS app", "The first time, right-click the app and choose Open."],
                ]
          }
        />
      ),
    },
  ];
}

export function Docs() {
  const { locale } = useI18n();
  const fr = locale === "fr";
  const list = chapters(fr);
  const { hash } = useLocation();
  // Arriving from another page with a chapter in the address: the layout has just gone back
  // to the top, so the chapter is reached on the frame after.
  useEffect(() => {
    if (!hash) return;
    const frame = requestAnimationFrame(() =>
      document.getElementById(hash.slice(1))?.scrollIntoView()
    );
    return () => cancelAnimationFrame(frame);
  }, [hash]);
  return (
    <SitePage>
      <SiteHero
        compact
        title="Documentation"
        lede={
          fr
            ? "De la première analyse à l'intégration continue. Seulement ce qui fonctionne aujourd'hui."
            : "From the first analysis to continuous integration. Only what works today."
        }
      />
      <Band tone="paper">
        <div className="st-read">
          <nav aria-label={fr ? "Chapitres" : "Chapters"}>
            <ul>
              {list.map((chapter) => (
                <li key={chapter.id}>
                  <a href={`#${chapter.id}`}>{chapter.title}</a>
                </li>
              ))}
            </ul>
          </nav>
          <div className="st-prose">
            {list.map((chapter) => (
              <section key={chapter.id} id={chapter.id}>
                <h2 className="v2-heading">{chapter.title}</h2>
                {chapter.body}
              </section>
            ))}
          </div>
        </div>
      </Band>
      <ClosingBand />
    </SitePage>
  );
}
