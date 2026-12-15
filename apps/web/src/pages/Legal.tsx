import type { ReactNode } from "react";
import { Link } from "react-router";
import { Band, SiteHero, SitePage } from "../components/marketing/Site.js";
import { useI18n } from "../i18n/index.js";

/**
 * Legal pages.
 *
 * Everything that is a fact about the company is written as an explicit placeholder:
 * a fabricated legal entity, address or jurisdiction would be worse than a blank,
 * because it would be published as true. Each placeholder is listed at the top of the
 * page so it cannot ship unnoticed.
 *
 * What is NOT a placeholder is the description of what the software does: those
 * statements are verified against the code (encrypted key storage, local execution,
 * no third-party analytics, data retention).
 */
const PLACEHOLDERS: { name: string; fr: string; en: string }[] = [
  { name: "LEGAL_ENTITY_NAME", fr: "raison sociale exacte", en: "exact company name" },
  {
    name: "LEGAL_REGISTRATION",
    fr: "forme juridique et numéro d'immatriculation",
    en: "legal form and registration number",
  },
  { name: "LEGAL_ADDRESS", fr: "adresse du siège", en: "registered address" },
  { name: "LEGAL_JURISDICTION", fr: "juridiction compétente", en: "competent jurisdiction" },
  {
    name: "LEGAL_DPO_CONTACT",
    fr: "contact pour les données personnelles",
    en: "contact for personal data",
  },
];

const DOCUMENTS = [
  { path: "/legal/terms", fr: "Conditions d'utilisation", en: "Terms of use" },
  { path: "/legal/privacy", fr: "Confidentialité", en: "Privacy" },
  { path: "/legal/cookies", fr: "Cookies et stockage", en: "Cookies and storage" },
] as const;

type Section = [title: string, body: ReactNode];

/** A fact only the operator can give. It stays visible until somebody fills it in. */
function Blank({ name }: { name: string }) {
  const { locale } = useI18n();
  const item = PLACEHOLDERS.find((entry) => entry.name === name);
  return (
    <mark>
      [{locale === "fr" ? "À COMPLÉTER" : "TO COMPLETE"} : {item?.[locale] ?? name}]
    </mark>
  );
}

function LegalPage({
  path,
  title,
  lede,
  sections,
}: {
  path: (typeof DOCUMENTS)[number]["path"];
  title: string;
  lede: string;
  sections: Section[];
}) {
  const { locale } = useI18n();
  const fr = locale === "fr";
  return (
    <SitePage>
      <SiteHero compact title={title} lede={lede} />
      <Band tone="paper">
        <div className="st-read">
          <nav aria-label={fr ? "Documents légaux" : "Legal documents"}>
            <ul>
              {DOCUMENTS.map((document) => (
                <li key={document.path}>
                  <Link
                    to={document.path}
                    aria-current={document.path === path ? "page" : undefined}
                  >
                    {document[locale]}
                  </Link>
                </li>
              ))}
            </ul>
            <p>{fr ? "Mis à jour en décembre 2026" : "Updated in December 2026"}</p>
          </nav>
          <div className="st-prose">
            <aside className="st-todo">
              <h2>{fr ? "À compléter avant la mise en vente" : "To complete before selling"}</h2>
              <p>
                {fr
                  ? "Ces informations dépendent de l'entité qui exploite le service. Elles ne peuvent pas être inventées."
                  : "These facts depend on the entity that runs the service. They cannot be made up."}
              </p>
              <ul className="st-dashes">
                {PLACEHOLDERS.map((item) => (
                  <li key={item.name}>
                    {item[locale]} (<code>{item.name}</code>)
                  </li>
                ))}
              </ul>
            </aside>
            {sections.map(([heading, body]) => (
              <section key={heading}>
                <h2 className="v2-heading">{heading}</h2>
                {body}
              </section>
            ))}
          </div>
        </div>
      </Band>
    </SitePage>
  );
}

