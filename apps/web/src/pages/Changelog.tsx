import { Link } from "react-router";
import { Band, ClosingBand, SiteHero, SitePage } from "../components/marketing/Site.js";
import { useI18n } from "../i18n/index.js";

interface Notes {
  title: string;
  added: string[];
  known?: string[];
}

const RELEASES: { tag: string; date: string; fr: Notes; en: Notes }[] = [
  {
    tag: "v0.7.0",
    date: "2026-12-27",
    fr: {
      title: "Un terminal et une application qui se comprennent",
      added: [
        "Le terminal parle français et dit quoi faire ensuite. « PROOFCORE_LANG=en » le passe en anglais",
        "« proofcore scan » commence par ce qu'il faut corriger. Le détail complet reste disponible avec « --verbose »",
        "Le CLI et l'application utilisent maintenant proofcore.online : reconnectez-vous une fois",
        "L'application se connecte par votre navigateur, y compris avec un compte Google ou GitHub",
        "L'application garde votre thème et vos préférences d'un lancement à l'autre",
        "Changer la taille de la fenêtre n'écrit plus rien dans le programme ouvert dans le terminal intégré",
      ],
      known: [
        "L'application macOS n'est pas signée : au premier lancement, clic droit puis Ouvrir",
        "Sur Windows, le terminal intégré fonctionne ligne par ligne",
      ],
    },
    en: {
      title: "A terminal and an app you can follow",
      added: [
        "The terminal speaks French and says what to do next. “PROOFCORE_LANG=en” switches it to English",
        "“proofcore scan” starts with what to fix. The full detail stays available with “--verbose”",
        "The CLI and the app now use proofcore.online: sign in again once",
        "The app signs in through your browser, with Google and GitHub accounts too",
        "The app keeps your theme and preferences between launches",
        "Resizing the window no longer types into the program open in the integrated terminal",
      ],
      known: [
        "The macOS app is not signed: on first launch, right-click then Open",
        "On Windows, the integrated terminal works line by line",
      ],
    },
  },
  {
    tag: "v0.6.3",
    date: "2026-11-23",
    fr: {
      title: "Des notifications, et des verdicts plus justes",
      added: [
        "Une boîte de notifications dans l'espace de travail",
        "Des contrôles d'interface rejoués dans un navigateur, pour les applications complexes",
        "Les anciennes versions restent téléchargeables depuis ce site",
        "Le paiement de test fonctionne du choix de l'offre jusqu'au reçu",
        "Les raccourcis de l'application Windows et plusieurs textes illisibles sont réparés",
      ],
    },
    en: {
      title: "Notifications, and fairer verdicts",
      added: [
        "A notification inbox in the workspace",
        "Interface checks replayed in a browser, for complex applications",
        "Older versions stay downloadable from this site",
        "The test payment works from choosing a plan to the receipt",
        "Windows app shortcuts and several unreadable texts are repaired",
      ],
    },
  },
  {
    tag: "v0.6.2",
    date: "2026-11-22",
    fr: {
      title: "Un site entier, et trois systèmes",
      added: [
        "L'analyse lit tout un site, connexion comprise. Elle ne suit jamais un lien de déconnexion ou de suppression",
        "13 contrôles qui comparent les pages entre elles : liens cassés, titres en double, pages lentes, contenu non chiffré",
        "Un score que vous pouvez recalculer, marqué provisoire en dessous de 10 pages lues",
        "Une correction se vérifie depuis l'écran du rapport : le contrôle est mesuré de nouveau",
        "Chaque contrôle a son explication, sa correction et sa référence, avec « proofcore explain »",
        "L'application de bureau pour Windows, macOS et Linux, téléchargée depuis ce site",
      ],
      known: [
        "L'application macOS n'est pas signée : au premier lancement, clic droit puis Ouvrir",
        "Sur Windows, le terminal intégré fonctionne ligne par ligne",
      ],
    },
    en: {
      title: "A whole site, and three systems",
      added: [
        "The analysis reads a whole site, sign-in included. It never follows a sign-out or delete link",
        "13 checks that compare pages with each other: broken links, duplicate titles, slow pages, unencrypted content",
        "A score you can recompute, marked provisional under 10 pages read",
        "A fix can be verified from the report screen: the check is measured again",
        "Every check has its explanation, its fix and its reference, with “proofcore explain”",
        "The desktop app for Windows, macOS and Linux, downloaded from this site",
      ],
      known: [
        "The macOS app is not signed: the first time, right-click and choose Open",
        "On Windows the built-in terminal works line by line",
      ],
    },
  },
  {
    tag: "v0.4.0",
    date: "2026-11-19",
    fr: {
      title: "Un assistant, un navigateur, un terminal",
      added: [
        "Un navigateur Chromium dans l'application, avec onglets, recherche et outils de développement",
        "L'assistant peut ouvrir une page, cliquer, écrire et prendre une capture",
        "Un terminal intégré, avec votre propre shell sur Linux et macOS",
        "L'assistant modifie des fichiers, lance des commandes et lit l'historique Git",
        "L'application se met à jour depuis les versions publiées",
      ],
      known: ["Les parcours d'achat dans un navigateur se lancent depuis la CLI"],
    },
    en: {
      title: "An assistant, a browser, a terminal",
      added: [
        "A Chromium browser inside the app, with tabs, search and developer tools",
        "The assistant can open a page, click, type and take a screenshot",
        "A built-in terminal, with your own shell on Linux and macOS",
        "The assistant edits files, runs commands and reads Git history",
        "The app updates itself from published releases",
      ],
      known: ["Purchase journeys in a browser are run from the CLI"],
    },
  },
  {
    tag: "v0.1.0",
    date: "2026-11-16",
    fr: {
      title: "Les fondations",
      added: [
        "Le moteur : un seul ordonnanceur pour tous les modules, avec délais, annulation et preuves",
        "WORLD et ses huit profils de pays",
        "Les montants calculés sans nombre à virgule flottante, dans chaque monnaie",
        "Les offres et leurs limites, lues à un seul endroit",
        "L'interface en français et en anglais",
      ],
    },
    en: {
      title: "Foundations",
      added: [
        "The engine: one scheduler for every module, with timeouts, cancellation and evidence",
        "WORLD and its eight country profiles",
        "Amounts computed without floating-point numbers, in every currency",
        "Plans and their limits, read from one place",
        "The interface in French and English",
      ],
    },
  },
];

