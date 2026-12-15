import { ArrowRight } from "lucide-react";
import { Link } from "react-router";
import { PaintedShape } from "../components/brand/PaintedShape.js";
import {
  Band,
  ClosingBand,
  Rows,
  SiteHero,
  SitePage,
  Split,
} from "../components/marketing/Site.js";
import { GESTURES } from "../components/marketing/visit.js";
import { useI18n } from "../i18n/index.js";
import { type AnyModule, LEAD_MODULES, MODULE_COPY } from "../lib/modules.js";

export type ModuleName = AnyModule;

type Pairs = readonly (readonly [string, string])[];

interface ModuleDetail {
  /** Controls of the catalogue (packages/core/src/controls.ts), in a buyer's words. */
  reads: Pairs;
  /** What the command line adds, when it adds something. */
  cli?: { text: string; items: Pairs };
  /** True today, and said before anyone pays. */
  limits: readonly string[];
}

const DETAIL: Record<ModuleName, { fr: ModuleDetail; en: ModuleDetail }> = {
  world: {
    fr: {
      reads: [
        ["Langue annoncée", "La page déclare la langue dans laquelle elle est écrite."],
        ["Accents", "L'encodage est déclaré, par une balise ou par le serveur."],
        [
          "Versions traduites",
          "Les autres langues sont annoncées, et le visiteur peut en changer.",
        ],
        ["Dates ambiguës", "Une date comme 03/04 se lit de deux façons selon le pays."],
        ["Prix", "Une seule façon d'écrire les prix sur toute la page."],
        ["Saisie", "Les champs de téléphone et d'adresse disent ce qu'ils attendent."],
      ],
      cli: {
        text: "Sur votre projet, la CLI envoie des fiches de plusieurs pays, puis compare ce qui a été enregistré.",
        items: [
          [
            "Noms",
            "Accents, noms composés, 200 caractères, écritures non latines, droite à gauche.",
          ],
          ["Téléphones", "Validité par pays et zéros nationaux, dont les dix chiffres du Bénin."],
          ["Adresses", "Les pays sans code postal : l'exiger y est un défaut."],
          ["Monnaies", "Le franc CFA sans centimes, le dinar jordanien à trois décimales."],
          ["Dates", "30 février, années bissextiles, changements d'heure."],
        ],
      },
      limits: [
        "Huit profils de pays : États-Unis, Royaume-Uni, France, Bénin, Congo, Égypte, Japon, Brésil.",
        "Sans champ de texte sur la page, le test des trois écritures s'affiche « non testé ».",
      ],
    },
    en: {
      reads: [
        ["Declared language", "The page says which language it is written in."],
        ["Accents", "The encoding is declared, by a tag or by the server."],
        ["Translated versions", "Other languages are announced, and the visitor can switch."],
        ["Ambiguous dates", "A date such as 03/04 reads two ways depending on the country."],
        ["Prices", "One way of writing prices across the page."],
        ["Input", "Phone and address fields say what they expect."],
      ],
      cli: {
        text: "On your project, the CLI submits records from several countries, then compares what was stored.",
        items: [
          ["Names", "Accents, compound names, 200 characters, non-Latin scripts, right to left."],
          [
            "Phone numbers",
            "Validity by country and national zeros, including Benin's ten digits.",
          ],
          ["Addresses", "Countries with no postcode: requiring one there is a defect."],
          ["Currencies", "The CFA franc without cents, the Jordanian dinar with three decimals."],
          ["Dates", "30 February, leap years, clock changes."],
        ],
      },
      limits: [
        "Eight country profiles: United States, United Kingdom, France, Benin, Congo, Egypt, Japan, Brazil.",
        "With no text field on the page, the three-scripts test reads “not tested”.",
      ],
    },
  },
  flow: {
    fr: {
      reads: [
        ["Entrée du parcours", "La page mène à un panier, une commande ou un paiement."],
        ["Réponse", "L'adresse du paiement répond vraiment, et en https."],
        ["Moyens de paiement", "Ceux que la page annonce, y compris les moyens locaux."],
        ["Formulaire", "La commande porte un jeton contre les envois forgés."],
        ["Remboursement", "Un visiteur trouve comment se faire rembourser."],
        ["Liens cassés", "Les pages atteintes depuis l'accueil répondent sans erreur."],
      ],
      cli: {
        text: "Sur votre projet, la CLI rejoue un parcours dans un navigateur et attaque la confirmation du paiement.",
        items: [
          [
            "Parcours",
            "Ouvrir, remplir, choisir, envoyer, attendre. L'échec nomme l'étape qui a cassé.",
          ],
          ["Paiement", "Réussi, refusé, annulé, expiré, en double, avec un fournisseur de test."],
          [
            "Notifications",
            "Signature fausse, message reçu deux fois, trop tard ou dans le désordre.",
          ],
        ],
      },
      limits: [
        "Aucun paiement n'est déclenché par une analyse du site.",
        "La réception des notifications de paiement ne se voit pas depuis l'extérieur : elle se teste avec la CLI.",
      ],
    },
    en: {
      reads: [
        ["The way in", "The page leads to a cart, an order or a payment."],
        ["An answer", "The payment address really answers, and over https."],
        ["Payment methods", "Those the page shows, local ones included."],
        ["Form", "The order carries a token against forged submissions."],
        ["Refund", "A visitor can find out how to be refunded."],
        ["Broken links", "Pages reached from the home page answer without an error."],
      ],
      cli: {
        text: "On your project, the CLI replays a journey in a browser and attacks the payment confirmation.",
        items: [
          ["Journeys", "Open, fill in, choose, submit, wait. A failure names the step that broke."],
          ["Payment", "Paid, declined, cancelled, expired, duplicated, with a test provider."],
          [
            "Notifications",
            "A false signature, a message received twice, too late or out of order.",
          ],
        ],
      },
      limits: [
        "An analysis of the site never triggers a payment.",
        "Payment notifications cannot be seen from outside: they are tested with the CLI.",
      ],
    },
  },
  exit: {
    fr: {
      reads: [
        ["Fichier à emporter", "La page propose un CSV, un JSON, un PDF ou un ZIP."],
        ["Données structurées", "Les blocs lisibles par une machine se lisent sans erreur."],
        ["API", "Une façon documentée de récupérer ses données."],
        ["Impression", "La page prévoit une version imprimable."],
        ["Plan du site", "Il existe, et il compte des adresses."],
      ],
      cli: {
        text: "Sur votre projet, la CLI lit un export, le réimporte et compare chaque ligne.",
        items: [
          ["Contenu", "Champs manquants, types, encodage, précision des nombres, dates."],
          ["Liens entre données", "Références perdues, doublons, lignes orphelines."],
          ["Fichiers", "Présence, nombre, taille et empreinte SHA-256."],
        ],
      },
      limits: [
        "Les exports se lisent par HTTP ou depuis un fichier local, en CSV, JSON ou ZIP.",
        "Aucune connexion directe à une base de données.",
      ],
    },
    en: {
      reads: [
        ["A file to take away", "The page offers a CSV, a JSON, a PDF or a ZIP."],
        ["Structured data", "The blocks meant for machines read without an error."],
        ["API", "A documented way to get the data back."],
        ["Print", "The page has a printable version."],
        ["Sitemap", "It exists, and it lists addresses."],
      ],
      cli: {
        text: "On your project, the CLI reads an export, imports it back and compares every row.",
        items: [
          ["Content", "Missing fields, types, encoding, number precision, dates."],
          ["Links between records", "Lost references, duplicates, orphan rows."],
          ["Files", "Presence, count, size and SHA-256 fingerprint."],
        ],
      },
      limits: [
        "Exports are read over HTTP or from a local file, as CSV, JSON or ZIP.",
        "There is no direct connection to a database.",
      ],
    },
  },
  fail: {
    fr: {
      reads: [
        ["Chiffrement", "La page et tout ce qu'elle charge passent par https."],
        [
          "En-têtes de protection",
          "CSP, HSTS, encadrement, permissions : ceux qui manquent sont nommés.",
        ],
        ["Cookies", "Secure, HttpOnly et SameSite sur chaque cookie."],
        ["Clés oubliées", "Une chaîne qui ressemble à un secret dans la page livrée."],
        ["Mot de passe", "L'adresse où le formulaire envoie les identifiants."],
        ["Erreurs bavardes", "Une trace, un message SQL ou un chemin de fichier visibles."],
      ],
      limits: [
        "Ce contrôle ne remplace pas un test d'intrusion mené par une personne.",
        "Il ne note pas la configuration TLS et ne teste pas la limitation de débit.",
      ],
    },
    en: {
      reads: [
        ["Encryption", "The page and everything it loads go through https."],
        ["Protection headers", "CSP, HSTS, framing, permissions: the missing ones are named."],
        ["Cookies", "Secure, HttpOnly and SameSite on every cookie."],
        ["Forgotten keys", "A string that looks like a secret in the delivered page."],
        ["Password", "The address the form sends credentials to."],
        ["Talkative errors", "A stack trace, an SQL message or a file path on display."],
      ],
      limits: [
        "This check does not replace a penetration test carried out by a person.",
        "It does not grade the TLS configuration or test rate limiting.",
      ],
    },
  },
  clean: {
    fr: {
      reads: [
        ["Titres", "Un titre principal, et des niveaux qui ne sautent pas."],
        ["Images", "Une description, des dimensions, un poids raisonnable, un fichier qui répond."],
        ["Formulaires", "Chaque champ porte une étiquette."],
        ["Liens", "Chaque lien a un nom qui dit où il mène."],
        ["Moteurs de recherche", "Titre et description présents, sans doublon entre les pages."],
        ["Vitesse", "Poids du HTML, pages lentes, images lourdes."],
      ],
      limits: [
        "Le rendu d'une version n'est pas comparé, image par image, à celui de la précédente.",
        "Un bon résultat ne vaut pas un audit d'accessibilité mené avec des personnes concernées.",
      ],
    },
    en: {
      reads: [
        ["Headings", "One main heading, and levels that do not skip."],
        ["Images", "A description, dimensions, a reasonable weight, a file that answers."],
        ["Forms", "Every field has a label."],
        ["Links", "Every link has a name that says where it leads."],
        ["Search engines", "Title and description present, with no duplicate between pages."],
        ["Speed", "HTML weight, slow pages, heavy images."],
      ],
      limits: [
        "One version's rendering is not compared, image by image, with the previous one.",
        "A good result is not an accessibility audit carried out with the people concerned.",
      ],
    },
  },
  offense: {
    fr: {
      reads: [
        ["Adresses d'API", "Celles que nomme le code envoyé au navigateur."],
        ["Pages d'administration", "Celles que le code cite sans que la page y mène."],
        ["Services tiers", "Les domaines auxquels parle le code de la page."],
        ["Code source publié", "Les fichiers .map laissés en ligne."],
        ["Variables visibles", "Des réglages de construction écrits dans le HTML."],
      ],
      limits: [
        "Les fichiers de configuration et les adresses de débogage ne sont demandés que sur un site dont vous avez prouvé la propriété.",
        "Rien n'est exploité : le rapport dit ce qui se voit.",
      ],
    },
    en: {
      reads: [
        ["API addresses", "Those named by the code sent to the browser."],
        ["Administration pages", "Those the code mentions and the page never links to."],
        ["Third-party services", "The domains the page's code talks to."],
        ["Published source", ".map files left online."],
        ["Visible variables", "Build settings written into the HTML."],
      ],
      limits: [
        "Configuration files and debug addresses are only requested on a site you have proved is yours.",
        "Nothing is exploited: the report says what can be seen.",
      ],
    },
  },
};

