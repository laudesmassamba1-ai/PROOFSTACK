import type { ReactNode } from "react";

/**
 * The onboarding's drawings.
 *
 * They are inline SVG rather than images: they inherit the ink and the accent from the
 * theme (so they stay correct in the dark workspace), weigh nothing, and never show a
 * number. Each scene illustrates the step that is open, which is the only reason it is
 * drawn — decoration that changes on scroll would be noise.
 */

type Scene = "dossier" | "cible" | "balayage" | "preuve";

const ink = "currentColor";
const accent = "var(--danger)";

function Frame({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 320 200" className="h-auto w-full text-ink" aria-hidden focusable="false">
      <g fill="none" stroke={ink} strokeWidth={1.2} vectorEffect="non-scaling-stroke">
        {children}
      </g>
    </svg>
  );
}

/** Sheets in a file, one of them stamped: the dossier being assembled. */
export function DossierArt() {
  return (
    <Frame>
      <rect x="52" y="34" width="150" height="126" strokeOpacity={0.25} />
      <rect x="62" y="42" width="150" height="126" strokeOpacity={0.45} />
      <rect x="72" y="50" width="150" height="126" fill="var(--surface)" />
      <path d="M72 76h150" strokeOpacity={0.6} />
      <path d="M88 92h92M88 108h110M88 124h74" strokeOpacity={0.35} />
      <circle cx="186" cy="146" r="18" stroke={accent} />
      <path d="M178 146l6 6 11-13" stroke={accent} strokeWidth={1.6} />
      <path d="M222 50h28v20" strokeOpacity={0.5} />
      <path d="M36 170h248" strokeOpacity={0.2} />
    </Frame>
  );
}

/** A page under a sight: what will actually be looked at. */
export function CibleArt() {
  return (
    <Frame>
      <rect x="56" y="30" width="208" height="140" />
      <path d="M56 52h208" strokeOpacity={0.5} />
      <circle cx="68" cy="41" r="2.4" fill={ink} stroke="none" />
      <circle cx="76" cy="41" r="2.4" fill={ink} stroke="none" strokeOpacity={0.4} />
      <path d="M132 62h84" strokeOpacity={0.25} />
      <path d="M132 74h132" strokeOpacity={0.15} />
      <path d="M132 86h104" strokeOpacity={0.15} />
      <circle cx="196" cy="120" r="26" stroke={accent} strokeOpacity={0.7} />
      <path d="M196 86v-8M196 154v8M162 120h-8M230 120h8" stroke={accent} />
      <circle cx="196" cy="120" r="3" fill={accent} stroke="none" />
      <rect x="122" y="104" width="18" height="32" strokeOpacity={0.3} />
    </Frame>
  );
}

/** A sweep over a served page: the moment of reading. */
export function BalayageArt() {
  return (
    <Frame>
      <rect x="52" y="30" width="216" height="140" />
      <path d="M52 52h216" strokeOpacity={0.5} />
      <path
        d="M84 66h156M84 80h120M84 94h144M84 108h96M84 122h132M84 136h72"
        strokeOpacity={0.25}
      />
      <rect
        x="150"
        y="30"
        width="34"
        height="140"
        fill={accent}
        fillOpacity={0.08}
        stroke={accent}
      />
      <path d="M150 30v140" stroke={accent} strokeOpacity={0.6} />
      <circle cx="236" cy="66" r="4" stroke={accent} />
      <circle cx="236" cy="122" r="4" stroke={ink} strokeOpacity={0.5} />
      <path d="M284 30v140" strokeOpacity={0.15} />
    </Frame>
  );
}

/** A report with a verdict and its measures. */
export function PreuveArt() {
  return (
    <Frame>
      <rect x="60" y="28" width="200" height="144" fill="var(--surface)" />
      <path d="M60 54h200" strokeOpacity={0.5} />
      <path d="M76 42h58" strokeOpacity={0.4} />
      <path d="M212 38h32" stroke={accent} strokeOpacity={0.7} />
      <rect x="78" y="72" width="12" height="12" stroke={accent} />
      <path d="M81 78l3 3 6-7" stroke={accent} strokeWidth={1.4} />
      <path d="M100 75h120M100 82h84" strokeOpacity={0.3} />
      <rect x="78" y="100" width="12" height="12" stroke={ink} strokeOpacity={0.4} />
      <path d="M100 103h132M100 110h64" strokeOpacity={0.2} />
      <path
        d="M78 138v20M102 132v26M126 140v18M150 128v30M174 136v22M198 134v24"
        stroke={ink}
        strokeOpacity={0.55}
      />
      <path d="M72 158h134" strokeOpacity={0.25} />
      <circle cx="232" cy="146" r="16" stroke={accent} strokeOpacity={0.8} />
      <path d="M226 146l4 4 8-9" stroke={accent} strokeWidth={1.4} />
    </Frame>
  );
}

export function OnboardingArt({ scene }: { scene: Scene }) {
  if (scene === "dossier") return <DossierArt />;
  if (scene === "cible") return <CibleArt />;
  if (scene === "balayage") return <BalayageArt />;
  return <PreuveArt />;
}
