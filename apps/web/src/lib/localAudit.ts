/**
 * L'audit de fichiers, dans le navigateur.
 *
 * Deux promesses, et rien d'autre :
 *
 *  1. **Aucun serveur n'est lancé.** Les fichiers choisis sont lus par la page, analysés
 *     par ce module, et ne partent nulle part. Ce n'est pas une option de confidentialité
 *     affichée : il n'y a aucun `fetch` dans ce fichier, donc un fichier ne peut pas
 *     quitter la machine par ce chemin.
 *  2. **Un constat porte toujours sa preuve.** Chaque résultat nomme le fichier, la ligne
 *     quand elle existe, ce qui a été observé, et pourquoi c'est un problème. Aucune note,
 *     aucun score inventé : trois constats sont trois constats.
 *
 * Les règles sont volontairement peu nombreuses et vérifiables à la main. Une règle qui
 * ne peut pas être contredite par une ligne du fichier n'entre pas ici.
 */

export type LocalStatus = "FAIL" | "WARN" | "PASS";

export interface LocalFile {
  /** Chemin relatif tel que le navigateur le donne (`src/app.js`, `public/index.html`). */
  path: string;
  /** Contenu texte. Les fichiers binaires ne sont pas analysés. */
  text: string;
}

export interface LocalFinding {
  /** Règle stable, pour comparer deux audits : `fail:secret`, `clean:html_lang`. */
  id: string;
  module: "fail" | "clean" | "world" | "exit" | "offense";
  status: LocalStatus;
  path: string;
  line: number | null;
  observed: string;
  why: string;
}

export interface LocalAuditReport {
  findings: LocalFinding[];
  filesRead: number;
  filesSkipped: number;
  totals: { fail: number; warn: number; pass: number };
  /** Vrai quand l'audit a trouvé au moins un échec. */
  blocked: boolean;
}

/** Un fichier binaire n'est pas du texte : le lire produirait des faux positifs. */
export function isTextFile(path: string, text: string): boolean {
  // Une extension connue pour être binaire suffit à ne pas la lire comme du texte.
  if (/\.(?:png|jpe?g|gif|webp|ico|pdf|zip|gz|woff2?|ttf|otf|mp4|mp3|wasm)$/i.test(path))
    return false;
  if (text.includes("\u0000")) return false;
  // Un contenu presque entièrement non imprimable est un binaire mal décodé.
  const sample = text.slice(0, 4000);
  if (sample.length === 0) return true;
  let printable = 0;
  for (const char of sample) {
    const code = char.codePointAt(0) ?? 0;
    if (code === 9 || code === 10 || code === 13 || (code >= 32 && code !== 127)) printable += 1;
  }
  return printable / sample.length > 0.9;
}

const lineOf = (text: string, index: number): number => text.slice(0, index).split("\n").length;

const SECRET_PATTERNS: { id: string; test: RegExp; observed: string; why: string }[] = [
  {
    id: "fail:stripe_live_key",
    test: /\bsk_live_[A-Za-z0-9]{16,}/,
    observed: "une clé Stripe de production",
    why: "Une clé de production dans un fichier se lit, se copie et se réutilise : elle doit vivre dans un gestionnaire de secrets.",
  },
  {
    id: "fail:aws_access_key",
    test: /\bAKIA[0-9A-Z]{16}\b/,
    observed: "un identifiant d'accès AWS",
    why: "Un identifiant AWS en clair donne accès à un compte de facturation et de données.",
  },
  {
    id: "fail:private_key",
    test: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
    observed: "une clé privée collée dans le fichier",
    why: "Une clé privée versionnée ne se révoque pas par un commit : elle se révoque chez le fournisseur.",
  },
  {
    id: "fail:password_literal",
    test: /\b(?:password|passwd|pwd)\s*[:=]\s*["'][^"'\s]{6,}["']/i,
    observed: "un mot de passe écrit en clair",
    why: "Un mot de passe dans le code est le même pour tous les déploiements, et il reste dans l'historique.",
  },
];

