import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router";
import { WindowControls } from "../components/app/WindowControls.js";
import { Mark } from "../components/brand/Logo.js";
import { Footer } from "../components/marketing/Footer.js";
import { Nav } from "../components/marketing/Nav.js";
import { useI18n } from "../i18n/index.js";
import { type DAMode, inIframe, resolveDAMode } from "../lib/da.js";
import { teardownMotion } from "../lib/motion.js";
import { INDEXABLE } from "../lib/pages.js";
import { teardownReveals } from "../lib/reveal.js";

/** Routes that exist to open a session, not to sell the product. */
const DESKTOP_AUTH_ROUTES = new Set([
  "/signin",
  "/signup",
  "/forgot-password",
  "/reset-password",
  "/verify-email",
  "/device",
]);

export function BrandLayout() {
  const { pathname } = useLocation();
  const { locale } = useI18n();
  const current = INDEXABLE.find((page) => page.path === pathname);
  const keywords = current ? (current[locale] ?? current.en).keywords : [];

  // Reset scroll on navigation. pathname is the trigger by design.
  // biome-ignore lint/correctness/useExhaustiveDependencies: pathname IS the dependency
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "auto" });
  }, [pathname]);

  // Mouvement des routes publiques : le héros a sa propre entrée, déclenchée
  // par le CSS une seule fois. Rien ici n'anime au scroll — la page marketing
  // se lit d'un bloc, sans effet d'apparition répété à chaque section.
  // biome-ignore lint/correctness/useExhaustiveDependencies: pathname IS the dependency
  useEffect(() => {
    return () => {
      teardownReveals();
      teardownMotion();
    };
  }, [pathname]);

  // The visitor's art direction: remembered choice, or the comparer's URL override.
  const [da, setDa] = useState<DAMode>(() => resolveDAMode());

  // Inside a comparer pane the document hides its own scrollbar: the two panes
  // scroll together, so there is exactly one scrollbar on screen — the evidence
  // line the visitor drags.
  useEffect(() => {
    if (!inIframe()) return;
    document.documentElement.dataset.daPane = "1";
    return () => {
      delete document.documentElement.dataset.daPane;
    };
  }, []);

  // The comparer re-resolves after a choice is remembered.
  useEffect(() => {
    const onChange = () => setDa(resolveDAMode());
    window.addEventListener("storage", onChange);
    window.addEventListener("da-changed", onChange);
    return () => {
      window.removeEventListener("storage", onChange);
      window.removeEventListener("da-changed", onChange);
    };
  }, []);

  // Inside the native window, the marketing header and footer are noise: they advertise a
  // site the user already installed, and they turn a 1180px app window into a clipped
  // browser page. Account routes get the app's own draggable title bar instead.
  if (
    typeof window !== "undefined" &&
    window.proofcoreDesktop &&
    DESKTOP_AUTH_ROUTES.has(pathname)
  ) {
    return (
      <div className="desktop-auth-shell">
        <header className="desktop-auth-bar">
          <span className="desktop-auth-brand">
            <Mark size={26} />
            <span className="pc-wordmark desktop-auth-wordmark">PROOFCORE</span>
          </span>
          <span className="desktop-auth-context">COMPTE / MOTEUR LOCAL</span>
          <WindowControls />
        </header>
        <main id="main" className="desktop-auth-main">
          <Outlet />
        </main>
        <footer className="desktop-auth-foot">
          <span>PROOFCORE / accès sécurisé</span>
          <span>WORLD · FLOW · EXIT · FAIL · CLEAN</span>
        </footer>
      </div>
    );
  }

  return (
    <div className={`brand-shell min-h-screen`} data-da={da}>
      {/* the universe's atmosphere, fixed behind the pages */}
      <Nav />
      <main id="main" className="pt-24">
        <Outlet />
      </main>
      <Footer keywords={keywords} />
    </div>
  );
}

export function Section({
  children,
  className = "",
  id,
  tone = "dark",
  wrap = true,
}: {
  children: React.ReactNode;
  className?: string;
  id?: string;
  tone?: "dark" | "deeper";
  /** false : la section gère elle-même son cadre (grille en deux colonnes). */
  wrap?: boolean;
}) {
  const inner = wrap
    ? `mx-auto max-w-[1240px] px-5 py-14 sm:py-16 lg:px-8 lg:py-20 ${className}`
    : `py-14 sm:py-16 lg:py-20 ${className}`;

  // A "deeper" band must be full-bleed: painting the background on the max-width box
  // left a visible inset rectangle floating on the page, which read as a rendering bug
  // rather than as sectioning.
  if (tone === "deeper") {
    return (
      <div className="section-deeper">
        <section id={id} className={inner}>
          {children}
        </section>
      </div>
    );
  }

  return (
    <section id={id} className={inner}>
      {children}
    </section>
  );
}

export function SectionHeading({
  as,
  eyebrow,
  title,
  lede,
  tech,
}: {
  /** Page-level headings must be h1 (WCAG 1.3.1): the primary SectionHeading of a
   *  route declares `as="h1"`, every following one keeps the section default. */
  as?: "h1";
  eyebrow?: string;
  title: string;
  lede?: string;
  /** A full-width visual that belongs to the heading but must break out of the
   *  62ch column: rendered under the heading, outside the text measure. */
  tech?: ReactNode;
}) {
  const Heading = as ?? "h2";
  // Le titre et le visuel du produit occupent la même ligne : l'un nomme ce
  // qu'on regarde, l'autre le montre. Empilés, le visuel n'était qu'une bande
  // posée sous un paragraphe ; côte à côte, il devient la pièce du chapitre.
  const split = Boolean(tech);
  return (
    <header
      className={
        split
          ? "grid items-center gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-16"
          : "max-w-[62ch]"
      }
    >
      <div className={split ? "max-w-[54ch]" : undefined}>
        {/* L'ancien libellé mono en majuscules donnait le même surtitre à
            toutes les sections. Remplacé par une ligne de position sous le
            titre : elle dit où on est dans le produit, pas à quelle catégorie
            de partie le site croit appartenir. */}
        <Heading className="text-balance text-[1.9rem] leading-[1.12] tracking-[-0.025em] sm:text-[2.4rem]">
          {title}
        </Heading>
        {eyebrow ? <p className="eyebrow mt-3">{eyebrow}</p> : null}
        {lede ? (
          <p className="mt-4 max-w-[64ch] text-[1rem] leading-relaxed text-muted">{lede}</p>
        ) : null}
      </div>
      {tech ? <div className="min-w-0">{tech}</div> : null}
    </header>
  );
}
