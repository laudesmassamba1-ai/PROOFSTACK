/**
 * What the engine saw, in the reader's language.
 *
 * The engine records its observations in English, once, so that reports can be compared over
 * time. This file is the only place that turns them into sentences for a person: the words
 * agree with their number ("1 image", "3 images"), and `observed.test.ts` reads the engine's
 * own source to make sure that no sentence is left without a French version.
 */

type Say = (...groups: string[]) => string;

/** "1 image", "3 images": in French the plural starts at two. */
const n = (count: string, one: string, many = `${one}s`) =>
  `${count} ${Number(count) < 2 ? one : many}`;
const alone = (count: string) => Number(count) < 2;

/** The engine's fixed sentences, in order: the first that matches wins. */
const OBSERVED_FR: Array<[RegExp, string | Say]> = [
  // ---------------------------------------------------- gestures of the browser visit
  [/^no image on the page$/, "aucune image sur la page"],
  [
    /^(\d+) of (\d+) images do not display: (.*)$/,
    (a, b, c) =>
      alone(a)
        ? `${n(a, "image")} sur ${b} ne s'affiche pas : ${c}`
        : `${n(a, "image")} sur ${b} ne s'affichent pas : ${c}`,
  ],
  [
    /^(\d+) images displayed after a full scroll$/,
    (a) => `${n(a, "image affichée", "images affichées")} après un défilement complet`,
  ],
  [
    /^(\d+) JavaScript errors: (.*)$/,
    (a, b) =>
      alone(a) ? `1 erreur JavaScript : ${b}` : `${a} erreurs JavaScript. La première : ${b}`,
  ],
  [
    /^(\d+) JavaScript errors in scripts from other sites: (.*)$/,
    (a, b) => `${n(a, "erreur")} JavaScript dans des scripts venus d'autres sites : ${b}`,
  ],
  [
    /^(\d+) of the page's own files do not load: (?:\[path\])?$/,
    (a) =>
      alone(a) ? "1 fichier du site ne se charge pas" : `${a} fichiers du site ne se chargent pas`,
  ],
  [
    /^(\d+) of the page's own files do not load: (.*)$/,
    (a, b) =>
      alone(a)
        ? `1 fichier du site ne se charge pas : ${b}`
        : `${a} fichiers du site ne se chargent pas, dont ${b}`,
  ],
  [
    /^(\d+) of the page's own requests get no valid answer$/,
    (a) =>
      alone(a)
        ? "1 requête de la page vers son propre site reste sans réponse valable"
        : `${a} requêtes de la page vers son propre site restent sans réponse valable`,
  ],
  [/^no JavaScript error during the visit$/, "aucune erreur JavaScript pendant la visite"],
  [
    /^main content shown after (\d+) ms, layout shift (.*)$/,
    (a, b) =>
      `contenu principal affiché en ${a} ms, décalage de mise en page ${b.replace(".", ",")}`,
  ],
  [
    /^(\d+) requests left without encryption$/,
    (a) => `${n(a, "requête partie", "requêtes parties")} sans chiffrement`,
  ],
  [
    /^(\d+) other hosts contacted, none without encryption$/,
    (a) =>
      a === "0"
        ? "aucun autre serveur contacté"
        : `${n(a, "autre serveur contacté, avec chiffrement", "autres serveurs contactés, tous avec chiffrement")}`,
  ],
  [
    /^session secrets readable by any script: (.*)$/,
    "secrets de session lisibles par n'importe quel script : $1",
  ],
  [
    /^no session secret readable by scripts for an anonymous visitor$/,
    "aucun secret de session lisible pour un visiteur anonyme",
  ],
  [/^no control to reach with the keyboard$/, "aucun élément à atteindre au clavier"],
  [
    /^only (\d+) of (\d+) controls reached with Tab$/,
    (a, b) => `seulement ${n(a, "élément atteint", "éléments atteints")} avec Tab, sur ${b}`,
  ],
  [
    /^(\d+) of (\d+) controls give no visible sign when focused: (.*)$/,
    (a, b, c) => `${n(a, "élément")} sur ${b} sans repère visible au clavier : ${c}`,
  ],
  [
    /^(\d+) controls reached with Tab, each one visible$/,
    (a) =>
      alone(a)
        ? `${a} élément atteint avec Tab, bien visible`
        : `${a} éléments atteints avec Tab, tous visibles`,
  ],
  [/^the gesture could not be made$/, "le geste n'a pas pu être fait"],
  [
    /^not done: the time planned for the visit had run out$/,
    "non fait : le temps prévu pour la visite était écoulé",
  ],
  [
    /^no text on a plain background to measure$/,
    "aucun texte posé sur un fond uni, rien à mesurer",
  ],
  [
    /^(\d+) texts measured, all readable on their background$/,
    (a) =>
      alone(a)
        ? `${a} texte mesuré, lisible sur son fond`
        : `${a} textes mesurés, tous lisibles sur leur fond`,
  ],
  [
    /^(\d+) of (\d+) texts are too pale: (.*)$/,
    (a, b, c) =>
      `${n(a, "texte trop pâle", "textes trop pâles")} sur ${b} : ${c.replace(/(\d)\.(\d:1)/g, "$1,$2").replace(/"([^"]*)"/g, "« $1 »")}`,
  ],
  [
    /^at 200% the page is (\d+) px wide on (\d+) px: (.*)$/,
    "agrandie à 200 %, la page fait $1 px de large pour $2 px : $3",
  ],
  [
    /^at 200% some text is cut in (\d+) places: (.*)$/,
    (a, b) => `agrandie à 200 %, la page coupe du texte à ${n(a, "endroit")} : ${b}`,
  ],
  [
    /^enlarged to 200%, the page still fits and no text is cut$/,
    "agrandie à 200 %, la page tient encore et aucun texte n'est coupé",
  ],
  [
    /^the page already slides sideways in its own direction$/,
    "la page glisse déjà sur le côté dans son propre sens de lecture",
  ],
  [
    /^right to left, the page is (\d+) px wide on (\d+) px: (.*)$/,
    "de droite à gauche, la page fait $1 px de large pour $2 px : $3",
  ],
  [
    /^read from right to left, the page still fits$/,
    "lue de droite à gauche, la page tient encore",
  ],
  [
    /^the browser stops at the empty field "(.*)"$/,
    "le navigateur s'arrête sur le champ vide « $1 »",
  ],
  [
    /^the field "(.*)" is marked mandatory but accepted empty$/,
    "le champ « $1 » est annoncé obligatoire mais accepté vide",
  ],
  [
    /^a hidden mandatory field blocks the form without a word: "(.*)"$/,
    "un champ obligatoire caché bloque le formulaire sans rien dire : « $1 »",
  ],
  [
    /^the form checks its fields with its own script: it was not submitted$/,
    "le formulaire vérifie ses champs avec son propre script : il n'a pas été envoyé",
  ],
  [
    /^no form with a mandatory field on this page$/,
    "aucun formulaire avec un champ obligatoire sur cette page",
  ],
  [
    /^no journey left the page: nothing to come back from$/,
    "aucun parcours n'a quitté la page : rien d'où revenir",
  ],
  [/^after "(.*)", the back button returns to the page$/, "après « $1 », Retour ramène à la page"],
  [
    /^after "(.*)", the back button shows the page without its content$/,
    "après « $1 », Retour affiche la page sans son contenu",
  ],
  [
    /^after "(.*)", the back button does not return to the page$/,
    "après « $1 », Retour ne ramène pas à la page",
  ],
  [/^no free text field on this page$/, "aucun champ de texte libre sur cette page"],
  [
    /^the field "(.*)" keeps accents, Chinese and Arabic$/,
    "le champ « $1 » garde les accents, le chinois et l'arabe",
  ],
  [
    /^the field "(.*)" turned the name into "(.*)"$/,
    "le champ « $1 » a transformé le nom en « $2 »",
  ],
  [/^not enough text to copy$/, "pas assez de texte à copier"],
  [/^the page prevents copying its own text$/, "la page empêche de copier son texte"],
  [/^the text can be selected and copied$/, "le texte se sélectionne et se copie"],
  [
    /^drawn (\d+) px wide on a 390 px phone: .*$/,
    "page dessinée sur $1 px pour un téléphone de 390 px : texte trop petit pour être lu",
  ],
  [
    /^the page is (\d+) px wide on a (\d+) px phone: (.*)$/,
    "la page fait $1 px de large sur un téléphone de $2 px : $3",
  ],
  [
    /^fits the screen, but (\d+) controls are smaller than a fingertip$/,
    (a) =>
      `tient dans l'écran, mais ${n(a, "élément trop petit", "éléments trop petits")} pour le doigt`,
  ],
  [
    /^fits the screen, every control can be tapped$/,
    "tient dans l'écran, chaque élément se touche du doigt",
  ],
  [/^no menu button on the phone layout$/, "aucun bouton de menu sur téléphone"],
  [
    /^the menu opens and shows (\d+) more links$/,
    (a) => `le menu s'ouvre et montre ${n(a, "lien")} de plus`,
  ],
  [
    /^the menu opens and shows (\d+) more buttons$/,
    (a) => `le menu s'ouvre et montre ${n(a, "bouton")} de plus`,
  ],
  [
    /^the menu button was pressed and no link appeared$/,
    "le bouton de menu a été pressé, aucun lien n'est apparu",
  ],
  [/^(\d+) of (\d+) journeys fail: (.*)$/, "$1 parcours sur $2 en échec : $3"],
  [
    /^(\d+) of (\d+) journeys are covered by another element: (.*)$/,
    (a, b, c) =>
      `${n(a, "parcours recouvert", "parcours recouverts")} par un autre élément, sur ${b} : ${c}`,
  ],
  [
    /^(\d+) journeys lead somewhere: (.*)$/,
    (a, b) => `${a} parcours ${alone(a) ? "aboutit" : "aboutissent"} : ${b}`,
  ],
  [/^stopped before sending: (.*)$/, "arrêté avant l'envoi : $1"],
  [
    /^the destination asks for a sign-in or refuses robots: (.*)$/,
    "la page d'arrivée demande une connexion ou refuse les robots : $1",
  ],
  [
    /^no purchase, price or sign-up control to press$/,
    "aucun bouton d'achat, de prix ou d'inscription",
  ],
  [
    /^no export, privacy or contact control to press$/,
    "aucun lien d'export, de confidentialité ou de contact",
  ],
  [/^no language switch to press$/, "aucun sélecteur de langue"],

  // ------------------------------------------------------------------------ security
  [/^absent$/, "absent"],
  [/^missing$/, "manquant"],
  [/^none$/, "aucun"],
  [/^none found$/, "rien trouvé"],
  [/^withheld$/, "valeur masquée"],
  [/^served over http$/, "page servie en http, sans chiffrement"],
  [/^no max-age$/, "en-tête présent, sans durée (max-age)"],
  [/^max-age=0 \(HSTS disabled\)$/, "max-age=0 : protection désactivée"],
  [/^(max-age=\d+s) \(< 6 months\)$/, "$1, moins de six mois"],
  [
    /^(?:meta http-equiv \(header preferred\): )?present but no default-src or script-src$/,
    "politique présente, mais sans règle pour les scripts",
  ],
  [
    /^(?:meta http-equiv \(header preferred\): )?weak script sources: (.*)$/,
    "sources de scripts trop ouvertes : $1",
  ],
  [
    /^meta http-equiv \(header preferred\): (.*)$/,
    "déclarée dans la page, un en-tête serait plus sûr : $1",
  ],
  [/^(x-frame-options: .*?) \(ineffective\)(.*)$/, "$1, sans effet$2"],
  [
    /^password form posts to (.*)$/,
    (a) => `le formulaire de mot de passe envoie vers ${a.replace("[url]", "un autre serveur")}`,
  ],
  [/^posts to (.*)$/, (a) => `envoi vers ${a.replace("[url]", "le site lui-même")}`],
  [/^no password form.*$/, "aucun formulaire de mot de passe"],
  [/^no x-powered-by$/, "aucune technologie annoncée"],
  [/^no server header$/, "aucun en-tête « server »"],
  [/^no (?:cookie set on this response.*|\[header\])$/, "aucun cookie déposé"],
  [/^(\d+) cookies; missing (.*)$/, (a, b) => `${n(a, "cookie")}, il manque : ${b}`],
  [/^missing (.+)$/, "il manque : $1"],
  [/^page is not https$/, "la page n'est pas en https"],
  [
    /^(\d+) http:\/\/ resource\(s\)$/,
    (a) => `${n(a, "ressource chargée", "ressources chargées")} en http`,
  ],
  [/^no cross-origin script.*$/, "aucune ressource tierce à vérifier"],
  [
    /^(\d+) of (\d+) without integrity: (.*)$/,
    (a, b, c) =>
      `${n(a, "ressource tierce", "ressources tierces")} sur ${b} sans empreinte de contrôle${c === "[url]" ? "" : ` : ${c}`}`,
  ],
  [
    /^(\d+) cross-origin resource\(s\) with integrity$/,
    (a) => `${n(a, "ressource tierce", "ressources tierces")} avec empreinte de contrôle`,
  ],
  [/^a key-like string appears in the document$/, "une chaîne qui ressemble à une clé est visible"],
  [
    /^a Google browser key appears in the document: restrict it to your own sites$/,
    "une clé Google de navigateur est visible : limitez-la à vos propres sites",
  ],
  [/^scanned the visible text$/, "texte visible relu"],
  [/^unknown content type$/, "type de contenu inconnu"],
  [/^(.*) · no nosniff$/, "$1, sans nosniff"],

  // -------------------------------------------------------------------- page quality
  [
    /^(?:client-rendered shell|the response is a client-rendered shell).*$/,
    "page dessinée en JavaScript, lecture par navigateur requise",
  ],
  [/^html5 doctype$/, "doctype HTML5"],
  [/^no lang attribute$/, "aucun attribut lang"],
  [/^invalid: (.*)$/, "valeur non valable : $1"],
  [/^meta viewport missing$/, "balise viewport absente"],
  [/^zoom disabled$/, "agrandissement bloqué"],
  [/^no width=device-width$/, "width=device-width absent"],
  [/^no images$/, "aucune image"],
  [/^(\d+) of (\d+) without alt$/, (a, b) => `${n(a, "image")} sur ${b} sans texte alternatif`],
  [
    /^(\d+) h1, (\d+) heading\(s\)$/,
    (a, b) => `${n(a, "titre principal", "titres principaux")}, ${n(b, "titre")} au total`,
  ],
  [/^h(\d) then h(\d)$/, "un titre h$1 suivi d'un h$2"],
  [/^(\d+) heading\(s\) in order$/, (a) => `${n(a, "titre")} dans l'ordre`],
  [/^(\d+) kB of HTML$/, "$1 ko de HTML"],
  [/^(\d+) inline style attribute\(s\)$/, (a) => `${n(a, "style")} en ligne`],
  [/^no form fields$/, "aucun champ de formulaire"],
  [/^(\d+) of (\d+) unlabelled$/, (a, b) => `${n(a, "champ")} sur ${b} sans étiquette`],
  [
    /^(\d+) duplicated: (.*)$/,
    (a, b) => `${n(a, "identifiant en double", "identifiants en double")} : ${b}`,
  ],
  [/^no duplicate id$/, "aucun identifiant en double"],
  [/^no links$/, "aucun lien"],
  [
    /^(\d+) of (\d+) with no accessible name$/,
    (a, b) => `${n(a, "lien")} sur ${b} sans nom lisible`,
  ],
  [
    /^(\d+) generic link text$/,
    (a) => `${n(a, "lien au texte vague", "liens au texte vague")} (« ici », « en savoir plus »)`,
  ],
  [/^(\d+) named link\(s\)$/, (a) => `${n(a, "lien nommé", "liens nommés")}`],
  [/^no exposed iframe$/, "aucun cadre intégré"],
  [
    /^(\d+) of (\d+) without a title$/,
    (a, b) => `${n(a, "cadre intégré", "cadres intégrés")} sur ${b} sans titre`,
  ],
  [/^measured from the JavaScript-rendered document$/, "page lue après l'exécution du JavaScript"],
  [/^content present in the HTML$/, "contenu présent dans le HTML reçu"],
  [/^no img(?: element)?.*$/, "aucune image"],
  [/^no images? to (?:request|judge)$/, "aucune image"],
  [
    /^(\d+) of (\d+) img without an alt attribute$/,
    (a, b) => (b === "0" ? "aucune image" : `${n(a, "image")} sur ${b} sans texte alternatif`),
  ],
  [
    /^all (\d+) image\(s\) have an empty or missing alt: nothing describes them$/,
    (a) =>
      alone(a)
        ? "la seule image n'a aucune description"
        : `aucune des ${a} images n'a de description`,
  ],
  [
    /^(\d+) filename-like alt(?:, "(.*)" repeated (\d+) times)?$/,
    (a, b, c) =>
      [
        a === "0" && b
          ? ""
          : `${n(a, "description copiée", "descriptions copiées")} d'un nom de fichier`,
        b ? `« ${b} » répété ${c} fois` : "",
      ]
        .filter(Boolean)
        .join(", "),
  ],
  [
    /^(\d+) of (\d+) img without width\/height$/,
    (a, b) => (b === "0" ? "aucune image" : `${n(a, "image")} sur ${b} sans dimensions`),
  ],
  [
    /^only (\d+) image\(s\).*$/,
    (a) => (a === "0" ? "aucune image" : `${n(a, "image")}, rien à différer`),
  ],
  [
    /^(\d+) of (\d+) img without loading="lazy"$/,
    (a, b) => `${n(a, "image chargée", "images chargées")} d'emblée, sur ${b}`,
  ],
  [/^image URLs were not probed by this run$/, "les images n'ont pas été demandées par ce scan"],
  [/^not probed: .*$/, "non vérifié : aucune image n'a été demandée"],
  [/^no image URL matched a probe$/, "aucune image demandée ne correspond à la page"],
  [
    /^(\d+) of (\d+) image\(s\) did not answer$/,
    (a, b) => `${n(a, "image")} sur ${b} sans réponse`,
  ],
  [
    /^(\d+) of (\d+) image\(s\) answered with zero bytes$/,
    (a, b) => `${n(a, "image vide", "images vides")} sur ${b}`,
  ],
  [
    /^(\d+) of (\d+) image\(s\) are 1–2 px tracking pixels$/,
    (a, b) => `${n(a, "pixel")} de suivi sur ${b} images`,
  ],
  [/^(\d+) image\(s\) above 500 kB$/, (a) => `${n(a, "image")} de plus de 500 ko`],
  [
    /^(\d+) image URL\(s\) answered with a non-image content type$/,
    (a) => `${n(a, "adresse d'image", "adresses d'images")} sans image au bout`,
  ],

  // ------------------------------------------------------------------------ journeys
  [/^no checkout, cart or order link on this page.*$/, "aucun lien d'achat sur cette page"],
  [/^no entry point to the journey was found on this page$/, "aucun lien d'achat sur cette page"],
  [
    /^an entry point to the journey was found \(exact location withheld\)$/,
    "un lien d'achat est présent (adresse masquée)",
  ],
  [
    /^the entry point answers \(exact location and status withheld\)$/,
    "la page d'achat répond (adresse masquée)",
  ],
  [/^the entry point does not answer$/, "la page d'achat ne répond pas correctement"],
  [
    /^the entry point refuses an anonymous visitor \(HTTP (\d+)\)$/,
    "la page d'achat refuse un visiteur anonyme (HTTP $1)",
  ],
  [
    /^the entry point refuses an anonymous visitor \(status withheld\)$/,
    "la page d'achat refuse un visiteur anonyme",
  ],
  [/^HTTP (\d+) on (.*)$/, "HTTP $1 sur $2"],
  [/^could not be reached: (.*)$/, "page injoignable : $1"],
  [/^not probed in light mode.*$/, "non vérifié : la page d'achat n'a pas été demandée"],
  [/^no checkout entry point was found on this page$/, "aucun lien d'achat sur cette page"],
  [/^no entry point: no payment transport to verify$/, "aucun lien d'achat, rien à vérifier"],
  [/^none announced in the HTML.*$/, "aucun moyen de paiement annoncé"],
  [/^no checkout form.*$/, "aucun formulaire de commande"],
  [/^a token field is present$/, "un jeton de protection est présent"],
  [/^no token field in the checkout form$/, "aucun jeton dans le formulaire de commande"],
  [/^a refund or returns reference appears in the page$/, "le remboursement est mentionné"],
  [/^no refund or returns path on this page$/, "aucune mention de remboursement"],
  [
    /^nothing is sold on this page: no refund to describe$/,
    "rien n'est vendu sur cette page : aucun remboursement à décrire",
  ],
  [
    /^no webhook endpoint is exposed in the HTML.*$/,
    "aucune adresse de webhook visible dans la page",
  ],

  // ------------------------------------------------------------------- international
  [/^no content-type$/, "type de contenu non déclaré"],
  [/^absent: no second declaration to contradict$/, "absent, rien à contredire"],
  [
    /^(\d+) alternate link\(s\)$/,
    (a) => `${n(a, "version traduite déclarée", "versions traduites déclarées")}`,
  ],
  [/^none declared: monolingual page$/, "aucune version traduite déclarée"],
  [/^rtl declared$/, "écriture de droite à gauche déclarée"],
  [/^no direction declared: browser default LTR$/, "sens d'écriture non déclaré : gauche à droite"],
  [/^none found in the visible text$/, "rien trouvé dans le texte visible"],
  [/^no price pattern in the visible text$/, "aucun prix dans le texte visible"],
  [
    /^symbol after the amount \(fr\/de convention\)(?: · symbol before the amount \(en convention\))$/,
    "deux écritures : symbole après le montant, et symbole avant",
  ],
  [/^symbol after the amount \(fr\/de convention\)$/, "symbole après le montant, à la française"],
  [/^symbol before the amount \(en convention\)$/, "symbole avant le montant, à l'anglaise"],
  [/^no fields: no input hint to give$/, "aucun champ de formulaire"],
  [/^no personal field: no input hint to give$/, "aucun champ personnel à remplir"],
  [
    /^(\d+) tel, (\d+) with autocomplete$/,
    (a, b) => `${n(a, "champ")} de téléphone, ${n(b, "champ")} avec remplissage automatique`,
  ],
  [/^none found: no translation switch to reach$/, "aucun sélecteur de langue"],
  [/^a language affordance appears in the page$/, "un sélecteur de langue est présent"],

  // --------------------------------------------------------------------- portability
  [/^(\d+) downloadable artifact\(s\)$/, (a) => `${n(a, "fichier")} à télécharger`],
  [/^none offered on this page$/, "aucun export proposé sur cette page"],
  [/^no JSON-LD block$/, "aucun bloc JSON-LD"],
  [
    /^(\d+) of (\d+) JSON-LD block\(s\) parse$/,
    (a, b) => `${n(a, "bloc JSON-LD lisible", "blocs JSON-LD lisibles")} sur ${b}`,
  ],
  [/^no API endpoint exposed in the HTML$/, "aucune adresse d'API visible dans le HTML"],
  [
    /^(\d+) API endpoint\(s\) exposed in the HTML$/,
    (a) => `${n(a, "adresse d'API visible", "adresses d'API visibles")} dans le HTML`,
  ],
  [/^print stylesheet present$/, "feuille de style d'impression présente"],
  [
    /^the external stylesheets were not read: print rules may be there$/,
    "feuilles de style externes non lues : les règles d'impression y sont peut-être",
  ],
  [/^not detected in the HTML$/, "non détecté dans le HTML"],

  // ----------------------------------------------------------------- the whole site
  [/^no page could be read, so no link could be followed$/, "aucune page lue, aucun lien suivi"],
  [/^no broken link among (\d+) pages?$/, (a) => `aucun lien cassé sur ${n(a, "page")}`],
  [
    /^(\d+) of (\d+) pages answer an error: (.*)$/,
    (a, b, c) =>
      `${n(a, "page")} sur ${b} en erreur${/\[path\]/.test(c) ? "" : ` : ${c.replaceAll("unreachable", "injoignable")}`}`,
  ],
  [/^no crawled page redirected$/, "aucune redirection"],
  [
    /^(\d+) of (\d+) pages land on another URL$/,
    (a, b) => `${n(a, "page redirigée", "pages redirigées")} sur ${b}`,
  ],
  [
    /^only (\d+) titled page read: nothing to compare$/,
    (a) => `${n(a, "page titrée lue", "pages titrées lues")}, rien à comparer`,
  ],
  [/^all (\d+) titled pages are distinct$/, "$1 pages, toutes avec un titre différent"],
  [
    /^(\d+) pages share (?:one title|(\d+) titles): “(.*)” on (\d+) of them$/,
    (a, _b, c, d) => `${n(a, "page")} au titre partagé, dont « ${c} » sur ${d}`,
  ],
  [/^no page could be read$/, "aucune page n'a pu être lue"],
  [/^no page (?:was )?read$/, "aucune page lue"],
  [
    /^all (\d+) pages? (?:has|have) a title$/,
    (a) => `${n(a, "page lue", "pages lues")}, avec un titre`,
  ],
  [
    /^(\d+) of (\d+) pages? (?:has|have) no <title>$/,
    (a, b) => `${n(a, "page")} sur ${b} sans titre`,
  ],
  [/^heaviest page is (\d+) kB of HTML$/, "la page la plus lourde fait $1 ko de HTML"],
  [
    /^(\d+) pages? above (\d+) kB of HTML \(heaviest (\d+) kB\)$/,
    (a, b, c) => `${n(a, "page")} de plus de ${b} ko de HTML (la plus lourde : ${c} ko)`,
  ],
  [/^slowest page answered in (\d+) ms$/, "la page la plus lente a répondu en $1 ms"],
  [
    /^(\d+) pages? took over (\d+) ms \(slowest (\d+) ms\)$/,
    (a, b, c) => `${n(a, "page")} à plus de ${b} ms (la plus lente : ${c} ms)`,
  ],
  [/^no page was measured$/, "aucune page mesurée"],
  [
    /^(\d+) pages? served over (https?)$/,
    (a, b) => `${n(a, "page servie", "pages servies")} en ${b}`,
  ],
  [/^no https page was measured.*$/, "aucune page en https : rien à juger ici"],
  [/^every measured page sends HSTS$/, "toutes les pages mesurées envoient HSTS"],
  [
    /^(\d+) of (\d+) pages sends? no Strict-Transport-Security$/,
    (a, b) => `${n(a, "page")} sur ${b} sans HSTS`,
  ],
  [/^sitemap\.xml declares (\d+) URL\(s\)$/, (a) => `sitemap.xml déclare ${n(a, "adresse")}`],
  [/^no sitemap\.xml at the origin root$/, "aucun sitemap.xml à la racine"],
  [/^robots\.txt present, no path disallowed$/, "robots.txt présent, aucun chemin interdit"],
  [/^robots\.txt disallows (\d+) path\(s\)$/, (a) => `robots.txt interdit ${n(a, "chemin")}`],
  [/^no robots\.txt at the origin root$/, "aucun robots.txt à la racine"],
  [/^no \.map file referenced by the crawled pages$/, "aucun fichier .map référencé"],
  [
    /^(\d+) source maps? referenced from (\d+) pages$/,
    (a, b) =>
      `${n(a, "fichier .map référencé", "fichiers .map référencés")} depuis ${n(b, "page")}`,
  ],
  [/^every referenced asset is https$/, "toutes les ressources référencées sont en https"],
  [
    /^(\d+) assets? loaded over http across (\d+) pages$/,
    (a, b) => `${n(a, "ressource")} en http, sur ${n(b, "page")}`,
  ],
  [
    /^(\d+) pages read, crawl stopped by the (depth|page) limit$/,
    (a, b) =>
      `${n(a, "page lue", "pages lues")}, arrêt à la limite de ${b === "depth" ? "profondeur" : "pages"}`,
  ],
  [
    /^(\d+) pages read, no limit reached$/,
    (a) => `${n(a, "page lue", "pages lues")}, sans limite atteinte`,
  ],

  // ----------------------------------------------------------------- exposed surface
  [/^no JavaScript bundle was read$/, "aucun fichier JavaScript lu"],
  [/^light scan: .*$/, "lecture rapide : le JavaScript et les sondes n'ont pas été demandés"],
  [
    /^(\d+) route\(s\) and (\d+) third-party host\(s\) read from (\d+) bundle\(s\)$/,
    (a, b, c) =>
      `${n(a, "adresse d'API", "adresses d'API")} et ${n(b, "serveur tiers", "serveurs tiers")} dans ${n(c, "fichier")} JavaScript`,
  ],
  [/^no privileged-looking route in the bundle$/, "aucune adresse d'administration visible"],
  [
    /^(\d+) of (\d+) privileged route\(s\) never appear in the page$/,
    (a, b) =>
      `${n(a, "adresse sensible absente", "adresses sensibles absentes")} de la page, sur ${b}`,
  ],
  [/^the bundle talks to no third-party host$/, "aucun serveur tiers contacté par le code"],
  [
    /^(\d+) third-party host\(s\): (.*)$/,
    (a, b) => `${n(a, "serveur tiers", "serveurs tiers")} : ${b}`,
  ],
  [/^no build or platform header$/, "aucun en-tête ne nomme la plateforme"],
  [
    /^(\d+) fingerprint header\(s\): (.*)$/,
    (a, b) => `${n(a, "en-tête")} qui ${alone(a) ? "nomme" : "nomment"} la plateforme : ${b}`,
  ],
  [
    /^environment variables are inlined in the HTML$/,
    "des variables d'environnement sont dans le HTML",
  ],
  [/^no inlined environment variable$/, "aucune variable d'environnement dans le HTML"],
  [/^no source map reachable$/, "aucun fichier .map accessible"],
  [
    /^(\d+) source map\(s\) served: (.*)$/,
    (a, b) => `${n(a, "fichier .map accessible", "fichiers .map accessibles")} : ${b}`,
  ],
  [/^no debug endpoint probed$/, "aucune adresse de débogage essayée"],
  [
    /^(\d+) debug endpoint\(s\) answer: (.*)$/,
    (a, b) =>
      `${n(a, "adresse de débogage", "adresses de débogage")} ${alone(a) ? "répond" : "répondent"} : ${b}`,
  ],
  [
    /^(\d+) debug path\(s\) probed, none answered$/,
    (a) => `${n(a, "adresse de débogage essayée", "adresses de débogage essayées")}, sans réponse`,
  ],
  [/^no configuration file answered$/, "aucun fichier de configuration accessible"],
  [
    /^(\d+) configuration file\(s\) served: (.*)$/,
    (a, b) =>
      `${n(a, "fichier de configuration accessible", "fichiers de configuration accessibles")} : ${b}`,
  ],
  [/^no authenticated probe answered$/, "aucune sonde n'a obtenu de réponse"],
  [
    /^(\d+) route\(s\) refuse an anonymous request, (\d+) answer: (.*)$/,
    (a, b, c) =>
      `${n(a, "adresse")} ${alone(a) ? "refuse" : "refusent"} un visiteur anonyme, ${b} ${alone(b) ? "répond" : "répondent"} : ${c}`,
  ],
  [
    /^every probed route refuses an anonymous request \((\d+)\)$/,
    (a) => `${n(a, "adresse essayée", "adresses essayées")}, aucune ouverte à un visiteur anonyme`,
  ],
  [
    /^every probed route answers anonymously \((\d+)\)$/,
    (a) => `${n(a, "adresse essayée", "adresses essayées")}, sans accès refusé`,
  ],
  [/^no probed route answered with a server error$/, "aucune erreur de serveur"],
  [
    /^(\d+) route\(s\) answered 5xx: (.*)$/,
    (a, b) => `${n(a, "adresse")} en erreur de serveur : ${b}`,
  ],
  [
    /^(\d+) active probe\(s\) not sent: no ownership proof$/,
    (a) =>
      `${n(a, "sonde active non envoyée", "sondes actives non envoyées")} : le site n'est pas prouvé vôtre`,
  ],
  [
    /^(\d+) active probe\(s\) sent with \w+ ownership$/,
    (a) => `${n(a, "sonde active envoyée", "sondes actives envoyées")}, propriété établie`,
  ],
];

