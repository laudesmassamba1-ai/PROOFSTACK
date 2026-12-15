/**
 * PROOFCORE UI strings. English is the source; French is a real translation, not a
 * machine echo. Keys are flat so a missing string is obvious in a diff.
 */
export const en = {
  "nav.product": "Product",
  "nav.platform": "Platform",
  "nav.pricing": "Pricing",
  "nav.docs": "Docs",
  "nav.download": "Download",
  "nav.changelog": "Changelog",
  "nav.security": "Security",
  "nav.home": "Home",
  "nav.world": "WORLD",
  "nav.flow": "FLOW",
  "nav.exit": "EXIT",
  "nav.fail": "FAIL",
  "nav.clean": "CLEAN",
  "nav.offense": "OFFENSE",
  "nav.support": "Support",
  "nav.terms": "Terms",
  "nav.privacy": "Privacy",
  "nav.cookies": "Cookies",
  "nav.notice": "Legal notice",
  "nav.sales": "Terms of sale",
  "nav.signin": "Sign in",
  "nav.signup": "Start free",
  "nav.modules": "Modules",
  "nav.modules.lede": "Six questions, one engine",
  "nav.cta": "Create an account",
  "nav.theme": "Theme",
  "nav.language": "Language",
  "hero.eyebrow": "Integrated software quality suite",
  "hero.position": "Paste your site's address. Read what breaks, in 30 seconds.",
  "hero.scene.aria":
    "The pigments assemble into a P, the P becomes the turning Earth, then the scene becomes each module in turn.",
  "hero.title.pre": "It works.",
  "hero.title.pre2": "",
  "hero.title.mid": "",
  "hero.title.accent": "Prove it.",
  "hero.lede":
    "PROOFCORE tests your site the way your customers live it — languages, prices, checkout, exports, security — and returns a report that names each problem and the command that reproduces it.",
  "hero.example":
    "Example finding: a price shown as “12,500.00” to a customer in Dakar instead of “12 500 F CFA” — the value, the locale, and the exact page.",
  "hero.cta.primary": "Analyse my site free",
  "hero.cta.note": "2 free analyses · no card required",
  "hero.cta.explore": "See how it works",
  "hero.cta.docs": "Read the docs",
  "hero.cta.download": "Download the app",
  "hero.cli": "$ npm i -g proofcore && proofcore init",
  "da.toggle": "Switch art direction",
  "hero.status": "CLI · local, CI, or staging",
  "home.start.title": "From the repository to the first report",
  "home.start.steps": "The three commands of the first report",
  "home.start.lede":
    "No browser farm, no mandatory account: the CLI reads your configuration, runs the checks in a local browser and writes the report to disk.",
  "home.ai.eyebrow":
    "Plug in your own model: it reads the findings from the six modules and proposes an order of repair",
  "home.ai.title": "A report tells you what broke. The audit tells you what it costs.",
  "home.ai.lede":
    "Connect your own model: any OpenAI-compatible endpoint works, a local one included. The assistant reads the real findings of the six modules, ranks them by consequence and writes the fixes in the order to apply them. The key stays encrypted on the server; the model never sees a secret.",
  "home.ai.point.1.t": "Your key, your budget.",
  "home.ai.point.1.d":
    "The audit runs on the model you already pay for. No token markup, no hidden inference bill.",
  "home.ai.point.2.t": "Effort is a dial, not a mystery.",
  "home.ai.point.2.d":
    "Low, medium or high: each level spawns at least two reviewing sub-agents, more as the effort rises, and shows the token budget it is about to spend.",
  "home.ai.point.3.t": "Memory that survives a model change.",
  "home.ai.point.3.d":
    "Decisions, conventions and past lessons live with the workspace, so a new assistant starts already knowing your product.",
  "home.ai.cta": "Run a first audit",
  "home.ai.docs": "How the audit works",
  "home.ai.sample.bar": "PROOFCORE ASSISTANT",
  "home.ai.sample.effort": "effort: medium · 2 sub-agents",
  "home.ai.sample.recorded": "recorded example",
  "home.ai.sample.title": "EXIT — export round trip, 3 findings",
  "home.ai.sample.verdict":
    "The export pipeline is sound; the failure is in the date serialisation of the invoice lines. One defect, two consequences.",
  "home.ai.sample.i1":
    'exit-014 blocks every user whose locale formats dates with a dot: orders of 12 March export as "12.03" and re-import as invalid.',
  "home.ai.sample.i2":
    "exit-021 silently truncates amounts above 10,000, with no error and no log. Worth a second look even though it only warns.",
  "home.ai.sample.i3":
    "Round trip on 1,000 records: 1,000 returned, checksums match. Nothing to do here.",
  "home.ai.sample.fix":
    "Fix exit-014 first: normalise to ISO 8601 at the boundary and assert the round trip for four locales. Then add a guard test for the truncation.",
  "home.ai.sample.foot": "Example output, recorded from a real run. Not a live model call.",
  "home.signal": "Three systems. One proof.",
  "home.engine.eyebrow": "One run, one case model, one report: the six modules share the scheduler",
  "home.engine.title": "Three dimensions of trust, one execution model",
  "home.engine.lede":
    "WORLD, FLOW and EXIT are not three tools glued together. They share one scheduler, one case model and one report, so a locale fixture, a checkout journey and an export round trip produce the same kind of evidence.",
  "home.engine.1": "Ordered scheduling with bounded parallelism and cancellation.",
  "home.engine.2": "Retries only for transient harness faults, never to hide a product defect.",
  "home.engine.3": "Every finding carries the exact reproduction command.",
  "home.engine.link": "See the architecture",
  "home.modules.eyebrow":
    "Each module answers one precise question: compatibility, payment, export, security, interface",
  "home.modules.title": "One foundation, six distinct lenses",
  "home.modules.lede":
    "The layout stays consistent. The colour, illustration and evidence change with the question being answered.",
  "home.cli.eyebrow":
    "Real progress, exit codes and the reproducing command attached to every failure",
  "home.cli.title": "Verification belongs in the terminal",
  "home.cli.lede":
    "The CLI is a product surface, not a log dump. It reports real progress, real exit codes and a next action you can run immediately.",
  "home.cli.1": "Exit codes are a contract: 0 pass, 1 defect, 2 harness error, 3 cancelled.",
  "home.cli.2": "Human, JSON, JUnit XML and standalone HTML from the same run.",
  "home.cli.3": "Reproduction commands are emitted with every failed finding.",
  "home.cli.4": "Execution stays on your machine or CI; the cloud receives results.",
  "home.workflow.eyebrow": "Install, configure, run: three commands before the first report",
  "home.workflow.title": "Three commands, one reproducible report.",
  "home.workflow.lede":
    "No browser farm, no hidden execution. Configure a target, run the checks, keep the evidence.",
  "home.workflow.1.title": "Install and initialize",
  "home.workflow.1.body": "Generate a typed config beside your application.",
  "home.workflow.2.title": "Point at the application",
  "home.workflow.2.body": "Validate the target, the modules and the credentials before running.",
  "home.workflow.3.title": "Run and keep proof",
  "home.workflow.3.body": "Read the finding, reproduce it, then upload the result when you choose.",
  "home.docs.eyebrow": "Documentation",
  "home.docs.title": "The system is the sales pitch.",
  "home.docs.body":
    "Read the architecture, the CLI contract, the report schema and the real limits. The documentation states what is implemented and what is not.",
  "home.docs.cta": "Open documentation",
  "question.world": "Can users from different countries use the software correctly?",
  "question.flow": "Can users successfully complete the critical operations?",
  "question.exit": "Can users retrieve their information without losing it?",
  "question.fail": "Where does the deployed application leak, expose or mislead?",
  "question.clean": "Is the interface measured, scored and clean, provably?",
  "question.offense": "What does the public surface reveal to an attacker?",
  "modules.eyebrow": "The six modules, in the order a project goes through them",
  "product.title": "Six checks on one machinery",
  "product.eyebrow":
    "Six questions a product should answer with a report: reach, payment, export, security, interface, public surface",
  "product.lede":
    "PROOFCORE validates six independent properties of a product — reach, reliability, reversibility, safety, cleanliness and attack surface — with shared machinery underneath and a module you can adopt alone.",
  "product.assistant.eyebrow": "The assistant",
  "product.assistant.title": "It works on the machine, not on a screenshot of it",
  "product.assistant.lede":
    "The assistant opens a real browser, reads the page it rendered, acts on it and keeps the session. A terminal runs the shell itself. The tools that change files show the change before they make it.",
  "product.assistant.browser.t": "Embedded Chromium",
  "product.assistant.browser.d":
    "Chromium already on the machine, with tabs, cookies, keyboard, zoom and find. The assistant clicks and types through the same page you see.",
  "product.assistant.terminal.t": "Terminal with a full shell",
  "product.assistant.terminal.d":
    "Your own shell, in the application, with colours, prompts and full-screen programs. The session survives navigation.",
  "product.assistant.tools.t": "File edits with a diff",
  "product.assistant.tools.d":
    "Read, search, edit, move, delete, run, fetch, audit and commit — with an exact diff before every write.",
  "product.rows.world.t": "Global compatibility",
  "product.rows.world.d": "Can users from different countries use the software correctly?",
  "product.rows.world.k": "LOCALE · RTL · CURRENCY · DATE-FORMAT · FORM-INPUT",
  "product.rows.flow.t": "Transaction reliability",
  "product.rows.flow.d": "Can users complete the critical operations?",
  "product.rows.flow.k": "CHECKOUT · RETRY · TIMEOUT · WEBHOOK · IDEMPOTENCY",
  "product.rows.exit.t": "Data portability",
  "product.rows.exit.d": "Can users get their information back without loss?",
  "product.rows.exit.k": "EXPORT · ROUND-TRIP · SCHEMA · CHECKSUM",
  "product.rows.fail.t": "Security of the deployed application",
  "product.rows.fail.d":
    "Which headers, cookies, paths and error messages expose the deployed application?",
  "product.rows.fail.k": "HEADERS · COOKIES · CSP · MIXED-CONTENT · DISCLOSURE",
  "product.rows.clean.t": "Interface measured and scored out of 100",
  "product.rows.clean.d":
    "Which headings, alt texts, labels, viewports and page weights does it actually serve?",
  "product.rows.clean.k": "HEADINGS · ALT-TEXT · LABELS · VIEWPORT · WEIGHT",
  "product.rows.offense.t": "Attack surface",
  "product.rows.offense.d": "What does the site show before anyone logs in?",
  "product.rows.offense.k": "Admin · config · API · headers · auth pour",
  "product.shared.eyebrow": "Shared by design",
  "product.shared.title": "What the modules refuse to duplicate",
  "product.shared.project.t": "One project system",
  "product.shared.project.d":
    "A project owns environments, module activation and tokens. Modules never invent their own notion of a project.",
  "product.shared.engine.t": "One execution engine",
  "product.shared.engine.d":
    "Scheduling, timeouts, retries, cancellation, evidence and status aggregation are implemented once, in @proofcore/engine, and validated against the shared contract.",
  "product.shared.report.t": "One report architecture",
  "product.shared.report.d":
    "JSON, JUnit XML, HTML and CLI text all render from the same TestRun object, so a CI gate and a dashboard cannot disagree.",
  "product.shared.workspace.t": "One workspace and one bill",
  "product.shared.workspace.d":
    "Entitlements, usage metering and payment state live server-side. A plan change is enforced, not styled.",
  "modules.title": "Six modules on one engine",
  "modules.lede":
    "Six modules on one engine, with one CLI and one report. Three run fixture and transaction cases; three audit a live URL. Each works on its own when you only need that one.",
  "modules.world.name": "WORLD",
  "modules.world.tag": "Global compatibility",
  "modules.world.body":
    "Accented and non-Latin names, phone plans per country, addresses without postcodes, currency precision, DST boundaries. Synthetic fixtures, reproducible failures.",
  "modules.flow.name": "FLOW",
  "modules.flow.tag": "Transaction reliability",
  "modules.flow.body":
    "Journeys through cart, checkout and confirmation, plus webhook forgery, duplicate, delayed and out-of-order delivery against a sandbox provider.",
  "modules.exit.name": "EXIT",
  "modules.exit.tag": "Data portability",
  "modules.exit.body":
    "Export integrity: schema, relationships, checksums and a round trip from synthetic data to export and back, with field-level diffs.",
  "modules.fail.name": "FAIL",
  "modules.fail.tag": "Security of the deployed application",
  "modules.fail.body":
    "Real HTTP checks against a deployed URL: security headers, cookie flags, mixed content, server leaks, verbose errors. A score, an ordered issue list, and the exact header you are missing.",
  "modules.clean.name": "CLEAN",
  "modules.clean.tag": "Interface measured and scored out of 100",
  "modules.clean.body":
    "The interface measured, not guessed: viewport, language, semantic structure, heading order, alt coverage, form labels, page weight. Every check shows what was observed and why, then one honest 0–100 score.",
  "modules.offense.name": "OFFENSE",
  "modules.offense.tag": "Attack surface of the public deployment",
  "modules.offense.body":
    "What the site reveals before login: exposed admin paths, configuration endpoints, API surface, security headers and auth consistency. Findings are ordered by what an attacker would try first.",
  "modules.open": "Open module",
  "proof.eyebrow": "Why it is different",
  "proof.title": "A compatibility report you can reproduce",
  "proof.1.title": "One fingerprint per defect",
  "proof.1.body":
    "The same bug across ten runs is one issue with a trend line, not ten new findings.",
  "proof.2.title": "Reproduction is a field, not a promise",
  "proof.2.body":
    "Every finding carries the exact CLI invocation and fixture id that recreates it.",
  "proof.3.title": "Money is never a float",
  "proof.3.body":
    "Amounts are integer minor units with ISO 4217 exponents, in the engine and in our own billing.",
  "proof.4.title": "Your data stays yours",
  "proof.4.body":
    "Tests run in your CLI and your CI. Only metadata and results are synchronised, and never by default.",
  "pricing.eyebrow": "Pricing",
  "pricing.title": "Start free. Upgrade when coverage pays.",
  "pricing.lede":
    "Every plan runs the same engine. What changes is how many projects, runs and seats you need.",
  "pricing.monthly": "Monthly",
  "pricing.yearly": "Yearly",
  "pricing.perMonth": "/ month",
  "pricing.perYear": "/ year",
  "pricing.save": "Save {percent}%",
  "pricing.free": "2 free site analyses",
  "pricing.founding":
    "Founding-member pricing: your rate stays locked as long as you keep the subscription.",
  "pricing.guarantee":
    "Cancel anytime. Your data stays yours, and nothing is deleted when you downgrade.",
  "pricing.bestValue": "Best value",
  "pricing.plan.free.desc": "One project, the six modules at basic depth, standard reports.",
  "pricing.plan.starter.desc":
    "The six modules on one project, with the CLI and a month of history.",
  "pricing.plan.developer.desc": "Full module depth, the API, the CLI and 90-day history.",
  "pricing.plan.team.desc": "Shared workspaces, client-ready reports and ten seats.",
  "pricing.plan.agency.desc": "Ten client workspaces, unlimited projects and fifty seats.",
  "pricing.plan.enterprise.desc":
    "Unlimited workspaces and seats, 25 000 runs and a named contact.",
  "mkt.pricing.pending": "coming",
  currency: "Currency",
  "pricing.cta": "Choose {plan}",
  "pricing.current": "Current plan",
  "pricing.contact": "Talk to us",
  "pricing.renewal.title": "How renewal works on Mobile Money",
  "pricing.renewal.body":
    "Our current provider (SasPay) supports one-off charges, not automatic recurring debits. Paid plans are therefore prepaid periods with a documented grace period and manual renewal. Never presented as an automatic subscription.",
  "pricing.compare.feature": "Capability",
  "pricing.included": "Included",
  "pricing.notIncluded": "Not included",
  "cta.title": "Run your first compatibility check in ten minutes",
  "cta.body": "Install the CLI, point it at localhost or staging, read the report.",
  "cta.primary": "Start free",
  "cta.secondary": "Install the CLI",
  "footer.tagline": "Software that works can be proven.",
  "footer.product": "Product",
  "footer.developers": "Developers",
  "footer.company": "Company",
  "footer.status": "Status",
  "footer.rights": "© {year} KICHUB. PROOFCORE is a KICHUB brand.",
  "footer.notAffiliated":
    "Six modules, one engine: global compatibility, journey reliability, export integrity, security, interface quality and public attack surface.",
  "footer.topics": "What people search us for",
  "auth.signin.title": "Sign in to PROOFCORE",
  "auth.signup.title": "Create your account",
  "auth.signup.subtitle":
    "Next: your site's address. PROOFCORE scans it and shows what breaks — about 30 seconds. No card, no install.",
  "auth.email": "Email",
  "auth.password": "Password",
  "auth.forgot": "Forgot your password?",
  "auth.name": "Your name",
  "auth.company": "Workspace name",
  "auth.submit.in": "Sign in",
  "auth.submit.up": "Create account",
  // Shown before anyone tries anything, so it must not claim a failure that did not
  // happen: a visitor who only opened the form was told "nothing was sent" about a
  // request they never sent. It says the neutral truth instead.
  "auth.unreachable.in":
    "Sign-in is unavailable right now. Nothing has been sent. Retry in a moment.",
  "auth.unreachable.up":
    "Account creation is unavailable right now. Nothing has been sent. Retry in a moment.",
  "auth.noBackend":
    "The server connection did not complete. No account was created and nothing was sent. Try again in a moment.",
  "auth.reachable.in": "API reachable. Secure sign-in is live.",
  "auth.reachable.up": "API reachable. Your account will really be created.",
  "auth.checking": "Checking the API…",
  "auth.haveAccount": "Already have an account?",
  "auth.noAccount": "No account yet?",
  "download.eyebrow": "Application",
  "download.title": "Download PROOFCORE",
  "download.lede":
    "The desktop app for Windows, macOS and Linux, with the embedded browser, terminal and assistant tools. Files download from this site.",
  "download.cta": "Download",
  "download.all": "All releases",
  "download.fallback": "No release is published yet.",
  "download.cli.title": "Command line",
  "download.cli.body":
    "The CLI ships in the desktop app, installs with one npm command, and has its own standalone installer in each column.",
  "docs.title": "Documentation",
  "docs.lede":
    "Guides live in the repository under docs/guides. This page lists what this build runs, and what is still to be written.",
  "docs.position": "What this build does, and what it does not do yet",
  "docs.available": "Available now",
  "docs.planned": "Documented, not implemented yet",
  "changelog.position": "Published releases, what each one changed, and what it still does not do",
  "changelog.lede":
    "Every entry describes a shipped release. Nothing here is planned or announced ahead of time.",
  "changelog.title": "Changelog",
  "platform.title": "Platform architecture",
  "security.title": "Security",
  "notfound.title": "Page not found",
  "notfound.body": "That route does not exist in this build.",
  "notfound.cta": "Back to the homepage",
  "ws.noWorkspace.title": "No workspace selected",
  "ws.noWorkspace.body":
    "Pick a workspace in the header, or create one. Nothing is loaded until a workspace is chosen.",
  "ws.status.notTested": "not tested",
  "ws.status.notConfigured": "to configure",
  "ws.status.running": "running",
  "ws.status.passed": "passed",
  "ws.status.failed": "failed",
  "ws.status.warning": "warning",
  "ws.status.incomplete": "incomplete",
  "ws.status.unavailable": "unavailable",
  "device.signinRequired": "Sign in to approve a device login",
  "device.signinHint":
    "A PROOFCORE CLI asked for access with a short code. Approval happens in a signed-in browser.",
  "device.goSignin": "Sign in first",
  "device.title": "Device login request",
  "device.description":
    "A device is asking to sign in to PROOFCORE as {email}. Approve only if you started this yourself with `proofcore login --device`.",
  "device.codeLabel": "CODE SHOWN IN THE TERMINAL",
  "device.approve": "Approve",
  "device.deny": "Deny",
  "device.approved": "Approved. Return to the terminal: it finishes the login on its own.",
  "device.approvedFor": "Approved for {client}. Return to the terminal.",
  "device.denied": "Denied. The terminal will stop waiting.",
  "device.failed": "The request failed. Check the code and try again.",
  "device.safety":
    "A grant expires after 10 minutes, works for exactly one session, and is bound to your account. If you did not start a device login, deny the request.",
  "app.settings.title": "Settings",
  "app.nav.overview": "Overview",
  "app.nav.projects": "Projects",
  "app.nav.billing": "Billing",
  "app.nav.settings": "Settings",
  "app.nav.notifications": "Notifications",
  "app.signout": "Sign out",
  "pricing.calc.eyebrow": "Usage calculator",
  "pricing.calc.slider":
    "Drag to your monthly volume — the plan follows the catalogue, not a guess.",
  "pricing.calc.runs": "test runs",
  "pricing.calc.month": "month",
  "pricing.calc.recommended": "Your volume fits the {plan} plan.",
  "pricing.calc.custom": "Let's talk",
  "pricing.calc.contact": "Above the catalogue: tell us the volume and we size it with you.",
  "pricing.calc.talk": "Talk to us",
  "cookie.title": "Cookies, kept to a minimum",
  "cookie.body": "One cookie keeps you signed in. Your preferences stay in this browser.",
  "cookie.policy": "Read the cookies policy",
  "cookie.allow": "Accept",
  "cookie.decline": "Decline",
  "app.workspace": "Workspace",
} as const;

