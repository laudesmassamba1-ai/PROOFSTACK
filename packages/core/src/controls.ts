import type { ScanModule } from "./page-scan.js";

/**
 * The control registry.
 *
 * Every control a scan can report on lives here exactly once, with what it establishes,
 * what happens if it fails, the smallest change that fixes it, and how to confirm the fix
 * from outside. This is what lets PROOFCORE explain a finding without calling a model:
 * the text below is the explanation, in both languages, written and reviewed once.
 *
 * Four rules keep the registry honest:
 *
 * 1. A control that is not here cannot be reported. `assertKnownControls` fails the scan
 *    rather than ship a finding nobody can explain.
 * 2. `objective` states a fact the control can return, never a promise. "Établit si…",
 *    not "garantit que…".
 * 3. `consequence` says what *can* happen, not what will. A missing CSP does not mean the
 *    site is compromised; it means an injected script would run with no ceiling.
 * 4. `risk` is the exposure when the control is missing, `complexity` is the work of
 *    fixing it. A high-risk, low-complexity control (HSTS) and a low-risk, high-complexity
 *    one (a print stylesheet) must not be ranked by the same number.
 */

export type ControlComplexity = "low" | "medium" | "high";
export type ControlRisk = "low" | "medium" | "high";

export interface ControlCopy {
  /** Short, human name of the control. */
  title: string;
  /** The fact the control establishes. */
  objective: string;
  /** What can happen to the product when it fails. */
  consequence: string;
  /** The smallest change that fixes it. */
  fix: string;
  /** How to confirm the fix from outside, without trusting us. */
  verify: string;
}

export interface ControlFixExample {
  /** Server, framework or platform the snippet belongs to. */
  stack: string;
  code: string;
}

export interface Control {
  id: string;
  module: ScanModule;
  fr: ControlCopy;
  en: ControlCopy;
  /** Work required to fix, not severity. */
  complexity: ControlComplexity;
  /** Exposure when the control is missing, not severity of a particular site. */
  risk: ControlRisk;
  /** What the scan reads to decide. */
  method: string;
  /** The shape of what comes back: a header, a count, a raw value. */
  result: string;
  fixes: ControlFixExample[];
  /**
   * Set when another control already answers the same question, so the score counts the
   * pair once instead of twice. The finding is still reported: history and comparison
   * refer to these ids.
   */
  aliasOf?: string;
}