/** One module: its question, what is read, what the browser does, and where it stops. */
export function ModulePage({ name }: { name: ModuleName }) {
  const { t, locale } = useI18n();
  const fr = locale === "fr";
  const info = MODULE_COPY[name];
  const detail = DETAIL[name][locale];
  const gestures = name === "offense" ? null : GESTURES[name][locale];

  return (
    <SitePage key={name}>
      <SiteHero
        pose={name === "offense" ? undefined : name}
        title={info.question[locale]}
        lede={info.body[locale]}
        aside={name === "offense" ? <PaintedShape module="offense" size={440} /> : undefined}
      >
        <div className="st-actions">
          <Link to="/signup" className="v2-btn v2-btn-primary">
            {t("nav.cta")}
            <ArrowRight size={18} aria-hidden="true" />
          </Link>
          <Link to="/product" className="v2-link">
            {fr ? "Voir les cinq contrôles" : "See the five checks"}
          </Link>
        </div>
      </SiteHero>

      <Band tone="paper">
        <Split
          title={fr ? "Ce qui est lu sur la page" : "What is read on the page"}
          lede={
            fr
              ? `${name.toUpperCase()} note ce qui a été observé, ce que cela coûte et comment le corriger.`
              : `${name.toUpperCase()} records what was observed, what it costs and how to fix it.`
          }
        >
          <Rows items={detail.reads} />
        </Split>
      </Band>

      {gestures ? (
        <Band>
          <h2 className="v2-title" data-rise="0">
            {fr ? "Ce que fait le navigateur" : "What the browser does"}
          </h2>
          <ul className="st-gestures">
            {gestures.map((gesture, index) => (
              <li key={gesture} data-rise={index}>
                {gesture}
              </li>
            ))}
          </ul>
        </Band>
      ) : null}

      <Band tone="paper" className="st-chapters">
        {detail.cli ? (
          <Split
            title={fr ? "Plus loin, sur votre projet" : "Further, on your project"}
            lede={detail.cli.text}
          >
            <Rows items={detail.cli.items} />
            <pre className="st-code">
              <code>{`npm i -g proofcore\n${info.command}`}</code>
            </pre>
          </Split>
        ) : null}
        <Split title={fr ? "Ce qu'il ne fait pas" : "What it does not do"}>
          <ul className="st-limits">
            {detail.limits.map((limit) => (
              <li key={limit}>{limit}</li>
            ))}
          </ul>
        </Split>
      </Band>

      <Band>
        <nav aria-label={fr ? "Les autres contrôles" : "The other checks"}>
          <h2 className="v2-heading">{fr ? "Les autres contrôles" : "The other checks"}</h2>
          <ul className="st-others">
            {LEAD_MODULES.filter((other) => other !== name).map((other) => (
              <li key={other}>
                <Link to={`/${other}`}>
                  <PaintedShape module={other} size={88} pigment="paper" />
                  <strong>{other.toUpperCase()}</strong>
                  <span>{MODULE_COPY[other].name[locale]}</span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </Band>
      <ClosingBand />
    </SitePage>
  );
}
