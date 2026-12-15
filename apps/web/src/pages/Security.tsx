import { Link } from "react-router";
import {
  Band,
  ClosingBand,
  Rows,
  SiteHero,
  SitePage,
  Split,
} from "../components/marketing/Site.js";
import { useI18n } from "../i18n/index.js";

const COPY = {
  fr: {
    title: "Ce qui protège votre site, vos données et votre argent",
    lede: "Chaque règle de cette page existe dans le code aujourd'hui. Ce qui n'a pas été vérifié est écrit en bas.",
    siteTitle: "Pendant une analyse",
    siteLede: "Le navigateur regarde votre site. Il n'y change rien.",
    site: [
      [
        "Aucune écriture",
        "Avant d'appuyer ou d'écrire sur la page, le navigateur bloque toute requête qui modifierait quelque chose chez vous.",
      ],
      [
        "Des boutons jamais pressés",
        "Déconnexion, suppression, annulation : ils restent intouchés, même si l'IA le demande.",
      ],
      [
        "Une preuve avant d'insister",
        "Les sondes actives restent fermées tant que vous n'avez pas prouvé que le site est à vous.",
      ],
      [
        "Pas de vrai paiement",
        "La configuration refuse une action destructive en production. Les tests automatiques n'utilisent que des données inventées.",
      ],
    ],
    dataTitle: "Vos données",
    data: [
      [
        "Un espace ne voit pas l'autre",
        "Le serveur vérifie à chaque requête à quel espace vous appartenez. Changer un identifiant dans une adresse ne montre rien de plus.",
      ],
      [
        "Les mots de passe ne sont pas stockés",
        "Le serveur n'en garde qu'une empreinte (PBKDF2, sel aléatoire). Les clés d'API sont traitées de la même façon et ne s'affichent qu'une fois.",
      ],
      [
        "Les clés d'IA sont chiffrées",
        "En AES-256-GCM, côté serveur. Elles ne reviennent jamais dans le navigateur.",
      ],
      [
        "Les journaux masquent les secrets",
        "Jetons et clés sont retirés avant l'écriture de chaque ligne.",
      ],
      [
        "Vos tests locaux restent chez vous",
        "La CLI n'envoie un résultat que si vous demandez la synchronisation.",
      ],
    ],
    moneyTitle: "Vos paiements",
    money: [
      [
        "Le prestataire fait foi",
        "Une offre s'active seulement quand le prestataire confirme le paiement. Une redirection ou un paramètre d'adresse n'active rien.",
      ],
      [
        "Les notifications sont vérifiées",
        "Signature recalculée sur le message brut, cinq minutes de validité, et chaque notification comptée une seule fois.",
      ],
      [
        "Aucune carte chez nous",
        "La carte se saisit sur la page du prestataire. Nous ne recevons jamais son numéro.",
      ],
    ],
    limitsTitle: "Ce que nous n'affirmons pas",
    limits: [
      ["Aucun test d'intrusion", "Personne n'en a mené sur cette version."],
      [
        "Aucune évaluation PCI officielle",
        "Nous ne manipulons pas de carte, et nous n'avons pas de certificat à montrer.",
      ],
      [
        "Une analyse ne garantit rien",
        "Elle dit ce qui a été mesuré, à une date donnée. Elle ne prouve pas l'absence de faille.",
      ],
    ],
    report: "Vous avez trouvé une faille ?",
    reportLink: "Écrivez-nous",
  },
  en: {
    title: "What protects your site, your data and your money",
    lede: "Every rule on this page exists in the code today. What has not been checked is written at the bottom.",
    siteTitle: "During an analysis",
    siteLede: "The browser looks at your site. It changes nothing there.",
    site: [
      [
        "No writing",
        "Before it presses or types anything, the browser blocks every request that would change something on your side.",
      ],
      [
        "Buttons never pressed",
        "Sign out, delete, cancel: they are left alone, even when the AI asks.",
      ],
      [
        "Proof before pressing further",
        "Active probes stay closed until you prove the site is yours.",
      ],
      [
        "No real payment",
        "The configuration refuses a destructive action in production. Automated tests only use made-up data.",
      ],
    ],
    dataTitle: "Your data",
    data: [
      [
        "One workspace cannot see another",
        "The server checks on every request which workspace you belong to. Changing an id in an address shows nothing more.",
      ],
      [
        "Passwords are not stored",
        "The server only keeps a fingerprint (PBKDF2, random salt). API keys are handled the same way and shown once.",
      ],
      [
        "AI keys are encrypted",
        "With AES-256-GCM, on the server. They never return to the browser.",
      ],
      ["Logs hide secrets", "Tokens and keys are removed before each line is written."],
      ["Local tests stay with you", "The CLI sends a result only when you ask for a sync."],
    ],
    moneyTitle: "Your payments",
    money: [
      [
        "The provider decides",
        "A plan starts only once the provider confirms the payment. A redirect or an address parameter starts nothing.",
      ],
      [
        "Notifications are checked",
        "Signature recomputed on the raw message, five minutes of validity, and each notification counted once.",
      ],
      [
        "No card on our side",
        "You type your card on the provider's page. We never receive its number.",
      ],
    ],
    limitsTitle: "What we do not claim",
    limits: [
      ["No penetration test", "Nobody has carried one out on this version."],
      ["No formal PCI assessment", "We handle no card, and we have no certificate to show."],
      [
        "An analysis guarantees nothing",
        "It says what was measured, on a given date. It does not prove there is no flaw.",
      ],
    ],
    report: "Have you found a flaw?",
    reportLink: "Write to us",
  },
} as const;

export function Security() {
  const { locale } = useI18n();
  const copy = COPY[locale];
  return (
    <SitePage>
      <SiteHero compact title={copy.title} lede={copy.lede} />
      <Band tone="paper" className="st-chapters">
        <Split title={copy.siteTitle} lede={copy.siteLede}>
          <Rows items={copy.site} />
        </Split>
        <Split title={copy.dataTitle}>
          <Rows items={copy.data} />
        </Split>
        <Split title={copy.moneyTitle}>
          <Rows items={copy.money} />
        </Split>
      </Band>
      <Band>
        <Split
          title={copy.limitsTitle}
          lede={
            <>
              {copy.report}{" "}
              <Link to="/support" className="v2-link">
                {copy.reportLink}
              </Link>
            </>
          }
        >
          <Rows items={copy.limits} />
        </Split>
      </Band>
      <ClosingBand />
    </SitePage>
  );
}