const controls: Control[] = [
  // ------------------------------------------------------------------- FAIL
  {
    id: "tls",
    module: "fail",
    fr: {
      title: "HTTPS / TLS",
      objective:
        "Établit si la page et les ressources qu'elle référence sont servies sur une connexion chiffrée.",
      consequence:
        "Sur http, mots de passe, jetons de session et données de paiement traversent le réseau en clair ; un Wi-Fi public suffit à les lire.",
      fix: "Servir le site en https et rediriger tout http vers https en 301, sous-domaines compris.",
      verify: "`curl -sI http://votre-site` répond 301 vers l'URL https, et le cadenas apparaît.",
    },
    en: {
      title: "HTTPS / TLS",
      objective:
        "Establishes whether the page and the resources it references are served over an encrypted connection.",
      consequence:
        "Over http, passwords, session tokens and payment data cross the network in clear text; a public Wi-Fi is enough to read them.",
      fix: "Serve the site over https and redirect every http request to https with a 301, subdomains included.",
      verify: "`curl -sI http://your-site` answers 301 to the https URL, and the padlock appears.",
    },
    complexity: "low",
    risk: "high",
    method: "Schéma de l'URL finale et des ressources qu'elle charge.",
    result: "https ou http",
    fixes: [
      {
        stack: "Nginx",
        code: "server {\n  listen 80;\n  server_name example.com;\n  return 301 https://$host$request_uri;\n}",
      },
      { stack: "Apache", code: "Redirect permanent / https://example.com/" },
      { stack: "Cloudflare", code: "SSL/TLS → Edge Certificates → Always Use HTTPS: On" },
    ],
  },
  {
    id: "hsts",
    module: "fail",
    fr: {
      title: "HSTS",
      objective:
        "Établit si le navigateur est tenu de revenir en https pendant une durée déclarée.",
      consequence:
        "Sans HSTS, la première requête peut partir en http et être interceptée avant la redirection.",
      fix: "Envoyer `Strict-Transport-Security: max-age=31536000; includeSubDomains` sur les réponses https, une fois tous les sous-domaines passés en https.",
      verify: "`curl -sI https://votre-site` renvoie l'en-tête avec un max-age non nul.",
    },
    en: {
      title: "HSTS",
      objective: "Establishes whether the browser is bound to use https for a declared period.",
      consequence:
        "Without HSTS the first request can leave over http and be intercepted before the redirect.",
      fix: "Send `Strict-Transport-Security: max-age=31536000; includeSubDomains` on https responses, once every subdomain is on https.",
      verify: "`curl -sI https://your-site` returns the header with a non-zero max-age.",
    },
    complexity: "low",
    risk: "medium",
    method: "En-tête `strict-transport-security` de la réponse.",
    result: "Valeur de l'en-tête, ou « absent »",
    fixes: [
      {
        stack: "Nginx",
        code: 'add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;',
      },
      {
        stack: "Apache",
        code: 'Header always set Strict-Transport-Security "max-age=31536000; includeSubDomains"',
      },
      {
        stack: "Node.js (helmet)",
        code: 'import helmet from "helmet";\napp.use(helmet.hsts({ maxAge: 31536000, includeSubDomains: true }));',
      },
    ],
  },
  {
    id: "csp",
    module: "fail",
    fr: {
      title: "Content-Security-Policy",
      objective:
        "Établit si une politique limite les sources depuis lesquelles un script peut s'exécuter.",
      consequence:
        "Sans CSP, un script injecté — par un champ mal filtré, une dépendance compromise ou une extension — s'exécute avec tous les droits de la page.",
      fix: "Publier une politique qui n'autorise que vos propres origines et celles que vous avez choisies, en commençant par `default-src 'self'` puis en ouvrant au strict nécessaire.",
      verify:
        "`curl -sI https://votre-site` renvoie un `content-security-policy`, et la console du navigateur ne signale plus de blocage inattendu.",
    },
    en: {
      title: "Content-Security-Policy",
      objective: "Establishes whether a policy limits where an executing script may come from.",
      consequence:
        "Without a CSP, an injected script — through an unfiltered field, a compromised dependency or an extension — runs with every right the page has.",
      fix: "Publish a policy that allows only your own origins and the ones you chose: start from `default-src 'self'`, then open exactly what breaks.",
      verify:
        "`curl -sI https://your-site` returns a `content-security-policy`, and the browser console shows no unexpected block.",
    },
    complexity: "medium",
    risk: "high",
    method: "En-tête `content-security-policy` de la réponse.",
    result: "Politique tronquée à 90 caractères, ou « absent »",
    fixes: [
      {
        stack: "Nginx",
        code: "add_header Content-Security-Policy \"default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'self'\" always;",
      },
      {
        stack: "Node.js (helmet)",
        code: 'app.use(helmet.contentSecurityPolicy({ directives: { "default-src": ["\'self\'"], "object-src": ["\'none\'"] } }));',
      },
      {
        stack: "Next.js",
        code: "// next.config.js — headers() adds the same header to every route\n{ key: \"Content-Security-Policy\", value: \"default-src 'self'; object-src 'none'\" }",
      },
    ],
  },
  {
    id: "frame_ancestors",
    module: "fail",
    fr: {
      title: "Encadrement (X-Frame-Options)",
      objective: "Établit si la page peut être affichée dans le cadre d'un autre site.",
      consequence:
        "Sans cet en-tête, un site tiers peut afficher votre page dans une iframe invisible et faire cliquer vos utilisateurs à leur place (clickjacking).",
      fix: "Envoyer `X-Frame-Options: DENY`, ou `SAMEORIGIN` si vous encadrez vos propres pages, ou `frame-ancestors 'none'` dans la CSP.",
      verify: "`curl -sI https://votre-site` renvoie l'un des deux en-têtes.",
    },
    en: {
      title: "Framing (X-Frame-Options)",
      objective: "Establishes whether the page may be displayed inside another site's frame.",
      consequence:
        "Without this header a third-party site can display your page in an invisible iframe and make your users click on its behalf (clickjacking).",
      fix: "Send `X-Frame-Options: DENY`, or `SAMEORIGIN` if you frame your own pages, or `frame-ancestors 'none'` in the CSP.",
      verify: "`curl -sI https://your-site` returns one of the two headers.",
    },
    complexity: "low",
    risk: "medium",
    method: "En-tête `x-frame-options`, ou directive `frame-ancestors` dans la CSP.",
    result: "Valeur de l'en-tête, « csp frame-ancestors » ou « absent »",
    fixes: [
      { stack: "Nginx", code: 'add_header X-Frame-Options "SAMEORIGIN" always;' },
      { stack: "Apache", code: 'Header always set X-Frame-Options "SAMEORIGIN"' },
      { stack: "Node.js (helmet)", code: 'app.use(helmet.frameguard({ action: "sameorigin" }));' },
    ],
  },
  {
    id: "coop",
    module: "fail",
    fr: {
      title: "Cross-Origin-Opener-Policy",
      objective: "Établit si la page isole son contexte de navigation d'un site qui l'ouvre.",
      consequence:
        "Sans isolation, un site qui ouvre votre page peut observer des détails de navigation et exploiter des fuites de données (XS-Leaks).",
      fix: "Envoyer `Cross-Origin-Opener-Policy: same-origin`, ou `same-origin-allow-popups` si des fenêtres d'authentification doivent rester ouvertes.",
      verify:
        "`curl -sI https://votre-site` renvoie `cross-origin-opener-policy` avec une valeur `same-origin` ou `same-origin-allow-popups`.",
    },
    en: {
      title: "Cross-Origin-Opener-Policy",
      objective:
        "Establishes whether the page isolates its browsing context from a site that opens it.",
      consequence:
        "Without isolation, a site that opens your page can observe navigation details and exploit data leaks (XS-Leaks).",
      fix: "Send `Cross-Origin-Opener-Policy: same-origin`, or `same-origin-allow-popups` when sign-in popups must keep working.",
      verify:
        "`curl -sI https://your-site` returns `cross-origin-opener-policy` with `same-origin` or `same-origin-allow-popups`.",
    },
    complexity: "low",
    risk: "low",
    method: "En-tête `cross-origin-opener-policy` de la réponse.",
    result: "Valeur de l'en-tête, ou « absent »",
    fixes: [
      {
        stack: "Nginx",
        code: 'add_header Cross-Origin-Opener-Policy "same-origin" always;',
      },
      {
        stack: "Node.js (helmet)",
        code: 'app.use(helmet.crossOriginOpenerPolicy({ policy: "same-origin" }));',
      },
      {
        stack: "Cloudflare Workers",
        code: 'response.headers.set("Cross-Origin-Opener-Policy", "same-origin");',
      },
    ],
  },
  {
    id: "referrer_policy",
    module: "fail",
    fr: {
      title: "Referrer-Policy",
      objective: "Établit quelle partie de l'URL de départ est transmise aux sites tiers.",
      consequence:
        "Sans politique, l'URL complète peut fuiter vers un site tiers : un jeton de réinitialisation ou un identifiant de commande se retrouve dans leurs journaux.",
      fix: "Envoyer `Referrer-Policy: strict-origin-when-cross-origin`, ou `no-referrer` si vous n'avez besoin d'aucune attribution sortante.",
      verify:
        "`curl -sI https://votre-site` renvoie l'en-tête, et l'onglet Réseau montre l'origine seule vers un domaine tiers.",
    },
    en: {
      title: "Referrer-Policy",
      objective: "Establishes how much of the originating URL is sent to third-party sites.",
      consequence:
        "Without a policy the full URL can leak to a third party: a reset token or an order id ends up in their logs.",
      fix: "Send `Referrer-Policy: strict-origin-when-cross-origin`, or `no-referrer` if you need no outbound attribution.",
      verify:
        "`curl -sI https://your-site` returns the header, and the Network tab shows the origin alone towards a third-party domain.",
    },
    complexity: "low",
    risk: "low",
    method: "En-tête `referrer-policy` de la réponse.",
    result: "Valeur de l'en-tête, ou « absent »",
    fixes: [
      {
        stack: "Nginx",
        code: 'add_header Referrer-Policy "strict-origin-when-cross-origin" always;',
      },
      {
        stack: "Apache",
        code: 'Header always set Referrer-Policy "strict-origin-when-cross-origin"',
      },
      {
        stack: "HTML",
        code: '<meta name="referrer" content="strict-origin-when-cross-origin" />',
      },
    ],
  },
  {
    id: "permissions_policy",
    module: "fail",
    fr: {
      title: "Permissions-Policy",
      objective:
        "Établit quelles capacités du navigateur (caméra, micro, géolocalisation, paiement) restent disponibles.",
      consequence:
        "Sans politique, un script tiers embarqué peut demander la caméra ou la position sans que la page l'ait décidé.",
      fix: "Envoyer `Permissions-Policy: camera=(), microphone=(), geolocation=()` puis réouvrir seulement ce dont la page a besoin.",
      verify: "`curl -sI https://votre-site` renvoie l'en-tête avec les capacités fermées.",
    },
    en: {
      title: "Permissions-Policy",
      objective:
        "Establishes which browser capabilities (camera, microphone, geolocation, payment) stay available.",
      consequence:
        "Without a policy an embedded third-party script can ask for the camera or the position without the page deciding so.",
      fix: "Send `Permissions-Policy: camera=(), microphone=(), geolocation=()` and reopen only what the page needs.",
      verify: "`curl -sI https://your-site` returns the header with the capabilities closed.",
    },
    complexity: "low",
    risk: "low",
    method: "En-tête `permissions-policy` de la réponse.",
    result: "Valeur de l'en-tête, ou « absent »",
    fixes: [
      {
        stack: "Nginx",
        code: 'add_header Permissions-Policy "camera=(), microphone=(), geolocation=()" always;',
      },
      {
        stack: "Node.js (helmet)",
        code: 'app.use(helmet.permittedCrossDomainPolicies({ permittedPolicies: "none" }));\n// ou, pour Permissions-Policy :\nres.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");',
      },
    ],
  },
  {
    id: "stack_disclosure",
    module: "fail",
    fr: {
      title: "Divulgation de la pile",
      objective: "Établit si la réponse annonce la technologie qui sert le site.",
      consequence:
        "Chaque nom et version publiés réduisent le travail de reconnaissance : l'attaquant sait quoi tenter en premier.",
      fix: "Retirer `X-Powered-By` et les en-têtes équivalents (`X-AspNet-Version`, `X-Generator`).",
      verify: "`curl -sI https://votre-site` ne contient plus ces en-têtes.",
    },
    en: {
      title: "Stack disclosure",
      objective: "Establishes whether the response announces the technology serving the site.",
      consequence:
        "Every published name and version shortens reconnaissance: the attacker knows what to try first.",
      fix: "Remove `X-Powered-By` and its equivalents (`X-AspNet-Version`, `X-Generator`).",
      verify: "`curl -sI https://your-site` no longer contains those headers.",
    },
    complexity: "low",
    risk: "low",
    method: "En-tête `x-powered-by` de la réponse.",
    result: "Valeur de l'en-tête, ou « no x-powered-by »",
    fixes: [
      { stack: "Node.js / Express", code: 'app.disable("x-powered-by");' },
      { stack: "PHP", code: "; php.ini\nexpose_php = Off" },
      { stack: "Nginx", code: "more_clear_headers X-Powered-By;" },
    ],
  },
  {
    id: "server_banner",
    module: "fail",
    fr: {
      title: "Bannière serveur",
      objective: "Établit si l'en-tête `Server` publie un nom et une version.",
      consequence:
        "Une version précise indique quelles vulnérabilités connues s'appliquent ; un nom seul est déjà un indice.",
      fix: "Masquer la version dans la bannière, ou retirer l'en-tête.",
      verify: "`curl -sI https://votre-site` montre un `Server` sans numéro de version.",
    },
    en: {
      title: "Server banner",
      objective: "Establishes whether the `Server` header publishes a name and a version.",
      consequence:
        "A precise version tells which known vulnerabilities apply; a bare name is already a hint.",
      fix: "Hide the version in the banner, or remove the header.",
      verify: "`curl -sI https://your-site` shows a `Server` header with no version number.",
    },
    complexity: "low",
    risk: "low",
    method: "En-tête `server` de la réponse.",
    result: "Valeur de l'en-tête, ou « no server header »",
    fixes: [
      { stack: "Nginx", code: "server_tokens off;" },
      { stack: "Apache", code: "ServerTokens Prod\nServerSignature Off" },
    ],
  },
  {
    id: "cookie_flags",
    module: "fail",
    fr: {
      title: "Attributs de cookie",
      objective: "Établit si les cookies émis portent `Secure`, `HttpOnly` et `SameSite`.",
      consequence:
        "Un cookie de session sans ces attributs est lisible par un script injecté, ou envoyé depuis un autre site.",
      fix: "Ajouter `Secure; HttpOnly; SameSite=Lax` à chaque cookie de session, et `SameSite=None; Secure` seulement pour ceux qu'un site tiers doit recevoir.",
      verify:
        "`curl -sI https://votre-site` montre les trois attributs sur le `Set-Cookie`, ou l'onglet Application du navigateur.",
    },
    en: {
      title: "Cookie attributes",
      objective: "Establishes whether emitted cookies carry `Secure`, `HttpOnly` and `SameSite`.",
      consequence:
        "A session cookie without these attributes can be read by an injected script, or sent from another site.",
      fix: "Add `Secure; HttpOnly; SameSite=Lax` to every session cookie, and `SameSite=None; Secure` only for the ones a third party must receive.",
      verify:
        "`curl -sI https://your-site` shows all three attributes on `Set-Cookie`, or the browser's Application tab does.",
    },
    complexity: "low",
    risk: "high",
    method: "En-têtes `set-cookie` de la réponse, quand la réponse en émet.",
    result: "Attributs manquants, ou « Secure, HttpOnly, SameSite »",
    fixes: [
      {
        stack: "Node.js / Express",
        code: 'res.cookie("session", value, { secure: true, httpOnly: true, sameSite: "lax" });',
      },
      {
        stack: "PHP",
        code: 'session_set_cookie_params(["secure" => true, "httponly" => true, "samesite" => "Lax"]);',
      },
      {
        stack: "Laravel",
        code: "// config/session.php\n'secure' => true, 'http_only' => true, 'same_site' => 'lax',",
      },
    ],
  },
  {
    id: "mixed_content",
    module: "fail",
    fr: {
      title: "Contenu mixte",
      objective: "Établit si une page https charge des ressources en http.",
      consequence:
        "Le navigateur bloque ces ressources ou dégrade la protection : une image ou un script peut venir d'un canal que personne ne protège.",
      fix: "Référencer chaque ressource en https, y compris les polices, les images de fond et les scripts tiers.",
      verify:
        "La console du navigateur ne signale plus de contenu mixte, et le scan ne trouve plus de ressource `http://` externe.",
    },
    en: {
      title: "Mixed content",
      objective: "Establishes whether an https page loads resources over http.",
      consequence:
        "The browser blocks those resources or downgrades the protection: an image or a script can arrive over a channel nobody protects.",
      fix: "Reference every resource over https, including fonts, background images and third-party scripts.",
      verify:
        "The browser console no longer reports mixed content, and the scan finds no external `http://` resource.",
    },
    complexity: "low",
    risk: "medium",
    method: "Recherche des URL `http://` externes référencées par le document.",
    result: "Nombre de ressources externes en http",
    fixes: [
      { stack: "HTML", code: '<script src="https://cdn.example.com/lib.js"></script>' },
      {
        stack: "Nginx",
        code: 'add_header Content-Security-Policy "upgrade-insecure-requests" always;',
      },
    ],
  },
  {
    id: "sri",
    module: "fail",
    fr: {
      title: "Intégrité des ressources tierces",
      objective:
        "Établit si les scripts et feuilles de style chargés depuis une autre origine portent un condensé d'intégrité.",
      consequence:
        "Sans `integrity`, un CDN compromis — ou une version remplacée — s'exécute dans vos pages sans que rien ne le signale.",
      fix: "Ajouter `integrity` et `crossorigin` à chaque script ou feuille de style servi par une autre origine, ou héberger la ressource vous-même.",
      verify:
        "Chaque balise distante montre un attribut `integrity` dont le condensé correspond au fichier servi.",
    },
    en: {
      title: "Third-party resource integrity",
      objective:
        "Establishes whether scripts and stylesheets loaded from another origin carry an integrity digest.",
      consequence:
        "Without `integrity`, a compromised CDN — or a swapped release — runs in your pages with nothing to signal it.",
      fix: "Add `integrity` and `crossorigin` to every script or stylesheet served from another origin, or host the resource yourself.",
      verify:
        "Every remote tag shows an `integrity` attribute whose digest matches the file being served.",
    },
    complexity: "medium",
    risk: "medium",
    method: "Balises `script[src]` et `link[rel=stylesheet]` dont l'origine diffère de la page.",
    result: "Ressources distantes sans `integrity`, ou « no cross-origin script or stylesheet »",
    fixes: [
      {
        stack: "HTML",
        code: '<script src="https://cdn.example/lib.js" integrity="sha384-…" crossorigin="anonymous"></script>',
      },
      {
        stack: "Vite",
        code: '// préférer une dépendance installée et servie depuis votre propre build\nimport { lib } from "lib";',
      },
    ],
  },
  {
    id: "secrets_in_html",
    module: "fail",
    fr: {
      title: "Secret dans le document",
      objective: "Établit si une chaîne ressemblant à une clé apparaît dans le HTML livré.",
      consequence:
        "Une clé dans le HTML est une clé distribuée à chaque visiteur ; elle peut être lue sans aucune effraction.",
      fix: "Déplacer la clé côté serveur, la révoquer et en émettre une nouvelle ; le navigateur ne doit recevoir que des identifiants publics.",
      verify:
        "Le scan ne trouve plus de motif de clé, et la clé révoquée est refusée par le fournisseur.",
    },
    en: {
      title: "Secret in the document",
      objective: "Establishes whether a key-like string appears in the delivered HTML.",
      consequence:
        "A key in the HTML is a key handed to every visitor; it can be read without any break-in.",
      fix: "Move the key server-side, revoke it and issue a new one; the browser must only receive public identifiers.",
      verify: "The scan finds no key pattern, and the revoked key is refused by the provider.",
    },
    complexity: "medium",
    risk: "high",
    method: "Motifs de clés connues (AWS, Stripe, Google, clé privée PEM) dans le HTML.",
    result: "Présence d'un motif, jamais la valeur",
    fixes: [
      {
        stack: "Next.js",
        code: "// La variable n'est exposée au navigateur que si elle commence par NEXT_PUBLIC_\n// Garder la clé privée dans une route serveur :\n// app/api/charge/route.ts — process.env.STRIPE_SECRET_KEY",
      },
      {
        stack: "Vite",
        code: "// Seules les variables préfixées VITE_ arrivent dans le bundle.\n// Une clé privée doit rester dans un serveur, jamais dans import.meta.env.",
      },
      {
        stack: "WordPress",
        code: "// wp-config.php : ne jamais imprimer une clé dans un template\n// Utiliser wp_localize_script pour n'exposer qu'un nonce public",
      },
    ],
  },
  {
    id: "password_form_action",
    module: "fail",
    fr: {
      title: "Destination du mot de passe",
      objective: "Établit où un formulaire contenant un mot de passe envoie les identifiants.",
      consequence:
        "Un mot de passe envoyé en http traverse le réseau en clair ; envoyé à une autre origine, il quitte le contrôle de votre domaine.",
      fix: "Faire poster le formulaire vers votre propre origine en https, et n'accepter les identifiants que sur cette origine.",
      verify:
        "`curl -s https://votre-site/connexion` montre un `action` en https vers votre domaine, jamais en http.",
    },
    en: {
      title: "Password destination",
      objective: "Establishes where a form containing a password sends the credentials.",
      consequence:
        "A password sent over http crosses the network in clear text; sent to another origin, it leaves your domain's control.",
      fix: "Post the form to your own origin over https, and accept credentials only on that origin.",
      verify:
        "`curl -s https://your-site/login` shows an https `action` on your own domain, never http.",
    },
    complexity: "low",
    risk: "high",
    method: "Attribut `action` des formulaires qui contiennent un champ `type=password`.",
    result: "Origine de destination, ou « no password form »",
    fixes: [
      { stack: "HTML", code: '<form method="post" action="https://votre-site/connexion">' },
      {
        stack: "Rails",
        code: "form_with url: session_path, method: :post, data: { turbo: false }",
      },
      {
        stack: "Django",
        code: '<form method="post" action="{% url \'login\' %}">{% csrf_token %}',
      },
    ],
  },
  {
    id: "error_disclosure",
    module: "fail",
    fr: {
      title: "Divulgation d'erreur",
      objective: "Établit si la page affiche une trace, un message SQL ou un chemin de fichier.",
      consequence:
        "Une trace révèle des chemins, des noms de tables et des versions : de quoi préparer une attaque précise au lieu d'une au hasard.",
      fix: "Afficher un message neutre au visiteur et écrire la trace dans les journaux du serveur.",
      verify:
        "Provoquer une erreur (URL inexistante, paramètre invalide) ne montre plus de trace ni de chemin.",
    },
    en: {
      title: "Error disclosure",
      objective: "Establishes whether the page shows a stack trace, an SQL message or a file path.",
      consequence:
        "A trace reveals paths, table names and versions: enough to prepare a precise attack instead of a blind one.",
      fix: "Show a neutral message to the visitor and write the trace to the server logs.",
      verify:
        "Triggering an error (unknown URL, invalid parameter) no longer shows a trace or a path.",
    },
    complexity: "medium",
    risk: "medium",
    method: "Motifs de trace, d'erreur SQL et de chemin de fichier dans le texte visible.",
    result: "Présence d'un motif",
    fixes: [
      { stack: "PHP", code: "; php.ini en production\ndisplay_errors = Off\nlog_errors = On" },
      { stack: "Laravel", code: "// .env\nAPP_DEBUG=false\nAPP_ENV=production" },
      {
        stack: "Node.js / Express",
        code: 'app.use((err, req, res, next) => {\n  console.error(err);\n  res.status(500).json({ error: "internal_error" });\n});',
      },
    ],
  },
  {
    id: "clickjacking_frame_headers",
    module: "fail",
    aliasOf: "frame_ancestors",
    fr: {
      title: "Clickjacking (vérification croisée)",
      objective:
        "Reprend la question de `frame_ancestors` en acceptant indifféremment l'en-tête ou la directive CSP.",
      consequence:
        "Même conséquence que l'encadrement : un site tiers peut faire cliquer vos utilisateurs à leur place.",
      fix: "Un seul correctif suffit : `X-Frame-Options` ou `frame-ancestors` dans la CSP.",
      verify: "Voir `frame_ancestors` : la vérification est la même.",
    },
    en: {
      title: "Clickjacking (cross-check)",
      objective:
        "Asks the `frame_ancestors` question again, accepting either the header or the CSP directive.",
      consequence:
        "Same consequence as framing: a third-party site can make your users click on its behalf.",
      fix: "One fix covers both: `X-Frame-Options` or `frame-ancestors` in the CSP.",
      verify: "See `frame_ancestors`: the verification is the same.",
    },
    complexity: "low",
    risk: "medium",
    method: "Union de l'en-tête `x-frame-options` et de la directive `frame-ancestors`.",
    result: "Valeur de l'en-tête, ou « absent »",
    fixes: [],
  },
  {
    id: "content_type",
    module: "fail",
    fr: {
      title: "Type de contenu",
      objective: "Établit si la réponse déclare un type MIME explicite et un charset.",
      consequence:
        "Sans type déclaré, le navigateur devine : un fichier téléversé peut être interprété comme du HTML et exécuter du script.",
      fix: "Envoyer `Content-Type` avec le type exact et `charset=utf-8`, et `X-Content-Type-Options: nosniff`.",
      verify: "`curl -sI https://votre-site` montre les deux en-têtes.",
    },
    en: {
      title: "Content type",
      objective: "Establishes whether the response declares an explicit MIME type and charset.",
      consequence:
        "With no declared type the browser guesses: an uploaded file can be interpreted as HTML and execute script.",
      fix: "Send `Content-Type` with the exact type and `charset=utf-8`, plus `X-Content-Type-Options: nosniff`.",
      verify: "`curl -sI https://your-site` shows both headers.",
    },
    complexity: "low",
    risk: "medium",
    method: "En-têtes `content-type` et `x-content-type-options`.",
    result: "Type déclaré, ou « absent »",
    fixes: [
      {
        stack: "Nginx",
        code: "default_type application/octet-stream;\nadd_header X-Content-Type-Options nosniff;",
      },
      { stack: "Apache", code: "Header always set X-Content-Type-Options nosniff" },
      { stack: "Node.js / Express", code: 'res.setHeader("X-Content-Type-Options", "nosniff");' },
    ],
  },
  {
    id: "http_status",
    module: "fail",
    fr: {
      title: "Statut HTTP",
      objective: "Établit le code de statut renvoyé par l'URL demandée.",
      consequence:
        "Un 200 sur une page d'erreur masque une panne aux robots d'indexation comme aux sondes de disponibilité.",
      fix: "Renvoyer le statut qui décrit la situation : 404 pour une page absente, 500 pour une erreur serveur, 301 pour une redirection permanente.",
      verify: "`curl -sI` sur une URL inexistante renvoie 404 et non 200.",
    },
    en: {
      title: "HTTP status",
      objective: "Establishes the status code returned by the requested URL.",
      consequence:
        "A 200 on an error page hides an outage from crawlers and from uptime probes alike.",
      fix: "Return the status that describes the situation: 404 for a missing page, 500 for a server error, 301 for a permanent redirect.",
      verify: "`curl -sI` on a missing URL returns 404, not 200.",
    },
    complexity: "low",
    risk: "medium",
    method: "Code de statut de la réponse principale.",
    result: "Code numérique",
    fixes: [
      { stack: "Nginx", code: "error_page 404 /404.html;\nlocation = /404.html { internal; }" },
      {
        stack: "Next.js",
        code: "// app/not-found.tsx rend la page, le statut 404 vient du routeur",
      },
      { stack: "Laravel", code: 'abort(404, "Page introuvable");' },
    ],
  },
  // ------------------------------------------------------------------ CLEAN
  {
    id: "html_lang",
    module: "clean",
    fr: {
      title: "Langue du document",
      objective: "Établit si l'élément racine déclare une langue.",
      consequence:
        "Sans `lang`, un lecteur d'écran prononce votre page avec les règles d'une autre langue ; la traduction automatique devine aussi.",
      fix: 'Ajouter `<html lang="fr">` avec la langue réellement servie par la page.',
      verify: "Le HTML servi commence par une balise `html` portant un attribut `lang`.",
    },
    en: {
      title: "Document language",
      objective: "Establishes whether the root element declares a language.",
      consequence:
        "Without `lang`, a screen reader pronounces your page with another language's rules, and automatic translation guesses too.",
      fix: 'Add `<html lang="fr">` with the language the page actually serves.',
      verify: "The delivered HTML starts with an `html` tag carrying a `lang` attribute.",
    },
    complexity: "low",
    risk: "medium",
    method: "Attribut `lang` de l'élément `html`.",
    result: "Valeur de la langue, ou « no lang attribute »",
    fixes: [
      { stack: "HTML", code: '<html lang="fr">' },
      { stack: "Next.js", code: "// app/layout.tsx\n<html lang={locale}>" },
      {
        stack: "WordPress",
        code: "// Réglages → Général → Langue du site ; le thème pose language_attributes()",
      },
    ],
  },
  {
    id: "title",
    module: "clean",
    fr: {
      title: "Titre de la page",
      objective: "Établit la longueur du titre et sa présence.",
      consequence:
        "Le titre est ce qu'affichent un onglet, un favori et un résultat de recherche : absent, la page n'a pas de nom.",
      fix: "Écrire un titre unique par page, de 50 à 60 caractères, qui nomme la page et le produit.",
      verify:
        "`curl -s https://votre-site | grep -o '<title>[^<]*'` renvoie un titre non vide et mesuré.",
    },
    en: {
      title: "Page title",
      objective: "Establishes whether a title exists and how long it is.",
      consequence:
        "The title is what a tab, a bookmark and a search result show: with none, the page has no name.",
      fix: "Write one title per page, 50 to 60 characters, naming the page and the product.",
      verify:
        "`curl -s https://your-site | grep -o '<title>[^<]*'` returns a non-empty, measured title.",
    },
    complexity: "low",
    risk: "medium",
    method: "Contenu de l'élément `title`, mesuré en caractères.",
    result: "Nombre de caractères, ou « missing »",
    fixes: [
      { stack: "HTML", code: "<title>Facturation — Acme</title>" },
      { stack: "Next.js", code: 'export const metadata = { title: "Facturation — Acme" };' },
      { stack: "React", code: 'useEffect(() => { document.title = "Facturation — Acme"; }, []);' },
    ],
  },
  {
    id: "meta_description",
    module: "clean",
    fr: {
      title: "Méta-description",
      objective: "Établit si la page fournit une description rédigée.",
      consequence:
        "Sans description, le moteur de recherche et l'aperçu de lien composent eux-mêmes le texte, souvent mal.",
      fix: 'Ajouter `<meta name="description">` avec une phrase de 120 à 155 caractères propre à la page.',
      verify: "Le HTML servi contient une balise `description` non vide.",
    },
    en: {
      title: "Meta description",
      objective: "Establishes whether the page provides a written description.",
      consequence:
        "With no description, the search engine and the link preview compose the text themselves, often badly.",
      fix: 'Add `<meta name="description">` with a 120-to-155-character sentence specific to the page.',
      verify: "The delivered HTML contains a non-empty `description` tag.",
    },
    complexity: "low",
    risk: "low",
    method: "Attribut `content` de la balise `meta[name=description]`.",
    result: "Nombre de caractères, ou « missing »",
    fixes: [
      {
        stack: "HTML",
        code: '<meta name="description" content="Facturation, factures et moyens de paiement pour une équipe." />',
      },
      {
        stack: "Next.js",
        code: 'export const metadata = { description: "Facturation et factures pour une équipe." };',
      },
    ],
  },
  {
    id: "viewport",
    module: "clean",
    fr: {
      title: "Fenêtre mobile",
      objective: "Établit si la page demande au navigateur mobile de la dimensionner à l'écran.",
      consequence:
        "Sans `viewport`, un téléphone rend la page à la largeur d'un ordinateur et l'utilisateur doit zoomer pour lire.",
      fix: 'Ajouter `<meta name="viewport" content="width=device-width, initial-scale=1">` et ne jamais bloquer le zoom avec `user-scalable=no`.',
      verify:
        "Le HTML contient la balise `viewport` ; sur téléphone, la page occupe la largeur sans zoom.",
    },
    en: {
      title: "Mobile viewport",
      objective: "Establishes whether the page asks a mobile browser to size it to the screen.",
      consequence:
        "Without `viewport`, a phone renders the page at desktop width and the reader has to zoom.",
      fix: 'Add `<meta name="viewport" content="width=device-width, initial-scale=1">` and never block zoom with `user-scalable=no`.',
      verify:
        "The HTML contains the `viewport` tag; on a phone the page fills the width without zoom.",
    },
    complexity: "low",
    risk: "high",
    method: "Présence de la balise `meta[name=viewport]`.",
    result: "Présence, ou « meta viewport »",
    fixes: [
      {
        stack: "HTML",
        code: '<meta name="viewport" content="width=device-width, initial-scale=1" />',
      },
      {
        stack: "Next.js",
        code: 'export const viewport = { width: "device-width", initialScale: 1 };',
      },
    ],
  },
  {
    id: "landmarks",
    module: "clean",
    fr: {
      title: "Régions de page",
      objective:
        "Établit combien de régions nommées (`main`, `nav`, `header`, `footer`) la page expose.",
      consequence:
        "Sans régions, un utilisateur de lecteur d'écran doit traverser la page linéairement pour atteindre le contenu.",
      fix: "Envelopper le contenu dans `<main>`, la navigation dans `<nav>`, l'en-tête et le pied de page dans leurs balises.",
      verify: "Le scan compte au moins trois régions, et le lecteur d'écran les annonce.",
    },
    en: {
      title: "Page regions",
      objective:
        "Establishes how many named regions (`main`, `nav`, `header`, `footer`) the page exposes.",
      consequence:
        "With no regions, a screen-reader user has to walk the page linearly to reach the content.",
      fix: "Wrap the content in `<main>`, the navigation in `<nav>`, and use the header and footer tags.",
      verify: "The scan counts at least three regions, and the screen reader announces them.",
    },
    complexity: "low",
    risk: "medium",
    method: "Compte des balises `main`, `nav`, `header`, `footer`.",
    result: "Liste des régions trouvées, ou « none »",
    fixes: [
      {
        stack: "HTML",
        code: "<header>…</header>\n<nav>…</nav>\n<main>…</main>\n<footer>…</footer>",
      },
      { stack: "React", code: "<main>{children}</main>" },
    ],
  },
  {
    id: "image_alt",
    module: "clean",
    fr: {
      title: "Texte alternatif des images",
      objective: "Établit combien d'images n'ont aucun attribut `alt`.",
      consequence:
        "Une image sans `alt` est un silence complet pour un lecteur d'écran, et invisible si l'image ne charge pas.",
      fix: 'Donner un `alt` qui décrit l\'information portée ; `alt=""` pour une image purement décorative.',
      verify: "Le scan ne trouve plus d'image sans attribut `alt`.",
    },
    en: {
      title: "Image alternative text",
      objective: "Establishes how many images carry no `alt` attribute at all.",
      consequence:
        "An image without `alt` is complete silence to a screen reader, and invisible if the image fails to load.",
      fix: 'Give an `alt` that describes the information carried; `alt=""` for a purely decorative image.',
      verify: "The scan no longer finds an image without an `alt` attribute.",
    },
    complexity: "low",
    risk: "medium",
    method: "Compte des balises `img` sans attribut `alt`.",
    result: "« n sur m sans alt », ou « no images »",
    fixes: [
      { stack: "HTML", code: '<img src="facture.png" alt="Facture 2026-014, total 240 €" />' },
      { stack: "React", code: '<img src={src} alt="" />  {/* décoratif assumé */}' },
    ],
  },
  {
    id: "headings",
    module: "clean",
    fr: {
      title: "Structure des titres",
      objective: "Établit combien de `h1` la page contient et combien de titres au total.",
      consequence:
        "Un `h1` unique et une hiérarchie ordonnée sont le plan de la page ; deux `h1` ou aucun rendent la navigation par titres inutilisable.",
      fix: "Garder un seul `h1` qui nomme la page, puis descendre `h2`, `h3` sans sauter de niveau.",
      verify: "Le scan compte exactement un `h1`.",
    },
    en: {
      title: "Heading structure",
      objective: "Establishes how many `h1` the page has, and how many headings in total.",
      consequence:
        "One `h1` and an ordered hierarchy are the page's outline; two `h1` or none make heading navigation useless.",
      fix: "Keep a single `h1` naming the page, then descend through `h2`, `h3` without skipping a level.",
      verify: "The scan counts exactly one `h1`.",
    },
    complexity: "low",
    risk: "medium",
    method: "Compte des balises `h1` à `h6`.",
    result: "« n h1, m heading(s) »",
    fixes: [
      { stack: "HTML", code: "<h1>Facturation</h1>\n<h2>Factures en attente</h2>" },
      { stack: "React", code: "<h1>{title}</h1>" },
    ],
  },
  {
    id: "doctype",
    module: "clean",
    fr: {
      title: "Doctype du document",
      objective: "Établit si le document commence par un doctype HTML5.",
      consequence:
        "Sans doctype, le navigateur bascule en mode quirks : les largeurs, les marges et les formulaires ne suivent plus les règles modernes.",
      fix: "Commencer chaque document par `<!doctype html>`.",
      verify: "`curl -s https://votre-site | head -1` affiche `<!doctype html>`.",
    },
    en: {
      title: "Document doctype",
      objective: "Establishes whether the document starts with an HTML5 doctype.",
      consequence:
        "Without a doctype the browser switches to quirks mode: widths, margins and forms no longer follow modern rules.",
      fix: "Start every document with `<!doctype html>`.",
      verify: "`curl -s https://your-site | head -1` prints `<!doctype html>`.",
    },
    complexity: "low",
    risk: "low",
    method: "Première balise du document.",
    result: "« html5 doctype » ou « missing »",
    fixes: [
      { stack: "HTML", code: '<!doctype html>\n<html lang="fr">' },
      { stack: "Jinja / Django", code: '<!doctype html>\n<html lang="{{ LANGUAGE_CODE }}">' },
      {
        stack: "Next.js",
        code: '// app/layout.tsx commence par <html lang="fr"> ; le doctype est émis par le framework',
      },
    ],
  },
  {
    id: "heading_order",
    module: "clean",
    fr: {
      title: "Ordre des titres",
      objective: "Établit si la page saute un niveau de titre, par exemple de `h1` à `h4`.",
      consequence:
        "Un niveau sauté crée un trou dans le plan annoncé par le lecteur d’écran : l’utilisateur croit qu’une section manque.",
      fix: "Descendre les niveaux un par un (`h1`, `h2`, `h3`) et garder la taille visuelle pour la feuille de style.",
      verify: "Le scan ne signale plus de saut entre deux titres consécutifs.",
    },
    en: {
      title: "Heading order",
      objective: "Establishes whether the page skips a heading level, for example `h1` to `h4`.",
      consequence:
        "A skipped level leaves a hole in the outline the screen reader announces: the user believes a section is missing.",
      fix: "Descend one level at a time (`h1`, `h2`, `h3`) and leave the visual size to the stylesheet.",
      verify: "The scan no longer reports a jump between two consecutive headings.",
    },
    complexity: "low",
    risk: "medium",
    method: "Suite des niveaux `h1` à `h6` dans l’ordre du document.",
    result: "Niveaux enjambés, ou « n heading(s) in order »",
    fixes: [
      { stack: "HTML", code: "<h2>Factures</h2>\n<h3>En attente</h3>" },
      {
        stack: "CSS",
        code: ".section-title { font-size: 1.25rem; } /* garder h3, changer la taille */",
      },
    ],
  },
  {
    id: "html_weight",
    module: "clean",
    fr: {
      title: "Poids du HTML",
      objective: "Établit le poids du document HTML seul, avant images et scripts.",
      consequence:
        "Le HTML doit arriver avant que la page puisse être dessinée ; au-delà de plusieurs centaines de kilo-octets, l'attente se voit sur un réseau mobile.",
      fix: "Sortir le contenu répété du document, paginer les listes longues et servir le HTML compressé en gzip ou brotli.",
      verify:
        "`curl -s -o /dev/null -w '%{size_download}'` montre un document sous quelques centaines de kilo-octets.",
    },
    en: {
      title: "HTML weight",
      objective: "Establishes the weight of the HTML document alone, before images and scripts.",
      consequence:
        "The HTML must arrive before anything can be drawn; past a few hundred kilobytes the wait is visible on a mobile network.",
      fix: "Move repeated content out of the document, paginate long lists, and serve the HTML compressed with gzip or brotli.",
      verify:
        "`curl -s -o /dev/null -w '%{size_download}'` shows a document in the low hundreds of kilobytes.",
    },
    complexity: "medium",
    risk: "medium",
    method: "Taille du corps de la réponse, en kilo-octets.",
    result: "« n kB of HTML »",
    fixes: [
      { stack: "Nginx", code: "gzip on;\ngzip_types text/html text/css application/javascript;" },
      { stack: "Next.js", code: "// Paginer côté serveur : searchParams.page → LIMIT/OFFSET" },
    ],
  },
  {
    id: "inline_styles",
    module: "clean",
    fr: {
      title: "Styles en ligne",
      objective: "Établit combien d'attributs `style` figurent dans le document.",
      consequence:
        "Un style en ligne ne peut pas être mis en cache, ne se thème pas et se duplique à chaque rendu ; en grand nombre, changer de thème devient une réécriture.",
      fix: "Déplacer les styles vers une feuille ou un composant stylé, en gardant l'en-ligne pour les valeurs calculées par le serveur.",
      verify: "Le scan compte moins d'une dizaine d'attributs `style`.",
    },
    en: {
      title: "Inline styles",
      objective: "Establishes how many `style` attributes the document carries.",
      consequence:
        "An inline style cannot be cached, cannot be themed and is duplicated on every render; at scale, changing theme becomes a rewrite.",
      fix: "Move styles into a stylesheet or a styled component, keeping inline only for values computed server-side.",
      verify: "The scan counts fewer than ten `style` attributes.",
    },
    complexity: "medium",
    risk: "low",
    method: "Compte des attributs `style=`.",
    result: "« n inline style attribute(s) »",
    fixes: [
      { stack: "HTML", code: '<div class="card">  <!-- au lieu de style="padding:16px" -->' },
      { stack: "React", code: "<div className={styles.card}>" },
    ],
  },
  {
    id: "field_labels",
    module: "clean",
    fr: {
      title: "Étiquettes de champ",
      objective:
        "Établit combien de champs de formulaire n'ont ni `label`, ni `aria-label`, ni identifiant.",
      consequence:
        "Un champ sans étiquette est un champ sans nom : le lecteur d'écran annonce « zone de texte » et l'utilisateur ne sait pas quoi saisir.",
      fix: "Associer chaque champ à un `<label for>` ou, à défaut, un `aria-label` explicite.",
      verify: "Le scan ne trouve plus de champ sans étiquette.",
    },
    en: {
      title: "Field labels",
      objective: "Establishes how many form fields have no `label`, no `aria-label` and no id.",
      consequence:
        "An unlabelled field is a nameless field: the screen reader announces “text box” and the user does not know what to type.",
      fix: "Associate every field with a `<label for>` or, failing that, an explicit `aria-label`.",
      verify: "The scan no longer finds a field without a label.",
    },
    complexity: "low",
    risk: "high",
    method: "Compte des champs sans `label`, `aria-label`, `aria-labelledby`, `id` ni `title`.",
    result: "« n sur m sans étiquette », ou « no form fields »",
    fixes: [
      {
        stack: "HTML",
        code: '<label for="email">Adresse e-mail</label>\n<input id="email" name="email" type="email" />',
      },
      {
        stack: "React",
        code: '<label htmlFor="email">Adresse e-mail</label>\n<input id="email" />',
      },
      {
        stack: "Laravel Blade",
        code: '<label for="email">{{ __("Email") }}</label>\n<input id="email" name="email" />',
      },
    ],
  },
  {
    id: "duplicate_ids",
    module: "clean",
    fr: {
      title: "Identifiants dupliqués",
      objective: "Établit si deux éléments portent le même attribut `id`.",
      consequence:
        "Le navigateur ne résout que le premier : le second champ perd son `<label for>`, son `aria-labelledby` ou sa cible d’ancre.",
      fix: "Rendre chaque `id` unique, et générer un suffixe quand un composant est répété.",
      verify: "Le scan ne trouve plus qu’un seul élément par `id`.",
    },
    en: {
      title: "Duplicate ids",
      objective: "Establishes whether two elements carry the same `id` attribute.",
      consequence:
        "The browser resolves only the first one: the second field loses its `<label for>`, its `aria-labelledby` or its anchor target.",
      fix: "Make every `id` unique, and generate a suffix when a component is repeated.",
      verify: "The scan finds only one element per `id`.",
    },
    complexity: "low",
    risk: "medium",
    method: "Comptage des attributs `id` et de leurs doublons.",
    result: "Identifiants dupliqués, ou « no duplicate id »",
    fixes: [
      {
        stack: "React",
        code: "const id = useId();\n<label htmlFor={id}>E-mail</label>\n<input id={id} />",
      },
      { stack: "HTML", code: '<label for="email-1">E-mail</label>\n<input id="email-1" />' },
    ],
  },
  {
    id: "link_text",
    module: "clean",
    fr: {
      title: "Nom des liens",
      objective:
        "Établit combien de liens n’ont aucun nom accessible, et combien portent un texte générique.",
      consequence:
        "Un lecteur d’écran peut lister les liens hors contexte : « ici » ou un lien vide ne dit pas où il mène.",
      fix: "Donner à chaque lien un texte qui décrit sa destination ; à défaut, un `aria-label` explicite.",
      verify: "Chaque lien a un nom compréhensible sans lire le paragraphe qui l’entoure.",
    },
    en: {
      title: "Link names",
      objective:
        "Establishes how many links have no accessible name, and how many use generic text.",
      consequence:
        "A screen reader can list links out of context: “here”, or an empty link, does not say where it goes.",
      fix: "Give every link text that describes its destination; failing that, an explicit `aria-label`.",
      verify: "Every link has a name that makes sense without reading the surrounding paragraph.",
    },
    complexity: "low",
    risk: "medium",
    method:
      "Texte, `aria-label`, `aria-labelledby`, `title` et texte alternatif des images de chaque lien exposé (hors `hidden`/`aria-hidden`).",
    result: "Liens sans nom ou au texte générique, ou « no links »",
    fixes: [
      { stack: "HTML", code: '<a href="/factures/42">Facture 42 — mars 2026</a>' },
      { stack: "React", code: '<a href={href} aria-label="Voir la facture 42">Voir</a>' },
    ],
  },
  {
    id: "iframe_title",
    module: "clean",
    fr: {
      title: "Titre des iframes",
      objective: "Établit si chaque `iframe` porte un attribut `title` qui la nomme.",
      consequence:
        "Une iframe sans titre est annoncée comme un cadre sans nom : l’utilisateur ne sait pas ce qu’elle contient avant d’y entrer.",
      fix: "Ajouter un `title` court et descriptif à chaque iframe (vidéo, carte, formulaire intégré).",
      verify: "Chaque iframe annonce un titre compréhensible dans la liste des cadres.",
    },
    en: {
      title: "Iframe titles",
      objective: "Establishes whether every `iframe` carries a `title` that names it.",
      consequence:
        "An untitled iframe is announced as an unnamed frame: the user cannot tell what it contains before entering it.",
      fix: "Add a short, descriptive `title` to every iframe (video, map, embedded form).",
      verify: "Every iframe announces a meaningful title in the frame list.",
    },
    complexity: "low",
    risk: "medium",
    method:
      "Présence et contenu de l’attribut `title` des `iframe` exposées (hors `hidden`/`aria-hidden`).",
    result: "« n sur m sans titre », ou « no exposed iframe »",
    fixes: [
      {
        stack: "HTML",
        code: '<iframe title="Carte de la boutique" src="https://maps.example/embed"></iframe>',
      },
      { stack: "React", code: '<iframe title="Vidéo de démonstration" src={src} />' },
    ],
  },
  {
    id: "rendered_dom",
    module: "clean",
    fr: {
      title: "DOM rendu",
      objective:
        "Établit si la réponse est une coquille que le navigateur doit remplir avant d'afficher quoi que ce soit.",
      consequence:
        "Les contrôles qui lisent du texte ou une structure ne peuvent pas juger une page qui n'existe qu'après exécution du JavaScript.",
      fix: "Rendre côté serveur le contenu de la page (SSR ou prérendu), pour que l'HTML livré contienne déjà le texte.",
      verify:
        "`curl -s https://votre-site | grep -c '<main'` renvoie au moins 1 et le texte principal est présent sans JavaScript.",
    },
    en: {
      title: "Rendered DOM",
      objective:
        "Establishes whether the response is a shell the browser must fill before anything can be displayed.",
      consequence:
        "Controls that read text or structure cannot judge a page that only exists once JavaScript has run.",
      fix: "Render the page content server-side (SSR or prerender) so the delivered HTML already carries the text.",
      verify:
        "`curl -s https://your-site | grep -c '<main'` returns at least 1 and the main text is present without JavaScript.",
    },
    complexity: "high",
    risk: "medium",
    method: "Texte visible, présence d'un script chargé et absence de `main`.",
    result: "« content present in the HTML » ou « the response is a client-rendered shell »",
    fixes: [
      {
        stack: "Next.js",
        code: "// App Router : composant serveur par défaut\n// Éviter 'use client' sur les pages qui portent le contenu",
      },
      {
        stack: "Vite / React",
        code: "// vite-plugin-ssr ou passage à Next.js / Remix pour le rendu serveur",
      },
      {
        stack: "WordPress",
        code: "// Le HTML est rendu par PHP : vérifier qu'aucun thème headless ne vide le body",
      },
    ],
  },
  {
    id: "image_alt_present",
    module: "clean",
    fr: {
      title: "Images annoncées",
      objective: "Établit combien d'images n'ont aucun attribut alt.",
      consequence: "Une image sans attribut alt est un silence complet pour un lecteur d'écran.",
      fix: 'Ajouter un attribut alt à chaque image ; alt="" pour une image décorative.',
      verify: "Le scan ne trouve plus d'image sans attribut alt.",
    },
    en: {
      title: "Announced images",
      objective: "Establishes how many images carry no alt attribute.",
      consequence: "An image with no alt attribute is complete silence to a screen reader.",
      fix: 'Add an alt attribute to every image; alt="" for a decorative one.',
      verify: "The scan finds no image without an alt attribute.",
    },
    complexity: "low",
    risk: "medium",
    method: "Présence de l'attribut alt sur chaque balise img.",
    result: "« n sur m sans alt »",
    fixes: [{ stack: "HTML", code: '<img src="/photo.png" alt="Équipe sur le stand">' }],
  },
  {
    id: "image_alt_quality",
    module: "clean",
    fr: {
      title: "Qualité du texte alternatif",
      objective:
        "Établit si les textes alternatifs décrivent l'image ou ne sont que des noms de fichiers répétés.",
      consequence:
        "Un nom de fichier ou un libellé copié dix fois ne remplace pas une description : l'image reste invisible pour qui ne la voit pas.",
      fix: "Écrire un alt qui porte l'information de l'image, différent pour chaque image.",
      verify: "Le scan ne signale plus de nom de fichier ni de texte répété.",
    },
    en: {
      title: "Alternative text quality",
      objective:
        "Establishes whether alt texts describe the picture or are filenames and repeated labels.",
      consequence:
        "A filename or one label copied ten times is not a description: the picture stays invisible to anyone who cannot see it.",
      fix: "Write an alt that carries the image's information, different for each image.",
      verify: "The scan reports no filename-like or repeated alt text.",
    },
    complexity: "low",
    risk: "medium",
    method: "Détection des noms de fichiers et des textes répétés au moins trois fois.",
    result: "Nombre de textes problématiques",
    fixes: [{ stack: "HTML", code: '<img src="/team.jpg" alt="L\'équipe au salon Tech 2026">' }],
  },
  {
    id: "image_dimensions",
    module: "clean",
    fr: {
      title: "Dimensions déclarées des images",
      objective: "Établit combien d'images n'ont ni largeur ni hauteur déclarées.",
      consequence:
        "Sans dimensions, la page se réorganise pendant le chargement : le visiteur clique sur un bouton qui bouge.",
      fix: "Déclarer width et height (ou aspect-ratio en CSS) sur chaque image.",
      verify: "Le scan ne trouve plus d'image sans dimensions.",
    },
    en: {
      title: "Declared image dimensions",
      objective: "Establishes how many images declare neither width nor height.",
      consequence:
        "Without dimensions the page reflows while loading: a visitor clicks a button that moves.",
      fix: "Declare width and height (or a CSS aspect-ratio) on every image.",
      verify: "The scan finds no image without dimensions.",
    },
    complexity: "low",
    risk: "medium",
    method: "Attributs width/height des balises img.",
    result: "« n sur m sans dimensions »",
    fixes: [{ stack: "HTML", code: '<img src="/hero.webp" width="1200" height="630" alt="…">' }],
  },
  {
    id: "image_loading",
    module: "clean",
    fr: {
      title: "Chargement différé des images",
      objective: 'Établit combien d\'images manquent de loading="lazy".',
      consequence:
        "Charger toutes les images d'un coup retarde le texte que le visiteur est venu lire.",
      fix: 'Ajouter loading="lazy" aux images hors du premier écran.',
      verify: "Le scan montre la majorité des images en chargement différé.",
    },
    en: {
      title: "Lazy image loading",
      objective: 'Establishes how many images lack loading="lazy".',
      consequence: "Loading every image at once delays the text the visitor came for.",
      fix: 'Add loading="lazy" to images below the first screen.',
      verify: "The scan shows most images lazy-loaded.",
    },
    complexity: "low",
    risk: "low",
    method: "Attribut loading des balises img, pour les pages d'au moins quatre images.",
    result: "« n sur m sans lazy »",
    fixes: [{ stack: "HTML", code: '<img src="/card.png" loading="lazy" alt="…">' }],
  },
  {
    id: "image_reachable",
    module: "clean",
    fr: {
      title: "Images joignables",
      objective: "Établit combien d'images répondent réellement quand on les demande.",
      consequence: "Une image qui ne charge pas laisse un trou là où le contenu devrait être.",
      fix: "Corriger les URL, les permissions et les règles de hotlinking des images cassées.",
      verify: "Le scan ne trouve plus d'image en erreur HTTP.",
    },
    en: {
      title: "Reachable images",
      objective: "Establishes how many images actually answer when requested.",
      consequence: "An image that does not load leaves a hole where content should be.",
      fix: "Fix the URLs, permissions and hotlinking rules of broken images.",
      verify: "The scan finds no image in HTTP error.",
    },
    complexity: "medium",
    risk: "medium",
    method: "Requête sur chaque URL d'image, quand le scanner sonde les ressources.",
    result: "« n sur m en erreur »",
    fixes: [
      { stack: "HTML", code: "<!-- Servir l'image depuis le même origine ou un CDN autorisé -->" },
    ],
  },
  {
    id: "image_not_empty",
    module: "clean",
    fr: {
      title: "Images non vides",
      objective: "Établit si une image répond avec zéro octet.",
      consequence:
        "Une réponse vide est une image cassée que le serveur annonce pourtant comme réussie.",
      fix: "Renvoyer le fichier image réel et vérifier le pipeline de génération.",
      verify: "Le scan ne trouve plus de réponse d'image à zéro octet.",
    },
    en: {
      title: "Non-empty images",
      objective: "Establishes whether an image answers with zero bytes.",
      consequence: "An empty response is a broken picture the server still reports as successful.",
      fix: "Return the real image file and check the generation pipeline.",
      verify: "The scan finds no zero-byte image response.",
    },
    complexity: "medium",
    risk: "high",
    method: "Nombre d'octets renvoyés par l'URL de l'image.",
    result: "« n image(s) vides »",
    fixes: [
      { stack: "Nginx", code: "# Vérifier try_files et les permissions du répertoire d'images" },
    ],
  },
  {
    id: "image_tracking_pixels",
    module: "clean",
    fr: {
      title: "Pixels de suivi",
      objective: "Établit si une image fait 1 à 2 pixels.",
      consequence: "Une image invisible est souvent une balise qui transmet la visite à un tiers.",
      fix: "Retirer le pixel ou documenter la finalité et obtenir le consentement requis.",
      verify: "Le scan ne trouve plus d'image de 1 à 2 pixels.",
    },
    en: {
      title: "Tracking pixels",
      objective: "Establishes whether an image is 1–2 pixels.",
      consequence: "An invisible picture is often a beacon reporting the visitor to a third party.",
      fix: "Remove the pixel or document its purpose and obtain the required consent.",
      verify: "The scan finds no 1–2 pixel image.",
    },
    complexity: "medium",
    risk: "medium",
    method: "Dimensions lues dans l'en-tête du fichier image sondé.",
    result: "« n pixel(s) »",
    fixes: [{ stack: "HTML", code: "<!-- Supprimer l'img 1x1 et son script de suivi -->" }],
  },
  {
    id: "image_weight",
    module: "clean",
    fr: {
      title: "Poids des images",
      objective: "Établit combien d'images dépassent 500 ko.",
      consequence:
        "Une seule image trop lourde coûte plus que toute la page autour sur un réseau mobile.",
      fix: "Redimensionner, convertir en WebP/AVIF et servir la taille adaptée au viewport.",
      verify: "Le scan ne trouve plus d'image au-dessus de 500 ko.",
    },
    en: {
      title: "Image weight",
      objective: "Establishes how many images exceed 500 kB.",
      consequence:
        "One oversized picture costs more than the whole page around it on a mobile network.",
      fix: "Resize, convert to WebP/AVIF and serve the size the viewport needs.",
      verify: "The scan finds no image above 500 kB.",
    },
    complexity: "medium",
    risk: "medium",
    method: "Octets renvoyés par l'URL de l'image.",
    result: "« n image(s) au-dessus de 500 ko »",
    fixes: [
      {
        stack: "HTML",
        code: '<picture><source srcset="/hero.avif" type="image/avif"><img src="/hero.webp" alt="…"></picture>',
      },
    ],
  },
  {
    id: "image_content_type",
    module: "clean",
    fr: {
      title: "Type des images",
      objective: "Établit si une URL d'image répond avec un type qui n'est pas une image.",
      consequence:
        "Le navigateur demande une image et reçoit autre chose : elle ne peut pas s'afficher.",
      fix: "Corriger le Content-Type et l'URL de la ressource.",
      verify: "Le scan ne trouve plus d'URL d'image servant du HTML ou du JSON.",
    },
    en: {
      title: "Image content type",
      objective: "Establishes whether an image URL answers with a non-image type.",
      consequence: "The browser asks for an image and gets something else: it cannot render.",
      fix: "Fix the Content-Type and the resource URL.",
      verify: "The scan finds no image URL serving HTML or JSON.",
    },
    complexity: "low",
    risk: "medium",
    method: "En-tête Content-Type de la réponse de l'image.",
    result: "« n réponse(s) non-image »",
    fixes: [{ stack: "Nginx", code: "types { image/webp webp; image/avif avif; }" }],
  },

  // ------------------------------------------------------------------- FLOW
  {
    id: "journey_entry",
    module: "flow",
    fr: {
      title: "Point d'entrée du parcours",
      objective: "Établit si la page offre un lien vers un panier, une commande ou un paiement.",
      consequence:
        "Un parcours que personne ne peut commencer ne peut pas être vérifié : la vente dépend d'un lien que le visiteur doit deviner.",
      fix: "Exposer un lien visible vers le panier ou la commande depuis chaque page qui vend, avec un intitulé explicite.",
      verify: "Le scan trouve un lien dont l'URL contient cart, checkout, panier ou order.",
    },
    en: {
      title: "Journey entry point",
      objective: "Establishes whether the page offers a link to a cart, an order or a payment.",
      consequence:
        "A journey nobody can start cannot be verified: the sale depends on a link the visitor has to guess.",
      fix: "Expose a visible link to the cart or the order from every page that sells, with an explicit label.",
      verify: "The scan finds a link whose URL contains cart, checkout, panier or order.",
    },
    complexity: "low",
    risk: "high",
    method:
      "Recherche d'un lien `cart`, `panier`, `checkout`, `commande`, `order`, `basket`, `paiement`.",
    result: "URL du premier point d'entrée, ou « no checkout, cart or order link »",
    fixes: [
      { stack: "HTML", code: '<a href="/checkout">Finaliser la commande</a>' },
      { stack: "React", code: '<Link to="/cart">Voir le panier</Link>' },
    ],
  },
  {
    id: "journey_tls",
    module: "flow",
    fr: {
      title: "TLS du point d'entrée",
      objective: "Établit si l'URL du tunnel de commande est en https.",
      consequence:
        "Un paiement en http expose le numéro de carte ou de Mobile Money en transit, même si la page d'accueil est en https.",
      fix: "Servir le tunnel en https et faire pointer le lien de commande vers cette URL.",
      verify: "L'URL du point d'entrée commence par `https://`.",
    },
    en: {
      title: "Checkout TLS",
      objective: "Establishes whether the checkout URL is served over https.",
      consequence:
        "A payment over http exposes the card or Mobile Money number in transit, even when the landing page is https.",
      fix: "Serve the checkout over https and point the order link at that URL.",
      verify: "The entry-point URL starts with `https://`.",
    },
    complexity: "low",
    risk: "high",
    method: "Schéma de l'URL du point d'entrée détecté.",
    result: "https ou http, ou « no entry point found »",
    fixes: [
      {
        stack: "HTML",
        code: '<a href="https://shop.example.com/checkout">Finaliser la commande</a>',
      },
      { stack: "Nginx", code: "return 301 https://$host$request_uri;" },
    ],
  },
  {
    id: "payment_methods",
    module: "flow",
    fr: {
      title: "Moyens de paiement",
      objective: "Établit quels fournisseurs de paiement et quels moyens locaux la page référence.",
      consequence:
        "Les moyens proposés décident qui peut réellement acheter : une carte seule exclut une grande partie des acheteurs en Afrique de l'Ouest.",
      fix: "Ajouter le moyen local attendu par votre marché (Mobile Money, Wave, Orange Money) auprès du fournisseur déjà intégré.",
      verify: "Le scan nomme au moins un fournisseur ou un moyen local présent dans le HTML.",
    },
    en: {
      title: "Payment methods",
      objective: "Establishes which payment providers and local methods the page references.",
      consequence:
        "The methods offered decide who can actually buy: card-only checkout excludes much of West Africa's buyers.",
      fix: "Add the local method your market expects (Mobile Money, Wave, Orange Money) through the provider you already integrate.",
      verify: "The scan names at least one provider or local method found in the HTML.",
    },
    complexity: "high",
    risk: "medium",
    method: "Recherche des SDK et des mentions de fournisseurs dans le HTML.",
    result: "Liste des fournisseurs détectés, ou « none detected in the HTML »",
    fixes: [
      {
        stack: "Stripe",
        code: "stripe.confirmPayment({ elements, confirmParams: { return_url } })",
      },
      {
        stack: "Paystack",
        code: "const handler = PaystackPop.setup({ key: publicKey, email, amount });",
      },
      {
        stack: "FedaPay / Kkiapay",
        code: "// Widget hébergé : le montant et la devise viennent du serveur, jamais du client",
      },
    ],
  },
  {
    id: "journey_csrf",
    module: "flow",
    fr: {
      title: "Jeton de formulaire de commande",
      objective: "Établit si le formulaire de commande porte un jeton anti-rejeu.",
      consequence:
        "Sans jeton, un formulaire de commande peut être soumis depuis un autre site ou rejoué tel quel.",
      fix: "Ajouter un jeton CSRF au formulaire, vérifié côté serveur à chaque soumission.",
      verify:
        "Le HTML du formulaire de commande contient un champ `csrf`, `token`, `nonce` ou `_wpnonce`.",
    },
    en: {
      title: "Order form token",
      objective: "Establishes whether the order form carries an anti-replay token.",
      consequence:
        "Without a token, an order form can be submitted from another site, or replayed as is.",
      fix: "Add a CSRF token to the form and verify it server-side on every submission.",
      verify: "The checkout form's HTML contains a `csrf`, `token`, `nonce` or `_wpnonce` field.",
    },
    complexity: "medium",
    risk: "high",
    method: "Recherche d'un champ de jeton dans les formulaires de commande.",
    result: "Présence du jeton, ou « no token field in the checkout form »",
    fixes: [
      { stack: "Laravel", code: '@csrf\n<form method="POST" action="/checkout">' },
      { stack: "Django", code: '<form method="post">{% csrf_token %}</form>' },
      { stack: "PHP", code: '<input type="hidden" name="csrf" value="<?= $csrf ?>" />' },
      { stack: "WordPress", code: "<?php wp_nonce_field('checkout'); ?>" },
    ],
  },
  {
    id: "refund_path",
    module: "flow",
    fr: {
      title: "Chemin de remboursement",
      objective: "Établit si la page mentionne un remboursement, un retour ou une rétractation.",
      consequence:
        "Un client qui ne trouve pas comment être remboursé ouvre un litige, et un litige coûte plus cher qu'un remboursement.",
      fix: "Écrire la procédure de remboursement et de retour, et la rendre accessible depuis le tunnel et le pied de page.",
      verify: "Le scan trouve une mention de remboursement ou de retour dans la page.",
    },
    en: {
      title: "Refund path",
      objective: "Establishes whether the page mentions a refund, a return or a withdrawal.",
      consequence:
        "A customer who cannot find how to be refunded files a dispute, and a dispute costs more than a refund.",
      fix: "Write the refund and return procedure and make it reachable from the checkout and the footer.",
      verify: "The scan finds a refund or return mention on the page.",
    },
    complexity: "low",
    risk: "medium",
    method: "Recherche de `refund`, `remboursement`, `retour`, `returns`, `rétractation`.",
    result: "Mention trouvée, ou « no refund or returns path on this page »",
    fixes: [{ stack: "HTML", code: '<a href="/remboursements">Remboursements et retours</a>' }],
  },
  {
    id: "webhook_observability",
    module: "flow",
    fr: {
      title: "Webhooks de paiement",
      objective: "Établit si la livraison des webhooks est observable depuis l'extérieur.",
      consequence:
        "Un webhook non observé se perd en silence : la commande est payée chez le fournisseur et absente chez vous.",
      fix: "Exposer un point de réception qui journalise chaque notification, la signature reçue et le résultat du traitement.",
      verify:
        "Un webhook de test envoyé par le fournisseur apparaît dans les journaux avec son statut.",
    },
    en: {
      title: "Payment webhooks",
      objective: "Establishes whether webhook delivery is observable from outside.",
      consequence:
        "An unobserved webhook is lost silently: the order is paid at the provider and missing on your side.",
      fix: "Expose a receiving endpoint that logs each notification, the signature received and the processing result.",
      verify: "A test webhook sent by the provider appears in the logs with its status.",
    },
    complexity: "medium",
    risk: "high",
    method: "Non observable depuis une page : exige un point de terminaison côté produit.",
    result: "Toujours `SKIPPED` en scan de page, avec la raison",
    fixes: [
      {
        stack: "Stripe",
        code: "const event = stripe.webhooks.constructEvent(rawBody, sig, endpointSecret);",
      },
      {
        stack: "Paystack",
        code: "if (!crypto.timingSafeEqual(hmac(body), header)) return res.sendStatus(401);",
      },
    ],
  },
  {
    id: "journey_reachable",
    module: "flow",
    fr: {
      title: "Joignabilité du tunnel",
      objective: "Établit si l'URL du tunnel de commande répond réellement, et avec quel statut.",
      consequence:
        "Un lien de paiement qui renvoie 404 ou 500 arrête la vente au moment où le client a décidé d'acheter.",
      fix: "Corriger l'URL ou la route du tunnel, et surveiller son statut en continu.",
      verify:
        "Une requête sur l'URL du tunnel renvoie 200, et le scan la rapporte comme joignable.",
    },
    en: {
      title: "Checkout reachability",
      objective: "Establishes whether the checkout URL actually answers, and with which status.",
      consequence:
        "A payment link returning 404 or 500 stops the sale exactly when the customer decided to buy.",
      fix: "Fix the checkout URL or route, and monitor its status continuously.",
      verify: "A request to the checkout URL returns 200, and the scan reports it as reachable.",
    },
    complexity: "low",
    risk: "high",
    method: "Requête sur l'URL du point d'entrée détecté.",
    result: "Code de statut obtenu",
    fixes: [
      { stack: "Nginx", code: "location /checkout { try_files $uri /index.html; }" },
      { stack: "Next.js", code: "// app/checkout/page.tsx doit exister pour la route /checkout" },
    ],
  },

  // ------------------------------------------------------------------ WORLD
  {
    id: "declared_locale",
    module: "world",
    fr: {
      title: "Locale déclarée",
      objective: "Établit la langue déclarée par la page et sa longueur.",
      consequence:
        "La locale déclarée décide des formats de date, de nombre et de la traduction appliquée par le navigateur.",
      fix: "Déclarer la langue réellement servie, avec un code complet (`fr-FR`, `pt-BR`) quand le pays change le format.",
      verify:
        "L'attribut `lang` vaut au moins deux caractères et correspond à la langue du contenu.",
    },
    en: {
      title: "Declared locale",
      objective: "Establishes the declared language of the page and its length.",
      consequence:
        "The declared locale decides date and number formats and the translation the browser applies.",
      fix: "Declare the language actually served, with a full code (`fr-FR`, `pt-BR`) when the country changes the format.",
      verify:
        "The `lang` attribute has at least two characters and matches the content's language.",
    },
    complexity: "low",
    risk: "medium",
    method: "Attribut `lang` de l'élément `html`.",
    result: "Code de langue, ou « no lang attribute »",
    fixes: [
      { stack: "HTML", code: '<html lang="fr-FR">' },
      { stack: "Next.js", code: "// app/[locale]/layout.tsx\n<html lang={locale}>" },
    ],
  },
  {
    id: "charset",
    module: "world",
    fr: {
      title: "Jeu de caractères",
      objective: "Établit si la page déclare utf-8, par balise ou par en-tête.",
      consequence:
        "Sans utf-8 déclaré, les accents et les écritures non latines deviennent des caractères de remplacement illisibles.",
      fix: 'Déclarer `charset=utf-8` dans le `Content-Type` et `<meta charset="utf-8">` en tête de document.',
      verify: "`curl -sI` montre `charset=utf-8`, et le HTML contient la balise `meta charset`.",
    },
    en: {
      title: "Character set",
      objective: "Establishes whether the page declares utf-8, by tag or by header.",
      consequence:
        "Without utf-8 declared, accents and non-Latin scripts turn into unreadable replacement characters.",
      fix: 'Declare `charset=utf-8` in `Content-Type` and `<meta charset="utf-8">` at the top of the document.',
      verify: "`curl -sI` shows `charset=utf-8`, and the HTML contains the `meta charset` tag.",
    },
    complexity: "low",
    risk: "high",
    method: "Balise `meta charset` et en-tête `content-type`.",
    result: "Valeur de l'en-tête `content-type`",
    fixes: [
      { stack: "HTML", code: '<meta charset="utf-8" />' },
      {
        stack: "Nginx",
        code: "charset utf-8;\ncharset_types text/html text/css application/javascript;",
      },
      { stack: "PHP", code: 'header("Content-Type: text/html; charset=utf-8");' },
    ],
  },
  {
    id: "language_meta",
    module: "world",
    fr: {
      title: "Déclaration de langue secondaire",
      objective: "Établit si une balise `content-language` contredit la langue déclarée.",
      consequence:
        "Deux déclarations qui se contredisent laissent le navigateur et le moteur de recherche choisir ; l'un des deux se trompe.",
      fix: "Supprimer `meta http-equiv=content-language`, obsolète, et garder le seul attribut `lang`.",
      verify: "Le HTML ne contient plus de balise `content-language`.",
    },
    en: {
      title: "Secondary language declaration",
      objective: "Establishes whether a `content-language` tag contradicts the declared language.",
      consequence:
        "Two contradicting declarations let the browser and the search engine choose; one of them gets it wrong.",
      fix: "Remove the obsolete `meta http-equiv=content-language` and keep the single `lang` attribute.",
      verify: "The HTML no longer contains a `content-language` tag.",
    },
    complexity: "low",
    risk: "low",
    method: "Balise `meta[http-equiv=content-language]`.",
    result: "Valeur de la balise, ou « absent »",
    fixes: [
      {
        stack: "HTML",
        code: '<html lang="fr">  <!-- supprimer <meta http-equiv="content-language" content="en"> -->',
      },
    ],
  },
  {
    id: "hreflang",
    module: "world",
    fr: {
      title: "Versions linguistiques (hreflang)",
      objective: "Établit si la page déclare ses versions en d'autres langues.",
      consequence:
        "Sans `hreflang`, un moteur de recherche envoie un visiteur de Montréal vers la version française de Paris, ou l'inverse.",
      fix: 'Déclarer chaque version avec `<link rel="alternate" hreflang="…">`, y compris une version `x-default`.',
      verify: "Le HTML contient un lien `alternate` par version linguistique.",
    },
    en: {
      title: "Language versions (hreflang)",
      objective: "Establishes whether the page declares its versions in other languages.",
      consequence:
        "Without `hreflang`, a search engine sends a Montréal visitor to the Paris French version, or the other way round.",
      fix: 'Declare each version with `<link rel="alternate" hreflang="…">`, including an `x-default` version.',
      verify: "The HTML contains one `alternate` link per language version.",
    },
    complexity: "medium",
    risk: "low",
    method: "Liens `rel=alternate` du document.",
    result: "Nombre de liens alternates, ou « none declared »",
    fixes: [
      {
        stack: "HTML",
        code: '<link rel="alternate" hreflang="fr-CA" href="https://example.com/fr-ca" />\n<link rel="alternate" hreflang="x-default" href="https://example.com/" />',
      },
      {
        stack: "Next.js",
        code: 'export const metadata = { alternates: { languages: { "fr-CA": "/fr-ca", "x-default": "/" } } };',
      },
    ],
  },
  {
    id: "rtl_support",
    module: "world",
    fr: {
      title: "Sens d'écriture",
      objective: "Établit si un sens de lecture (`dir`) est déclaré.",
      consequence:
        "L'arabe et l'hébreu se lisent de droite à gauche : sans `dir`, la mise en page entière est miroir à l'envers.",
      fix: 'Poser `dir="rtl"` sur l\'élément racine des pages en écriture droite-à-gauche, et `dir="auto"` sur les champs mixtes.',
      verify: 'Le HTML contient `dir="rtl"` ou `dir="auto"` sur les pages concernées.',
    },
    en: {
      title: "Text direction",
      objective: "Establishes whether a reading direction (`dir`) is declared.",
      consequence:
        "Arabic and Hebrew read right to left: without `dir`, the whole layout mirrors the wrong way.",
      fix: 'Set `dir="rtl"` on the root element of right-to-left pages, and `dir="auto"` on mixed-direction fields.',
      verify: 'The HTML contains `dir="rtl"` or `dir="auto"` on the pages concerned.',
    },
    complexity: "medium",
    risk: "medium",
    method: "Attribut `dir` de l'élément racine.",
    result: "« rtl declared » ou « no direction declared »",
    fixes: [
      { stack: "HTML", code: '<html lang="ar" dir="rtl">' },
      {
        stack: "CSS",
        code: "/* Utiliser les propriétés logiques : margin-inline-start, padding-inline-end */",
      },
    ],
  },
  {
    id: "ambiguous_dates",
    module: "world",
    fr: {
      title: "Dates ambiguës",
      objective: "Établit si le texte contient des dates au format numérique ambigu.",
      consequence:
        "`12/31/2024` est une erreur pour la plupart des lecteurs, et `31/12/2024` pour un lecteur américain ; une échéance mal lue est une échéance manquée.",
      fix: "Écrire le mois en lettres ou utiliser un format explicite (`2024-12-31`), et formater les dates avec l'API d'internationalisation.",
      verify: "Le scan ne trouve plus de motif `jj/mm/aaaa` ni `jj.mm.aaaa` dans le texte visible.",
    },
    en: {
      title: "Ambiguous dates",
      objective: "Establishes whether the text contains numerically ambiguous dates.",
      consequence:
        "`12/31/2024` reads as an error to most readers, and `31/12/2024` to an American one; a misread deadline is a missed deadline.",
      fix: "Write the month in letters or use an explicit format (`2024-12-31`), and format dates through the internationalisation API.",
      verify:
        "The scan no longer finds a `dd/mm/yyyy` or `dd.mm.yyyy` pattern in the visible text.",
    },
    complexity: "low",
    risk: "medium",
    method: "Motifs `jj/mm/aaaa` et `jj.mm.aaaa` dans le texte visible.",
    result: "Jusqu'à six dates trouvées, ou « none found »",
    fixes: [
      {
        stack: "JavaScript",
        code: 'new Intl.DateTimeFormat("fr-FR", { dateStyle: "long" }).format(date);',
      },
      {
        stack: "PHP",
        code: "IntlDateFormatter::formatObject($date, IntlDateFormatter::LONG, 'fr_FR');",
      },
      {
        stack: "Python",
        code: "from babel.dates import format_date\nformat_date(date, format='long', locale='fr_FR')",
      },
    ],
  },
  {
    id: "price_format",
    module: "world",
    fr: {
      title: "Format des prix",
      objective: "Établit combien de conventions de prix différentes cohabitent dans le texte.",
      consequence:
        "Deux conventions sur une page (virgule et point décimal, devise avant et après) signifient qu'une des deux est fausse pour ce lecteur.",
      fix: "Formater chaque montant avec la locale de la page et une devise explicite, via une fonction unique.",
      verify: "Le scan ne trouve plus qu'une seule convention de prix sur la page.",
    },
    en: {
      title: "Price format",
      objective: "Establishes how many different price conventions coexist in the text.",
      consequence:
        "Two conventions on one page (comma and decimal point, currency before and after) means one of them is wrong for that reader.",
      fix: "Format every amount with the page's locale and an explicit currency, through a single function.",
      verify: "The scan finds only one price convention on the page.",
    },
    complexity: "low",
    risk: "medium",
    method: "Détection des conventions de prix (symbole, position, séparateur).",
    result: "Liste des conventions trouvées, ou « no price pattern »",
    fixes: [
      {
        stack: "JavaScript",
        code: 'new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(24.5);',
      },
      {
        stack: "PHP",
        code: "NumberFormatter::create('fr_FR', NumberFormatter::CURRENCY)->formatCurrency(24.5, 'EUR');",
      },
      {
        stack: "Laravel",
        code: "// Utiliser moneyphp/money et un formateur unique, pas number_format()",
      },
    ],
  },
  {
    id: "input_hints",
    module: "world",
    fr: {
      title: "Indications de saisie",
      objective: "Établit combien de champs déclarent un type `tel` ou un `autocomplete`.",
      consequence:
        "Sans `inputmode` ni `autocomplete`, un utilisateur ouest-africain reçoit un clavier alphabétique pour un numéro et doit tout taper.",
      fix: 'Déclarer `type="tel"` et `autocomplete="tel-national"` pour les numéros, `autocomplete="one-time-code"` pour les codes.',
      verify: "Le scan compte au moins un champ `tel` ou un champ avec `autocomplete`.",
    },
    en: {
      title: "Input hints",
      objective: "Establishes how many fields declare a `tel` type or an `autocomplete`.",
      consequence:
        "Without `inputmode` or `autocomplete`, a West African user gets a letter keyboard for a phone number and types it all.",
      fix: 'Declare `type="tel"` and `autocomplete="tel-national"` for numbers, `autocomplete="one-time-code"` for codes.',
      verify: "The scan counts at least one `tel` field or one field with `autocomplete`.",
    },
    complexity: "low",
    risk: "medium",
    method: "Compte des champs `type=tel` et des champs portant `autocomplete`.",
    result: "« n tel, m with autocomplete »",
    fixes: [
      {
        stack: "HTML",
        code: '<input type="tel" inputmode="tel" autocomplete="tel-national" name="phone" />',
      },
      { stack: "React", code: '<input type="tel" inputMode="tel" autoComplete="tel-national" />' },
    ],
  },
  {
    id: "translation_targets",
    module: "world",
    fr: {
      title: "Accès aux langues",
      objective:
        "Établit si une page qui existe en plusieurs langues rend le changement de langue visible.",
      consequence:
        "Un sélecteur de langue enfoui ou absent laisse un visiteur devant une page qu'il ne lit pas, et il repart.",
      fix: "Rendre le sélecteur de langue visible depuis l'en-tête de chaque page, avec le nom de chaque langue dans sa propre langue.",
      verify:
        "Le scan trouve une mention `translate`, `traduire` ou un `lang-switch` dans le texte.",
    },
    en: {
      title: "Language access",
      objective: "Establishes whether a multi-language page makes switching language visible.",
      consequence:
        "A buried or missing language selector leaves a visitor on a page they cannot read, and they leave.",
      fix: "Make the language selector visible in the header of every page, naming each language in its own language.",
      verify: "The scan finds a `translate`, `traduire` mention or a `lang-switch` in the text.",
    },
    complexity: "medium",
    risk: "low",
    method: "Recherche d'une affordance de changement de langue dans le texte.",
    result: "Affordance trouvée, ou « none found »",
    fixes: [
      {
        stack: "HTML",
        code: '<select aria-label="Langue" onchange="location=this.value"><option value="/fr">Français</option><option value="/en">English</option></select>',
      },
      { stack: "React", code: '<button onClick={() => setLocale("en")}>English</button>' },
    ],
  },

  // ------------------------------------------------------------------- EXIT
  {
    id: "export_affordances",
    module: "exit",
    fr: {
      title: "Ce que le client peut emporter",
      objective: "Établit si la page offre un fichier téléchargeable (CSV, JSON, PDF, ZIP).",
      consequence:
        "Ce qu'un client peut exporter est ce qu'il garde en quittant : sans export, il reste prisonnier de vos données.",
      fix: "Offrir un export complet du compte, au format ouvert, sans passer par le support.",
      verify: "Le scan trouve au moins un lien de téléchargement d'un format ouvert.",
    },
    en: {
      title: "What the customer can take",
      objective: "Establishes whether the page offers a downloadable file (CSV, JSON, PDF, ZIP).",
      consequence:
        "What a customer can export is what they keep when they leave: with no export, they are locked into your data.",
      fix: "Offer a complete export of the account, in an open format, without going through support.",
      verify: "The scan finds at least one download link to an open format.",
    },
    complexity: "medium",
    risk: "medium",
    method: "Liens portant `download` ou pointant vers un format de fichier.",
    result: "Nombre d'artefacts téléchargeables, ou « none offered on this page »",
    fixes: [
      { stack: "HTML", code: '<a href="/export.csv" download>Exporter mes données (CSV)</a>' },
      {
        stack: "Node.js / Express",
        code: 'res.setHeader("Content-Disposition", "attachment; filename=export.json");\nres.json(payload);',
      },
    ],
  },
  {
    id: "structured_data",
    module: "exit",
    fr: {
      title: "Données structurées",
      objective: "Établit combien de blocs JSON-LD parsent réellement.",
      consequence:
        "Une donnée structurée qui ne parse pas est une donnée que personne ne peut importer ni indexer.",
      fix: "Émettre un JSON-LD valide par page (produit, organisation, fil d'Ariane) et le valider avant mise en ligne.",
      verify:
        "Chaque bloc `application/ld+json` parse, et le validateur de schéma structuré ne signale plus d'erreur.",
    },
    en: {
      title: "Structured data",
      objective: "Establishes how many JSON-LD blocks actually parse.",
      consequence: "Structured data that does not parse is data nobody can import or index.",
      fix: "Emit valid JSON-LD per page (product, organisation, breadcrumb) and validate it before shipping.",
      verify:
        "Every `application/ld+json` block parses, and the structured-data validator reports no error.",
    },
    complexity: "medium",
    risk: "medium",
    method: "Parsing des blocs `application/ld+json`.",
    result: "« n of m JSON-LD block(s) parse », ou « no JSON-LD block »",
    fixes: [
      {
        stack: "HTML",
        code: '<script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization","name":"Acme"}</script>',
      },
    ],
  },
  {
    id: "api_surface",
    module: "exit",
    fr: {
      title: "Surface d'API",
      objective: "Établit si une API exportable est documentée.",
      consequence:
        "Un produit exportable par API ne peut pas être jugé depuis un rendu HTML ; sans documentation, l'intégration se fait au hasard.",
      fix: "Publier la description des points d'accès (OpenAPI) et un exemple de récupération complète des données.",
      verify:
        "Une requête authentifiée sur le point d'accès de documentation renvoie une description lisible par machine.",
    },
    en: {
      title: "API surface",
      objective: "Establishes whether an exportable API is documented.",
      consequence:
        "A product exportable through an API cannot be judged from rendered HTML; with no documentation, integration happens by guesswork.",
      fix: "Publish the endpoint description (OpenAPI) and a complete data-retrieval example.",
      verify:
        "An authenticated request to the documentation endpoint returns a machine-readable description.",
    },
    complexity: "high",
    risk: "low",
    method:
      "Lecture des références `/api/` dans le HTML ; la documentation complète exige un test actif.",
    result: "« no API endpoint exposed in the HTML », ou le nombre de points d'accès visibles",
    fixes: [
      { stack: "OpenAPI", code: "openapi: 3.1.0\ninfo:\n  title: Acme API\n  version: 1.0.0" },
      { stack: "Express", code: 'app.get("/api-docs", swaggerUi.serve, swaggerUi.setup(spec));' },
    ],
  },
  {
    id: "print_styles",
    module: "exit",
    fr: {
      title: "Styles d'impression",
      objective: "Établit si une feuille ou une règle d'impression existe.",
      consequence:
        "Factures et reçus s'impriment : sans règle d'impression, la navigation et les boutons mangent la page et le papier.",
      fix: "Ajouter un bloc `@media print` qui masque la navigation et les actions, et garde le contenu utile lisible en noir.",
      verify: "L'aperçu d'impression du navigateur montre le contenu sans navigation.",
    },
    en: {
      title: "Print styles",
      objective: "Establishes whether a print stylesheet or rule exists.",
      consequence:
        "Invoices and receipts get printed: with no print rule, navigation and buttons eat the page and the paper.",
      fix: "Add an `@media print` block that hides navigation and actions, and keeps the useful content readable in black.",
      verify: "The browser's print preview shows the content without navigation.",
    },
    complexity: "low",
    risk: "low",
    method: "Recherche d'une règle `@media print`.",
    result: "« print stylesheet present » ou « not detected in the HTML »",
    fixes: [
      {
        stack: "CSS",
        code: "@media print {\n  nav, .actions { display: none; }\n  body { color: #000; background: #fff; }\n}",
      },
    ],
  },
  // ------------------------------------------------------- SITE-LEVEL CONTROLS
  //
  // These cannot be answered by one request: they compare pages with each other, or they
  // follow what the site declares. They are reported by a crawl, grouped in the module whose
  // question they answer, and explained like every other control.
  {
    id: "broken_links",
    module: "flow",
    fr: {
      title: "Liens cassés",
      objective: "Établit combien de pages atteintes depuis l'accueil répondent une erreur.",
      consequence:
        "Un lien en 404 ou 500 est un client qui repart, et un moteur de recherche qui cesse de suivre le reste du site.",
      fix: "Corriger ou retirer chaque lien listé : la page existe-t-elle encore, ou faut-il une redirection 301 vers son nouvel emplacement ?",
      verify:
        "Le crawl suivant ne trouve plus aucune page en erreur, et les liens listés répondent 200.",
    },
    en: {
      title: "Broken links",
      objective: "Establishes how many pages reached from the entry point answer an error.",
      consequence:
        "A 404 or 500 is a customer who leaves, and a crawler that stops following the rest of the site.",
      fix: "Fix or remove each listed link: does the page still exist, or does it need a 301 to its new location?",
      verify: "The next crawl finds no erroring page, and every listed link answers 200.",
    },
    complexity: "low",
    risk: "high",
    method: "Crawl des liens internes, statut de chaque page visitée.",
    result: "Nombre de pages en erreur, avec leurs URL",
    fixes: [
      { stack: "Nginx", code: "location /ancien-chemin { return 301 /nouveau-chemin; }" },
      {
        stack: "Next.js",
        code: '// next.config.js\nasync redirects() { return [{ source: "/ancien", destination: "/nouveau", permanent: true }]; }',
      },
      { stack: "HTML", code: '<a href="/nouveau-chemin">Intitulé exact de la destination</a>' },
    ],
  },
  {
    id: "redirects",
    module: "clean",
    fr: {
      title: "Redirections à l'arrivée",
      objective: "Établit combien de pages changent d'adresse avant de répondre.",
      consequence:
        "Chaque redirection coûte un aller-retour ; une chaîne en coûte plusieurs et masque l'adresse canonique d'une page.",
      fix: "Faire pointer les liens internes directement vers l'URL finale, et garder une seule redirection par ancienne adresse.",
      verify:
        "Le crawl ne rapporte plus qu'une minorité de pages redirigées, et les liens internes visent l'URL finale.",
    },
    en: {
      title: "Redirecting pages",
      objective: "Establishes how many pages change address before answering.",
      consequence:
        "Every redirect costs a round trip; a chain costs several and hides a page's canonical address.",
      fix: "Point internal links straight at the final URL, and keep one redirect per old address.",
      verify:
        "The crawl reports only a minority of redirected pages, and internal links target the final URL.",
    },
    complexity: "low",
    risk: "low",
    method: "Comparaison entre l'URL demandée et l'URL finale de chaque page.",
    result: "Nombre de pages redirigées, avec la cible",
    fixes: [
      { stack: "HTML", code: '<a href="https://site.example/nouvelle-url">…</a>' },
      { stack: "Nginx", code: "return 301 https://$host/nouvelle-url;" },
    ],
  },
  {
    id: "duplicate_titles",
    module: "clean",
    fr: {
      title: "Titres dupliqués",
      objective: "Établit combien de pages partagent le même titre.",
      consequence:
        "Deux pages au même titre sont deux pages que le client ne distingue pas dans ses onglets, et que le moteur de recherche confond.",
      fix: "Rendre chaque titre unique en y ajoutant ce que la page a de propre : la section, le produit, la ville.",
      verify: "Le crawl ne signale plus deux pages au même titre.",
    },
    en: {
      title: "Duplicate titles",
      objective: "Establishes how many pages share one title.",
      consequence:
        "Two pages with one title are two pages a customer cannot tell apart in tabs, and a search engine conflates.",
      fix: "Make each title unique by adding what the page is about: the section, the product, the city.",
      verify: "The crawl no longer reports two pages with one title.",
    },
    complexity: "low",
    risk: "medium",
    method: "Comparaison des balises `title` des pages lues.",
    result: "Titres en double, avec les pages concernées",
    fixes: [
      {
        stack: "Next.js",
        code: 'export const metadata = { title: "Facturation — " + customerName };',
      },
      { stack: "PHP", code: "$title = 'Commandes — ' . $customer['name'];" },
    ],
  },
  {
    id: "missing_titles",
    module: "clean",
    fr: {
      title: "Pages sans titre",
      objective: "Établit combien de pages n'ont aucune balise `title`.",
      consequence:
        "Une page sans titre n'a pas de nom : l'onglet affiche l'URL, le favori aussi, et le résultat de recherche est inventé.",
      fix: "Ajouter un `title` propre à chaque page, qui commence par ce que la page contient et finit par le nom du produit.",
      verify: "Chaque page lue porte une balise `title` non vide.",
    },
    en: {
      title: "Pages without a title",
      objective: "Establishes how many pages carry no `title` tag.",
      consequence:
        "A page with no title has no name: the tab shows the URL, so does the bookmark, and the search result is invented.",
      fix: "Add a title specific to each page, starting with what the page holds and ending with the product name.",
      verify: "Every page read carries a non-empty `title`.",
    },
    complexity: "low",
    risk: "medium",
    method: "Présence de `<title>` sur chaque page lue.",
    result: "Nombre de pages sans titre",
    fixes: [
      { stack: "HTML", code: "<title>Commandes — Acme</title>" },
      { stack: "Laravel", code: "@section('title', 'Commandes — Acme')" },
    ],
  },
  {
    id: "heavy_pages",
    module: "clean",
    fr: {
      title: "Pages lourdes",
      objective: "Établit combien de pages dépassent 400 ko de HTML seul.",
      consequence:
        "Le HTML doit arriver avant que quoi que ce soit s'affiche ; sur un réseau mobile, la page lourde est une page qu'on quitte.",
      fix: "Paginer les listes longues, sortir le contenu répété du document, et compresser la réponse en brotli ou gzip.",
      verify: "Le crawl ne trouve plus de page au-dessus du seuil.",
    },
    en: {
      title: "Heavy pages",
      objective: "Establishes how many pages exceed 400 kB of HTML alone.",
      consequence:
        "The HTML has to arrive before anything is drawn; on a mobile network a heavy page is a page people leave.",
      fix: "Paginate long lists, move repeated content out of the document, and compress the response with brotli or gzip.",
      verify: "The crawl finds no page above the threshold.",
    },
    complexity: "medium",
    risk: "medium",
    method: "Taille du corps HTML de chaque page lue.",
    result: "Nombre de pages au-dessus du seuil, avec la plus lourde",
    fixes: [
      {
        stack: "Nginx",
        code: "gzip on;\ngzip_types text/html application/json application/javascript;",
      },
      { stack: "Next.js", code: "// Pagination serveur : searchParams.page → LIMIT/OFFSET" },
    ],
  },
  {
    id: "slow_pages",
    module: "clean",
    fr: {
      title: "Pages lentes",
      objective: "Établit combien de pages mettent plus de 1,5 s à répondre.",
      consequence:
        "Le temps serveur est le plancher de la vitesse perçue : au-dessus, aucun raffinement côté navigateur ne compense.",
      fix: "Mesurer la requête lente dans les journaux, ajouter l'index qui manque, puis mettre en cache ce qui ne change pas par requête.",
      verify: "Le crawl suivant montre toutes les pages sous le seuil.",
    },
    en: {
      title: "Slow pages",
      objective: "Establishes how many pages take more than 1.5 s to answer.",
      consequence:
        "Server time is the floor of perceived speed: above it, no browser-side refinement compensates.",
      fix: "Find the slow query in the logs, add the missing index, then cache what does not change per request.",
      verify: "The next crawl shows every page under the threshold.",
    },
    complexity: "medium",
    risk: "medium",
    method: "Durée de chaque requête de page, mesurée par le crawl.",
    result: "Nombre de pages lentes, avec la plus lente",
    fixes: [
      {
        stack: "SQL",
        code: "EXPLAIN ANALYZE SELECT * FROM orders WHERE customer_id = $1 ORDER BY created_at DESC LIMIT 20;\nCREATE INDEX ON orders (customer_id, created_at DESC);",
      },
      {
        stack: "Nginx",
        code: "proxy_cache_path /var/cache/nginx levels=1:2 keys_zone=app:10m;\nproxy_cache app;",
      },
    ],
  },
  {
    id: "pages_without_tls",
    module: "fail",
    fr: {
      title: "Pages servies en http",
      objective: "Établit combien de pages lues ne sont pas en https.",
      consequence:
        "Une seule page en http suffit à exposer un cookie de session ou un mot de passe saisi dessus.",
      fix: "Rediriger tout http vers https en 301, pages internes comprises, sous-domaines inclus.",
      verify: "Aucune page du crawl ne répond en http.",
    },
    en: {
      title: "Pages served over http",
      objective: "Establishes how many pages read are not over https.",
      consequence:
        "One page over http is enough to expose a session cookie or a password typed on it.",
      fix: "Redirect every http request to https with a 301, internal pages and subdomains included.",
      verify: "No page of the crawl answers over http.",
    },
    complexity: "low",
    risk: "high",
    method: "Schéma de chaque URL de page lue et de son URL finale.",
    result: "Nombre de pages en http, avec leurs URL",
    fixes: [
      { stack: "Nginx", code: "server { listen 80; return 301 https://$host$request_uri; }" },
      { stack: "Apache", code: "Redirect permanent / https://site.example/" },
    ],
  },
  {
    id: "pages_without_hsts",
    module: "fail",
    fr: {
      title: "Pages sans HSTS",
      objective: "Établit combien de pages lues n'envoient pas `Strict-Transport-Security`.",
      consequence:
        "HSTS vaut par réponse : une page qui ne l'envoie pas rouvre la dégradation que les autres ont fermée.",
      fix: "Envoyer l'en-tête sur toutes les réponses https, au niveau du serveur et non d'une seule route.",
      verify: "Chaque page du crawl envoie HSTS avec un max-age non nul.",
    },
    en: {
      title: "Pages without HSTS",
      objective: "Establishes how many pages read do not send `Strict-Transport-Security`.",
      consequence:
        "HSTS is per response: one page that omits it reopens the downgrade the others closed.",
      fix: "Send the header on every https response, at the server level rather than in one route.",
      verify: "Every crawled page sends HSTS with a non-zero max-age.",
    },
    complexity: "low",
    risk: "medium",
    method: "En-tête `strict-transport-security` de chaque page lue.",
    result: "Nombre de pages sans HSTS",
    fixes: [
      {
        stack: "Nginx",
        code: 'add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;',
      },
      {
        stack: "Apache",
        code: 'Header always set Strict-Transport-Security "max-age=31536000; includeSubDomains"',
      },
    ],
  },
  {
    id: "source_maps_exposed",
    module: "fail",
    fr: {
      title: "Source maps publiés",
      objective: "Établit si les pages référencent des fichiers `.map`.",
      consequence:
        "Une source map publiée rend votre code d'origine à quiconque ouvre les outils du navigateur, commentaires compris.",
      fix: "Ne pas publier les `.map` en production, ou les servir derrière l'authentification et les retirer du build déployé.",
      verify:
        "Aucune page ne référence de `.map`, et une requête directe sur un `.map` répond 404.",
    },
    en: {
      title: "Published source maps",
      objective: "Establishes whether pages reference `.map` files.",
      consequence:
        "A published source map hands your original code, comments included, to anyone who opens devtools.",
      fix: "Do not ship `.map` files in production, or serve them behind authentication and strip them from the deployed build.",
      verify: "No page references a `.map`, and a direct request for one answers 404.",
    },
    complexity: "low",
    risk: "low",
    method: "Recherche de références `.map` dans les actifs des pages lues.",
    result: "Nombre de source maps référencées",
    fixes: [
      {
        stack: "Vite",
        code: "// vite.config.ts — jamais 'inline' ni 'hidden' en production\nexport default { build: { sourcemap: false } };",
      },
      { stack: "webpack", code: "module.exports = { devtool: false };" },
    ],
  },
  {
    id: "mixed_content_site",
    module: "fail",
    fr: {
      title: "Ressources en http sur le site",
      objective: "Établit combien d'actifs (scripts, styles, images) sont chargés en http.",
      consequence:
        "Un script servi en http est bloqué par le navigateur, ou exécuté sans la protection de la page : c'est une porte d'entrée.",
      fix: "Référencer chaque actif en https, y compris les polices et les bibliothèques tierces.",
      verify: "Aucune page du crawl ne référence d'actif en http.",
    },
    en: {
      title: "Assets loaded over http",
      objective: "Establishes how many assets (scripts, styles, images) load over http.",
      consequence:
        "A script served over http is blocked by the browser, or executed without the page's protection: an entry point.",
      fix: "Reference every asset over https, fonts and third-party libraries included.",
      verify: "No crawled page references an http asset.",
    },
    complexity: "low",
    risk: "high",
    method: "Schéma des actifs référencés par chaque page lue.",
    result: "Nombre d'actifs en http, avec leurs URL",
    fixes: [
      { stack: "HTML", code: '<script src="https://cdn.example.com/lib.js"></script>' },
      {
        stack: "Nginx",
        code: 'add_header Content-Security-Policy "upgrade-insecure-requests" always;',
      },
    ],
  },
  {
    id: "sitemap",
    module: "exit",
    fr: {
      title: "Sitemap",
      objective: "Établit si `sitemap.xml` existe à la racine et combien d'URL il déclare.",
      consequence:
        "Sans sitemap, les pages qu'aucun lien n'atteint restent invisibles pour un moteur de recherche comme pour un export.",
      fix: "Générer un `sitemap.xml` à jour et le déclarer dans `robots.txt` avec une ligne `Sitemap:`.",
      verify: "`/sitemap.xml` répond 200 et liste les pages publiées.",
    },
    en: {
      title: "Sitemap",
      objective:
        "Establishes whether `sitemap.xml` exists at the root, and how many URLs it declares.",
      consequence:
        "Without a sitemap, pages no link reaches stay invisible to a search engine and to an export.",
      fix: "Generate an up-to-date `sitemap.xml` and declare it in `robots.txt` with a `Sitemap:` line.",
      verify: "`/sitemap.xml` answers 200 and lists the published pages.",
    },
    complexity: "low",
    risk: "low",
    method: "Requête sur `/sitemap.xml` et comptage des `<loc>`.",
    result: "Présence et nombre d'URL déclarées",
    fixes: [
      { stack: "robots.txt", code: "Sitemap: https://site.example/sitemap.xml" },
      {
        stack: "Next.js",
        code: '// app/sitemap.ts\nexport default function sitemap() { return [{ url: "https://site.example/", lastModified: new Date() }]; }',
      },
    ],
  },
  {
    id: "robots",
    module: "exit",
    fr: {
      title: "robots.txt",
      objective: "Établit si `robots.txt` existe et quels chemins il interdit.",
      consequence:
        "Sans `robots.txt`, la politique de lecture est laissée à l'interprétation de chaque robot, y compris des indésirables.",
      fix: "Publier un `robots.txt` explicite : ce qui est ouvert, ce qui est fermé, et l'adresse du sitemap.",
      verify: "`/robots.txt` répond 200 et contient les règles attendues.",
    },
    en: {
      title: "robots.txt",
      objective: "Establishes whether `robots.txt` exists and which paths it disallows.",
      consequence:
        "Without `robots.txt`, the reading policy is left to each bot's interpretation, unwelcome ones included.",
      fix: "Publish an explicit `robots.txt`: what is open, what is closed, and where the sitemap lives.",
      verify: "`/robots.txt` answers 200 and carries the expected rules.",
    },
    complexity: "low",
    risk: "low",
    method: "Requête sur `/robots.txt` et lecture des directives.",
    result: "Présence et chemins interdits",
    fixes: [
      {
        stack: "robots.txt",
        code: "User-agent: *\nDisallow: /admin\nDisallow: /api/\nSitemap: https://site.example/sitemap.xml",
      },
    ],
  },
  {
    id: "crawl_coverage",
    module: "clean",
    fr: {
      title: "Couverture du crawl",
      objective: "Établit combien de pages ont été lues, et si une limite a arrêté le parcours.",
      consequence:
        "Un verdict sur un site ne vaut que les pages qu'il couvre ; le reste doit être annoncé comme non lu, jamais comme conforme.",
      fix: "Si la limite de pages est atteinte, relancer avec une limite plus haute. La profondeur n'est pas plafonnée par défaut.",
      verify:
        "Le crawl se termine sans limite atteinte, et le rapport indique le nombre de pages lues.",
    },
    en: {
      title: "Crawl coverage",
      objective: "Establishes how many pages were read, and whether a limit stopped the walk.",
      consequence:
        "A verdict about a site is worth the pages it covers; the rest must be reported as not read, never as compliant.",
      fix: "If the page limit was hit, run again with a higher one. Depth is not capped by default.",
      verify:
        "The crawl finishes with no limit reached, and the report states how many pages were read.",
    },
    complexity: "low",
    risk: "medium",
    method: "Comptage des pages lues et du motif d'arrêt du crawl.",
    result: "Nombre de pages lues et limite atteinte, le cas échéant",
    fixes: [
      {
        stack: "CLI",
        code: "proofcore scan https://site.example --crawl --max-pages 2000",
      },
      {
        stack: "API",
        code: '{ "url": "https://site.example", "crawl": { "maxPages": 2000 } }',
      },
    ],
  },
  {
    id: "api_surface_read",
    module: "offense",
    fr: {
      title: "Lecture de la surface d'API",
      objective: "Établit si le bundle JavaScript a pu être lu pour inventorier les routes.",
      consequence:
        "Sans lecture du bundle, la surface d'API reste inconnue : l'absence de preuve n'est pas une preuve d'absence.",
      fix: "Vérifier que les bundles sont accessibles et non bloqués par le serveur, puis relancer la lecture passive.",
      verify: "Le rapport indique le nombre de routes lues dans les bundles.",
    },
    en: {
      title: "API surface read",
      objective: "Establishes whether the JavaScript bundle could be read to inventory routes.",
      consequence:
        "Without reading the bundle, the API surface stays unknown: absence of evidence is not evidence of absence.",
      fix: "Check that bundles are reachable and not blocked by the server, then run the passive read again.",
      verify: "The report states how many routes were read from the bundles.",
    },
    complexity: "medium",
    risk: "low",
    method: "Lecture passive des bundles publics et extraction des chemins.",
    result: "Nombre de routes, d'hôtes tiers et de bundles lus",
    fixes: [
      {
        stack: "HTTP",
        code: "GET /assets/index-*.js 200 text/javascript",
      },
    ],
  },
  {
    id: "auth_consistency",
    module: "offense",
    fr: {
      title: "Cohérence d'autorisation",
      objective: "Compare le statut de routes de même famille pour repérer une garde oubliée.",
      consequence:
        "Une route de la même famille qui répond 200 là où sa voisine répond 401 est le signe d'une autorisation appliquée à moitié.",
      fix: "Appliquer la même garde à toutes les routes de la famille, et couvrir le cas par un test d'autorisation.",
      verify:
        "Toutes les routes de la famille répondent 401 ou 403 sans session, et 200 avec les droits requis.",
    },
    en: {
      title: "Authorization consistency",
      objective: "Compares statuses across routes of one family to spot a forgotten guard.",
      consequence:
        "A route answering 200 where its neighbour answers 401 is the signature of a half-applied authorization.",
      fix: "Apply the same guard to every route in the family and cover it with an authorization test.",
      verify:
        "Every route in the family answers 401 or 403 without a session, and 200 with the required rights.",
    },
    complexity: "high",
    risk: "high",
    method: "Comparaison des statuts de sondes authentifiées de même famille.",
    result: "Routes gardées et routes ouvertes, ou l'absence de réponse",
    fixes: [
      {
        stack: "Hono",
        code: 'app.use("/api/admin/*", requireRole("admin"));',
      },
    ],
  },
  {
    id: "privileged_routes",
    module: "offense",
    fr: {
      title: "Routes privilégiées non liées",
      objective:
        "Établit si le bundle nomme des routes d'administration, d'export ou de facturation que la page ne mentionne jamais.",
      consequence:
        "Une route privilégiée que l'interface n'expose pas est une route que personne n'a relue depuis l'extérieur.",
      fix: "Vérifier chaque route privilégiée côté serveur, la couvrir par un test d'autorisation et la retirer du bundle public si elle n'est pas nécessaire.",
      verify:
        "Chaque route privilégiée refuse une requête anonyme et figure dans un test d'autorisation.",
    },
    en: {
      title: "Unlinked privileged routes",
      objective:
        "Establishes whether the bundle names admin, export or billing routes that the page never mentions.",
      consequence:
        "A privileged endpoint the interface never mentions is one nobody reviewed from the outside.",
      fix: "Check every privileged route server-side, cover it with an authorization test, and remove it from the public bundle when it is not needed.",
      verify:
        "Every privileged route refuses an anonymous request and is covered by an authorization test.",
    },
    complexity: "medium",
    risk: "high",
    method: "Comparaison des chemins privilégiés lus dans les bundles avec le HTML rendu.",
    result: "Routes privilégiées, dont celles absentes de la page",
    fixes: [{ stack: "Hono", code: 'app.use("/api/admin/*", requireRole("admin"));' }],
  },
  {
    id: "third_party_surface",
    module: "offense",
    fr: {
      title: "Hôtes tiers dans le bundle",
      objective: "Établit à quels domaines tiers le JavaScript de la page parle.",
      consequence:
        "Chaque hôte tiers voit vos visiteurs et peut changer le code qui s'exécute chez eux.",
      fix: "Retirer les hôtes inutiles, restreindre chacun par CSP et documenter ceux qui restent.",
      verify: "La liste des hôtes tiers correspond à la politique CSP et à la revue de sécurité.",
    },
    en: {
      title: "Third-party hosts in the bundle",
      objective: "Establishes which third-party domains the page's JavaScript talks to.",
      consequence:
        "Every third-party host sees your visitors and can change what runs on their device.",
      fix: "Remove unnecessary hosts, constrain each one with CSP, and document the ones that remain.",
      verify: "The third-party host list matches the CSP policy and the security review.",
    },
    complexity: "medium",
    risk: "medium",
    method:
      "Extraction des URL absolues des bundles et exclusion des domaines de polices et de schémas.",
    result: "Nombre et noms des hôtes tiers",
    fixes: [{ stack: "CSP", code: "script-src 'self' https://trusted.example;" }],
  },
  {
    id: "source_maps",
    module: "offense",
    fr: {
      title: "Source maps publiées",
      objective: "Établit si un fichier .map est servi publiquement.",
      consequence:
        "Une source map livre le code original, les commentaires et les noms internes à quiconque la demande.",
      fix: "Ne pas publier les source maps en production, ou les protéger par authentification.",
      verify: "Une requête anonyme sur chaque .map référencé répond 404 ou 401.",
    },
    en: {
      title: "Published source maps",
      objective: "Establishes whether a .map file is served publicly.",
      consequence:
        "A source map hands the original source, comments and internal names to anyone who asks.",
      fix: "Do not publish source maps in production, or protect them behind authentication.",
      verify: "An anonymous request for every referenced .map answers 404 or 401.",
    },
    complexity: "low",
    risk: "medium",
    method: "Sonde GET bornée des chemins .map connus et réponses HTTP observées.",
    result: "Source maps accessibles et leur statut",
    fixes: [{ stack: "Vite", code: "build: { sourcemap: false }" }],
  },
  {
    id: "debug_endpoints",
    module: "offense",
    fr: {
      title: "Points d'entrée de débogage",
      objective: "Établit si un point d'entrée de débogage connu répond en production.",
      consequence:
        "Un point d'entrée de débogage expose la configuration, les requêtes et parfois un shell.",
      fix: "Désactiver les outils de débogage en production et les protéger par authentification en préproduction.",
      verify: "Chaque chemin de débogage connu répond 404 ou 401 en production.",
    },
    en: {
      title: "Debug endpoints",
      objective: "Establishes whether a known debug endpoint answers in production.",
      consequence: "A debug endpoint exposes configuration, queries and sometimes a shell.",
      fix: "Disable debugging tools in production and protect them behind authentication in staging.",
      verify: "Every known debug path answers 404 or 401 in production.",
    },
    complexity: "low",
    risk: "high",
    method: "Sonde GET bornée de chemins de débogage connus.",
    result: "Chemins de débogage interrogés et statuts",
    fixes: [{ stack: "Production", code: "APP_DEBUG=false" }],
  },
  {
    id: "config_exposure",
    module: "offense",
    fr: {
      title: "Fichiers de configuration exposés",
      objective: "Établit si un fichier de configuration ou de secrets est servi publiquement.",
      consequence:
        "Un .env ou un .git servi, ce sont toutes les credentials du projet en une requête.",
      fix: "Bloquer ces chemins au niveau du serveur ou du CDN et faire tourner les secrets exposés.",
      verify: "Chaque chemin de configuration sensible répond 404 ou 403.",
    },
    en: {
      title: "Exposed configuration files",
      objective: "Establishes whether a configuration or secrets file is served publicly.",
      consequence: "A served .env or .git is every credential in the project, in one request.",
      fix: "Block these paths at the server or CDN and rotate any exposed secret.",
      verify: "Every sensitive configuration path answers 404 or 403.",
    },
    complexity: "low",
    risk: "high",
    method: "Sonde GET bornée de chemins de configuration connus.",
    result: "Fichiers de configuration interrogés et statuts",
    fixes: [{ stack: "Nginx", code: "location ~ /.(env|git) { deny all; }" }],
  },
  {
    id: "build_fingerprint",
    module: "offense",
    fr: {
      title: "Empreinte de build",
      objective: "Établit quels en-têtes révèlent la plateforme, le serveur ou la version.",
      consequence:
        "Une version précise indique à un attaquant quel défaut connu s'applique avant même d'essayer.",
      fix: "Retirer les en-têtes de version non nécessaires et garder la plateforme à jour.",
      verify: "Les en-têtes de réponse ne nomment plus de version exploitable.",
    },
    en: {
      title: "Build fingerprint",
      objective: "Establishes which headers reveal the platform, server or version.",
      consequence:
        "A precise version tells an attacker which known defect applies before they try anything.",
      fix: "Remove unnecessary version headers and keep the platform patched.",
      verify: "Response headers no longer name an exploitable version.",
    },
    complexity: "low",
    risk: "low",
    method: "Lecture des en-têtes de réponse (x-vercel-id, server, x-powered-by, etc.).",
    result: "En-têtes d'empreinte présents",
    fixes: [{ stack: "Node", code: 'app.disable("x-powered-by");' }],
  },
  {
    id: "build_env_in_html",
    module: "offense",
    fr: {
      title: "Variables d'environnement dans le HTML",
      objective: "Établit si le HTML contient des noms et valeurs de variables de build.",
      consequence:
        "Un build qui inline son environnement publie chaque valeur reçue, secrets compris.",
      fix: "Ne jamais préfixer un secret avec VITE_, NEXT_PUBLIC_ ou REACT_APP_, et reconstruire sans la valeur exposée.",
      verify: "Le HTML ne contient plus de variable d'environnement inlinée.",
    },
    en: {
      title: "Environment variables in HTML",
      objective: "Establishes whether the HTML contains build-variable names and values.",
      consequence:
        "A build that inlines its environment publishes every value it was given, secrets included.",
      fix: "Never prefix a secret with VITE_, NEXT_PUBLIC_ or REACT_APP_, and rebuild without the exposed value.",
      verify: "The HTML no longer contains an inlined environment variable.",
    },
    complexity: "low",
    risk: "high",
    method: "Recherche de motifs NODE_ENV, VITE_, NEXT_PUBLIC_ et REACT_APP_ dans le HTML.",
    result: "Présence de variables inlinées",
    fixes: [{ stack: "Vite", code: "// only expose values that are public by design" }],
  },
  {
    id: "error_consistency",
    module: "offense",
    fr: {
      title: "Cohérence des erreurs",
      objective: "Établit si une route non authentifiée répond par une erreur serveur.",
      consequence:
        "Un 500 sur une requête anonyme signifie souvent que le gestionnaire s'est exécuté avant la garde.",
      fix: "Traiter l'absence de session avant toute logique métier et couvrir le cas par un test.",
      verify: "Aucune route interrogée ne répond 5xx sans session.",
    },
    en: {
      title: "Error consistency",
      objective: "Establishes whether an unauthenticated route answers with a server error.",
      consequence: "A 500 on an anonymous request often means the handler ran before the gate.",
      fix: "Handle the missing session before any business logic and cover it with a test.",
      verify: "No probed route answers 5xx without a session.",
    },
    complexity: "medium",
    risk: "medium",
    method: "Comparaison des statuts 5xx des sondes anonymes.",
    result: "Routes en erreur serveur",
    fixes: [
      {
        stack: "Hono",
        code: 'app.use("*", async (c, next) => { if (!c.get("user")) return c.json({ error: "unauthorized" }, 401); await next(); });',
      },
    ],
  },
  {
    id: "active_probes_ownership",
    module: "offense",
    fr: {
      title: "Sondes actives sans preuve de propriété",
      objective:
        "Établit si les sondes actives ont pu être envoyées, ce qui exige une preuve de propriété du site.",
      consequence:
        "Sonder le site d'un tiers sans autorisation n'est pas un audit : c'est une intrusion. Les contrôles passifs restent exécutés.",
      fix: "Publier le jeton de vérification PROOFCORE sur le site, puis relancer l'analyse pour débloquer les sondes actives.",
      verify:
        "Le rapport indique une propriété vérifiée et les sondes actives sont listées avec leurs statuts.",
    },
    en: {
      title: "Active probes without ownership proof",
      objective:
        "Establishes whether active probes could run, which requires proof of site ownership.",
      consequence:
        "Probing someone else's site without authorization is not an audit, it is an intrusion. Passive controls still run.",
      fix: "Publish the PROOFCORE verification token on the site, then rerun the analysis to unlock active probes.",
      verify: "The report states verified ownership and lists active probes with their statuses.",
    },
    complexity: "low",
    risk: "medium",
    method:
      "Vérification de la propriété avant toute sonde active ; les lectures passives restent autorisées.",
    result: "Nombre de sondes actives non envoyées et motif",
    fixes: [
      { stack: "PROOFCORE", code: "Publish the verification meta tag, then rerun the scan." },
    ],
  },
  // ------------------------------------------------- VISIT: gestures, made by a browser
  {
    id: "visit_errors",
    module: "clean",
    fr: {
      title: "Erreurs pendant la visite",
      objective:
        "Établit si un script de la page s'arrête sur une erreur pendant qu'un visiteur l'utilise.",
      consequence:
        "Un script arrêté laisse derrière lui des boutons qui ne répondent plus et des zones vides, sans aucun message.",
      fix: "Ouvrir la console du navigateur, corriger la première erreur, puis recharger : les suivantes en découlent souvent.",
      verify:
        "La console du navigateur reste vide pendant un chargement et un défilement complets.",
    },
    en: {
      title: "Errors during the visit",
      objective:
        "Establishes whether a script of the page stops on an error while a visitor uses it.",
      consequence:
        "A stopped script leaves dead buttons and empty areas behind it, without any message.",
      fix: "Open the browser console, fix the first error, then reload: the next ones often follow from it.",
      verify: "The browser console stays empty during a full load and scroll.",
    },
    complexity: "medium",
    risk: "medium",
    method: "Exceptions et fichiers du site en échec, relevés par le navigateur.",
    result: "Nombre d'erreurs et premier message",
    fixes: [
      {
        stack: "JavaScript",
        code: "window.addEventListener('error', (event) => report(event.message));",
      },
    ],
  },
  {
    id: "visit_images",
    module: "clean",
    fr: {
      title: "Images réellement affichées",
      objective: "Établit si chaque image apparaît une fois la page parcourue jusqu'en bas.",
      consequence:
        "Une image absente laisse un trou ou une icône cassée à l'endroit où la page devait convaincre.",
      fix: "Corriger l'adresse de l'image ou remettre le fichier en ligne, puis vérifier les images à chargement différé.",
      verify: "Parcourir la page jusqu'en bas : aucune icône d'image cassée n'apparaît.",
    },
    en: {
      title: "Images actually displayed",
      objective:
        "Establishes whether every image appears once the page has been scrolled to the bottom.",
      consequence:
        "A missing image leaves a hole or a broken icon where the page wanted to convince.",
      fix: "Fix the image address or put the file back online, then check the lazily loaded ones.",
      verify: "Scroll the page to the bottom: no broken image icon appears.",
    },
    complexity: "low",
    risk: "medium",
    method: "Défilement complet dans un navigateur, puis taille réelle de chaque image.",
    result: "Images vues et images absentes",
    fixes: [
      {
        stack: "HTML",
        code: '<img src="/photo.webp" alt="…" width="800" height="600" loading="lazy">',
      },
    ],
  },
  {
    id: "visit_speed",
    module: "clean",
    fr: {
      title: "Vitesse ressentie",
      objective:
        "Établit en combien de temps le contenu principal apparaît et s'il se déplace ensuite.",
      consequence:
        "Une page lente est quittée avant d'être lue ; une page qui bouge fait appuyer au mauvais endroit.",
      fix: "Alléger l'image principale, la charger en priorité et réserver la place des images et des bandeaux.",
      verify: "PageSpeed Insights affiche un LCP sous 2,5 s et un CLS sous 0,1.",
    },
    en: {
      title: "Perceived speed",
      objective:
        "Establishes how long the main content takes to appear and whether it moves afterwards.",
      consequence:
        "A slow page is left before it is read; a page that moves makes people press the wrong thing.",
      fix: "Lighten the main image, load it first, and reserve space for images and banners.",
      verify: "PageSpeed Insights shows an LCP under 2.5 s and a CLS under 0.1.",
    },
    complexity: "high",
    risk: "medium",
    method: "Mesures LCP et CLS du navigateur, une visite depuis le serveur de PROOFCORE.",
    result: "Millisecondes et score de déplacement",
    fixes: [
      {
        stack: "HTML",
        code: '<img src="/hero.webp" fetchpriority="high" width="1200" height="630" alt="…">',
      },
    ],
  },
  {
    id: "visit_keyboard",
    module: "clean",
    fr: {
      title: "Navigation au clavier",
      objective:
        "Établit si la touche Tab atteint les éléments de la page et si l'on voit où l'on se trouve.",
      consequence:
        "Une personne qui ne peut pas utiliser de souris ne peut ni acheter, ni s'inscrire, ni demander de l'aide.",
      fix: "Utiliser de vrais boutons et liens, et donner à `:focus-visible` un contour bien contrasté.",
      verify: "Poser la souris et parcourir la page avec Tab : chaque élément atteint se voit.",
    },
    en: {
      title: "Keyboard navigation",
      objective:
        "Establishes whether the Tab key reaches the controls of the page and whether one can see where one is.",
      consequence: "Someone who cannot use a mouse cannot buy, sign up or ask for help.",
      fix: "Use real buttons and links, and give `:focus-visible` a well contrasted outline.",
      verify:
        "Put the mouse down and go through the page with Tab: each control reached is visible.",
    },
    complexity: "medium",
    risk: "high",
    method: "Douze appuis sur Tab, comparaison de l'apparence avec et sans focus.",
    result: "Éléments atteints et éléments sans repère visible",
    fixes: [
      {
        stack: "CSS",
        code: ":focus-visible {\n  outline: 3px solid currentColor;\n  outline-offset: 3px;\n}",
      },
    ],
  },
  {
    id: "visit_phone",
    module: "clean",
    fr: {
      title: "Page sur un téléphone",
      objective:
        "Établit si la page tient dans un écran de 390 pixels et si ses boutons se touchent du doigt.",
      consequence:
        "Une page qui glisse sur le côté ou dont les boutons sont minuscules est fermée en quelques secondes.",
      fix: "Remplacer les largeurs fixes par `max-width: 100%` et donner au moins 24 px, mieux 44, à chaque bouton.",
      verify: "Ouvrir la page sur un téléphone : elle ne glisse pas sur le côté.",
    },
    en: {
      title: "Page on a phone",
      objective:
        "Establishes whether the page fits a 390 pixel screen and whether its controls can be tapped.",
      consequence: "A page that slides sideways or has tiny buttons is closed within seconds.",
      fix: "Replace fixed widths with `max-width: 100%` and give every control at least 24 px, better 44.",
      verify: "Open the page on a phone: it does not slide sideways.",
    },
    complexity: "medium",
    risk: "high",
    method: "Affichage réel à 390 pixels de large, largeur et zones tactiles mesurées.",
    result: "Largeur de la page et éléments qui dépassent",
    fixes: [
      {
        stack: "CSS",
        code: "img, video, table { max-width: 100%; }\nbutton { min-height: 44px; }",
      },
    ],
  },
  {
    id: "visit_requests",
    module: "fail",
    fr: {
      title: "Requêtes parties du navigateur",
      objective:
        "Établit vers quels serveurs la page envoie des requêtes et si l'une d'elles part sans chiffrement.",
      consequence: "Une seule requête en clair peut être lue ou modifiée sur un réseau public.",
      fix: "Remplacer chaque adresse `http://` par `https://` et retirer les scripts tiers devenus inutiles.",
      verify: "Dans l'onglet Réseau du navigateur, aucune requête ne commence par http://.",
    },
    en: {
      title: "Requests leaving the browser",
      objective:
        "Establishes which servers the page sends requests to and whether any leaves without encryption.",
      consequence: "A single clear-text request can be read or modified on a public network.",
      fix: "Replace each `http://` address with `https://` and remove third-party scripts you no longer need.",
      verify: "In the browser's Network tab, no request starts with http://.",
    },
    complexity: "medium",
    risk: "high",
    method: "Toutes les requêtes relevées par le navigateur pendant la visite.",
    result: "Nombre d'autres serveurs et de requêtes en clair",
    fixes: [{ stack: "HTTP", code: "Content-Security-Policy: upgrade-insecure-requests" }],
  },
  {
    id: "visit_storage",
    module: "fail",
    fr: {
      title: "Secrets lisibles par les scripts",
      objective:
        "Établit si un jeton ou un cookie de session est accessible au JavaScript de la page.",
      consequence:
        "Un script injecté, ou un script tiers compromis, peut copier ce jeton et agir à la place de la personne.",
      fix: "Garder la session dans un cookie `HttpOnly; Secure; SameSite=Lax` plutôt que dans localStorage.",
      verify: "`document.cookie` et localStorage ne contiennent aucun jeton de session.",
    },
    en: {
      title: "Secrets readable by scripts",
      objective:
        "Establishes whether a token or a session cookie is available to the page's JavaScript.",
      consequence:
        "An injected script, or a compromised third-party one, can copy that token and act as the person.",
      fix: "Keep the session in an `HttpOnly; Secure; SameSite=Lax` cookie rather than in localStorage.",
      verify: "`document.cookie` and localStorage hold no session token.",
    },
    complexity: "high",
    risk: "high",
    method:
      "Lecture des noms dans le stockage du navigateur ; les valeurs ne quittent jamais la page.",
    result: "Noms des entrées concernées, jamais leur valeur",
    fixes: [
      { stack: "HTTP", code: "Set-Cookie: session=…; HttpOnly; Secure; SameSite=Lax; Path=/" },
    ],
  },
  {
    id: "visit_journeys",
    module: "flow",
    fr: {
      title: "Parcours d'achat et d'inscription",
      objective:
        "Établit si les boutons qui mènent à l'achat, au prix ou à l'inscription conduisent quelque part.",
      consequence: "Un bouton qui ne fait rien perd la personne qui avait déjà décidé d'acheter.",
      fix: "Vérifier l'adresse du lien ou le script du bouton, et retirer ce qui le recouvre.",
      verify: "Appuyer sur chaque bouton nommé dans le rapport : une page ou une fenêtre s'ouvre.",
    },
    en: {
      title: "Purchase and sign-up journeys",
      objective:
        "Establishes whether the controls leading to a purchase, a price or a sign-up go anywhere.",
      consequence: "A button that does nothing loses the person who had already decided to buy.",
      fix: "Check the link address or the button's script, and remove whatever covers it.",
      verify: "Press each control named in the report: a page or a window opens.",
    },
    complexity: "medium",
    risk: "high",
    method: "Clic réel dans un navigateur, aucun envoi autorisé, observation de ce qui change.",
    result: "Parcours qui aboutissent et parcours en échec",
    fixes: [{ stack: "HTML", code: '<a class="button" href="/tarifs">Voir les tarifs</a>' }],
  },
  {
    id: "visit_menu",
    module: "flow",
    fr: {
      title: "Menu sur téléphone",
      objective: "Établit si le menu replié s'ouvre et montre des liens sur un écran de téléphone.",
      consequence:
        "Si le menu ne s'ouvre pas, le reste du site n'existe pas pour les visiteurs sur téléphone.",
      fix: "Relier le bouton à son panneau, tenir `aria-expanded` à jour et vérifier que le panneau passe devant la page.",
      verify: "Sur un téléphone, appuyer sur le menu : les liens apparaissent.",
    },
    en: {
      title: "Phone menu",
      objective: "Establishes whether the folded menu opens and shows links on a phone screen.",
      consequence:
        "If the menu does not open, the rest of the site does not exist for phone visitors.",
      fix: "Wire the button to its panel, keep `aria-expanded` up to date and check the panel sits above the page.",
      verify: "On a phone, press the menu: the links appear.",
    },
    complexity: "medium",
    risk: "high",
    method: "Appui sur le bouton de menu à 390 pixels, liens visibles comptés avant et après.",
    result: "Nombre de liens apparus",
    fixes: [
      { stack: "HTML", code: '<button aria-expanded="false" aria-controls="menu">Menu</button>' },
    ],
  },
  {
    id: "visit_input",
    module: "world",
    fr: {
      title: "Noms du monde entier",
      objective:
        "Établit si un champ de texte garde intact un nom avec accents, en chinois et en arabe.",
      consequence:
        "Un nom déformé ou refusé dit à la personne que le produit n'est pas fait pour elle.",
      fix: "Utiliser UTF-8 partout et retirer les filtres qui n'acceptent que les lettres de A à Z.",
      verify: "Saisir « Zoë 王小明 محمد » dans le champ : le texte reste identique.",
    },
    en: {
      title: "Names from around the world",
      objective:
        "Establishes whether a text field keeps a name with accents, in Chinese and in Arabic.",
      consequence: "A mangled or refused name tells that person the product was not made for them.",
      fix: "Use UTF-8 everywhere and remove filters that accept only the letters A to Z.",
      verify: 'Type "Zoë 王小明 محمد" in the field: the text stays the same.',
    },
    complexity: "medium",
    risk: "high",
    method: "Saisie réelle dans le premier champ de texte libre, sans envoi du formulaire.",
    result: "Texte saisi et texte conservé",
    fixes: [{ stack: "JavaScript", code: "const valid = /^[\\p{L}\\p{M}' .-]+$/u.test(name);" }],
  },
  {
    id: "visit_language",
    module: "world",
    fr: {
      title: "Changement de langue",
      objective: "Établit si le sélecteur de langue change vraiment la page.",
      consequence:
        "Une personne qui ne lit pas la langue affichée repart si le bouton prévu pour elle ne fait rien.",
      fix: "Donner une adresse à chaque langue et mettre à jour l'attribut `lang` de la page.",
      verify: "Appuyer sur l'autre langue : le texte et l'attribut `lang` changent.",
    },
    en: {
      title: "Language switch",
      objective: "Establishes whether the language switch really changes the page.",
      consequence:
        "Someone who cannot read the displayed language leaves when the button meant for them does nothing.",
      fix: "Give each language an address and update the page's `lang` attribute.",
      verify: "Press the other language: the text and the `lang` attribute change.",
    },
    complexity: "medium",
    risk: "medium",
    method: "Appui sur le sélecteur, comparaison du texte, de l'adresse et de l'attribut lang.",
    result: "Langue atteinte ou absence de changement",
    fixes: [{ stack: "HTML", code: '<a href="/en/" hreflang="en" lang="en">English</a>' }],
  },
  {
    id: "visit_exit_path",
    module: "exit",
    fr: {
      title: "Chemin vers ses données",
      objective:
        "Établit si les liens d'export, de confidentialité et de contact mènent quelque part.",
      consequence:
        "Une personne qui ne peut ni récupérer ses données ni joindre quelqu'un perd confiance et le fait savoir.",
      fix: "Garder en pied de page un lien d'export, de confidentialité et de contact qui répondent.",
      verify: "Appuyer sur chacun de ces liens : une page s'ouvre avec la réponse attendue.",
    },
    en: {
      title: "Way to one's data",
      objective: "Establishes whether the export, privacy and contact links lead somewhere.",
      consequence:
        "Someone who can neither retrieve their data nor reach anyone loses trust and says so.",
      fix: "Keep working export, privacy and contact links in the footer.",
      verify: "Press each of these links: a page opens with the expected answer.",
    },
    complexity: "low",
    risk: "medium",
    method: "Clic réel sur les liens de données et de contact, observation de la page atteinte.",
    result: "Liens qui aboutissent et liens en échec",
    fixes: [{ stack: "HTML", code: '<a href="/confidentialite">Confidentialité</a>' }],
  },
  {
    id: "visit_copy",
    module: "exit",
    fr: {
      title: "Texte que l'on peut copier",
      objective: "Établit si un visiteur peut sélectionner et copier le texte de la page.",
      consequence:
        "Bloquer la copie gêne les clients et les lecteurs d'écran sans arrêter personne.",
      fix: "Retirer `user-select: none` du contenu et les scripts qui interceptent la copie.",
      verify: "Sélectionner un paragraphe, le copier, le coller ailleurs : le texte est là.",
    },
    en: {
      title: "Text one can copy",
      objective: "Establishes whether a visitor can select and copy the text of the page.",
      consequence: "Blocking copy annoys customers and screen readers without stopping anyone.",
      fix: "Remove `user-select: none` from the content and scripts that intercept copying.",
      verify: "Select a paragraph, copy it, paste it elsewhere: the text is there.",
    },
    complexity: "low",
    risk: "low",
    method: "Sélection du contenu principal puis copie simulée dans le navigateur.",
    result: "Part du texte sélectionnable",
    fixes: [{ stack: "CSS", code: "main { user-select: text; }" }],
  },
  {
    id: "visit_contrast",
    module: "clean",
    fr: {
      title: "Contraste du texte",
      objective:
        "Établit, pour chaque texte posé sur un fond uni, l'écart de luminosité entre la couleur du texte et celle du fond.",
      consequence:
        "Un texte trop pâle disparaît au soleil, sur un vieil écran ou pour des yeux fatigués.",
      fix: "Foncer la couleur du texte, ou éclaircir le fond, jusqu'à 4,5:1 (3:1 pour les grands titres).",
      verify: "L'inspecteur du navigateur affiche au moins 4,5:1 sur le texte cité.",
    },
    en: {
      title: "Text contrast",
      objective:
        "Establishes, for each text on a plain background, the difference in lightness between the text and that background.",
      consequence: "Pale text disappears in sunlight, on an old screen or for tired eyes.",
      fix: "Darken the text, or lighten the background, until the ratio reaches 4.5:1 (3:1 for large headings).",
      verify: "The browser inspector shows at least 4.5:1 on the quoted text.",
    },
    complexity: "low",
    risk: "medium",
    method:
      "Couleurs calculées par le navigateur, sur chaque texte visible. Les textes posés sur une image ne sont pas jugés.",
    result: "Textes trop pâles et leur rapport de contraste",
    fixes: [{ stack: "CSS", code: "p { color: #3d3a40; } /* et non #9a9a9a */" }],
  },
  {
    id: "visit_zoom",
    module: "clean",
    fr: {
      title: "Page agrandie à 200 %",
      objective:
        "Établit si la page agrandie deux fois tient encore dans la fenêtre, sans texte coupé.",
      consequence:
        "Beaucoup de personnes lisent en agrandissant ; ce qui glisse sur le côté ou se coupe est perdu pour elles.",
      fix: "Remplacer les largeurs et hauteurs fixes par des tailles souples (`max-width`, `min-height`).",
      verify: "Dans le navigateur, Ctrl et + jusqu'à 200 % : tout se lit sans défiler sur le côté.",
    },
    en: {
      title: "Page enlarged to 200%",
      objective:
        "Establishes whether the page, enlarged twice, still fits its window without cutting any text.",
      consequence:
        "Many people read with the page enlarged; what slides away or is cut is lost to them.",
      fix: "Replace fixed widths and heights with flexible ones (`max-width`, `min-height`).",
      verify:
        "In the browser, press Ctrl and + up to 200%: everything reads without scrolling sideways.",
    },
    complexity: "medium",
    risk: "medium",
    method:
      "Affichage réel dans une fenêtre deux fois plus petite, ce que produit un zoom de 200 %.",
    result: "Largeur de la page et textes coupés",
    fixes: [{ stack: "CSS", code: ".card { min-height: 12rem; height: auto; max-width: 100%; }" }],
  },
  {
    id: "visit_required",
    module: "flow",
    fr: {
      title: "Champ obligatoire oublié",
      objective:
        "Établit si un champ obligatoire laissé vide est signalé par le navigateur avant tout envoi.",
      consequence:
        "Un oubli découvert après l'envoi fait recommencer la saisie, et beaucoup ne recommencent pas.",
      fix: "Mettre l'attribut `required` sur chaque champ obligatoire visible, et le retirer des champs cachés.",
      verify: "Laisser le champ vide et valider : le navigateur désigne le champ, rien ne part.",
    },
    en: {
      title: "Forgotten mandatory field",
      objective:
        "Establishes whether a mandatory field left empty is pointed out by the browser before anything is sent.",
      consequence: "A mistake discovered after sending means typing again, and many people do not.",
      fix: "Put the `required` attribute on each visible mandatory field, and remove it from hidden ones.",
      verify: "Leave the field empty and submit: the browser points to the field, nothing leaves.",
    },
    complexity: "low",
    risk: "medium",
    method: "Vérification native du formulaire (`reportValidity`) : aucun envoi n'a lieu.",
    result: "Nom du champ sur lequel le navigateur s'arrête",
    fixes: [{ stack: "HTML", code: '<input name="email" type="email" required>' }],
  },
  {
    id: "visit_back",
    module: "flow",
    fr: {
      title: "Bouton retour du navigateur",
      objective: "Établit si le bouton retour ramène à la page de départ, avec son contenu.",
      consequence:
        "Les visiteurs reviennent sans cesse en arrière ; une page qui les retient ou revient vide les perd.",
      fix: "Ne pas rediriger ni réécrire l'historique au chargement ; employer de vrais liens.",
      verify: "Suivre un lien de la page, puis appuyer sur Retour : la page est là, complète.",
    },
    en: {
      title: "Browser back button",
      objective:
        "Establishes whether the back button returns to the starting page, with its content.",
      consequence:
        "Visitors go back constantly; a page that traps them or comes back empty loses them.",
      fix: "Do not redirect or rewrite history on load; use real links.",
      verify: "Follow a link from the page, then press Back: the page is there, complete.",
    },
    complexity: "medium",
    risk: "high",
    method: "Retour en arrière réel après le premier parcours qui quitte la page.",
    result: "Page retrouvée, retrouvée vide, ou perdue",
    fixes: [
      {
        stack: "JavaScript",
        code: "history.replaceState(null, '', url); // et non pushState au chargement",
      },
    ],
  },
  {
    id: "visit_rtl",
    module: "world",
    fr: {
      title: "Lecture de droite à gauche",
      objective:
        "Établit si la page tient encore dans la fenêtre quand son sens de lecture est inversé.",
      consequence: "En arabe ou en hébreu, une mise en page pensée à gauche sort de l'écran.",
      fix: "Remplacer `left`, `margin-left` et `padding-left` par `inset-inline-start`, `margin-inline-start`, `padding-inline-start`.",
      verify: 'Ajouter `dir="rtl"` à la balise html : la page ne glisse pas sur le côté.',
    },
    en: {
      title: "Right-to-left reading",
      objective:
        "Establishes whether the page still fits its window once its reading direction is reversed.",
      consequence: "In Arabic or Hebrew, a layout designed from the left falls off the screen.",
      fix: "Replace `left`, `margin-left` and `padding-left` with `inset-inline-start`, `margin-inline-start`, `padding-inline-start`.",
      verify: 'Add `dir="rtl"` to the html tag: the page does not slide sideways.',
    },
    complexity: "medium",
    risk: "low",
    method:
      "Sens de lecture inversé dans le navigateur, largeur de la page mesurée avant et après.",
    result: "Largeur de la page et éléments qui dépassent",
    fixes: [{ stack: "CSS", code: ".badge { inset-inline-start: 1rem; } /* et non left: 1rem */" }],
  },
];

/** Grouped lookup, built once. */
const byModuleAndId = new Map(
  controls.map((control) => [`${control.module}:${control.id}`, control])
);

export const CONTROLS: readonly Control[] = controls;

export function allControls(): readonly Control[] {
  return CONTROLS;
}

export function controlsForModule(module: ScanModule): readonly Control[] {
  return CONTROLS.filter((control) => control.module === module);
}

export function controlFor(module: ScanModule, id: string): Control | undefined {
  return byModuleAndId.get(`${module}:${id}`);
}

/**
 * True when this control restates another one, so a score counts the pair once.
 * The finding is still emitted: history, comparison and remediation refer to its id.
 */
export function isAlias(module: ScanModule, id: string): boolean {
  return controlFor(module, id)?.aliasOf !== undefined;
}

/** Copy for a finding, in the reader's language, or `undefined` for an unknown id. */
export function explain(
  module: ScanModule,
  id: string,
  locale: "fr" | "en"
): { copy: ControlCopy; fixes: ControlFixExample[]; control: Control } | undefined {
  const control = controlFor(module, id);
  if (!control) return undefined;
  return { copy: locale === "en" ? control.en : control.fr, fixes: control.fixes, control };
}
