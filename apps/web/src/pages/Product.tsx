import { Link } from "react-router";
import { NameStrip } from "../components/brand/GlyphArt.js";
import { useI18n } from "../i18n/index.js";
import { Section, SectionHeading } from "../layouts/BrandLayout.js";

/**
 * La page produit : un registre, pas une grille de cartes.
 *
 * Six modules numérotés dans l'ordre réel de traversée d'un projet, puis
 * l'assistant en trois faits et le socle partagé en définitions. Les rangs
 * 01–06 sont une information (l'ordre du parcours), pas une décoration de
 * section. Aucun sceau en points, aucune pastille, aucun surtitre.
 */
const ROWS = ["world", "flow", "exit", "fail", "clean", "offense"] as const;

const ASSISTANT = ["browser", "terminal", "tools"] as const;
const SHARED = ["project", "engine", "report", "workspace"] as const;

export function Product() {
  const { t } = useI18n();
  return (
    <>
      <Section>
        <SectionHeading
          as="h1"
          title={t("product.title")}
          lede={t("product.lede")}
          tech={<NameStrip />}
        />
      </Section>

      {/* ---------- les six modules : un registre numéroté ---------- */}
      <Section>
        <SectionHeading title={t("modules.title")} />
        <div className="mt-9 border-t border-line/8">
          {ROWS.map((key, index) => (
            <Link
              key={key}
              to={`/${key}`}
              className="group grid grid-cols-[2.4rem_minmax(0,1fr)] items-start gap-x-5 gap-y-2 border-b border-line/8 py-6 transition-colors hover:bg-surface sm:grid-cols-[3.2rem_minmax(0,1fr)_minmax(0,0.9fr)] sm:gap-x-8 sm:px-3"
            >
              <span className="pt-1 font-mono text-[0.72rem] tabular-nums text-accent">
                {String(index + 1).padStart(2, "0")}
              </span>
              <div>
                <p className="font-mono text-[0.72rem] tracking-[0.14em] text-ink/40">
                  {key.toUpperCase()}
                </p>
                <h3 className="mt-1 text-[1.02rem] font-semibold text-ink/92">
                  {t(`product.rows.${key}.t` as const)}
                </h3>
                <p className="mt-1.5 max-w-[46ch] text-[0.86rem] leading-relaxed text-ink/52">
                  {t(`product.rows.${key}.d` as const)}
                </p>
              </div>
              {/* Les mots-clés du module nomment ce que la CLI inspecte
                  (LOCALE · RTL · CURRENCY…), en monospace lisible. */}
              <p className="col-start-2 font-mono text-[0.76rem] leading-loose text-ink/40 sm:col-start-3">
                {t(`product.rows.${key}.k` as const)}
              </p>
            </Link>
          ))}
        </div>
      </Section>

      {/* ---------- l'assistant : trois faits, trois lignes ---------- */}
      <Section tone="deeper">
        <SectionHeading title={t("product.assistant.title")} lede={t("product.assistant.lede")} />
        <div className="mt-9 border-t border-white/15">
          {ASSISTANT.map((key, index) => (
            <div
              key={key}
              className="grid gap-x-8 gap-y-2 border-b border-white/10 py-5 md:grid-cols-[10rem_minmax(0,0.8fr)_minmax(0,1.2fr)]"
            >
              <p className="font-mono text-[0.7rem] tracking-[0.12em] text-white/35">
                {String(index + 1).padStart(2, "0")} / {key.toUpperCase()}
              </p>
              <h3 className="text-[1rem] font-semibold text-white/90">
                {t(`product.assistant.${key}.t`)}
              </h3>
              <p className="text-[0.86rem] leading-relaxed text-white/55">
                {t(`product.assistant.${key}.d`)}
              </p>
            </div>
          ))}
        </div>
        <p className="mt-6 font-mono text-[0.72rem] leading-relaxed text-white/35">
          CHROMIUM · TABS · COOKIES · ZOOM · FIND — SESSION SUIVIE À LA NAVIGATION
        </p>
      </Section>

      {/* ---------- le socle partagé : définitions à filets ---------- */}
      <Section>
        <SectionHeading title={t("product.shared.title")} />
        <div className="mt-9 grid gap-x-14 border-t border-line/8 md:grid-cols-2">
          {SHARED.map((key) => (
            <div key={key} className="border-b border-line/8 py-6">
              <h3 className="text-[0.98rem] font-semibold text-ink/90">
                {t(`product.shared.${key}.t`)}
              </h3>
              <p className="mt-2 max-w-[56ch] text-[0.86rem] leading-relaxed text-ink/52">
                {t(`product.shared.${key}.d`)}
              </p>
            </div>
          ))}
        </div>
        <div className="mt-9 flex flex-wrap gap-3">
          <Link to="/signup" className="btn btn-primary">
            {t("home.cta.primary")}
          </Link>
          <Link to="/docs" className="btn btn-ghost">
            {t("nav.docs")}
          </Link>
        </div>
      </Section>
    </>
  );
}
