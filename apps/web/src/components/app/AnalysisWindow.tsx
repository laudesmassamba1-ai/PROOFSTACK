import { ArrowUpRight, Timer, X } from "lucide-react";
import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type AnyModule, isModule, MODULE_COPY } from "../../lib/modules.js";
import type { ScanStep } from "../../lib/scanStream.js";
import { closeTrail, pagePosition, type TrailEntry } from "../../lib/scanTrail.js";
import { LogoMotion } from "../brand/LogoMotion.js";
import { ModuleShape } from "../brand/ModuleShape.js";
import { ScanTrail } from "./ScanTrail.js";

/**
 * La visite en direct.
 *
 * Elle s'ouvre quand un scan démarre et ne se ferme que si la personne le décide. Elle
 * montre deux choses, et n'en invente aucune :
 *
 *  - à gauche, ce que le navigateur du serveur voit, image après image : la page sur un
 *    ordinateur, l'endroit où mène chaque bouton, la page sur un téléphone. Une fois la
 *    visite finie, chaque image se revoit ;
 *  - à droite, chaque geste, avec le module qui l'a demandé et ce qu'il a donné.
 *
 * Sur un site entier, un parcours s'ajoute : la connexion étape par étape, puis chaque page
 * ouverte. Une étape photographiée se revoit d'un clic.
 *
 * Un serveur sans navigateur lit la page sans l'utiliser. La fenêtre le dit, et montre le
 * site dans un cadre quand celui-ci l'accepte.
 */

export interface AnalysisStructure {
  doctype: boolean;
  lang: string | null;
  viewport: { declared: boolean; content: string; deviceWidth: boolean; zoomAllowed: boolean };
  landmarks: {
    main: number;
    nav: number;
    header: number;
    footer: number;
    aside: number;
    article: number;
    section: number;
  };
  headings: { h1: number; h2: number; h3: number; h4: number; h5: number; h6: number };
  images: { total: number; withAlt: number };
  forms: number;
  inputs: number;
  buttons: number;
  links: number;
  textLength: number;
}

export interface AnalysisFacts {
  status?: number;
  bytes?: number;
  durationMs?: number;
  title?: string | null;
  clientRendered?: boolean;
  renderedInBrowser?: boolean;
  structure?: AnalysisStructure | null;
}

/** Une image de la visite, et le geste en cours quand elle a été prise. */
export interface AnalysisView {
  picture: string;
  device: "desktop" | "phone";
  url: string;
  caption: { fr: string; en: string };
  /** L'étape du parcours que cette image montre, sur un scan de site. */
  key?: string;
}

interface Props {
  open: boolean;
  target: string;
  /** Quand la requête est partie. `null` tant que personne n'a cliqué. */
  startedAt: number | null;
  /** Quand la réponse est arrivée. `null` tant que la requête tourne. */
  respondedAt: number | null;
  facts: AnalysisFacts | null;
  /** Les étapes envoyées par le serveur, dans l'ordre où il les a atteintes. */
  steps: ScanStep[];
  views: AnalysisView[];
  /** Le parcours d'un scan de site ; `null` quand une seule page est lue. */
  trail?: TrailEntry[] | null;
  /** `null` tant que le serveur n'a pas dit s'il dispose d'un navigateur. */
  browser: boolean | null;
  error: string | null;
  /** Combien de contrôles ont échoué ; `null` tant que le rapport n'est pas là. */
  failures?: number | null;
  fr: boolean;
  onClose: () => void;
}

/** Un compteur qui ne s'affiche que s'il est non nul : zéro section est une information. */
function Count({ label, value }: { label: string; value: number }) {
  return (
    <span className="analysis-count" data-zero={value === 0 ? "true" : "false"}>
      <span className="analysis-count-value">{value}</span>
      <span className="analysis-count-label">{label}</span>
    </span>
  );
}

