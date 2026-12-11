import type { PageMeta } from "./page-meta.js";

/**
 * Every page a crawler may read, with the copy it is announced under.
 *
 * Two rules keep this list honest:
 *  - a title is the promise the page fulfils, not a keyword list: "WORLD — global
 *    compatibility for phones, addresses and currency | PROOFCORE" tells a search engine
 *    what the page is about and tells the visitor what they will read;
 *  - every entry marked indexable must also appear in `sitemap.xml`, and a test fails
 *    when the two disagree. A sitemap that lists a `noindex` page, or a page missing from
 *    the sitemap, is a broken invitation.
 */

const SUFFIX = "PROOFCORE";

const page = (
  path: string,
  en: [string, string],
  fr: [string, string],
  extra: Partial<PageMeta> = {}
): PageMeta => ({
  path,
  en: { title: en[0], description: en[1] },
  fr: { title: fr[0], description: fr[1] },
  ...extra,
});

export const PAGES = {
  home: page(
    "/",
    [
      `PROOFCORE — software quality suite: WORLD, FLOW, EXIT, FAIL, CLEAN`,
      "Check that your software works everywhere: global formats (WORLD), critical journeys (FLOW), data export (EXIT), HTTP security (FAIL), content structure (CLEAN). One engine, one CLI, one dashboard.",
    ],
    [
      `PROOFCORE — suite de qualité logicielle : WORLD, FLOW, EXIT, FAIL, CLEAN`,
      "Vérifiez que votre logiciel fonctionne partout : formats internationaux (WORLD), parcours critiques (FLOW), export des données (EXIT), sécurité HTTP (FAIL), structure du contenu (CLEAN).",
    ]
  ),
  product: page(
    "/product",
    [
      `Product — one execution engine, six control families | ${SUFFIX}`,
      "How PROOFCORE works: one shared engine, one report format and one dashboard for six control families, with the evidence policy that keeps every result honest.",
    ],
    [
      `Produit — un moteur d'exécution, six familles de contrôles | ${SUFFIX}`,
      "Comment PROOFCORE fonctionne : un moteur partagé, un format de rapport et un tableau de bord pour six familles de contrôles, avec la règle de preuve qui garde chaque résultat honnête.",
    ]
  ),
  world: page(
    "/world",
    [
      `WORLD — global compatibility: phones, addresses, currency | ${SUFFIX}`,
      "Do users in every country get a correct result? WORLD submits international fixtures — accented names, phones, impossible postcodes, currencies — and separates false refusals from false acceptances.",
    ],
    [
      `WORLD — compatibilité mondiale : téléphones, adresses, devises | ${SUFFIX}`,
      "Les utilisateurs de chaque pays obtiennent-ils un résultat correct ? WORLD soumet des données internationales — noms accentués, téléphones, codes postaux, devises — et distingue un faux refus.",
    ]
  ),
  flow: page(
    "/flow",
    [
      `FLOW — critical journeys: checkout, payments, webhooks | ${SUFFIX}`,
      "Can users complete the operations that matter? FLOW runs declared journeys in a real Chromium — checkout, payment, webhooks — and records every step instead of claiming a pass it did not measure.",
    ],
    [
      `FLOW — parcours critiques : paiement, checkout, webhooks | ${SUFFIX}`,
      "Les utilisateurs peuvent-ils terminer les opérations qui comptent ? FLOW exécute des parcours dans un vrai Chromium — paiement, checkout, webhooks — et consigne chaque étape.",
    ]
  ),
  exit: page(
    "/exit",
    [
      `EXIT — data portability: export without loss | ${SUFFIX}`,
      "Can users retrieve their data without loss or corruption? EXIT exports from a configured source, compares the result with what the product returned, and names every field it could not verify.",
    ],
    [
      `EXIT — portabilité des données : exporter sans perte | ${SUFFIX}`,
      "Les utilisateurs peuvent-ils récupérer leurs données sans perte ni corruption ? EXIT exporte depuis une source configurée, compare le résultat et note chaque champ qu'il n'a pas pu vérifier.",
    ]
  ),
  fail: page(
    "/fail",
    [
      `FAIL — HTTP security headers, checked passively | ${SUFFIX}`,
      "Are your HTTP security settings what they should be? FAIL reads the headers a server sends — CSP, HSTS, cookies, CORS — with the value observed. Passive: no intrusion test.",
    ],
    [
      `FAIL — en-têtes de sécurité HTTP, contrôlés en passif | ${SUFFIX}`,
      "Vos réglages de sécurité HTTP sont-ils corrects ? FAIL lit les en-têtes réellement envoyés — CSP, HSTS, cookies, CORS — avec la valeur observée. Passif : aucun test d'intrusion.",
    ]
  ),
  clean: page(
    "/clean",
    [
      `CLEAN — content and structure: titles, headings, meta | ${SUFFIX}`,
      "Is the content and structure sound? CLEAN reads static HTML or the rendered DOM and checks what a search engine and a screen reader read: headings, title, description, language, landmarks.",
    ],
    [
      `CLEAN — contenu et structure : titres, hiérarchie, méta | ${SUFFIX}`,
      "Le contenu et sa structure sont-ils sains ? CLEAN lit le HTML statique ou le DOM rendu et contrôle ce que lisent un moteur de recherche et un lecteur d'écran : titres, description, langue, repères.",
    ]
  ),
  offense: page(
    "/offense",
    [
      `OFFENSE — offensive read of your surface, in scope | ${SUFFIX}`,
      "Which defects would an attacker look at first? OFFENSE reads the surface a passive scan can see — exposed endpoints, verbose errors, missing rate limits, leaked identifiers. Not a penetration test.",
    ],
    [
      `OFFENSE — lecture offensive de votre surface, dans le périmètre | ${SUFFIX}`,
      "Quels défauts un attaquant regarderait-il d'abord ? OFFENSE lit la surface visible d'un scan passif : entrées exposées, erreurs bavardes, absence de limitation. Pas un test d'intrusion.",
    ]
  ),
  pricing: page(
    "/pricing",
    [
      `Pricing — plans, limits and what each one includes | ${SUFFIX}`,
      "PROOFCORE plans with their exact limits: projects, test runs per month, WORLD locale profiles, FLOW scenarios, AI audits. Prices and what each plan includes, with no plan sold that does not exist.",
    ],
    [
      `Tarifs — plans, limites et contenu de chaque formule | ${SUFFIX}`,
      "Les plans PROOFCORE et leurs limites exactes : projets, exécutions par mois, profils WORLD, scénarios FLOW, audits IA. Prix et contenu de chaque plan, sans formule fictive.",
    ]
  ),
  download: page(
    "/download",
    [
      `Download — install the PROOFCORE CLI | ${SUFFIX}`,
      "Install the PROOFCORE CLI and run the checks on your own machine or in CI: one command, JSON, JUnit and HTML reports, no account required for a local run.",
    ],
    [
      `Télécharger — installer le CLI PROOFCORE | ${SUFFIX}`,
      "Installez le CLI PROOFCORE et exécutez les contrôles sur votre machine ou en CI : une commande, rapports JSON, JUnit et HTML, aucun compte requis pour une exécution locale.",
    ]
  ),
  docs: page(
    "/docs",
    [
      `Documentation — CLI, configuration and API reference | ${SUFFIX}`,
      "PROOFCORE documentation: install the CLI, write a project configuration, read a report, call the API and wire the checks into CI.",
    ],
    [
      `Documentation — CLI, configuration et API | ${SUFFIX}`,
      "Documentation PROOFCORE : installer le CLI, écrire la configuration d'un projet, lire un rapport, appeler l'API et brancher les contrôles dans la CI.",
    ]
  ),
  changelog: page(
    "/changelog",
    [
      `Changelog — what shipped, when | ${SUFFIX}`,
      "The PROOFCORE changelog: each release, what actually changed, and which limits remain.",
    ],
    [
      `Journal des versions — ce qui est livré, et quand | ${SUFFIX}`,
      "Le journal des versions PROOFCORE : chaque livraison, ce qui a réellement changé et quelles limites subsistent.",
    ]
  ),
  security: page(
    "/security",
    [
      `Security — how PROOFCORE handles your data | ${SUFFIX}`,
      "How PROOFCORE secures accounts and reports: scoped keys, no secrets in the browser, no report content in logs, retention and deletion.",
    ],
    [
      `Sécurité — comment PROOFCORE traite vos données | ${SUFFIX}`,
      "Comment PROOFCORE protège comptes et rapports : clés à portée limitée, aucun secret dans le navigateur, aucun contenu de rapport dans les journaux, rétention et suppression.",
    ]
  ),
  support: page(
    "/support",
    [
      `Support — contact and account help | ${SUFFIX}`,
      "Reach PROOFCORE support, recover access to an account, or ask a question about a plan.",
    ],
    [
      `Support — contact et aide au compte | ${SUFFIX}`,
      "Contacter le support PROOFCORE, récupérer l'accès à un compte ou poser une question sur une formule.",
    ]
  ),
  terms: page(
    "/legal/terms",
    [
      `Terms of service | ${SUFFIX}`,
      "The terms that govern the use of PROOFCORE: accounts, acceptable use, subscriptions, liability.",
    ],
    [
      `Conditions d'utilisation | ${SUFFIX}`,
      "Les conditions qui encadrent l'usage de PROOFCORE : comptes, usage acceptable, abonnements, responsabilité.",
    ]
  ),
  privacy: page(
    "/legal/privacy",
    [
      `Privacy policy | ${SUFFIX}`,
      "What PROOFCORE collects, why, how long it keeps it, and how to have it deleted.",
    ],
    [
      `Politique de confidentialité | ${SUFFIX}`,
      "Ce que PROOFCORE collecte, pourquoi, combien de temps et comment en obtenir la suppression.",
    ]
  ),
  cookies: page(
    "/legal/cookies",
    [
      `Cookies | ${SUFFIX}`,
      "The cookies PROOFCORE sets, what each one is for, and why none of them tracks you across sites.",
    ],
    [
      `Cookies — ce que PROOFCORE pose, et pourquoi | ${SUFFIX}`,
      "Les cookies posés par PROOFCORE, leur utilité, et pourquoi aucun ne vous suit d'un site à l'autre.",
    ]
  ),
  /* ---- pages a crawler must not index ---- */
  signin: page(
    "/signin",
    ["Sign in", "Sign in to your PROOFCORE account."],
    ["Connexion", "Connectez-vous à votre compte PROOFCORE."],
    { noindex: true }
  ),
  signup: page(
    "/signup",
    ["Create an account", "Create your PROOFCORE account and workspace."],
    ["Créer un compte", "Créez votre compte et votre espace de travail PROOFCORE."],
    { noindex: true }
  ),
  forgotPassword: page(
    "/forgot-password",
    ["Reset your password", "Request a password-reset link for your PROOFCORE account."],
    [
      "Réinitialiser le mot de passe",
      "Demandez un lien de réinitialisation pour votre compte PROOFCORE.",
    ],
    { noindex: true }
  ),
  resetPassword: page(
    "/reset-password",
    ["Choose a new password", "Set a new password for your PROOFCORE account."],
    [
      "Choisir un nouveau mot de passe",
      "Définissez un nouveau mot de passe pour votre compte PROOFCORE.",
    ],
    { noindex: true }
  ),
  verifyEmail: page(
    "/verify-email",
    ["Verify your email", "Confirm the address attached to your PROOFCORE account."],
    ["Vérifier votre e-mail", "Confirmez l'adresse rattachée à votre compte PROOFCORE."],
    { noindex: true }
  ),
  device: page(
    "/device",
    [
      "Approve this device",
      "Approve a device that is requesting access to your PROOFCORE session.",
    ],
    [
      "Approuver cet appareil",
      "Approuvez un appareil qui demande l'accès à votre session PROOFCORE.",
    ],
    { noindex: true }
  ),
  notFound: page(
    "/404",
    ["Page not found", "This address does not exist on PROOFCORE."],
    ["Page introuvable", "Cette adresse n'existe pas sur PROOFCORE."],
    { noindex: true }
  ),
} as const satisfies Record<string, PageMeta>;

/** Paths a sitemap must list, in the order a visitor would read them. */
export const INDEXABLE: readonly PageMeta[] = [
  PAGES.home,
  PAGES.product,
  PAGES.world,
  PAGES.flow,
  PAGES.exit,
  PAGES.fail,
  PAGES.clean,
  PAGES.offense,
  PAGES.pricing,
  PAGES.download,
  PAGES.docs,
  PAGES.changelog,
  PAGES.security,
  PAGES.support,
  PAGES.terms,
  PAGES.privacy,
  PAGES.cookies,
];