export function Terms() {
  const { locale } = useI18n();
  const fr = locale === "fr";
  return (
    <LegalPage
      path="/legal/terms"
      title={fr ? "Conditions d'utilisation" : "Terms of use"}
      lede={
        fr
          ? "PROOFCORE vérifie la qualité d'un site ou d'un logiciel. Voici ce que vous pouvez attendre de nous, et l'inverse."
          : "PROOFCORE checks the quality of a site or a piece of software. Here is what you can expect from us, and the reverse."
      }
      sections={
        fr
          ? [
              [
                "Votre compte",
                <p key="b">
                  Vous gardez vos identifiants et vos clés d'API pour vous. Les clés des
                  fournisseurs d'IA sont chiffrées sur le serveur (AES-256-GCM) et ne reviennent
                  jamais dans le navigateur. Si quelqu'un accède à votre compte sans votre accord,
                  prévenez tout de suite <Link to="/support">l'assistance</Link>.
                </p>,
              ],
              [
                "Ce que vous pouvez analyser",
                <p key="b">
                  Analysez seulement des sites que vous avez le droit de tester. L'outil ne mène pas
                  d'attaque destructive, mais une analyse envoie de vraies requêtes : l'autorisation
                  est à votre charge.
                </p>,
              ],
              [
                "Offres et paiement",
                <p key="b">
                  Le prix est celui affiché au moment de l'achat. Un changement d'offre prend effet
                  à la période suivante. Vous pouvez arrêter à tout moment : le service reste ouvert
                  jusqu'à la fin de la période payée. Les remboursements sont traités par une
                  personne, car le prestataire de paiement ne permet pas de les automatiser.
                </p>,
              ],
              [
                "Ce que vaut un résultat",
                <p key="b">
                  Le logiciel est fourni « en l'état ». Un score et un rapport disent ce qui a été
                  mesuré, à la date de la mesure. Ils ne garantissent pas l'absence de défaut.
                </p>,
              ],
              [
                "Partir",
                <p key="b">
                  Vous pouvez supprimer votre compte et vos données depuis les réglages, ou en
                  écrivant à l'assistance. Les données actives disparaissent tout de suite. Les
                  journaux techniques peuvent être gardés jusqu'à 30 jours.
                </p>,
              ],
              [
                "Droit applicable",
                <p key="b">
                  Ces conditions suivent le droit de <Blank name="LEGAL_JURISDICTION" />. Les
                  tribunaux compétents sont ceux de <Blank name="LEGAL_ADDRESS" />.
                </p>,
              ],
            ]
          : [
              [
                "Your account",
                <p key="b">
                  You keep your credentials and API keys to yourself. AI provider keys are encrypted
                  on the server (AES-256-GCM) and never return to the browser. If somebody gets into
                  your account without your agreement, tell <Link to="/support">support</Link> at
                  once.
                </p>,
              ],
              [
                "What you may analyse",
                <p key="b">
                  Only analyse sites you are allowed to test. The tool carries out no destructive
                  attack, but an analysis sends real requests: having permission is up to you.
                </p>,
              ],
              [
                "Plans and payment",
                <p key="b">
                  The price is the one shown when you buy. A change of plan takes effect at the next
                  period. You can stop at any time: the service stays open until the end of the paid
                  period. Refunds are handled by a person, because the payment provider does not let
                  us automate them.
                </p>,
              ],
              [
                "What a result is worth",
                <p key="b">
                  The software is provided “as is”. A score and a report say what was measured, on
                  the date it was measured. They do not guarantee there is no defect.
                </p>,
              ],
              [
                "Leaving",
                <p key="b">
                  You can delete your account and your data from the settings, or by writing to
                  support. Active data goes at once. Technical logs may be kept for up to 30 days.
                </p>,
              ],
              [
                "Governing law",
                <p key="b">
                  These terms follow the law of <Blank name="LEGAL_JURISDICTION" />. The competent
                  courts are those of <Blank name="LEGAL_ADDRESS" />.
                </p>,
              ],
            ]
      }
    />
  );
}