/** Le site dans un cadre : seulement quand aucun navigateur ne peut le montrer. */
function FramedSite({ target, fr }: { target: string; fr: boolean }) {
  const [state, setState] = useState<"waiting" | "loaded" | "blocked">("waiting");
  // Un site qui refuse le cadre ne déclenche jamais `load` : au bout de cinq secondes on
  // le dit, avec le lien pour l'ouvrir dans un onglet.
  useEffect(() => {
    const id = window.setTimeout(
      () => setState((current) => (current === "waiting" ? "blocked" : current)),
      5000
    );
    return () => window.clearTimeout(id);
  }, []);
  if (state === "blocked") {
    return (
      <div className="analysis-blocked">
        <p>
          {fr
            ? "Ce site refuse de s'afficher dans un cadre. Le scan, lui, lit la page."
            : "This site refuses to be shown inside a frame. The scan itself reads the page."}
        </p>
        <a href={target} target="_blank" rel="noreferrer noopener">
          {fr ? "Ouvrir le site dans un onglet" : "Open the site in a tab"}
          <ArrowUpRight size={13} aria-hidden />
        </a>
      </div>
    );
  }
  return (
    <iframe
      className="analysis-frame"
      src={target}
      title={fr ? "Aperçu du site analysé" : "Preview of the scanned site"}
      // Pas de `allow-same-origin` : la page affichée ne doit pas pouvoir lire la session
      // de cette application.
      sandbox="allow-scripts allow-forms allow-popups"
      referrerPolicy="no-referrer"
      onLoad={() => setState("loaded")}
    />
  );
}

