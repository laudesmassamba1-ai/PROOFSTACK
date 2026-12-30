import { OPERATOR, SALES_TERMS_VERSION } from "@proofcore/contracts";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { ModuleShape } from "../components/brand/ModuleShape.js";
import { Band, SiteHero, SitePage } from "../components/marketing/Site.js";
import { useI18n } from "../i18n/index.js";
import type { LeadModule } from "../lib/modules.js";

/**
 * Legal pages.
 *
 * Each one opens with its point in three lines; the full text follows. Every fact about the
 * publisher comes from `OPERATOR` (packages/contracts/src/operator.ts): a fact that is not
 * known is left out here and never made up. The same file keeps live payments closed until a
 * buyer can read who sells (`mayTakeMoney`), so nobody can pay an unnamed seller.
 *
 * What the software does is described from the code (encrypted keys, retention, no
 * third-party analytics), not from intentions.
 */
const DOCUMENTS = [
  { path: "/legal/notice", fr: "Mentions légales", en: "Legal notice" },
  { path: "/legal/terms", fr: "Conditions d'utilisation", en: "Terms of use" },
  { path: "/legal/sales", fr: "Conditions de vente", en: "Terms of sale" },
  { path: "/legal/privacy", fr: "Confidentialité", en: "Privacy" },
  { path: "/legal/cookies", fr: "Cookies et stockage", en: "Cookies and storage" },
] as const;

type Section = [title: string, body: ReactNode];

function Contact() {
  return <a href={`mailto:${OPERATOR.contactEmail}`}>{OPERATOR.contactEmail}</a>;
}

/** The publisher's own site, linked once the domain is theirs. */
function PublisherSite() {
  const { website, websiteLive } = OPERATOR;
  return websiteLive ? <a href={`https://${website}`}>{website}</a> : <strong>{website}</strong>;
}