export type MessageKey = keyof typeof en;
export type Messages = Record<MessageKey, string>;

export const fr: Messages = {
  "nav.product": "Produit",
  "nav.platform": "Plateforme",
  "nav.pricing": "Tarifs",
  "nav.docs": "Documentation",
  "nav.download": "Télécharger",
  "nav.changelog": "Nouveautés",
  "nav.security": "Sécurité",
  "nav.home": "Accueil",
  "nav.world": "WORLD",
  "nav.flow": "FLOW",
  "nav.exit": "EXIT",
  "nav.fail": "FAIL",
  "nav.clean": "CLEAN",
  "nav.offense": "OFFENSE",
  "nav.support": "Support",
  "nav.terms": "Conditions",
  "nav.privacy": "Confidentialité",
  "nav.cookies": "Cookies",
  "nav.notice": "Mentions légales",
  "nav.sales": "Conditions de vente",
  "nav.signin": "Se connecter",
  "nav.signup": "Commencer gratuitement",
  "nav.modules": "Modules",
  "nav.modules.lede": "Six questions, un moteur",
  "nav.cta": "Créer un compte",
  "nav.theme": "Thème",
  "nav.language": "Langue",
  "hero.eyebrow": "Suite intégrée de qualité logicielle",
  "hero.position": "Collez l'adresse de votre site. Lisez ce qui casse, en 30 secondes.",
  "hero.scene.aria":
    "Les pigments s\u2019assemblent en un P, le P devient la Terre qui tourne, puis la scène devient chaque module à tour de rôle.",
  "hero.title.pre": "Il marche.",
  "hero.title.pre2": "",
  "hero.title.mid": "",
  "hero.title.accent": "Prouvez-le.",
  "hero.lede":
    "PROOFCORE teste votre site comme vos clients le vivent — langues, prix, paiement, exports, sécurité — et vous rend un rapport qui nomme chaque problème et la commande qui le reproduit.",
  "hero.example":
    "Exemple de constat : un prix affiché « 12 500,00 » à un client à Dakar au lieu de « 12 500 F CFA » — la valeur, la langue, et la page exacte.",
  "hero.cta.primary": "Analyser mon site gratuitement",
  "hero.cta.note": "2 analyses offertes · sans carte bancaire",
  "hero.cta.explore": "Voir comment ça marche",
  "hero.cta.docs": "Lire la documentation",
  "hero.cta.download": "Télécharger l’app",
  "hero.cli": "$ npm i -g proofcore && proofcore init",
  "da.toggle": "Changer de direction artistique",
  "hero.status": "CLI · s'exécute en local, en CI ou sur une préproduction",
  "home.start.title": "Du dépôt au premier rapport",
  "home.start.steps": "Les trois commandes du premier rapport",
  "home.start.lede":
    "Aucune ferme de navigateurs, aucun compte obligatoire : la CLI lit votre configuration, lance les contrôles dans un navigateur local et écrit le rapport sur le disque.",
  "home.ai.eyebrow":
    "Branchez votre propre modèle : il lit les constats des six modules et propose un ordre de correction",
  "home.ai.title": "Un rapport dit ce qui casse. L'audit dit ce que ça coûte.",
  "home.ai.lede":
    "Branchez votre propre modèle : n'importe quel point d'accès compatible OpenAI, y compris un modèle local. L'assistant lit les constats réels des six modules, les classe par conséquence et écrit les corrections dans l'ordre où les appliquer. La clé reste chiffrée côté serveur ; le modèle ne voit jamais de secret.",
  "home.ai.point.1.t": "Votre clé, votre budget.",
  "home.ai.point.1.d":
    "L'audit tourne sur le modèle que vous payez déjà. Aucune marge sur les jetons, aucune facture d'inférence cachée.",
  "home.ai.point.2.t": "L'effort est un réglage, pas un mystère.",
  "home.ai.point.2.d":
    "Bas, moyen ou élevé : chaque niveau crée au moins deux sous-agents de relecture, davantage à mesure que l'effort monte, et affiche le budget de jetons engagé.",
  "home.ai.point.3.t": "Une mémoire qui survit au changement de modèle.",
  "home.ai.point.3.d":
    "Décisions, conventions et leçons passées vivent avec l'espace de travail : un nouvel assistant démarre en connaissant déjà votre produit.",
  "home.ai.cta": "Lancer un premier audit",
  "home.ai.docs": "Comment l'audit fonctionne",
  "home.ai.sample.bar": "ASSISTANT PROOFCORE",
  "home.ai.sample.effort": "effort : moyen · 2 sous-agents",
  "home.ai.sample.recorded": "exemple enregistré",
  "home.ai.sample.title": "EXIT — aller-retour d'export, 3 constats",
  "home.ai.sample.verdict":
    "La chaîne d'export est saine ; la défaillance est dans la sérialisation des dates des lignes de facture. Un défaut, deux conséquences.",
  "home.ai.sample.i1":
    'exit-014 bloque tous les utilisateurs dont la locale formate les dates avec un point : le 12 mars sort en "12.03" et revient invalide.',
  "home.ai.sample.i2":
    "exit-021 tronque silencieusement les montants au-delà de 10 000, sans erreur ni journal. À regarder même si ce n'est qu'un avertissement.",
  "home.ai.sample.i3":
    "Aller-retour sur 1 000 enregistrements : 1 000 retournés, empreintes identiques. Rien à faire ici.",
  "home.ai.sample.fix":
    "Corrigez exit-014 d'abord : normaliser en ISO 8601 à la frontière et tester l'aller-retour sur quatre locales. Ensuite, un test de garde pour la troncature.",
  "home.ai.sample.foot":
    "Sortie d'exemple, enregistrée depuis une exécution réelle. Pas un appel de modèle en direct.",
  "home.signal": "Trois systèmes. Une preuve.",
  "home.engine.eyebrow":
    "Une exécution, un modèle de cas, un rapport : les six modules partagent l'ordonnanceur",
  "home.engine.title": "Trois dimensions de confiance, un seul modèle d'exécution",
  "home.engine.lede":
    "WORLD, FLOW et EXIT ne sont pas trois outils collés ensemble. Ils partagent un ordonnanceur, un modèle de cas et un rapport : un jeu de données localisé, un parcours de paiement et un aller-retour d'export produisent le même type de preuve.",
  "home.engine.1": "Ordonnancement déterministe, parallélisme borné et annulation.",
  "home.engine.2":
    "Reprise uniquement pour les défauts transitoires du harnais ; jamais pour masquer un défaut produit.",
  "home.engine.3": "Chaque constat porte la commande exacte qui le reproduit.",
  "home.engine.link": "Voir l'architecture",
  "home.modules.eyebrow":
    "Chaque module répond à une question précise : compatibilité, paiement, export, sécurité, interface",
  "home.modules.title": "Une fondation, six regards distincts",
  "home.modules.lede":
    "La mise en page reste cohérente. La couleur, l'illustration et la preuve changent selon la question traitée.",
  "home.cli.eyebrow":
    "Progression réelle, codes de sortie et commande de reproduction à chaque échec",
  "home.cli.title": "La vérification appartient au terminal",
  "home.cli.lede":
    "Le CLI est une surface produit, pas un journal brut. Il affiche la progression réelle, les codes de sortie et l'action suivante.",
  "home.cli.1":
    "Les codes de sortie sont un contrat : 0 succès, 1 défaut, 2 erreur de harnais, 3 annulé.",
  "home.cli.2": "Sortie humaine, JSON, JUnit XML et HTML autonome depuis la même exécution.",
  "home.cli.3": "Les commandes de reproduction accompagnent chaque constat en échec.",
  "home.cli.4": "L'exécution reste sur votre machine ou votre CI ; le cloud reçoit les résultats.",
  "home.workflow.eyebrow":
    "Installation, configuration, exécution : trois commandes avant le premier rapport",
  "home.workflow.title": "Trois commandes, un rapport reproductible.",
  "home.workflow.lede":
    "Pas de ferme de navigateurs, pas d'exécution cachée. Configurez une cible, lancez les contrôles, conservez les preuves.",
  "home.workflow.1.title": "Installer et initialiser",
  "home.workflow.1.body": "Générez une configuration typée à côté de votre application.",
  "home.workflow.2.title": "Pointer vers l'application",
  "home.workflow.2.body": "Validez la cible, les modules et les identifiants avant l'exécution.",
  "home.workflow.3.title": "Exécuter et conserver",
  "home.workflow.3.body":
    "Lisez le constat, reproduisez-le, puis envoyez le résultat quand vous le décidez.",
  "home.docs.eyebrow": "Documentation",
  "home.docs.title": "Le système est l'argument.",
  "home.docs.body":
    "Lisez l'architecture, le contrat du CLI, le schéma des rapports et les limites réelles. La documentation dit ce qui est implémenté et ce qui ne l'est pas.",
  "home.docs.cta": "Ouvrir la documentation",
  "question.world":
    "Des utilisateurs de pays différents peuvent-ils utiliser le logiciel correctement ?",
  "question.flow": "Les utilisateurs peuvent-ils terminer les opérations critiques ?",
  "question.exit": "Les utilisateurs peuvent-ils récupérer leurs informations sans perte ?",
  "question.fail": "Où l'application déployée fuit-elle, s'expose-t-elle, induit-elle en erreur ?",
  "question.clean": "L'interface est-elle mesurée, notée et propre, de façon prouvable ?",
  "question.offense": "Que révèle la surface publique à un attaquant ?",
  "modules.eyebrow": "Les six modules, dans l'ordre où un projet les traverse",
  "product.title": "Six contrôles sur une seule machinerie",
  "product.eyebrow":
    "Six questions qu'un produit doit pouvoir répondre par un rapport : portée, paiement, export, sécurité, interface, surface publique",
  "product.lede":
    "PROOFCORE valide six propriétés d'un produit — portée, fiabilité, réversibilité, sécurité, propreté et surface d'attaque — sur un ordonnanceur, un modèle de cas et un format de rapport communs. Un module peut s'adopter seul : le rapport reste comparable.",
  "product.assistant.eyebrow": "L'assistant",
  "product.assistant.title": "Un navigateur, un terminal et des outils",
  "product.assistant.lede":
    "L'assistant ouvre Chromium dans votre machine, lit la page qu'il affiche, agit dessus et garde la session. Un terminal exécute le shell lui-même. Les outils qui modifient des fichiers montrent le changement avant de le faire.",
  "product.assistant.browser.t": "Chromium intégré",
  "product.assistant.browser.d":
    "Chromium déjà présent sur la machine, avec onglets, cookies, clavier, zoom et recherche. L'assistant clique et tape dans la même page que vous.",
  "product.assistant.terminal.t": "Terminal avec shell complet",
  "product.assistant.terminal.d":
    "Votre shell, dans l'application, avec couleurs, prompts et programmes plein écran. La session survit à la navigation.",
  "product.assistant.tools.t": "Édition de fichiers avec diff",
  "product.assistant.tools.d":
    "Lire, chercher, éditer, déplacer, supprimer, exécuter, récupérer, auditer et committer — avec un diff exact avant chaque écriture.",
  "product.rows.world.t": "Compatibilité mondiale",
  "product.rows.world.d":
    "Des utilisateurs de pays différents peuvent-ils utiliser le logiciel correctement ?",
  "product.rows.world.k": "LOCALE · RTL · CURRENCY · DATE-FORMAT · FORM-INPUT",
  "product.rows.flow.t": "Fiabilité des transactions",
  "product.rows.flow.d": "Les utilisateurs peuvent-ils terminer les opérations critiques ?",
  "product.rows.flow.k": "CHECKOUT · RETRY · TIMEOUT · WEBHOOK · IDEMPOTENCY",
  "product.rows.exit.t": "Portabilité des données",
  "product.rows.exit.d": "Les utilisateurs peuvent-ils récupérer leurs informations sans perte ?",
  "product.rows.exit.k": "EXPORT · ROUND-TRIP · SCHEMA · CHECKSUM",
  "product.rows.fail.t": "Sécurité de l'application déployée",
  "product.rows.fail.d":
    "Quels en-têtes, cookies, chemins et messages d'erreur exposent l'application déployée ?",
  "product.rows.fail.k": "HEADERS · COOKIES · CSP · MIXED-CONTENT · DISCLOSURE",
  "product.rows.clean.t": "Mesure de l'interface, notée sur 100",
  "product.rows.clean.d":
    "Quels titres, textes alternatifs, libellés, tailles de cible et poids de page l'interface sert-elle ?",
  "product.rows.clean.k": "HEADINGS · ALT-TEXT · LABELS · VIEWPORT · WEIGHT",
  "product.rows.offense.t": "Surface d'attaque",
  "product.rows.offense.d": "Que montre le site avant même la connexion ?",
  "product.rows.offense.k": "Admin · config · API · en-têtes · cohérence auth",
  "product.shared.eyebrow": "Partagé par construction",
  "product.shared.title": "Ce que les modules refusent de dupliquer",
  "product.shared.project.t": "Un seul système de projet",
  "product.shared.project.d":
    "Un projet possède environnements, activation de modules et tokens. Les modules n'inventent jamais leur propre notion de projet.",
  "product.shared.engine.t": "Un seul moteur d'exécution",
  "product.shared.engine.d":
    "Ordonnancement, timeouts, réessais, annulation, preuves et agrégation de statuts sont implémentés une fois, dans @proofcore/engine, et validés par le contrat partagé.",
  "product.shared.report.t": "Une seule architecture de rapport",
  "product.shared.report.d":
    "JSON, JUnit XML, HTML et texte CLI rendent tous à partir du même objet TestRun : un gate CI et un dashboard ne peuvent pas se contredire.",
  "product.shared.workspace.t": "Un espace et une facture",
  "product.shared.workspace.d":
    "Entitlements, comptage d'usage et état de paiement vivent côté serveur. Un changement d'offre est appliqué, pas stylisé.",
  "modules.title": "Six modules sur un seul moteur",
  "modules.lede":
    "Six modules sur un seul moteur, un seul CLI, un seul rapport. Trois exécutent des cas et des parcours ; trois auditent une URL en ligne. Chacun reste utilisable seul, quand vous n'avez besoin que de lui.",
  "modules.world.name": "WORLD",
  "modules.world.tag": "Compatibilité mondiale",
  "modules.world.body":
    "Noms accentués ou non latins, plans de numérotation par pays, adresses sans code postal, précision monétaire, limites de changement d'heure. Données synthétiques, échecs reproductibles.",
  "modules.flow.name": "FLOW",
  "modules.flow.tag": "Fiabilité des transactions",
  "modules.flow.body":
    "Parcours panier, paiement et confirmation, plus des webhooks falsifiés, dupliqués, retardés ou désordonnés contre un fournisseur sandbox.",
  "modules.exit.name": "EXIT",
  "modules.exit.tag": "Portabilité des données",
  "modules.exit.body":
    "Intégrité des exports : schéma, relations, empreintes SHA-256 et aller-retour des données synthétiques avec écarts champ par champ.",
  "modules.fail.name": "FAIL",
  "modules.fail.tag": "Sécurité de l'application déployée",
  "modules.fail.body":
    "Contrôles HTTP réels contre une URL déployée : en-têtes de sécurité, cookies, contenu mixte, bannières serveur, erreurs bavardes. Une note, une liste ordonnée et l'en-tête exact qui vous manque.",
  "modules.clean.name": "CLEAN",
  "modules.clean.tag": "Mesure de l'interface, notée sur 100",
  "modules.clean.body":
    "L'interface mesurée, pas devinée : viewport, langue, structure sémantique, hiérarchie des titres, alt des images, libellés de formulaires, poids. Chaque contrôle montre ce qui a été observé, puis une note honnête sur 100.",
  "modules.offense.name": "OFFENSE",
  "modules.offense.tag": "Surface d'attaque du déploiement public",
  "modules.offense.body":
    "Ce que le site révèle avant connexion : chemins d'administration exposés, endpoints de configuration, surface d'API, en-têtes de sécurité et cohérence de l'authentification. Les constats sont classés dans l'ordre où un attaquant les essaierait.",
  "modules.open": "Ouvrir le module",
  "proof.eyebrow": "Ce qui change",
  "proof.title": "Un rapport de compatibilité reproductible",
  "proof.1.title": "Une empreinte par défaut",
  "proof.1.body":
    "Le même bug sur dix exécutions reste un seul problème avec une tendance, pas dix constats nouveaux.",
  "proof.2.title": "La reproduction est un champ, pas une promesse",
  "proof.2.body":
    "Chaque constat porte l'invocation CLI exacte et l'identifiant du jeu d'essai qui le recrée.",
  "proof.3.title": "Un montant n'est jamais un flottant",
  "proof.3.body":
    "Les montants sont des entiers en unités mineures avec l'exposant ISO 4217, dans le moteur comme dans notre facturation.",
  "proof.4.title": "Vos données restent les vôtres",
  "proof.4.body":
    "Les tests tournent dans votre CLI et votre CI. Seules les métadonnées et les résultats sont synchronisés, et jamais par défaut.",
  "pricing.eyebrow": "Tarifs",
  "pricing.title": "Gratuit d'abord. Passez au payant quand la couverture le justifie.",
  "pricing.lede":
    "Tous les plans exécutent le même moteur. Ce qui change : votre nombre de projets, d'exécutions et de sièges.",
  "pricing.monthly": "Mensuel",
  "pricing.yearly": "Annuel",
  "pricing.perMonth": "/ mois",
  "pricing.perYear": "/ an",
  "pricing.save": "Économisez {percent} %",
  "pricing.free": "2 analyses de site gratuites",
  "pricing.founding":
    "Prix membre fondateur : votre tarif reste gelé tant que vous gardez l'abonnement.",
  "pricing.guarantee":
    "Résiliable à tout moment. Vos données restent les vôtres, rien n'est supprimé en cas de rétrogradation.",
  "pricing.bestValue": "Meilleure valeur",
  "pricing.plan.free.desc": "Un projet, les six modules en profondeur de base, rapports standard.",
  "pricing.plan.starter.desc":
    "Les six modules sur un projet, avec le CLI et un mois d'historique.",
  "pricing.plan.developer.desc":
    "Toute la profondeur des modules, l'API, la CLI et 90 jours d'historique.",
  "pricing.plan.team.desc": "Espaces partagés, rapports prêts pour vos clients et dix sièges.",
  "pricing.plan.agency.desc": "Dix espaces clients, projets illimités et cinquante sièges.",
  "pricing.plan.enterprise.desc":
    "Espaces et sièges illimités, 25 000 exécutions et un contact dédié.",
  "mkt.pricing.pending": "bientôt",
  currency: "Devise",
  "pricing.cta": "Choisir {plan}",
  "pricing.current": "Plan actuel",
  "pricing.contact": "Nous parler",
  "pricing.renewal.title": "Renouvellement sur Mobile Money",
  "pricing.renewal.body":
    "Notre fournisseur actuel (SasPay) propose des paiements ponctuels, pas des prélèvements récurrents automatiques. Les plans payants sont donc des périodes prépayées, avec délai de grâce documenté et renouvellement manuel. Jamais présentés comme un abonnement automatique.",
  "pricing.compare.feature": "Capacité",
  "pricing.included": "Inclus",
  "pricing.notIncluded": "Non inclus",
  "cta.title": "Lancez votre premier test de compatibilité en dix minutes",
  "cta.body": "Installez le CLI, pointez-le vers localhost ou la préproduction, lisez le rapport.",
  "cta.primary": "Commencer gratuitement",
  "cta.secondary": "Installer le CLI",
  "footer.tagline": "Un logiciel qui marche, ça se prouve.",
  "footer.product": "Produit",
  "footer.developers": "Développeurs",
  "footer.company": "Entreprise",
  "footer.status": "Statut",
  "footer.rights": "© {year} KICHUB. PROOFCORE est une marque de KICHUB.",
  "footer.notAffiliated":
    "Six modules, un moteur : compatibilité mondiale, fiabilité des parcours, intégrité des exports, sécurité, qualité d'interface et surface d'attaque publique.",
  "footer.topics": "Ce qu'on nous cherche",
  "auth.signin.title": "Connectez-vous à PROOFCORE",
  "auth.signup.title": "Créez votre compte",
  "auth.signup.subtitle":
    "Ensuite : l'adresse de votre site. PROOFCORE la scanne et montre ce qui casse — environ 30 secondes. Sans carte, sans installation.",
  "auth.email": "E-mail",
  "auth.password": "Mot de passe",
  "auth.forgot": "Mot de passe oublié ?",
  "auth.name": "Votre nom",
  "auth.company": "Nom de l'espace de travail",
  "auth.submit.in": "Se connecter",
  "auth.submit.up": "Créer le compte",
  "auth.unreachable.in":
    "La connexion est momentanément indisponible. Rien n'a été envoyé. Réessayez dans un instant.",
  "auth.unreachable.up":
    "La création de compte est momentanément indisponible. Rien n'a été envoyé. Réessayez dans un instant.",
  "auth.noBackend":
    "La connexion au serveur n'a pas abouti. Aucun compte n'a été créé et rien n'a été envoyé. Réessayez dans un instant.",
  "auth.reachable.in": "API joignable. Connexion sécurisée.",
  "auth.reachable.up": "API joignable. Le compte sera réellement créé.",
  "auth.checking": "Vérification de l'API…",
  "auth.haveAccount": "Vous avez déjà un compte ?",
  "auth.noAccount": "Pas encore de compte ?",
  "download.eyebrow": "Application",
  "download.title": "Télécharger PROOFCORE",
  "download.lede":
    "L’application de bureau pour Windows, macOS et Linux, avec le navigateur intégré, le terminal et les outils de l’assistant. Les fichiers se téléchargent depuis ce site.",
  "download.cta": "Télécharger",
  "download.all": "Toutes les versions",
  "download.fallback": "Aucune version n'est encore publiée.",
  "download.cli.title": "Ligne de commande",
  "download.cli.body":
    "Le CLI est fourni avec l’application de bureau, s’installe en une commande npm, et a son propre installateur autonome dans chaque colonne.",
  "docs.title": "Documentation",
  "docs.lede":
    "Les guides vivent dans le dépôt sous docs/guides. Cette page-ci liste ce que cette version exécute, et ce qui reste à écrire.",
  "docs.position": "Ce que cette version fait, et ce qu'elle ne fait pas encore",
  "docs.available": "Disponible maintenant",
  "docs.planned": "Documenté, pas encore implémenté",
  "changelog.position":
    "Les versions publiées, avec ce qu'elles ont changé et ce qu'elles ne font pas",
  "changelog.lede":
    "Chaque entrée décrit une version livrée. Rien ici n'est prévu, ni annoncé à l'avance.",
  "changelog.title": "Nouveautés",
  "platform.title": "Architecture de la plateforme",
  "security.title": "Sécurité",
  "notfound.title": "Page introuvable",
  "notfound.body": "Cette route n'existe pas dans cette version.",
  "notfound.cta": "Retour à l'accueil",
  "ws.noWorkspace.title": "Aucun espace de travail sélectionné",
  "ws.noWorkspace.body":
    "Choisissez un espace de travail dans l'en-tête, ou créez-en un. Rien n'est chargé tant qu'aucun espace n'est choisi.",
  "ws.status.notTested": "non testé",
  "ws.status.notConfigured": "à configurer",
  "ws.status.running": "en cours",
  "ws.status.passed": "réussi",
  "ws.status.failed": "échec",
  "ws.status.warning": "avertissement",
  "ws.status.incomplete": "incomplet",
  "ws.status.unavailable": "indisponible",
  "device.signinRequired": "Connectez-vous pour approuver une connexion d'appareil",
  "device.signinHint":
    "Un CLI PROOFCORE demande l'accès avec un code à durée de vie courte. L'approbation se fait ici, session ouverte.",
  "device.goSignin": "Se connecter d'abord",
  "device.title": "Demande de connexion d'appareil",
  "device.description":
    "Un appareil demande à se connecter à PROOFCORE en tant que {email}. N'approuvez que si vous avez lancé `proofcore login --device` vous-même.",
  "device.codeLabel": "CODE AFFICHÉ DANS LE TERMINAL",
  "device.approve": "Approuver",
  "device.deny": "Refuser",
  "device.approved": "Approuvé. Retournez au terminal : il termine la connexion seul.",
  "device.approvedFor": "Approuvé pour {client}. Retournez au terminal.",
  "device.denied": "Refusé. Le terminal arrêtera d'attendre.",
  "device.failed": "La requête a échoué. Vérifiez le code et réessayez.",
  "device.safety":
    "Une autorisation expire après 10 minutes, ne produit qu'une seule session et est liée à votre compte. Si vous n'avez pas lancé de connexion d'appareil, refusez.",
  "app.settings.title": "Paramètres",
  "app.nav.overview": "Vue d'ensemble",
  "app.nav.projects": "Projets",
  "app.nav.billing": "Facturation",
  "app.nav.settings": "Paramètres",
  "app.nav.notifications": "Notifications",
  "app.signout": "Se déconnecter",
  "pricing.calc.eyebrow": "Calculateur d'usage",
  "pricing.calc.slider":
    "Glissez jusqu'à votre volume mensuel — le plan suit le catalogue, pas une estimation.",
  "pricing.calc.runs": "exécutions",
  "pricing.calc.month": "mois",
  "pricing.calc.recommended": "Votre volume correspond au plan {plan}.",
  "pricing.calc.custom": "Parlons-en",
  "pricing.calc.contact":
    "Au-delà du catalogue : dites-nous le volume, nous le dimensionnons avec vous.",
  "pricing.calc.talk": "Nous écrire",
  "cookie.title": "Des cookies, au minimum",
  "cookie.body":
    "Un cookie garde votre session ouverte. Vos préférences restent dans ce navigateur.",
  "cookie.policy": "Lire la politique cookies",
  "cookie.allow": "Accepter",
  "cookie.decline": "Refuser",
  "app.workspace": "Espace de travail",
};
