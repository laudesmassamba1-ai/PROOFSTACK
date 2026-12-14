import { type ReactNode, useEffect, useRef } from "react";
import { Link } from "react-router";
import { useI18n } from "../../i18n/index.js";
import { revealOnScroll } from "../../motion/scroll.js";
import { PaintStage } from "../landing/PaintStage.js";

/**
 * The frame every public page other than the home is built in.
 *
 * Ink for what the page says first, paper for what is read slowly. One painted object per
 * page at most, and it stays in the opening: the reading that follows is never drawn over.
 */
export function SitePage({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  const root = useRef<HTMLDivElement | null>(null);
  useEffect(() => (root.current ? revealOnScroll(root.current) : undefined), []);
  return (
    <div className={`st ${className}`} ref={root}>
      {children}
    </div>
  );
}

/** Poses PaintStage knows how to draw alone. `problem` is the dashed disc: nobody checked. */
export type StagePose = "hero" | "problem" | "world" | "flow" | "exit" | "fail" | "clean";

export function SiteHero({
  title,
  lede,
  pose,
  children,
  aside,
  compact = false,
}: {
  title: ReactNode;
  lede?: ReactNode;
  pose?: StagePose;
  children?: ReactNode;
  aside?: ReactNode;
  compact?: boolean;
}) {
  return (
    <header
      className="st-hero"
      data-shape={pose}
      data-painted={pose ? true : undefined}
      data-compact={compact || undefined}
    >
      {pose ? <PaintStage /> : null}
      <div className="st-wrap st-hero-grid" data-split={aside ? true : undefined}>
        <div className="st-enter">
          <h1 className="v2-title">{title}</h1>
          {lede ? <p className="st-lede">{lede}</p> : null}
          {children}
        </div>
        {aside}
      </div>
    </header>
  );
}

/** A full-width stretch of the page. `paper` is the reading surface. */
export function Band({
  tone = "ink",
  id,
  className = "",
  children,
}: {
  tone?: "ink" | "paper";
  id?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      className={`st-band ${className}`}
      data-tone={tone}
      data-theme={tone === "paper" ? "light" : "dark"}
    >
      <div className="st-wrap">{children}</div>
    </section>
  );
}

/** The last line of a page: where to go from here, one action. */
export function ClosingBand() {
  const { locale, t } = useI18n();
  const fr = locale === "fr";
  return (
    <Band className="st-closing">
      <h2 className="v2-title" data-rise="0">
        {fr ? "Commencez par votre propre site" : "Start with your own site"}
      </h2>
      <div data-rise="1">
        <p className="st-lede">
          {fr
            ? "Deux analyses gratuites, avec un aperçu du rapport. Sans carte bancaire."
            : "Two free analyses, with a preview of the report. No card."}
        </p>
        <div className="st-actions">
          <Link to="/signup" className="v2-btn v2-btn-primary">
            {t("nav.cta")}
          </Link>
          <Link to="/pricing" className="v2-link">
            {fr ? "Comparer les offres" : "Compare the plans"}
          </Link>
        </div>
      </div>
    </Band>
  );
}
