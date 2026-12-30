import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { ModuleShape } from "../components/brand/ModuleShape.js";
import { Film } from "../components/landing/Film.js";
import { PaintStage } from "../components/landing/PaintStage.js";
import { ScanField } from "../components/v2/ScanField.js";
import { StatusMark } from "../components/v2/StatusMark.js";
import { useI18n } from "../i18n/index.js";
import { LANDING, SAMPLE_REPORT } from "../i18n/landing.js";
import { LEAD_MODULES, MODULE_COPY } from "../lib/modules.js";
import { observedText, verdictOf } from "../lib/publicScan.js";
import { revealOnScroll } from "../motion/scroll.js";

const CHECKOUT_BADGE =
  '<a href="https://agentaos.ai/?ref=badge&m=3d176baca5423fd7" data-agentaos-badge="3d176baca5423fd7"><img src="https://app.agentaos.ai/badge/secure-checkout-cards-light.svg" alt="Secure checkout by AgentaOS" width="320" height="36" style="border:0;max-width:100%;height:auto"></a>';

const ScanDialog = lazy(() =>
  import("../components/landing/ScanDialog.js").then((m) => ({ default: m.ScanDialog }))
);

/**
 * What an AI adds, said on arrival. The checks and the visit run without one (the journeys
 * are then chosen by rules); MCP goes through the local `proofcore mcp` server of the CLI.
 */
const AI_NOTE = {
  fr: {
    lead: "Connectez une IA pour en tirer tout le potentiel.",
    body: "Sans elle, les contrôles et la visite fonctionnent déjà. Avec votre clé d'API, elle choisit les parcours, explique et prépare les corrections. Avec MCP, votre assistant lance les tests sur votre machine.",
    link: "Connecter une IA",
  },
  en: {
    lead: "Connect an AI to get the full potential.",
    body: "Without one, the checks and the visit already work. With your API key, it chooses the journeys, explains and prepares the fixes. With MCP, your assistant runs the tests on your machine.",
    link: "Connect an AI",
  },
} as const;

/**
 * The home page.
 *
 * One painted object carries it. It runs through the five module shapes, then is cut into the
 * symbol; further down it is empty when nobody has checked, then takes the shape of each
 * module. Nothing stands in front of it: the film waits at the end. The page is ordinary text
 * in ordinary order; the object is drawn behind it and can be missing without losing a word.
 */
