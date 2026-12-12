import { Link } from "react-router";
import { AsciiHero, AsciiHeroCopy } from "../components/AsciiHero.js";
import { useI18n } from "../i18n/index.js";
import { Section } from "../layouts/BrandLayout.js";

/**
 * La landing est réduite à l'essentiel : le héros ASCII, les chiffres
 * tranquilles, un seul appel à l'action. Les anciennes sections fiches
 * (moteur, CLI, lecture IA, mur de modules) ont été retirées avec la
 * double DA — le site n'a plus qu'une seule direction artistique.
 */

/** Premier rapport en trois commandes : la seule chose à faire ensuite. */
const STEPS: { cmd: string; what: string; out: string }[] = [
  {
    cmd: "npm i -g proofcore",
    what: "Installe la CLI. Node 22, macOS, Linux et Windows.",
    out: "added 1 package",
  },
  {
    cmd: "proofcore init",
    what: "Écrit proofcore.config.ts à côté de l'application : la cible, les modules, les jeux de données localisés.",
    out: "config written · 6 modules",
  },
  {
    cmd: "proofcore test --report html",
    what: "Exécute les contrôles sur votre machine ou en CI et écrit un rapport autonome, avec la commande qui reproduit chaque échec.",
    out: "WORLD 41/42 · FLOW 18/18 · EXIT 9/9",
  },
];

/** Ce que la suite contient, compté : chaque nombre est une structure du produit. */
const FACTS: { value: string; label: string; note: string }[] = [
  { value: "5", label: "modules", note: "WORLD · FLOW · EXIT · FAIL · CLEAN" },
  { value: "11", label: "entités partagées", note: "projet · exécution · constat · rapport…" },
  { value: "4", label: "formats de rapport", note: "texte · JSON · JUnit · HTML" },
];
/** Chaque commande, caractère par caractère : elle s'écrit à l'écran. Le
 *  préfixe est sa position, stable et unique — la liste ne bouge jamais. */
const STEP_GLYPHS: { id: string; char: string }[][] = STEPS.map((step, stepIndex) =>
  Array.from(`$ ${step.cmd}`).map((char, cell) => ({ id: `${stepIndex}-${cell}`, char }))
);

export function Home() {
  const { t } = useI18n();

  return (
    <>
      {/* ---------- héros ASCII : la vague redessinée en glyphes ---------- */}
      <AsciiHero>
        <AsciiHeroCopy
          eyebrow={t("hero.position")}
          titlePre={t("hero.title.pre")}
          titlePre2={t("hero.title.pre2")}
          titleMid={t("hero.title.mid")}
          titleAccent={t("hero.title.accent")}
          lede={t("hero.lede")}
          example={t("hero.example")}
          cli={t("hero.cli")}
          cta={t("hero.cta.primary")}
          ctaNote={t("hero.cta.note")}
          to="/signup?next=/app/start"
        />
      </AsciiHero>

      {/* ---------- le premier rapport, en clair ----------
          Trois commandes et leur sortie réelle : c'est le seul écran de
          produit qui manquait entre le héros et le prix. Les lignes sont
          du texte monospace lisible, pas une fenêtre flottante. Le titre
          du bloc est le nom de la machine, pas un argument. */}
      <Section wrap={false}>
        <div className="mx-auto grid max-w-[1240px] items-start gap-10 px-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16 lg:px-8">
          <div>
            <h2 className="max-w-[16ch] text-balance text-[clamp(1.7rem,3.4vw,2.6rem)] font-semibold leading-[1.06] tracking-[-0.03em] text-ink">
              {t("home.start.title")}
            </h2>
            <p className="mt-4 max-w-[46ch] text-[0.98rem] leading-relaxed text-muted">
              {t("home.start.lede")}
            </p>
            <ul className="station-facts mt-8">
              {FACTS.map((fact) => (
                <li key={fact.value}>
                  <span className="station-fact-value">{fact.value}</span>
                  <span className="station-fact-label">{fact.label}</span>
                  <span className="station-fact-note">{fact.note}</span>
                </li>
              ))}
            </ul>
          </div>
          <ol className="station-steps" aria-label={t("home.start.steps")}>
            {STEPS.map((step, index) => (
              // Chaque commande s'écrit au moment où on la lit : la ligne de
              // code est tracée, pas révélée. C'est la seule entrée animée de
              // cette section, et elle ne bouge plus ensuite.
              <li
                key={step.cmd}
                className="station-step"
                style={{ animationDelay: `${120 + index * 140}ms` }}
              >
                <code className="station-cmd">
                  {(STEP_GLYPHS[index] ?? []).map((glyph, cell) => (
                    <span
                      key={glyph.id}
                      className="station-glyph"
                      style={{ animationDelay: `${180 + index * 140 + cell * 16}ms` }}
                    >
                      {glyph.char}
                    </span>
                  ))}
                </code>
                <p className="station-what">{step.what}</p>
                <p className="station-out">{step.out}</p>
              </li>
            ))}
          </ol>
        </div>
      </Section>

      {/* ---------- final CTA ---------- */}
      <Section>
        <div className="peint-final px-6 py-12 sm:px-10 sm:py-14">
          {/* Le bandeau est en deux colonnes : le titre en encre inversée,
              et sous lui la suite. Un seul bouton — l'autre chemin est une
              ligne de texte, pas un second bouton de même poids. */}
          <div className="mx-auto flex max-w-[1100px] flex-col gap-8 md:flex-row md:items-end md:justify-between">
            <div>
              <h2 className="max-w-[22ch] text-balance text-[clamp(1.9rem,4.2vw,3.2rem)] font-semibold leading-[1.04] tracking-[-0.035em]">
                {t("home.cta.title")}
              </h2>
              <p className="mt-4 max-w-[52ch] text-[0.95rem] leading-relaxed">
                {t("home.cta.lede")}
              </p>
            </div>
            <div className="flex flex-col gap-3 md:items-end">
              <Link to="/signup" className="btn btn-primary">
                {t("home.cta.primary")}
              </Link>
              <Link
                to="/pricing"
                className="text-[0.86rem] underline decoration-1 underline-offset-4"
              >
                {t("home.cta.pricing")}
              </Link>
            </div>
          </div>
        </div>
      </Section>
    </>
  );
}