export function Changelog() {
  const { t, locale } = useI18n();
  const fr = locale === "fr";
  const day = new Intl.DateTimeFormat(fr ? "fr-FR" : "en-GB", {
    dateStyle: "long",
    timeZone: "UTC",
  });
  return (
    <SitePage>
      <SiteHero
        compact
        title={t("changelog.title")}
        lede={fr ? "Ce que chaque version a apporté." : "What each version brought."}
      >
        <div className="st-actions">
          <Link to="/download" className="v2-btn v2-btn-quiet">
            {fr ? "Télécharger la dernière version" : "Download the latest version"}
          </Link>
        </div>
      </SiteHero>
      <Band tone="paper">
        {RELEASES.map((release) => {
          const notes = release[locale];
          return (
            <article key={release.tag} className="st-release">
              <header>
                <p>{release.tag}</p>
                <time dateTime={release.date}>{day.format(new Date(release.date))}</time>
              </header>
              <div className="st-prose">
                <h2 className="v2-heading">{notes.title}</h2>
                <ul className="st-dashes">
                  {notes.added.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
                {notes.known ? (
                  <>
                    <h3>{fr ? "Bon à savoir" : "Good to know"}</h3>
                    <ul className="st-dashes">
                      {notes.known.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </>
                ) : null}
              </div>
            </article>
          );
        })}
      </Band>
      <ClosingBand />
    </SitePage>
  );
}