export function Home() {
  const { t, locale } = useI18n();
  const copy = LANDING[locale];
  const root = useRef<HTMLDivElement | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const [current, setCurrent] = useState<string>("hero");

  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const stopReveal = revealOnScroll(element);
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries)
          if (entry.isIntersecting)
            setCurrent((entry.target as HTMLElement).dataset.shape ?? "hero");
      },
      { rootMargin: "-50% 0px -50% 0px" }
    );
    for (const section of element.querySelectorAll("[data-shape]")) observer.observe(section);
    return () => {
      stopReveal();
      observer.disconnect();
    };
  }, []);

  const onModule = (LEAD_MODULES as readonly string[]).includes(current);

  return (
    <div className="home" ref={root}>
      <PaintStage />

      <section className="home-hero" data-shape="hero">
        <div className="home-wrap">
          <div>
            <h1 className="v2-display">
              <span>{t("hero.title.pre")}</span> <span>{t("hero.title.accent")}</span>
            </h1>
            <p className="home-lede">{copy.lede}</p>
            <ScanField onScan={setTarget} busy={target !== null} note={copy.note} />
            <a className="v2-link" href="#exemple">
              {copy.example}
            </a>
            <p className="home-ai">
              <strong>{AI_NOTE[locale].lead}</strong> {AI_NOTE[locale].body}{" "}
              <Link to="/docs#ai">{AI_NOTE[locale].link}</Link>
            </p>
            {/* biome-ignore lint/security/noDangerouslySetInnerHtml: fixed AgentaOS badge HTML must be emitted verbatim */}
            <div className="home-badge" dangerouslySetInnerHTML={{ __html: CHECKOUT_BADGE }} />
          </div>
        </div>
      </section>

      <section className="home-chapter" data-shape="problem">
        <div className="home-wrap">
          <h2 className="v2-title" data-rise="0">
            {copy.problem[0]} <em>{copy.problem[1]}</em>
          </h2>
          <p className="home-body" data-rise="1">
            {copy.problemBody}
          </p>
        </div>
      </section>

      {LEAD_MODULES.map((module) => (
        <section
          key={module}
          className="home-chapter"
          data-shape={module}
          data-module={module}
          id={`module-${module}`}
        >
          <div className="home-wrap">
            <div>
              <h2 className="v2-title" data-rise="0">
                {MODULE_COPY[module].question[locale]}
              </h2>
              <p className="home-body" data-rise="1">
                {MODULE_COPY[module].body[locale]}
              </p>
              <Link to={`/${module}`} className="v2-link" data-rise="2">
                {locale === "fr"
                  ? `Le module ${module.toUpperCase()}`
                  : `The ${module.toUpperCase()} module`}
              </Link>
            </div>
          </div>
        </section>
      ))}

      <section className="home-chapter home-report" data-shape="report" id="exemple">
        <div className="home-wrap">
          <div>
            <h2 className="v2-title" data-rise="0">
              {copy.reportTitle}
            </h2>
            <p className="home-body" data-rise="1">
              {copy.reportBody}
            </p>
          </div>
          <figure className="proof-sheet" data-rise="1">
            <figcaption>example.com</figcaption>
            <ul>
              {SAMPLE_REPORT.map((row) => (
                <li key={row.name.en}>
                  <div>
                    <h3>{row.name[locale]}</h3>
                    <p className="proof-seen">{observedText(row.observed, locale)}</p>
                    {"fix" in row ? <p>{row.fix[locale]}</p> : null}
                  </div>
                  <StatusMark verdict={verdictOf(row)} locale={locale} />
                </li>
              ))}
            </ul>
            <p className="proof-foot">{copy.reportFoot}</p>
          </figure>
        </div>
      </section>

      <section className="home-chapter" data-shape="limits">
        <div className="home-wrap">
          <h2 className="v2-title" data-rise="0">
            {copy.limitsTitle}
          </h2>
          <ul className="home-limits">
            {copy.limits.map((line, index) => (
              <li key={line} data-rise={index}>
                {line}
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="home-proof">
        <div className="home-wrap">
          <h2 className="v2-title" data-rise="0">
            {copy.proofTitle}
          </h2>
          <dl>
            {copy.proof.map((fact, index) => (
              <div key={fact.value} data-rise={index}>
                <dt>{fact.value}</dt>
                <dd>
                  {fact.label}
                  <Link to={fact.link.to} className="v2-link">
                    {fact.link.label}
                  </Link>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section className="home-final" data-shape="final">
        <div className="home-wrap">
          <h2 className="v2-display">
            <span>{copy.finalTitle[0]}</span> <span>{copy.finalTitle[1]}</span>
          </h2>
          <ScanField onScan={setTarget} busy={target !== null} note={copy.note} />
        </div>
      </section>

      <section className="home-film" aria-labelledby="film-title">
        <div className="home-wrap">
          <h2 className="v2-heading" id="film-title">
            {copy.filmTitle}
          </h2>
          <Film fr={locale === "fr"} />
        </div>
      </section>

      <nav className="home-rail" aria-label={copy.modules} data-shown={onModule || undefined}>
        {LEAD_MODULES.map((module) => (
          <a
            key={module}
            href={`#module-${module}`}
            aria-current={current === module ? "true" : undefined}
            tabIndex={onModule ? undefined : -1}
          >
            <ModuleShape module={module} size={16} outline={current !== module} />
            {module.toUpperCase()}
          </a>
        ))}
      </nav>

      {target ? (
        <Suspense fallback={null}>
          <ScanDialog url={target} onClose={() => setTarget(null)} />
        </Suspense>
      ) : null}
    </div>
  );
}
