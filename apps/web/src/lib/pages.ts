import type { PageMeta } from "./page-meta.js";

/**
 * Every page a crawler may read, with the copy it is announced under.
 *
 * Three rules keep this list honest:
 *  - a title is the promise the page fulfils, not a keyword list;
 *  - the words a person actually types to find this product (French and English) live in
 *    `keywords` and in the page's own text, which is what an engine reads. A
 *    `<meta name="keywords">` tag is ignored by every engine that matters, so these terms
 *    are carried into `itemprop="keywords"` and the page's topic strip instead;
 *  - every entry marked indexable must also appear in `sitemap.xml`, and a test fails
 *    when the two disagree.
 */

const SUFFIX = "PROOFCORE";

const page = (
  path: string,
  en: [string, string, string[]],
  fr: [string, string, string[]],
  extra: Partial<PageMeta> = {}
): PageMeta => ({
  path,
  en: { title: en[0], description: en[1], keywords: en[2] },
  fr: { title: fr[0], description: fr[1], keywords: fr[2] },
  ...extra,
});

/**
 * The terms people type when they look for this kind of product.
 *
 * Grouped by intent, because that is how a query arrives: a role ("testeur app",
 * "QA tester"), a symptom ("bugs", "failles", "hack"), a stack ("Claude", "IA", "vibe
 * coding"), or a moment ("avant mise en production").
 */
const SHARED_EN = [
  "PROOFCORE",
  "ProofCore",
  "Proof Core",
  "software testing tool",
  "QA tester tool",
  "automated testing",
  "bug detection",
  "find bugs",
  "security flaws",
  "vulnerability scan",
  "website security check",
  "ethical hacking",
  "penetration testing",
  "test my app",
  "test my website",
  "website checker",
  "API testing",
  "CI test report",
  "code review",
  "AI code assistant",
  "Claude",
  "vibe coding",
  "vibe code",
  "AI vibe coding tester",
  "artificial intelligence QA",
  "LLM code review",
  "unit tests",
  "regression tests",
  "before production",
];

const SHARED_FR = [
  "PROOFCORE",
  "ProofCore",
  "Proof Core",
  "testeur app",
  "testeur applicatif",
  "testeur d'application",
  "testeur de site web",
  "outil de test",
  "tester mon application",
  "tester mon site",
  "vérifier mon site",
  "détecter les bugs",
  "détection de bugs",
  "failles",
  "failles de sécurité",
  "failles web",
  "scan de vulnérabilités",
  "test d'intrusion",
  "hack éthique",
  "hacking éthique",
  "sécurité applicative",
  "bug web",
  "bugs",
  "bug applicatif",
  "vibecode",
  "vibe coding",
  "vibe-coder",
  "codage assisté par IA",
  "IA",
  "intelligence artificielle",
  "Claude",
  "revue de code",
  "avant mise en production",
  "tests automatisés",
  "tests unitaires",
  "non-régression",
  "rapport de tests",
];

