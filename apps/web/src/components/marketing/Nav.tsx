import { ChevronDown, Menu, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation } from "react-router";
import { useI18n } from "../../i18n/index.js";
import { LEAD_MODULES, MODULE_COPY } from "../../lib/modules.js";
import { Wordmark } from "../brand/Logo.js";
import { ModuleShape } from "../brand/ModuleShape.js";

/**
 * The header is deliberately short: four destinations and two actions.
 *
 * The five modules live under one entry, each with its shape and the question it asks.
 * Nothing here is red: the red action belongs to the page under the bar.
 */
const LINKS = [
  { to: "/product", key: "nav.product" as const },
  { to: "/pricing", key: "nav.pricing" as const },
  { to: "/docs", key: "nav.docs" as const },
];

export function Nav() {
  const { t, locale, setLocale } = useI18n();
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const [modulesOpen, setModulesOpen] = useState(false);
  const modulesRef = useRef<HTMLLIElement | null>(null);
  const location = useLocation();
  const arrival = useRef(location.pathname);
  const [turned, setTurned] = useState<string | null>(null);

  useEffect(() => {
    const onScroll = (): void => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Close the menus on navigation and on Escape — a menu you cannot dismiss with the
  // keyboard is a trap for anyone not using a pointer.
  // biome-ignore lint/correctness/useExhaustiveDependencies: pathname IS the dependency
  useEffect(() => {
    setOpen(false);
    setModulesOpen(false);
  }, [location.pathname]);

  // The first page has its own entrance; only a move inside the site turns the page. It is
  // set before the new page is painted, or that page would flash once before being covered.
  // biome-ignore lint/correctness/useExhaustiveDependencies: pathname IS the dependency
  useLayoutEffect(() => {
    if (arrival.current !== location.pathname) setTurned(location.pathname);
    arrival.current = location.pathname;
  }, [location.pathname]);

  useEffect(() => {
    if (!modulesOpen) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setModulesOpen(false);
    };
    const onPointer = (event: PointerEvent): void => {
      if (!modulesRef.current?.contains(event.target as Node)) setModulesOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [modulesOpen]);

  // The phone menu covers the page: the page behind must not scroll, and Escape closes it.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setOpen(false);
    };
    const wide = window.matchMedia("(min-width: 1024px)");
    const onWide = (): void => setOpen(false);
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    wide.addEventListener("change", onWide);
    return () => {
      document.body.style.overflow = "";
      document.removeEventListener("keydown", onKey);
      wide.removeEventListener("change", onWide);
    };
  }, [open]);

  const modules = LEAD_MODULES.map((module) => (
    <li key={module}>
      <Link to={`/${module}`} className="st-nav-module">
        <ModuleShape module={module} size={28} />
        <span>
          <strong>{module.toUpperCase()}</strong>
          <span>{MODULE_COPY[module].name[locale]}</span>
        </span>
      </Link>
    </li>
  ));
  const toggleLocale = () => setLocale(locale === "en" ? "fr" : "en");

  return (
    <header
      data-scrolled={scrolled || open || undefined}
      className="nav-site fixed inset-x-0 top-0 z-50 border-b"
    >
      {turned ? (
        <div
          key={turned}
          className="st-turn"
          aria-hidden="true"
          onAnimationEnd={(event) => {
            if (event.animationName === "st-turn-last") setTurned(null);
          }}
        />
      ) : null}
      <nav className="st-nav mx-auto">
        <Link to="/" aria-label={t("mkt.homeLabel")} className="st-nav-home">
          {/* Each page puts the word together again. */}
          <Wordmark key={location.pathname} size={20} animate />
        </Link>

        <ul className="st-nav-links">
          <li>
            <NavLink to="/product" className="st-nav-link">
              {t("nav.product")}
            </NavLink>
          </li>
          <li ref={modulesRef} className="relative">
            <button
              type="button"
              onClick={() => setModulesOpen((value) => !value)}
              aria-expanded={modulesOpen}
              aria-controls="nav-modules"
              className="st-nav-link"
            >
              {t("nav.modules")}
              <ChevronDown size={16} aria-hidden="true" />
            </button>
            {modulesOpen ? (
              <ul id="nav-modules" className="st-flyout">
                {modules}
              </ul>
            ) : null}
          </li>
          {LINKS.slice(1).map((link) => (
            <li key={link.to}>
              <NavLink to={link.to} className="st-nav-link">
                {t(link.key)}
              </NavLink>
            </li>
          ))}
        </ul>

        <div className="st-nav-end">
          <button
            type="button"
            onClick={toggleLocale}
            className="st-lang"
            aria-label={`${t("nav.language")} ${locale.toUpperCase()}`}
          >
            {locale.toUpperCase()}
          </button>
          <Link to="/signin" className="st-nav-link">
            {t("nav.signin")}
          </Link>
          <Link to="/signup" className="st-nav-cta">
            {t("nav.cta")}
          </Link>
        </div>

        <button
          type="button"
          className="st-nav-burger"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          aria-controls="mobile-nav"
          aria-label={open ? t("mkt.menu.close") : t("mkt.menu.open")}
        >
          {open ? <X size={22} aria-hidden="true" /> : <Menu size={22} aria-hidden="true" />}
        </button>
      </nav>

      {open ? (
        <div id="mobile-nav" className="st-sheet">
          <ul className="st-sheet-links">
            {LINKS.map((link) => (
              <li key={link.to}>
                <NavLink to={link.to}>{t(link.key)}</NavLink>
              </li>
            ))}
          </ul>
          <ul className="st-sheet-modules">{modules}</ul>
          <div className="st-sheet-end">
            <Link to="/signup" className="st-nav-cta">
              {t("nav.cta")}
            </Link>
            <Link to="/signin" className="v2-btn v2-btn-quiet">
              {t("nav.signin")}
            </Link>
            <button type="button" onClick={toggleLocale} className="st-lang">
              {locale === "en" ? "Français" : "English"}
            </button>
          </div>
        </div>
      ) : null}
    </header>
  );
}
