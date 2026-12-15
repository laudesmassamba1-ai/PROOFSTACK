/** The home page, in both languages. Product facts only: no figure here without a source. */
export const LANDING = {
  fr: {
    lede: "PROOFCORE lit votre site, contrôle cinq points précis et vous dit, en français, ce qu'il faut corriger.",
    note: "Sans compte, sans installation. Le scan lit une page publique et n'écrit rien chez vous.",
    example: "Voir un exemple de rapport",
    problem: ["On vous a dit que ça marchait.", "Qui l'a vérifié ?"],
    problemBody:
      "Un site peut s'ouvrir chez vous et refuser un client ailleurs. Tant que personne n'a contrôlé, la forme reste vide : c'est ainsi que PROOFCORE dessine ce qui n'est pas testé.",
    reportTitle: "Un verdict que vous pouvez lire.",
    reportBody:
      "Voici ce que PROOFCORE a relevé sur example.com le 14 décembre 2026. Chaque ligne dit ce qui a été vu, puis ce qu'il faut faire.",
    reportFoot: "Extrait d'un scan réel : 42 contrôles affichés sur 70.",
    filmTitle: "Toute l'histoire en 93 secondes.",
    limitsTitle: "Nos quatre promesses.",
    limits: [
      "Chaque résultat montre ce qui a été vu sur votre site.",
      "Ce qui n'a pas été contrôlé est marqué « non testé », jamais « réussi ».",
      "Un scan lit votre site. Il ne le modifie pas.",
      "Un test poussé commence par la preuve que le site est à vous.",
    ],
    proofTitle: "Vous pouvez nous vérifier aussi.",
    proof: [
      {
        value: "87",
        label: "contrôles au catalogue, chacun avec sa conséquence et sa correction",
        link: { to: "/docs", label: "Lire la documentation" },
      },
      {
        value: "1 400",
        label: "tests automatiques, et plus, passés le 14 décembre 2026",
        link: { to: "/changelog", label: "Voir les versions" },
      },
      {
        value: "3",
        label: "façons de lancer les mêmes contrôles : le site, la CLI, votre intégration continue",
        link: { to: "/download", label: "Installer la CLI" },
      },
    ],
    finalTitle: ["Il marche.", "Prouvez-le."],
    modules: "Les cinq modules",
  },
  en: {
    lede: "PROOFCORE reads your site, checks five precise things and tells you, in plain words, what to fix.",
    note: "No account, no install. The scan reads one public page and writes nothing on your side.",
    example: "See a sample report",
    problem: ["You were told it works.", "Who checked?"],
    problemBody:
      "A site can open on your screen and turn a customer away elsewhere. Until someone checks, the shape stays empty: that is how PROOFCORE draws what has not been tested.",
    reportTitle: "A verdict you can read.",
    reportBody:
      "This is what PROOFCORE found on example.com on 14 December 2026. Each line says what was seen, then what to do.",
    reportFoot: "Extract from a real scan: 42 of 70 checks shown.",
    filmTitle: "The whole story in 93 seconds.",
    limitsTitle: "Our four promises.",
    limits: [
      "Every result shows what was seen on your site.",
      "What was not checked is marked “not tested”, never “passed”.",
      "A scan reads your site. It does not change it.",
      "A deep test starts with proof that the site is yours.",
    ],
    proofTitle: "You can check us too.",
    proof: [
      {
        value: "87",
        label: "checks in the catalogue, each with its consequence and its fix",
        link: { to: "/docs", label: "Read the documentation" },
      },
      {
        value: "1,400",
        label: "automated tests and more, passed on 14 December 2026",
        link: { to: "/changelog", label: "See the releases" },
      },
      {
        value: "3",
        label: "ways to run the same checks: this site, the CLI, your continuous integration",
        link: { to: "/download", label: "Install the CLI" },
      },
    ],
    finalTitle: ["It works.", "Prove it."],
    modules: "The five modules",
  },
} as const;

/**
 * Six lines of the scan of example.com run on 2026-12-14 at 06:59 UTC by the engine in this
 * repository. `observed` is what the engine returned, translated like in the live report.
 */
export const SAMPLE_REPORT = [
  {
    name: { fr: "Politique de sécurité du contenu", en: "Content Security Policy" },
    status: "FAIL",
    observed: "absent",
    fix: {
      fr: "Publier une politique qui n'autorise que vos propres origines.",
      en: "Publish a policy that only allows your own origins.",
    },
  },
  {
    name: { fr: "Titre principal", en: "Main heading" },
    status: "FAIL",
    observed: "0 h1, 0 heading(s)",
    fix: {
      fr: "Écrire un seul titre principal qui nomme la page.",
      en: "Write one main heading that names the page.",
    },
  },
  {
    name: { fr: "Description pour les moteurs", en: "Search description" },
    status: "WARN",
    observed: "missing",
    fix: {
      fr: "Ajouter une phrase de 120 à 155 caractères propre à la page.",
      en: "Add a sentence of 120 to 155 characters specific to the page.",
    },
  },
  {
    name: { fr: "Connexion chiffrée", en: "Encrypted connection" },
    status: "PASS",
    observed: "https",
  },
  { name: { fr: "Langue de la page", en: "Page language" }, status: "PASS", observed: "en" },
] as const;