/** `3 image(s)` → `3 images`, `1 image(s)` → `1 image`: the old plural marks, resolved. */
function agree(text: string): string {
  return text.replace(
    /(\d+)(\D*?)\(s\)/g,
    (_, count: string, word: string) => `${count}${word}${count === "1" ? "" : "s"}`
  );
}

/** Values that read the same in every language: a protocol, a status, a raw header. */
export function isRawValue(observed: string): boolean {
  return /^(?:https?|HTTP \d+|width=device-width|Secure, HttpOnly, SameSite|max-age=\d+s)$/.test(
    observed
  );
}

/** The French sentence for an observation, or null when the engine said something new. */
export function frenchObservation(observed: string): string | null {
  for (const [pattern, say] of OBSERVED_FR) {
    const match = pattern.exec(observed);
    if (!match) continue;
    return typeof say === "string"
      ? observed.replace(pattern, say)
      : say(...match.slice(1).map((group) => group ?? ""));
  }
  return null;
}

export function observedText(observed: string, locale: "fr" | "en"): string {
  return locale === "en" ? agree(observed) : (frenchObservation(observed) ?? agree(observed));
}

/** A check that says it did not look was not answered, whatever status carried it here. */
const UNANSWERED =
  /client-rendered shell|requires a browser|^image URLs were not probed|^not probed|not sent: no ownership proof$|^light scan:/;

export function isUnanswered(observed: string): boolean {
  return UNANSWERED.test(observed);
}
