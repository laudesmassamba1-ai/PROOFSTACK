import { ArrowUpRight, Globe, Timer, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ScanStep } from "../../lib/scanStream.js";

/**
 * La fenêtre d'analyse.
 *
 * Elle s'ouvre quand un scan démarre et se ferme quand la personne le décide. Elle
 * montre deux choses, et n'en invente aucune :
 *
 *  - à gauche, le site lui-même, dans un cadre. Certains sites refusent d'être affichés
 *    dans un cadre (`X-Frame-Options`) : le cadre reste vide, et la fenêtre le dit au
 *    lieu de laisser croire que le site est en train de charger ;
 *  - à droite, les étapes réelles de la requête, avec l'heure de chacune, puis ce qui a
 *    été compté dans la page : sections, titres, images, formulaires, et les trois
 *    déclarations qui décident de l'affichage sur un téléphone.
 *
 * Une étape n'apparaît que lorsque l'événement a eu lieu. Pendant l'attente, la fenêtre
 * affiche le temps écoulé et rien d'autre : pas de barre qui progresse au hasard.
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
  error: string | null;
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

export function AnalysisWindow({
  open,
  target,
  startedAt,
  respondedAt,
  facts,
  steps,
  error,
  fr,
  onClose,
}: Props) {
  const [elapsed, setElapsed] = useState(0);
  const [frameState, setFrameState] = useState<"waiting" | "loaded" | "blocked">("waiting");
  const frameRef = useRef<HTMLIFrameElement | null>(null);

  // Le chronomètre ne tourne que pendant la requête : une fois la réponse là, le temps
  // affiché est celui que le serveur a mesuré, pas celui de l'onglet.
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

  // Un site qui refuse le cadre ne déclenche jamais `load`. Au bout de cinq secondes on
  // le dit, avec le lien pour l'ouvrir dans un onglet — c'est ce qu'un visiteur ferait.
  // `target` est voulu ici : recharger la fenêtre sur une autre adresse doit remettre
  // l'attente à zéro, sinon un ancien « chargé » décrirait la nouvelle page.
  // biome-ignore lint/correctness/useExhaustiveDependencies: remise à zéro par adresse
  useEffect(() => {
    if (!open) return;
    setFrameState("waiting");
    const id = window.setTimeout(() => {
      setFrameState((state) => (state === "waiting" ? "blocked" : state));
    }, 5000);
    return () => window.clearTimeout(id);
  }, [open, target]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const structure = facts?.structure ?? null;
  const seconds = (elapsed / 1000).toFixed(1);
  const done = respondedAt !== null;

  // Dans la page, pas par-dessus : le rapport ne doit jamais se lire derrière une fenêtre.
  return (
    <div className="analysis-overlay">
      <section
        className="analysis-window"
        data-state={done ? "done" : "running"}
        aria-label={fr ? "Déroulé du scan" : "Scan progress"}
      >
        <header className="analysis-head">
          <p className="analysis-title">
            <Globe size={15} aria-hidden />
            {done
              ? fr
                ? "Ce que le scan a lu"
                : "What the scan read"
              : fr
                ? "Scan en cours"
                : "Scan running"}
            <span className="analysis-target">{target}</span>
          </p>
          <span className="analysis-clock" aria-live="off">
            <Timer size={13} aria-hidden /> {seconds} s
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
          <div className="analysis-preview">
            {frameState !== "blocked" ? (
              <iframe
                ref={frameRef}
                className="analysis-frame"
                src={target}
                title={fr ? "Aperçu du site analysé" : "Preview of the scanned site"}
                // Pas de `allow-same-origin` : la page affichée ne doit pas pouvoir lire
                // la session de cette application.
                sandbox="allow-scripts allow-forms allow-popups"
                referrerPolicy="no-referrer"
                onLoad={() => setFrameState("loaded")}
              />
            ) : null}
            {frameState === "blocked" ? (
              <div className="analysis-blocked">
                <p>
                  {fr
                    ? "Ce site refuse de s'afficher dans un cadre. Ce n'est pas une erreur du scan : le scan, lui, lit la page."
                    : "This site refuses to be shown inside a frame. That is not a scan error: the scan itself reads the page."}
                </p>
                <a href={target} target="_blank" rel="noreferrer noopener">
                  {fr ? "Ouvrir le site dans un onglet" : "Open the site in a tab"}
                  <ArrowUpRight size={13} aria-hidden />
                </a>
              </div>
            ) : null}
          </div>

          <div className="analysis-steps">
            <ol className="analysis-list">
              {steps.length === 0 ? (
                <li className="analysis-step" data-done="running">
                  <span className="analysis-step-name">
                    {fr ? "Connexion au flux du scan" : "Connecting to the scan stream"}
                  </span>
                  <span className="analysis-step-detail">
                    {fr ? "aucune étape reçue pour l'instant" : "no step received yet"}
                  </span>
                </li>
              ) : null}
              {steps.map((step) => (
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
                >
                  <span className="analysis-step-name">{step.label}</span>
                  <span className="analysis-step-detail">
                    {step.detail ??
                      (step.status === "running" ? (fr ? "en cours" : "running") : "")}
                  </span>
                </li>
              ))}
            </ol>

            {structure ? (
              <div className="analysis-facts">
                <div className="analysis-facts-block">
                  <p className="analysis-facts-title">{fr ? "Structure" : "Structure"}</p>
                  <div className="analysis-counts">
                    <Count
                      label={fr ? "sections" : "sections"}
                      value={structure.landmarks.section}
                    />
                    <Count label={fr ? "article" : "article"} value={structure.landmarks.article} />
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
