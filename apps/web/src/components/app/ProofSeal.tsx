/**
 * Le sceau — la santé du produit, montrée comme un objet.
 *
 * Un sceau de cire : intact quand tout est mesuré et propre, fissuré quand des
 * constats sont ouverts, sec (contour seul) quand rien n'a encore été mesuré.
 * Les fissures ne sont pas décoratives : leur nombre suit le nombre de constats
 * ouverts, plafonné à cinq, et chaque fissure part du bord vers le centre.
 *
 * Aucune valeur n'est inventée ici : le taux vient des exécutions réelles des
 * quatorze derniers jours, le nombre de fissures des constats ouverts.
 */
import { useEffect, useRef, useState } from "react";

type SealState = "intact" | "cracked" | "dry";

/** Cinq fissures au maximum : au-delà, le sceau est simplement « très fissuré ». */
const CRACKS = [
  "M110 12 L92 52 L104 66 L80 96",
  "M110 208 L126 172 L112 156 L138 124",
  "M12 104 L48 96 L62 110 L88 92",
  "M208 118 L176 126 L160 112 L136 132",
  "M150 18 L142 44 L156 62 L140 84",
];

function easeOutBack(t: number): number {
  const c = 1.5;
  return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2;
}

export function ProofSeal({
  rate,
  failures,
  note,
  label,
  stateLabel,
  caption,
}: {
  /** Taux de réussite 0..100, ou null si rien n'a été mesuré. */
  rate: number | null;
  /** Constats ouverts, qui fissurent le sceau. */
  failures: number;
  /** Phrase courte sous le sceau, déjà traduite. Facultative. */
  note?: string;
  label: string;
  stateLabel: Record<SealState, string>;
  caption: string;
}) {
  const state: SealState = rate === null ? "dry" : failures > 0 || rate < 100 ? "cracked" : "intact";
  const target = rate ?? 0;
  const [display, setDisplay] = useState(0);
  const [settled, setSettled] = useState(false);
  const seen = useRef(false);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setDisplay(target);
      setSettled(true);
      return;
    }
    if (seen.current) {
      setDisplay(target);
      return;
    }
    seen.current = true;
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / 700);
      setDisplay(Math.round(easeOutBack(t) * target));
      // L'entrée du sceau se joue une fois, puis l'objet est immobile : il ne
      // bouge plus quand on lit la page.
      if (t >= 1) {
        setDisplay(target);
        setSettled(true);
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target]);

  const cracks = state === "cracked" ? Math.min(5, Math.max(1, failures)) : 0;

  return (
    <figure className={`proof-seal is-${state}${settled ? " is-settled" : ""}`} data-seal-state={state}>
      <figcaption className="proof-seal-label">
        <span className="proof-seal-title">{label}</span>
        <span className="proof-seal-state">{stateLabel[state]}</span>
      </figcaption>

      <div
        className="proof-seal-disc"
        role="img"
        aria-label={`${stateLabel[state]} — ${rate === null ? "—" : `${rate} %`} ${label}`}
      >
        <svg viewBox="0 0 220 220" className="proof-seal-svg" aria-hidden focusable="false">
          <circle className="seal-ring-outer" cx="110" cy="110" r="103" />
          <circle className="seal-ring-inner" cx="110" cy="110" r="88" />
          {CRACKS.slice(0, cracks).map((path) => (
            <path key={path} className="seal-crack" d={path} />
          ))}
          {/* Les graduations du pourtour : seize encoches, une par tranche de
              mesure. Elles restent visibles sur un sceau sec. */}
          {Array.from({ length: 16 }, (_, index) => {
            const angle = (index / 16) * Math.PI * 2;
            const x1 = 110 + Math.cos(angle) * 95;
            const y1 = 110 + Math.sin(angle) * 95;
            const x2 = 110 + Math.cos(angle) * 101;
            const y2 = 110 + Math.sin(angle) * 101;
            return (
              <line
                key={index}
                className="seal-tick"
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
              />
            );
          })}
        </svg>

        <div className="proof-seal-core">
          <span className="proof-seal-value" data-testid="seal-rate">
            {rate === null ? "—" : display}
            {rate === null ? null : <span className="proof-seal-unit">%</span>}
          </span>
          <span className="proof-seal-caption">{caption}</span>
        </div>
      </div>

      {note ? <p className="proof-seal-note">{note}</p> : null}
    </figure>
  );
}