/** Who publishes PROOFCORE: the brand, then each registered fact there is. */
function Publisher() {
  const { locale } = useI18n();
  const fr = locale === "fr";
  const { legalName, legalForm, registrationNumber, responsiblePerson, address, country } =
    OPERATOR;
  const facts = [
    [fr ? "Société" : "Company", [legalName, legalForm].filter(Boolean).join(", ")],
    [fr ? "Immatriculation" : "Registration", registrationNumber],
    [fr ? "Responsable de la publication" : "Person in charge", responsiblePerson],
    [fr ? "Adresse" : "Address", [address, country].filter(Boolean).join(", ")],
  ].filter(([, value]) => value);
  return (
    <>
      <p>
        {fr
          ? `PROOFCORE est une marque de ${OPERATOR.tradeName}, fondée par trois associés. Pour toute question : `
          : `PROOFCORE is a brand of ${OPERATOR.tradeName}, founded by three partners. For any question: `}
        <Contact />.
      </p>
      <p>
        {fr
          ? `PROOFCORE appartient à ${OPERATOR.tradeName}. Pour en savoir plus sur ${OPERATOR.tradeName} : `
          : `PROOFCORE belongs to ${OPERATOR.tradeName}. To know more about ${OPERATOR.tradeName}: `}
        <PublisherSite />.
      </p>
      {facts.length > 0 ? (
        <dl className="st-facts">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </>
  );
}

/** The law that applies, named once the country is known. */
function Law() {
  const { locale } = useI18n();
  const { country, tradeName } = OPERATOR;
  if (locale === "fr")
    return (
      <>
        {country
          ? `Le droit applicable est celui de ce pays : ${country}.`
          : `Le droit applicable est celui du pays où ${tradeName} est établi.`}
      </>
    );
  return (
    <>
      {country
        ? `The law that applies is that of this country: ${country}.`
        : `The law that applies is that of the country where ${tradeName} is established.`}
    </>
  );
}

const BRIEF_SHAPES: LeadModule[] = ["world", "flow", "exit"];
const anchor = (index: number) => `point-${index + 1}`;

function LegalPage({
  path,
  title,
  lede,
  brief,
  sections,
}: {
  path: (typeof DOCUMENTS)[number]["path"];
  title: string;
  lede: string;
  /** The page in three lines: what a reader in a hurry must leave with. */
  brief: readonly [title: string, text: string][];
  sections: Section[];
}) {
  const { locale } = useI18n();
  const fr = locale === "fr";
  return (
    <SitePage>
      <SiteHero compact title={title} lede={lede} />
      <Band tone="paper">
        <ul className="st-brief" aria-label={fr ? "L'essentiel" : "The essentials"}>
          {brief.map(([heading, text], index) => (
            <li key={heading}>
              <ModuleShape module={BRIEF_SHAPES[index] ?? "world"} size={34} />
              <strong>{heading}</strong>
              <span>{text}</span>
            </li>
          ))}
        </ul>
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
                  {document.path === path ? (
                    <ol>
                      {sections.map(([heading], index) => (
                        <li key={heading}>
                          <a href={`#${anchor(index)}`}>{heading}</a>
                        </li>
                      ))}
                    </ol>
                  ) : null}
                </li>
              ))}
            </ul>
            <p>{fr ? "Mis à jour en décembre 2026" : "Updated in December 2026"}</p>
          </nav>
          <div className="st-prose">
            {sections.map(([heading, body], index) => (
              <section key={heading} id={anchor(index)}>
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
      brief={
        fr
          ? [
              ["Votre site, votre accord", "Analysez les sites que vous avez le droit de tester."],
              ["Vos données restent à vous", "Récupérez-les ou effacez-les quand vous voulez."],
              ["Des mesures, pas des paris", "Un rapport dit ce qui a été mesuré, et quand."],
            ]
          : [
              ["Your site, your say", "Analyse the sites you are allowed to test."],
              ["Your data stays yours", "Take it back or erase it whenever you want."],
              ["Measures, not guesses", "A report says what was measured, and when."],
            ]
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
                  Les offres payantes suivent les <Link to="/legal/sales">conditions de vente</Link>{" "}
                  : prix, durée, renouvellement et remboursement.
                </p>,
              ],
              [
                "Ce qui est interdit",
                <p key="b">
                  Analyser un site sans l'accord de son responsable, gêner son fonctionnement,
                  contourner les limites du service, revendre un accès, ou utiliser un résultat pour
                  nuire. Un compte qui le fait peut être suspendu aussitôt. Pour signaler un abus,
                  écrivez à <Contact />.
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
                  <Law /> Si vous êtes un consommateur, vous gardez la protection de la loi de votre
                  pays.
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
                  Paid plans follow the <Link to="/legal/sales">terms of sale</Link>: price,
                  duration, renewal and refunds.
                </p>,
              ],
              [
                "What is forbidden",
                <p key="b">
                  Analysing a site without the agreement of the person in charge of it, disturbing
                  it, getting round the limits of the service, reselling access, or using a result
                  to do harm. An account that does so can be suspended at once. To report abuse,
                  write to <Contact />.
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
                  <Law /> If you are a consumer, you keep the protection of the law of your own
                  country.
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
      brief={
        fr
          ? [
              ["Aucune publicité", "Vos données ne sont ni vendues ni suivies."],
              ["Vos clés sont chiffrées", "Elles ne reviennent jamais dans le navigateur."],
              ["Vous gardez la main", "Consulter, corriger, effacer : une demande suffit."],
            ]
          : [
              ["No advertising", "Your data is neither sold nor tracked."],
              ["Your keys are encrypted", "They never return to the browser."],
              ["You stay in control", "See, correct, erase: asking is enough."],
            ]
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
                "Vos identifiants de test",
                <p key="b">
                  Pour analyser les pages privées de votre site, vous pouvez donner un identifiant
                  et un mot de passe. Ils servent le temps de l'analyse et ne sont pas enregistrés.
                  Utilisez un compte de test, jamais un compte réel.
                </p>,
              ],
              [
                "Vos paiements",
                <p key="b">
                  Nous gardons le montant, la date, l'offre, la référence du paiement et vos reçus.
                  Le numéro de carte se saisit chez le prestataire de paiement (SasPay pour le
                  Mobile Money, Paddle pour la carte et PayPal) : il ne passe jamais par nos
                  serveurs. Les reçus sont conservés aussi longtemps que la loi l'impose.
                </p>,
              ],
              [
                "Qui d'autre traite ces données",
                <ul key="b" className="st-dashes">
                  <li>Cloudflare : serveur de l'application, base de données et navigateur.</li>
                  <li>NODNET (Nodisto IT) : hébergement du site.</li>
                  <li>
                    SasPay : paiements Mobile Money. Ils reçoivent votre nom, votre e-mail et votre
                    numéro Mobile Money.
                  </li>
                  <li>
                    Paddle : paiements par carte bancaire et PayPal. Paddle reçoit votre nom, votre
                    e-mail, votre pays et les données de votre moyen de paiement. Le numéro de carte
                    est saisi chez Paddle et ne passe jamais par nos serveurs.
                  </li>
                  <li>SpaceMail : envoi et réception des e-mails.</li>
                  <li>
                    Le fournisseur d'IA : seulement si l'IA est utilisée. Il reçoit votre question
                    et les résultats utiles pour y répondre.
                  </li>
                </ul>,
              ],
              [
                "Vos messages",
                <p key="b">
                  Les e-mails de service et les messages à l'assistance passent par une file
                  interne, qui garde leur statut d'envoi pendant 30 jours au plus.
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
                  à leur usage. Écrivez à <Contact /> ou passez par{" "}
                  <Link to="/support">l'assistance</Link>. Vous recevez une réponse sous 30 jours.
                  Si elle ne vous convient pas, vous pouvez saisir l'autorité de protection des
                  données de votre pays.
                </p>,
              ],
              ["Responsable du traitement", <Publisher key="b" />],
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
                "Your test credentials",
                <p key="b">
                  To analyse the private pages of your site, you can give a user name and a
                  password. They serve for the length of the analysis and are not stored. Use a test
                  account, never a real one.
                </p>,
              ],
              [
                "Your payments",
                <p key="b">
                  We keep the amount, the date, the plan, the payment reference and your receipts.
                  The card number is typed at the payment provider (SasPay for Mobile Money, Paddle
                  for card and PayPal): it never passes through our servers. Receipts are kept for
                  as long as the law requires.
                </p>,
              ],
              [
                "Who else handles this data",
                <ul key="b" className="st-dashes">
                  <li>Cloudflare: application server, database and browser.</li>
                  <li>NODNET (Nodisto IT): site hosting.</li>
                  <li>
                    SasPay: Mobile Money payments. They receive your name, your email and your
                    mobile money number.
                  </li>
                  <li>
                    Paddle: card and PayPal payments. Paddle receives your name, email, country and
                    payment method details. The card number is typed at Paddle and never passes
                    through our servers.
                  </li>
                  <li>SpaceMail: sending and receiving emails.</li>
                  <li>
                    The AI provider: only if AI is used. It receives your question and the results
                    needed to answer it.
                  </li>
                </ul>,
              ],
              [
                "Your messages",
                <p key="b">
                  Service emails and messages to support go through an internal queue, with their
                  sending status for 30 days at most.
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
                  to <Contact /> or go through <Link to="/support">support</Link>. You get an answer
                  within 30 days. If it does not satisfy you, you can turn to the data protection
                  authority of your country.
                </p>,
              ],
              ["Data controller", <Publisher key="b" />],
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
      brief={
        fr
          ? [
              ["Deux cookies", "L'un vous garde connecté, l'autre vous protège."],
              ["Aucun traceur", "Ni publicité, ni mesure d'audience."],
              ["Le reste chez vous", "Vos préférences restent dans votre navigateur."],
            ]
          : [
              ["Two cookies", "One keeps you signed in, the other protects you."],
              ["No tracker", "No advertising, no audience measurement."],
              ["The rest stays with you", "Your preferences stay in your browser."],
            ]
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

export function Notice() {
  const { locale } = useI18n();
  const fr = locale === "fr";
  return (
    <LegalPage
      path="/legal/notice"
      title={fr ? "Mentions légales" : "Legal notice"}
      lede={
        fr
          ? "Qui édite PROOFCORE, et comment nous joindre."
          : "Who publishes PROOFCORE, and how to reach us."
      }
      brief={
        fr
          ? [
              ["KICHUB", "PROOFCORE est une marque de KICHUB."],
              ["Une vraie réponse", "Une personne lit chaque message."],
              ["Vos rapports", "Ils sont à vous."],
            ]
          : [
              ["KICHUB", "PROOFCORE is a KICHUB brand."],
              ["A real answer", "A person reads every message."],
              ["Your reports", "They are yours."],
            ]
      }
      sections={[
        [fr ? "L'éditeur" : "The publisher", <Publisher key="b" />],
        [
          fr ? "Nous joindre" : "Reach us",
          <p key="b">
            <Contact />
            {fr ? ", ou " : ", or "}
            <Link to="/support">{fr ? "l'assistance" : "support"}</Link>.
          </p>,
        ],
        [
          fr ? "L'hébergement" : "Hosting",
          <p key="b">
            {fr
              ? "Le site est hébergé par NODNET (Nodisto IT, LLC). L'application et ses données sont chez Cloudflare, Inc., 101 Townsend Street, San Francisco, États-Unis."
              : "The site is hosted by NODNET (Nodisto IT, LLC). The application and its data are with Cloudflare, Inc., 101 Townsend Street, San Francisco, United States."}
          </p>,
        ],
        [
          fr ? "Le nom et les contenus" : "The name and the content",
          <p key="b">
            {fr
              ? "Les textes, les images et le code de ce site appartiennent à leurs auteurs. Les rapports produits sur votre site sont à vous."
              : "The texts, pictures and code of this site belong to their authors. The reports made about your site are yours."}
          </p>,
        ],
        [
          fr ? "Signaler un problème" : "Report a problem",
          <p key="b">
            {fr
              ? "Votre site a été analysé sans votre accord, ou un contenu vous nuit ? Écrivez-nous avec l'adresse concernée. Nous examinons chaque demande. Pour une faille, lisez la page "
              : "Was your site analysed without your agreement, or does some content harm you? Write to us with the address concerned. We look into every request. For a vulnerability, read the "}
            <Link to="/security">{fr ? "Sécurité" : "Security page"}</Link>.
          </p>,
        ],
      ]}
    />
  );
}

export function Sales() {
  const { locale } = useI18n();
  const fr = locale === "fr";
  return (
    <LegalPage
      path="/legal/sales"
      title={fr ? "Conditions de vente" : "Terms of sale"}
      lede={
        fr
          ? "Ce que vous achetez, combien de temps, et ce qui se passe si quelque chose ne va pas."
          : "What you buy, for how long, and what happens if something goes wrong."
      }
      brief={
        fr
          ? [
              ["Un prix, une période", "Vous payez un mois ou un an, à l'avance."],
              [
                "Renouvellement maîtrisé",
                "Mobile Money : sans prélèvement automatique. Carte et PayPal : résiliables à tout moment.",
              ],
              ["Un reçu à chaque fois", "Il arrive par e-mail et reste dans votre espace."],
            ]
          : [
              ["One price, one period", "You pay for a month or a year, up front."],
              [
                "Clear renewal",
                "Mobile Money: no automatic charge. Card and PayPal: cancel anytime.",
              ],
              ["A receipt every time", "It comes by email and stays in your workspace."],
            ]
      }
      sections={
        fr
          ? [
              ["Le vendeur", <Publisher key="b" />],
              [
                "Ce que vous achetez",
                <p key="b">
                  Un accès à une offre PROOFCORE, pour un espace de travail, pendant un mois ou un
                  an. Le contenu et les limites de chaque offre sont sur la page{" "}
                  <Link to="/pricing">Tarifs</Link>.
                </p>,
              ],
              [
                "Le prix",
                <p key="b">
                  Le prix et la devise s'affichent avant le paiement. Le prestataire de paiement
                  peut ajouter ses frais : il les montre avant votre confirmation. Par carte, le
                  débit se fait en dollars américains, et votre banque applique son taux de change.
                  Vous recevez un reçu par e-mail. Ce reçu n'est pas une facture fiscale.
                </p>,
              ],
              [
                "Le paiement",
                <p key="b">
                  Les paiements Mobile Money passent par SasPay ; les paiements par carte bancaire
                  et PayPal passent par Paddle. L'offre s'ouvre dès que le prestataire confirme le
                  paiement à notre serveur. Un paiement refusé n'ouvre rien, et vous pouvez
                  réessayer.
                </p>,
              ],
              [
                "Renouvellement",
                <p key="b">
                  En Mobile Money (SasPay), vous payez une période à l'avance : rien ne se
                  renouvelle seul, nous vous écrivons avant la fin, et si vous renouvelez la même
                  offre plus tôt la nouvelle durée s'ajoute aux jours restants. Par carte ou PayPal
                  (Paddle), l'abonnement se renouvelle automatiquement à la fin de chaque période
                  tant que vous ne l'annulez pas depuis le portail Paddle ; une annulation prend
                  effet à la fin de la période déjà payée. Sans renouvellement, votre espace revient
                  à l'offre gratuite.
                </p>,
              ],
              [
                "Changer d'avis, être remboursé",
                <p key="b">
                  Écrivez à <Contact /> avec le numéro du reçu. Nous remboursons un double paiement
                  et un paiement qui n'a pas ouvert l'offre. Vous gardez aussi le droit de
                  rétractation que la loi de votre pays vous donne. Comme vous demandez l'ouverture
                  immédiate, la part déjà utilisée peut être retenue si cette loi le permet. Une
                  personne traite chaque demande et vous répond.
                </p>,
              ],
              [
                "Si le service s'arrête",
                <p key="b">
                  Nous prévenons par e-mail avant un arrêt définitif. Vous pouvez récupérer vos
                  données, et la part non utilisée de votre période vous est remboursée.
                </p>,
              ],
              [
                "Un désaccord",
                <p key="b">
                  Écrivez-nous d'abord : la plupart des problèmes se règlent ainsi. <Law /> Un
                  consommateur garde la protection et les tribunaux que sa propre loi lui donne.
                </p>,
              ],
              [
                "La version que vous acceptez",
                <p key="b">
                  Version du {SALES_TERMS_VERSION}. Votre accord est enregistré avec votre commande.
                  Une nouvelle version ne change pas une période déjà payée.
                </p>,
              ],
            ]
          : [
              ["The seller", <Publisher key="b" />],
              [
                "What you buy",
                <p key="b">
                  Access to a PROOFCORE plan, for one workspace, for a month or a year. What each
                  plan holds and its limits are on the <Link to="/pricing">Pricing</Link> page.
                </p>,
              ],
              [
                "The price",
                <p key="b">
                  The price and the currency are shown before you pay. The payment provider may add
                  its fees: it shows them before you confirm. By card, the charge is in US dollars
                  and your bank applies its exchange rate. You get a receipt by email. This receipt
                  is not a tax invoice.
                </p>,
              ],
              [
                "Paying",
                <p key="b">
                  Mobile money payments go through SasPay; card and PayPal payments go through
                  Paddle. The plan opens as soon as the provider confirms the payment to our server.
                  A declined payment opens nothing, and you can try again.
                </p>,
              ],
              [
                "Renewal",
                <p key="b">
                  With mobile money (SasPay), you pay for one period up front: nothing renews by
                  itself, we write to you before the end, and if you renew the same plan early the
                  new period is added to the days left. With card or PayPal (Paddle), the
                  subscription renews automatically at the end of each period until you cancel it in
                  the Paddle portal; a cancellation takes effect at the end of the period already
                  paid. Without renewal, your workspace goes back to the free plan.
                </p>,
              ],
              [
                "Changing your mind, getting a refund",
                <p key="b">
                  Write to <Contact /> with the receipt number. We refund a double payment and a
                  payment that did not open the plan. You also keep the right of withdrawal the law
                  of your country gives you. As you ask for the plan to start at once, the part
                  already used may be kept if that law allows it. A person handles each request and
                  answers you.
                </p>,
              ],
              [
                "If the service stops",
                <p key="b">
                  We warn you by email before a final stop. You can take your data back, and the
                  unused part of your period is refunded.
                </p>,
              ],
              [
                "A disagreement",
                <p key="b">
                  Write to us first: most problems are solved that way. <Law /> A consumer keeps the
                  protection and the courts their own law gives them.
                </p>,
              ],
              [
                "The version you accept",
                <p key="b">
                  Version of {SALES_TERMS_VERSION}. Your agreement is recorded with your order. A
                  new version does not change a period already paid.
                </p>,
              ],
            ]
      }
    />
  );
}