export function AnalysisWindow({
  open,
  target,
  startedAt,
  respondedAt,
  facts,
  steps,
  views,
  trail: sent = null,
  browser,
  error,
  failures = null,
  fr,
  onClose,
}: Props) {
  const frame = useRef<HTMLDivElement>(null);
  const [elapsed, setElapsed] = useState(0);
  /** L'image choisie à la main ; `null` suit la visite. */
  const [chosen, setChosen] = useState<number | null>(null);

  // Le chronomètre ne tourne que pendant la requête.
  useEffect(() => {
    if (!startedAt) {
      setElapsed(0);
      return;
    }
    const stop = respondedAt ?? Date.now();
    setElapsed(stop - startedAt);
    if (respondedAt) return;
    const id = window.setInterval(() => setElapsed(Date.now() - startedAt), 100);
    return () => window.clearInterval(id);
  }, [startedAt, respondedAt]);

  const started = views.length > 0;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new scan, then its first picture
  useEffect(() => {
    if (!started) setChosen(null);
    if (!startedAt || respondedAt) return;
    // The visit starts below the form: bring it into view, or it plays where nobody looks.
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    frame.current?.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });
  }, [startedAt, started]);

  const failed = error !== null;
  const over = respondedAt !== null;
  const trail = useMemo(
    () => (sent === null ? null : over ? closeTrail(sent, failed) : sent),
    [sent, over, failed]
  );
  const pictured = useMemo(
    () => new Set(views.flatMap((entry) => (entry.key ? [entry.key] : []))),
    [views]
  );
  const choose = useCallback(
    (key: string) => setChosen(views.findIndex((entry) => entry.key === key)),
    [views]
  );

  if (!open) return null;

  const structure = facts?.structure ?? null;
  const done = respondedAt !== null;
  const at = chosen ?? views.length - 1;
  const view = views[at];
  const current = [...steps].reverse().find((step) => step.status === "running");
  const say = (step: ScanStep) => ({
    label: fr ? step.label : (step.en?.label ?? step.label),
    detail: fr ? step.detail : (step.en?.detail ?? step.detail),
  });
  const caption =
    chosen !== null || done
      ? view
        ? fr
          ? view.caption.fr
          : view.caption.en
        : ""
      : current
        ? say(current).label
        : "";
  const address = (view?.url || target).replace(/^https?:\/\//, "").replace(/\/$/, "");
  const gestures = steps.filter((step) => step.module !== undefined);

  // Le parcours d'un site. La page demandée garde la légende des gestes : elle en reçoit
  // plusieurs, les autres pages n'ont qu'une image.
  const walking = trail?.find((entry) => entry.status === "running" && entry.kind !== "measure");
  const now = walking ?? trail?.find((entry) => entry.status === "running");
  const gesturing = walking?.kind === "page" && walking.index === undefined;
  const liveCaption = now && !gesturing ? (fr ? now.label : now.labelEn) : caption;
  const position = trail ? pagePosition(trail) : null;
  const measuring = trail?.find((entry) => entry.kind === "measure" && entry.total);
  const progress = !position
    ? null
    : done
      ? fr
        ? `${position.at} ${position.at > 1 ? "pages ouvertes" : "page ouverte"}`
        : `${position.at} ${position.at > 1 ? "pages" : "page"} opened`
      : fr
        ? `Page ${position.at} sur ${position.known}`
        : `Page ${position.at} of ${position.known}`;
  const checks =
    !measuring || done
      ? null
      : fr
        ? `${measuring.done ?? 0} sur ${measuring.total} contrôlées`
        : `${measuring.done ?? 0} of ${measuring.total} checked`;
  const film = views
    .map((entry, index) => ({ entry, index }))
    .filter(({ entry }) => trail === null || entry.key === view?.key);
  const outcome = !done ? "running" : failed ? "failed" : "done";
  const steplist = trail ? (
    <section className="scan-trail-box">
      <div className="scan-trail-head">
        <h3>{fr ? "Parcours" : "Path taken"}</h3>
        {progress ? (
          <p className="scan-trail-progress">
            {progress}
            {checks ? <span>{checks}</span> : null}
          </p>
        ) : null}
      </div>
      <ScanTrail
        trail={trail}
        pictured={pictured}
        shown={view?.key ?? null}
        following={chosen === null}
        outcome={outcome}
        fr={fr}
        onChoose={choose}
      />
    </section>
  ) : null;

  return (
    <div className="analysis-overlay" ref={frame}>
      <section
        className="analysis-window"
        data-state={done ? "done" : "running"}
        aria-label={fr ? "Déroulé du scan" : "Scan progress"}
      >
        <header className="analysis-head">
          <p className="analysis-title">
            <LogoMotion
              state={!done ? "loading" : failed ? "rest" : "proof"}
              tone={failures ? "fail" : "neutral"}
              on="ink"
              size={28}
            />
            {done
              ? error
                ? fr
                  ? "Scan interrompu"
                  : "Scan interrupted"
                : gestures.length > 0
                  ? fr
                    ? "Visite terminée"
                    : "Visit finished"
                  : fr
                    ? "Ce que le scan a lu"
                    : "What the scan read"
              : browser
                ? fr
                  ? "Un navigateur visite votre site"
                  : "A browser is visiting your site"
                : fr
                  ? "Scan en cours"
                  : "Scan running"}
            {done && failures ? (
              // Le noyau rouge n'est jamais seul : le mot dit ce qu'il annonce.
              <span className="analysis-found">
                {fr
                  ? `${failures} échec${failures > 1 ? "s" : ""}`
                  : `${failures} failure${failures > 1 ? "s" : ""}`}
              </span>
            ) : null}
            <span className="analysis-target">{target}</span>
          </p>
          <span className="analysis-clock" aria-live="off">
            <Timer size={13} aria-hidden /> {(elapsed / 1000).toFixed(1)} s
          </span>
          <button
            type="button"
            className="analysis-close"
            onClick={onClose}
            aria-label={fr ? "Fermer la fenêtre d'analyse" : "Close the analysis window"}
          >
            <X size={16} aria-hidden />
          </button>
        </header>

        <div className="analysis-body">
          <div className="analysis-stage">
            {browser === false && steplist ? (
              <>
                <p className="analysis-note scan-trail-note">
                  {fr
                    ? "Les images demandent le moteur local et son navigateur. Ce serveur lit chaque page sans l'afficher."
                    : "Pictures need the local engine and its browser. This server reads each page without displaying it."}
                </p>
                {steplist}
              </>
            ) : browser === false ? (
              <div className="analysis-preview">
                <FramedSite key={target} target={target} fr={fr} />
              </div>
            ) : (
              <>
                <div className="analysis-device" data-device={view?.device ?? "desktop"}>
                  <div className="analysis-bar" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                    <span>{address}</span>
                  </div>
                  <div className="analysis-screen">
                    {view ? (
                      <img
                        key={at}
                        className="analysis-shot"
                        src={view.picture}
                        alt={
                          fr
                            ? `La page vue par le navigateur : ${view.caption.fr}`
                            : `The page as the browser sees it: ${view.caption.en}`
                        }
                      />
                    ) : (
                      <p className="analysis-waiting">
                        {done
                          ? fr
                            ? "Aucune image de cette visite."
                            : "No picture of this visit."
                          : fr
                            ? "Le navigateur ouvre la page"
                            : "The browser is opening the page"}
                      </p>
                    )}
                  </div>
                </div>
                <p className="analysis-caption" aria-live="polite">
                  {trail && chosen === null && !done ? liveCaption : caption}
                </p>
                {trail && chosen !== null && !done ? (
                  <button
                    type="button"
                    className="app-btn app-btn-sm scan-trail-live"
                    onClick={() => setChosen(null)}
                  >
                    {fr ? "Revenir au direct" : "Back to live"}
                  </button>
                ) : null}
                {film.length > 1 ? (
                  <ol
                    className="analysis-film"
                    aria-label={fr ? "Images de la visite" : "Pictures of the visit"}
                  >
                    {film.map(({ entry, index }) => (
                      <li key={`${index}-${entry.url}`}>
                        <button
                          type="button"
                          aria-pressed={index === at}
                          aria-label={fr ? entry.caption.fr : entry.caption.en}
                          onClick={() =>
                            setChosen(!done && index === views.length - 1 ? null : index)
                          }
                        >
                          <img src={entry.picture} alt="" data-device={entry.device} />
                        </button>
                      </li>
                    ))}
                  </ol>
                ) : null}
              </>
            )}
          </div>

          <div className="analysis-steps">
            {browser === false ? null : steplist}
            {trail ? (
              <h3 className="scan-trail-title">
                {fr ? "Contrôles et gestes" : "Checks and gestures"}
              </h3>
            ) : null}
            <ol className="analysis-list">
              {steps.length === 0 ? (
                <li className="analysis-step" data-done="running">
                  <span className="analysis-step-name">
                    {fr ? "Connexion au serveur" : "Connecting to the server"}
                  </span>
                </li>
              ) : null}
              {steps.map((step, index) => {
                const { label, detail } = say(step);
                const module: AnyModule | null =
                  step.module && isModule(step.module) ? step.module : null;
                return (
                  <li
                    key={step.id}
                    className="analysis-step"
                    data-done={
                      step.status === "done" || step.status === "failed"
                        ? "true"
                        : step.status === "running"
                          ? "running"
                          : "pending"
                    }
                    data-failed={step.status === "failed" ? "true" : "false"}
                    style={{ "--i": index } as CSSProperties}
                  >
                    <span className="analysis-step-name">{label}</span>
                    {module ? (
                      <span className="analysis-step-module">
                        <ModuleShape module={module} size={12} />
                        {MODULE_COPY[module].name[fr ? "fr" : "en"]}
                      </span>
                    ) : null}
                    {detail ? <span className="analysis-step-detail">{detail}</span> : null}
                  </li>
                );
              })}
            </ol>

            {browser === false && done && !error ? (
              <p className="analysis-note">
                {fr
                  ? "Ce serveur n'a pas de navigateur : la page a été lue, mais personne n'a cliqué, tapé ni ouvert le menu."
                  : "This server has no browser: the page was read, but nobody clicked, typed or opened the menu."}
              </p>
            ) : null}

            {structure ? (
              <details className="analysis-contents" open={gestures.length === 0}>
                <summary>{fr ? "Contenu de la page" : "Page contents"}</summary>
                <div className="analysis-facts">
                  <div className="analysis-facts-block">
                    <p className="analysis-facts-title">{fr ? "Structure" : "Structure"}</p>
                    <div className="analysis-counts">
                      <Count
                        label={fr ? "sections" : "sections"}
                        value={structure.landmarks.section}
                      />
                      <Count
                        label={fr ? "article" : "article"}
                        value={structure.landmarks.article}
                      />
                      <Count label={fr ? "principal" : "main"} value={structure.landmarks.main} />
                      <Count label={fr ? "navigation" : "nav"} value={structure.landmarks.nav} />
                      <Count label={fr ? "en-tête" : "header"} value={structure.landmarks.header} />
                      <Count label={fr ? "pied" : "footer"} value={structure.landmarks.footer} />
                    </div>
                  </div>
                  <div className="analysis-facts-block">
                    <p className="analysis-facts-title">{fr ? "Contenu" : "Content"}</p>
                    <div className="analysis-counts">
                      <Count label="h1" value={structure.headings.h1} />
                      <Count label="h2" value={structure.headings.h2} />
                      <Count label="h3" value={structure.headings.h3} />
                      <Count label={fr ? "images" : "images"} value={structure.images.total} />
                      <Count
                        label={fr ? "images avec alt" : "images with alt"}
                        value={structure.images.withAlt}
                      />
                      <Count label={fr ? "liens" : "links"} value={structure.links} />
                      <Count label={fr ? "formulaires" : "forms"} value={structure.forms} />
                      <Count label={fr ? "champs" : "inputs"} value={structure.inputs} />
                    </div>
                  </div>
                  <div className="analysis-facts-block">
                    <p className="analysis-facts-title">
                      {fr ? "Affichage sur téléphone" : "Display on a phone"}
                    </p>
                    <ul className="analysis-checks">
                      <li data-ok={structure.viewport.declared ? "true" : "false"}>
                        {structure.viewport.declared
                          ? fr
                            ? `viewport déclaré : ${structure.viewport.content.slice(0, 48)}`
                            : `viewport declared: ${structure.viewport.content.slice(0, 48)}`
                          : fr
                            ? "aucun viewport : la page ne s'adapte pas à un téléphone"
                            : "no viewport: the page does not adapt to a phone"}
                      </li>
                      <li data-ok={structure.viewport.deviceWidth ? "true" : "false"}>
                        {structure.viewport.deviceWidth
                          ? "width=device-width"
                          : fr
                            ? "largeur fixe au lieu de l'écran"
                            : "fixed width instead of the screen"}
                      </li>
                      <li data-ok={structure.viewport.zoomAllowed ? "true" : "false"}>
                        {structure.viewport.zoomAllowed
                          ? fr
                            ? "zoom autorisé"
                            : "zoom allowed"
                          : fr
                            ? "zoom bloqué"
                            : "zoom blocked"}
                      </li>
                    </ul>
                    <p className="analysis-note">
                      {fr
                        ? "Compté sur la page reçue, pas sur un rendu : une page dessinée en JavaScript peut répondre zéro section."
                        : "Counted on the received page, not on a render: a JavaScript-drawn page can answer zero sections."}
                    </p>
                  </div>
                </div>
              </details>
            ) : null}

            {error ? <p className="analysis-error">{error}</p> : null}
          </div>
        </div>
        {done && !error && facts ? (
          <footer className="analysis-foot">
            <p>
              {fr
                ? "Scan terminé. Cet aperçu reste ouvert tant que vous ne le fermez pas."
                : "Scan finished. This preview stays open until you close it."}
            </p>
            <button
              type="button"
              className="app-btn app-btn-primary"
              onClick={() => {
                const title = document.getElementById("report-title");
                title?.scrollIntoView({ block: "center" });
                title?.focus({ preventScroll: true });
              }}
            >
              {fr ? "Voir le rapport" : "See the report"}
            </button>
          </footer>
        ) : null}
      </section>
    </div>
  );
}