export const PAGES = {
  home: page(
    "/",
    [
      `PROOFCORE — software quality suite: WORLD, FLOW, EXIT, FAIL, CLEAN`,
      "Check that your software works everywhere: global formats (WORLD), critical journeys (FLOW), data export (EXIT), HTTP security (FAIL), content structure (CLEAN). One engine, one CLI, one dashboard.",
      [
        ...SHARED_EN,
        "test app before launch",
        "software quality suite",
        "how to test my app",
        "check my app for bugs",
        "hacked website test",
      ],
    ],
    [
      `PROOFCORE — suite de qualité logicielle : WORLD, FLOW, EXIT, FAIL, CLEAN`,
      "Vérifiez que votre logiciel fonctionne partout : formats internationaux (WORLD), parcours critiques (FLOW), export des données (EXIT), sécurité HTTP (FAIL), structure du contenu (CLEAN).",
      [
        ...SHARED_FR,
        "tester mon app avant lancement",
        "suite qualité logicielle",
        "comment tester mon application",
        "vérifier mon app",
        "audit de site web",
        "site hacké",
      ],
    ],
    { navKey: "nav.home" }
  ),
  product: page(
    "/product",
    [
      `Product — one execution engine, six control families | ${SUFFIX}`,
      "How PROOFCORE works: one shared engine, one report format and one dashboard for six control families, with the evidence policy that keeps every result honest.",
      [...SHARED_EN, "software quality platform", "test platform", "devops testing", "go live"],
    ],
    [
      `Produit — un moteur d'exécution, six familles de contrôles | ${SUFFIX}`,
      "Comment PROOFCORE fonctionne : un moteur partagé, un format de rapport et un tableau de bord pour six familles de contrôles, avec la règle de preuve qui garde chaque résultat honnête.",
      [...SHARED_FR, "plateforme de test", "qualité logicielle", "devops", "go live"],
    ],
    { navKey: "nav.product" }
  ),
  world: page(
    "/world",
    [
      `WORLD — global compatibility: phones, addresses, currency | ${SUFFIX}`,
      "Do users in every country get a correct result? WORLD submits international fixtures — accented names, phones, impossible postcodes, currencies — and separates false refusals from false acceptances.",
      [
        ...SHARED_EN,
        "internationalization testing",
        "i18n testing",
        "localization testing",
        "phone number validation",
        "currency format bug",
        "timezone bug",
        "date format bug",
        "RTL testing",
      ],
    ],
    [
      `WORLD — compatibilité mondiale : téléphones, adresses, devises | ${SUFFIX}`,
      "Les utilisateurs de chaque pays obtiennent-ils un résultat correct ? WORLD soumet des données internationales — noms accentués, téléphones, codes postaux, devises — et distingue un faux refus.",
      [
        ...SHARED_FR,
        "internationalisation",
        "i18n",
        "localisation",
        "validation numéro de téléphone",
        "bug de format de devise",
        "bug de fuseau horaire",
        "bug de format de date",
        "affichage en arabe",
      ],
    ],
    { navKey: "nav.world" }
  ),
  flow: page(
    "/flow",
    [
      `FLOW — critical journeys: checkout, payments, webhooks | ${SUFFIX}`,
      "Can users complete the operations that matter? FLOW runs declared journeys in a real Chromium — checkout, payment, webhooks — and records every step instead of claiming a pass it did not measure.",
      [
        ...SHARED_EN,
        "e2e testing",
        "end to end test",
        "checkout testing",
        "payment bug",
        "signup flow broken",
        "browser testing",
        "user journey test",
      ],
    ],
    [
      `FLOW — parcours critiques : paiement, checkout, webhooks | ${SUFFIX}`,
      "Les utilisateurs peuvent-ils terminer les opérations qui comptent ? FLOW exécute des parcours dans un vrai Chromium — paiement, checkout, webhooks — et consigne chaque étape.",
      [
        ...SHARED_FR,
        "tests end to end",
        "e2e",
        "tester le paiement",
        "bug de paiement",
        "parcours d'inscription cassé",
        "test de parcours utilisateur",
        "test navigateur",
      ],
    ],
    { navKey: "nav.flow" }
  ),
  exit: page(
    "/exit",
    [
      `EXIT — data portability: export without loss | ${SUFFIX}`,
      "Can users retrieve their data without loss or corruption? EXIT exports from a configured source, compares the result with what the product returned, and names every field it could not verify.",
      [
        ...SHARED_EN,
        "data export bug",
        "csv export",
        "json export",
        "GDPR export",
        "data portability",
        "backup restore test",
        "corrupted export",
      ],
    ],
    [
      `EXIT — portabilité des données : exporter sans perte | ${SUFFIX}`,
      "Les utilisateurs peuvent-ils récupérer leurs données sans perte ni corruption ? EXIT exporte depuis une source configurée, compare le résultat et note chaque champ qu'il n'a pas pu vérifier.",
      [
        ...SHARED_FR,
        "bug d'export",
        "export CSV",
        "export JSON",
        "export RGPD",
        "portabilité des données",
        "export corrompu",
        "sauvegarde et restauration",
      ],
    ],
    { navKey: "nav.exit" }
  ),
  fail: page(
    "/fail",
    [
      `FAIL — HTTP security headers, checked passively | ${SUFFIX}`,
      "Are your HTTP security settings what they should be? FAIL reads the headers a server sends — CSP, HSTS, cookies, CORS — with the value observed. Passive: no intrusion test.",
      [
        ...SHARED_EN,
        "security headers",
        "CSP checker",
        "HSTS",
        "missing security headers",
        "session cookie hijack",
        "CORS misconfiguration",
        "clickjacking",
        "XSS header",
      ],
    ],
    [
      `FAIL — en-têtes de sécurité HTTP, contrôlés en passif | ${SUFFIX}`,
      "Vos réglages de sécurité HTTP sont-ils corrects ? FAIL lit les en-têtes réellement envoyés — CSP, HSTS, cookies, CORS — avec la valeur observée. Passif : aucun test d'intrusion.",
      [
        ...SHARED_FR,
        "en-têtes de sécurité",
        "vérifier la CSP",
        "HSTS",
        "en-têtes manquants",
        "vol de cookie de session",
        "CORS mal configuré",
        "clickjacking",
        "faille XSS",
      ],
    ],
    { navKey: "nav.fail" }
  ),
  clean: page(
    "/clean",
    [
      `CLEAN — content and structure: titles, headings, meta | ${SUFFIX}`,
      "Is the content and structure sound? CLEAN reads static HTML or the rendered DOM and checks what a search engine and a screen reader read: headings, title, description, language, landmarks.",
      [
        ...SHARED_EN,
        "seo audit",
        "on-page seo",
        "meta description",
        "heading structure",
        "accessibility checker",
        "html validation",
        "duplicate content",
      ],
    ],
    [
      `CLEAN — contenu et structure : titres, hiérarchie, méta | ${SUFFIX}`,
      "Le contenu et sa structure sont-ils sains ? CLEAN lit le HTML statique ou le DOM rendu et contrôle ce que lisent un moteur de recherche et un lecteur d'écran : titres, description, langue, repères.",
      [
        ...SHARED_FR,
        "audit SEO",
        "référencement",
        "balise meta description",
        "structure des titres",
        "accessibilité",
        "validation HTML",
        "contenu dupliqué",
      ],
    ],
    { navKey: "nav.clean" }
  ),
  offense: page(
    "/offense",
    [
      `OFFENSE — offensive read of your surface, in scope | ${SUFFIX}`,
      "Which defects would an attacker look at first? OFFENSE reads the surface a passive scan can see — exposed endpoints, verbose errors, missing rate limits, leaked identifiers. Not a penetration test.",
      [
        ...SHARED_EN,
        "hack website",
        "hacking test",
        "attack surface",
        "exposed API key",
        "information disclosure",
        "rate limiting",
        "recon scan",
      ],
    ],
    [
      `OFFENSE — lecture offensive de votre surface, dans le périmètre | ${SUFFIX}`,
      "Quels défauts un attaquant regarderait-il d'abord ? OFFENSE lit la surface visible d'un scan passif : entrées exposées, erreurs bavardes, absence de limitation. Pas un test d'intrusion.",
      [
        ...SHARED_FR,
        "hacker un site",
        "test de hacking",
        "surface d'attaque",
        "clé API exposée",
        "fuite d'information",
        "limitation de requêtes",
      ],
    ],
    { navKey: "nav.offense" }
  ),
  pricing: page(
    "/pricing",
    [
      `Pricing — plans, limits and what each one includes | ${SUFFIX}`,
      "PROOFCORE plans with their exact limits: projects, test runs per month, WORLD locale profiles, FLOW scenarios, AI audits. Prices and what each plan includes, with no plan sold that does not exist.",
      [
        ...SHARED_EN,
        "pricing",
        "cheap testing tool",
        "test automation cost",
        "free trial",
        "freelance QA",
      ],
    ],
    [
      `Tarifs — plans, limites et contenu de chaque formule | ${SUFFIX}`,
      "Les plans PROOFCORE et leurs limites exactes : projets, exécutions par mois, profils WORLD, scénarios FLOW, audits IA. Prix et contenu de chaque plan, sans formule fictive.",
      [...SHARED_FR, "tarifs", "prix outil de test", "coût des tests automatisés", "essai gratuit"],
    ],
    { navKey: "nav.pricing" }
  ),
  download: page(
    "/download",
    [
      `Download — install the PROOFCORE CLI | ${SUFFIX}`,
      "Install the PROOFCORE CLI and run the checks on your own machine or in CI: one command, JSON, JUnit and HTML reports, no account required for a local run.",
      [...SHARED_EN, "cli tool", "github actions testing", "junit report", "local testing"],
    ],
    [
      `Télécharger — installer le CLI PROOFCORE | ${SUFFIX}`,
      "Installez le CLI PROOFCORE et exécutez les contrôles sur votre machine ou en CI : une commande, rapports JSON, JUnit et HTML, aucun compte requis pour une exécution locale.",
      [...SHARED_FR, "outil en ligne de commande", "github actions", "test en local"],
    ],
    { navKey: "nav.download" }
  ),
  docs: page(
    "/docs",
    [
      `Documentation — CLI, configuration and API reference | ${SUFFIX}`,
      "PROOFCORE documentation: install the CLI, write a project configuration, read a report, call the API and wire the checks into CI.",
      [
        ...SHARED_EN,
        "documentation",
        "api reference",
        "getting started",
        "configuration example",
        "test automation guide",
      ],
    ],
    [
      `Documentation — CLI, configuration et API | ${SUFFIX}`,
      "Documentation PROOFCORE : installer le CLI, écrire la configuration d'un projet, lire un rapport, appeler l'API et brancher les contrôles dans la CI.",
      [...SHARED_FR, "documentation", "référence API", "prise en main", "exemple de configuration"],
    ],
    { navKey: "nav.docs" }
  ),
  changelog: page(
    "/changelog",
    [
      `Changelog — what shipped, when | ${SUFFIX}`,
      "The PROOFCORE changelog: each release, what actually changed, and which limits remain.",
      [...SHARED_EN, "release notes", "product updates", "version history", "what's new"],
    ],
    [
      `Journal des versions — ce qui est livré, et quand | ${SUFFIX}`,
      "Le journal des versions PROOFCORE : chaque livraison, ce qui a réellement changé et quelles limites subsistent.",
      [...SHARED_FR, "notes de version", "mises à jour", "nouveautés", "historique des versions"],
    ],
    { navKey: "nav.changelog" }
  ),
  security: page(
    "/security",
    [
      `Security — how PROOFCORE handles your data | ${SUFFIX}`,
      "How PROOFCORE secures accounts and reports: scoped keys, no secrets in the browser, no report content in logs, retention and deletion.",
      [
        ...SHARED_EN,
        "data security",
        "GDPR compliance",
        "encryption",
        "secret management",
        "privacy by design",
      ],
    ],
    [
      `Sécurité — comment PROOFCORE traite vos données | ${SUFFIX}`,
      "Comment PROOFCORE protège comptes et rapports : clés à portée limitée, aucun secret dans le navigateur, aucun contenu de rapport dans les journaux, rétention et suppression.",
      [
        ...SHARED_FR,
        "sécurité des données",
        "conformité RGPD",
        "chiffrement",
        "gestion des secrets",
        "vie privée dès la conception",
      ],
    ],
    { navKey: "nav.security" }
  ),
  support: page(
    "/support",
    [
      `Support — contact and account help | ${SUFFIX}`,
      "Reach PROOFCORE support, recover access to an account, or ask a question about a plan.",
      [...SHARED_EN, "contact", "help", "customer support", "account recovery"],
    ],
    [
      `Support — contact et aide au compte | ${SUFFIX}`,
      "Contacter le support PROOFCORE, récupérer l'accès à un compte ou poser une question sur une formule.",
      [...SHARED_FR, "contact", "aide", "support client", "récupérer un compte"],
    ],
    { navKey: "nav.support" }
  ),
  terms: page(
    "/legal/terms",
    [
      `Terms of service | ${SUFFIX}`,
      "The terms that govern the use of PROOFCORE: accounts, acceptable use, subscriptions, liability.",
      [...SHARED_EN, "terms of service", "terms and conditions", "subscription terms", "legal"],
    ],
    [
      `Conditions d'utilisation | ${SUFFIX}`,
      "Les conditions qui encadrent l'usage de PROOFCORE : comptes, usage acceptable, abonnements, responsabilité.",
      [...SHARED_FR, "conditions générales", "CGU", "CGV", "abonnement"],
    ],
    { navKey: "nav.terms" }
  ),
  notice: page(
    "/legal/notice",
    [
      `Legal notice | ${SUFFIX}`,
      "Who publishes PROOFCORE, who hosts it, and how to reach the people in charge.",
      [...SHARED_EN, "legal notice", "publisher", "hosting provider"],
    ],
    [
      `Mentions légales | ${SUFFIX}`,
      "Qui édite PROOFCORE, qui l'héberge, et comment joindre les personnes responsables.",
      [...SHARED_FR, "mentions légales", "éditeur", "hébergeur"],
    ],
    { navKey: "nav.notice" }
  ),
  sales: page(
    "/legal/sales",
    [
      `Terms of sale | ${SUFFIX}`,
      "Price, duration, payment, renewal and refunds for the paid PROOFCORE plans.",
      [...SHARED_EN, "terms of sale", "refund", "renewal", "payment"],
    ],
    [
      `Conditions de vente | ${SUFFIX}`,
      "Prix, durée, paiement, renouvellement et remboursement des offres payantes de PROOFCORE.",
      [...SHARED_FR, "conditions de vente", "CGV", "remboursement", "renouvellement"],
    ],
    { navKey: "nav.sales" }
  ),
  privacy: page(
    "/legal/privacy",
    [
      `Privacy policy | ${SUFFIX}`,
      "What PROOFCORE collects, why, how long it keeps it, and how to have it deleted.",
      [...SHARED_EN, "privacy policy", "personal data", "cookies", "GDPR"],
    ],
    [
      `Politique de confidentialité | ${SUFFIX}`,
      "Ce que PROOFCORE collecte, pourquoi, combien de temps et comment en obtenir la suppression.",
      [...SHARED_FR, "politique de confidentialité", "données personnelles", "cookies", "RGPD"],
    ],
    { navKey: "nav.privacy" }
  ),
  cookies: page(
    "/legal/cookies",
    [
      `Cookies | ${SUFFIX}`,
      "The cookies PROOFCORE sets, what each one is for, and why none of them tracks you across sites.",
      [...SHARED_EN, "cookie policy", "tracking", "consent"],
    ],
    [
      `Cookies — ce que PROOFCORE pose, et pourquoi | ${SUFFIX}`,
      "Les cookies posés par PROOFCORE, leur utilité, et pourquoi aucun ne vous suit d'un site à l'autre.",
      [...SHARED_FR, "politique de cookies", "traceurs", "consentement"],
    ],
    { navKey: "nav.cookies" }
  ),
  /* ---- pages a crawler must not index ---- */
  signin: page(
    "/signin",
    ["Sign in", "Sign in to your PROOFCORE account.", ["sign in", "login"]],
    ["Connexion", "Connectez-vous à votre compte PROOFCORE.", ["connexion", "se connecter"]],
    { noindex: true }
  ),
  signup: page(
    "/signup",
    [
      "Create an account",
      "Create your PROOFCORE account and workspace.",
      ["sign up", "create account"],
    ],
    [
      "Créer un compte",
      "Créez votre compte et votre espace de travail PROOFCORE.",
      ["créer un compte", "inscription"],
    ],
    { noindex: true }
  ),
  forgotPassword: page(
    "/forgot-password",
    [
      "Reset your password",
      "Request a password-reset link for your PROOFCORE account.",
      ["forgot password"],
    ],
    [
      "Réinitialiser le mot de passe",
      "Demandez un lien de réinitialisation pour votre compte PROOFCORE.",
      ["mot de passe oublié"],
    ],
    { noindex: true }
  ),
  resetPassword: page(
    "/reset-password",
    ["Choose a new password", "Set a new password for your PROOFCORE account.", ["reset password"]],
    [
      "Choisir un nouveau mot de passe",
      "Définissez un nouveau mot de passe pour votre compte PROOFCORE.",
      ["nouveau mot de passe"],
    ],
    { noindex: true }
  ),
  verifyEmail: page(
    "/verify-email",
    [
      "Verify your email",
      "Confirm the address attached to your PROOFCORE account.",
      ["verify email"],
    ],
    [
      "Vérifier votre e-mail",
      "Confirmez l'adresse rattachée à votre compte PROOFCORE.",
      ["vérifier e-mail"],
    ],
    { noindex: true }
  ),
  device: page(
    "/device",
    [
      "Approve this device",
      "Approve a device that is requesting access to your PROOFCORE session.",
      ["device approval"],
    ],
    [
      "Approuver cet appareil",
      "Approuvez un appareil qui demande l'accès à votre session PROOFCORE.",
      ["approuver un appareil"],
    ],
    { noindex: true }
  ),
  notFound: page(
    "/404",
    ["Page not found", "This address does not exist on PROOFCORE.", []],
    ["Page introuvable", "Cette adresse n'existe pas sur PROOFCORE.", []],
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
  PAGES.notice,
  PAGES.sales,
  PAGES.privacy,
  PAGES.cookies,
];