const DANGER_PATTERNS: { id: string; test: RegExp; observed: string; why: string }[] = [
  {
    id: "offense:eval",
    test: /\beval\s*\(/,
    observed: "un appel à eval()",
    why: "eval() exécute une chaîne : si cette chaîne vient d'une entrée, c'est une exécution de code à distance.",
  },
  {
    id: "offense:shell_interpolation",
    test: /\b(?:exec|execSync|spawnSync)\s*\(\s*`/,
    observed: "une commande composée avec un gabarit",
    why: "Une commande construite par interpolation accepte ce que l'entrée contient : c'est une injection de commande.",
  },
];

/** Les règles HTML d'un dossier : celles qu'un humain peut vérifier en ouvrant le fichier. */
function auditHtml(file: LocalFile, out: LocalFinding[]): void {
  const lower = file.text.toLowerCase();
  if (!/<html[\s>]/.test(lower)) return;

  if (!/<html[^>]*\slang\s*=/.test(lower)) {
    out.push({
      id: "clean:html_lang",
      module: "clean",
      status: "FAIL",
      path: file.path,
      line: null,
      observed: "la balise <html> n'a pas d'attribut lang",
      why: "Sans lang, la synthèse vocale et la traduction du navigateur partent sur la mauvaise langue.",
    });
  }
  if (!/<meta[^>]+name=["']viewport["']/.test(lower)) {
    out.push({
      id: "clean:viewport",
      module: "clean",
      status: "FAIL",
      path: file.path,
      line: null,
      observed: "aucune balise meta viewport",
      why: "Sans viewport, un téléphone affiche la page comme un écran de bureau, en tout petit.",
    });
  }
  if (!/<h1[\s>]/.test(lower)) {
    out.push({
      id: "clean:headings",
      module: "clean",
      status: "WARN",
      path: file.path,
      line: null,
      observed: "aucun titre <h1>",
      why: "Une page sans titre principal n'a pas de point d'entrée pour un lecteur d'écran.",
    });
  }
  for (const match of file.text.matchAll(/<img\b[^>]*>/gi)) {
    const tag = match[0];
    if (!/\balt\s*=/.test(tag.toLowerCase())) {
      out.push({
        id: "clean:image_alt",
        module: "clean",
        status: "FAIL",
        path: file.path,
        line: lineOf(file.text, match.index ?? 0),
        observed: `<img> sans alt : ${tag.slice(0, 70)}`,
        why: "Une image sans texte de remplacement est muette pour qui ne la voit pas.",
      });
    }
  }
  for (const match of file.text.matchAll(
    /<(?:script|link|img|iframe)\b[^>]*(?:src|href)\s*=\s*["'](http:\/\/[^"']+)/gi
  )) {
    out.push({
      id: "clean:mixed_content",
      module: "clean",
      status: "WARN",
      path: file.path,
      line: lineOf(file.text, match.index ?? 0),
      observed: `ressource appelée en http : ${match[1]}`,
      why: "Une page servie en https qui charge une ressource http est bloquée par le navigateur, ou mélangée.",
    });
  }
}

export function auditLocalFiles(files: LocalFile[]): LocalAuditReport {
  const findings: LocalFinding[] = [];
  let filesRead = 0;
  let filesSkipped = 0;

  for (const file of files) {
    if (!isTextFile(file.path, file.text)) {
      filesSkipped += 1;
      continue;
    }
    filesRead += 1;

    // Un fichier d'environnement versionné est un constat à lui seul, même vide.
    if (
      /(^|\/)\.env(\.|$)/.test(file.path) &&
      !/\.example$|\.sample$|\.template$/.test(file.path)
    ) {
      findings.push({
        id: "fail:env_file",
        module: "fail",
        status: "FAIL",
        path: file.path,
        line: null,
        observed: "un fichier d'environnement est présent dans le dossier",
        why: "Le fichier existe, donc il a été partagé ou commité : ce qu'il contient doit être considéré comme lu.",
      });
    }

    for (const rule of SECRET_PATTERNS) {
      const match = rule.test.exec(file.text);
      if (!match) continue;
      findings.push({
        id: rule.id,
        module: "fail",
        status: "FAIL",
        path: file.path,
        line: lineOf(file.text, match.index),
        observed: rule.observed,
        why: rule.why,
      });
    }

    for (const rule of DANGER_PATTERNS) {
      const match = rule.test.exec(file.text);
      if (!match) continue;
      findings.push({
        id: rule.id,
        module: "offense",
        status: "FAIL",
        path: file.path,
        line: lineOf(file.text, match.index),
        observed: rule.observed,
        why: rule.why,
      });
    }

    if (/\.html?$/i.test(file.path)) auditHtml(file, findings);

    if (/package\.json$/i.test(file.path)) {
      try {
        JSON.parse(file.text);
      } catch {
        findings.push({
          id: "exit:package_json_invalid",
          module: "exit",
          status: "FAIL",
          path: file.path,
          line: null,
          observed: "package.json n'est pas un JSON valide",
          why: "Un manifeste illisible casse l'installation, donc la sortie du projet vers une autre machine.",
        });
      }
    }
  }

  const totals = { fail: 0, warn: 0, pass: 0 };
  for (const finding of findings) {
    if (finding.status === "FAIL") totals.fail += 1;
    else if (finding.status === "WARN") totals.warn += 1;
    else totals.pass += 1;
  }

  return {
    findings: findings.sort(
      (a, b) => a.path.localeCompare(b.path) || (a.line ?? 0) - (b.line ?? 0)
    ),
    filesRead,
    filesSkipped,
    totals,
    blocked: totals.fail > 0,
  };
}

/** Le libellé court d'une règle, pour le regroupement à l'écran. */
export function ruleLabel(id: string): { fr: string; en: string } {
  const labels: Record<string, { fr: string; en: string }> = {
    "fail:env_file": { fr: "Fichier d'environnement", en: "Environment file" },
    "fail:stripe_live_key": { fr: "Clé Stripe de production", en: "Stripe live key" },
    "fail:aws_access_key": { fr: "Identifiant AWS", en: "AWS access key" },
    "fail:private_key": { fr: "Clé privée", en: "Private key" },
    "fail:password_literal": { fr: "Mot de passe en clair", en: "Plaintext password" },
    "offense:eval": { fr: "Appel à eval()", en: "eval() call" },
    "offense:shell_interpolation": { fr: "Commande interpolée", en: "Interpolated command" },
    "clean:html_lang": { fr: "Langue non déclarée", en: "No language declared" },
    "clean:viewport": { fr: "Viewport absent", en: "No viewport" },
    "clean:headings": { fr: "Titre principal absent", en: "No main heading" },
    "clean:image_alt": { fr: "Image sans alt", en: "Image without alt" },
    "clean:mixed_content": { fr: "Ressource http", en: "http resource" },
    "exit:package_json_invalid": { fr: "package.json illisible", en: "Invalid package.json" },
  };
  return labels[id] ?? { fr: id, en: id };
}