export function Privacy() {
  const { locale } = useI18n();
  const fr = locale === "fr";
  return (
    <LegalPage
      path="/legal/privacy"
      title={fr ? "Politique de confidentialité" : "Privacy policy"}
      lede={
        fr
          ? "Les données que le service traite vraiment, pourquoi, et combien de temps."
          : "The data the service really handles, why, and for how long."
      }
      sections={
        fr
          ? [
              [
                "Votre compte",
                <p key="b">
                  Adresse e-mail, nom, empreinte du mot de passe (PBKDF2, jamais le mot de passe
                  lui-même), date de création et date de vérification de l'adresse. Elles servent à
                  vous connecter et à vous aider. Base légale : l'exécution du contrat.
                </p>,
              ],
              [
                "Vos analyses",
                <p key="b">
                  Adresses analysées, résultats, captures de la visite et rapports. Les tests lancés
                  avec la CLI restent sur votre machine, sauf si vous demandez la synchronisation.
                </p>,
              ],
              [
                "Vos clés d'IA",
                <p key="b">
                  Si vous connectez un modèle, sa clé est chiffrée avec AES-256-GCM. Elle ne revient
                  jamais dans le navigateur et n'apparaît dans aucun journal. Seule une empreinte de
                  8 caractères s'affiche, pour reconnaître la clé en place.
                </p>,
              ],
              [
                "Vos messages",
                <p key="b">
                  Les e-mails de service et les messages à l'assistance passent par une file
                  interne, avec leur statut d'envoi. Si aucun fournisseur d'e-mail n'est en place,
                  le message ne part pas et son statut le dit.
                </p>,
              ],
              [
                "Ce que nous ne faisons pas",
                <p key="b">
                  Aucune publicité, aucune revente de données, aucun outil de mesure d'audience
                  tiers, aucun profil de comportement.
                </p>,
              ],
              [
                "Durées de conservation",
                <p key="b">
                  Compte et résultats : tant que le compte existe, dans la limite d'historique de
                  votre offre. Lien de réinitialisation : 1 heure. Lien de vérification : 24 heures.
                  Journaux techniques et file d'e-mails : 30 jours au plus.
                </p>,
              ],
              [
                "Vos droits",
                <p key="b">
                  Vous pouvez consulter, corriger, effacer et récupérer vos données, ou vous opposer
                  à leur usage. Écrivez à <Blank name="LEGAL_DPO_CONTACT" /> ou passez par{" "}
                  <Link to="/support">l'assistance</Link>. Vous recevez une réponse sous 30 jours.
                </p>,
              ],
              [
                "Responsable du traitement",
                <p key="b">
                  <Blank name="LEGAL_ENTITY_NAME" />, <Blank name="LEGAL_ADDRESS" />,{" "}
                  <Blank name="LEGAL_REGISTRATION" />.
                </p>,
              ],
            ]
          : [
              [
                "Your account",
                <p key="b">
                  Email address, name, password fingerprint (PBKDF2, never the password itself),
                  creation date and the date the address was verified. They serve to sign you in and
                  to help you. Legal basis: performance of the contract.
                </p>,
              ],
              [
                "Your analyses",
                <p key="b">
                  Addresses analysed, results, pictures of the visit and reports. Tests run with the
                  CLI stay on your machine, unless you ask for a sync.
                </p>,
              ],
              [
                "Your AI keys",
                <p key="b">
                  If you connect a model, its key is encrypted with AES-256-GCM. It never returns to
                  the browser and appears in no log. Only an 8-character fingerprint is shown, so
                  that you can recognise the key in place.
                </p>,
              ],
              [
                "Your messages",
                <p key="b">
                  Service emails and messages to support go through an internal queue, with their
                  sending status. If no email provider is in place, the message does not leave and
                  its status says so.
                </p>,
              ],
              [
                "What we do not do",
                <p key="b">
                  No advertising, no selling of data, no third-party audience measurement, no
                  behavioural profile.
                </p>,
              ],
              [
                "How long we keep it",
                <p key="b">
                  Account and results: as long as the account exists, within your plan's history
                  limit. Reset link: 1 hour. Verification link: 24 hours. Technical logs and email
                  queue: 30 days at most.
                </p>,
              ],
              [
                "Your rights",
                <p key="b">
                  You can see, correct, erase and take back your data, or object to its use. Write
                  to <Blank name="LEGAL_DPO_CONTACT" /> or go through{" "}
                  <Link to="/support">support</Link>. You get an answer within 30 days.
                </p>,
              ],
              [
                "Data controller",
                <p key="b">
                  <Blank name="LEGAL_ENTITY_NAME" />, <Blank name="LEGAL_ADDRESS" />,{" "}
                  <Blank name="LEGAL_REGISTRATION" />.
                </p>,
              ],
            ]
      }
    />
  );
}

export function Cookies() {
  const { locale } = useI18n();
  const fr = locale === "fr";
  return (
    <LegalPage
      path="/legal/cookies"
      title={fr ? "Cookies et stockage local" : "Cookies and local storage"}
      lede={
        fr
          ? "Deux cookies, pour rester connecté et bloquer les demandes forgées. Le reste est rangé dans votre navigateur."
          : "Two cookies, to keep you signed in and to block forged requests. The rest is kept in your browser."
      }
      sections={
        fr
          ? [
              [
                "Le cookie de session",
                <p key="b">
                  <code>ps_session</code> vous garde connecté. Après 7 jours sans visite, le serveur
                  vous demande de vous reconnecter. Les scripts de la page ne peuvent pas le lire (
                  <code>HttpOnly</code>), il ne part que par https (<code>Secure</code>) et pas
                  depuis un autre site (<code>SameSite=Lax</code>). Le serveur n'en garde qu'une
                  empreinte SHA-256. Changer de mot de passe ferme les autres sessions.
                </p>,
              ],
              [
                "Le cookie contre les demandes forgées",
                <p key="b">
                  <code>ps_csrf</code> prouve qu'une demande vient bien de PROOFCORE et pas d'un
                  autre site. La page le lit pour le renvoyer au serveur : il ne contient qu'une
                  suite aléatoire.
                </p>,
              ],
              [
                "Ce que garde votre navigateur",
                <p key="b">
                  Le thème, la langue, les contrôles choisis, l'espace ouvert et votre réponse à la
                  carte sur les cookies. Une fois connecté, une copie des dernières pages de votre
                  espace y reste aussi, pour les lire pendant une coupure. Elle est effacée à la
                  déconnexion.
                </p>,
              ],
              [
                "La carte sur les cookies",
                <p key="b">
                  Elle vous demande votre accord et retient votre réponse. Accepter ou refuser ne
                  change rien aujourd'hui : aucun cookie facultatif n'existe.
                </p>,
              ],
              [
                "Ce qui n'est pas utilisé",
                <p key="b">
                  Aucun cookie publicitaire, aucun outil d'analyse du comportement, aucun
                  enregistreur de session.
                </p>,
              ],
            ]
          : [
              [
                "The session cookie",
                <p key="b">
                  <code>ps_session</code> keeps you signed in. After 7 days without a visit, the
                  server asks you to sign in again. Scripts on the page cannot read it (
                  <code>HttpOnly</code>), it only travels over https (<code>Secure</code>) and not
                  from another site (<code>SameSite=Lax</code>). The server only keeps its SHA-256
                  fingerprint. Changing your password closes the other sessions.
                </p>,
              ],
              [
                "The cookie against forged requests",
                <p key="b">
                  <code>ps_csrf</code> proves that a request comes from PROOFCORE and not from
                  another site. The page reads it to send it back to the server: it only holds a
                  random string.
                </p>,
              ],
              [
                "What your browser keeps",
                <p key="b">
                  The theme, the language, the checks you chose, the open workspace and your answer
                  to the cookie card. Once you are signed in, a copy of the last pages of your
                  workspace stays there too, so you can read them during an outage. It is erased
                  when you sign out.
                </p>,
              ],
              [
                "The cookie card",
                <p key="b">
                  It asks for your agreement and remembers your answer. Accepting or refusing
                  changes nothing today: there is no optional cookie.
                </p>,
              ],
              [
                "What is not used",
                <p key="b">No advertising cookie, no behaviour analysis, no session recorder.</p>,
              ],
            ]
      }
    />
  );
}
