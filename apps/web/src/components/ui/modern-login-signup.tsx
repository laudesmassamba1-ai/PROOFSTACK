import type { ReactNode } from "react";
import { Link } from "react-router";
import { useI18n } from "../../i18n/index.js";
import { Wordmark } from "../brand/Logo.js";
import { PaintStage } from "../landing/PaintStage.js";

/**
 * The room both account screens share: a sheet of paper for the form, and beside it the
 * painted object of the home page with one sentence over it.
 *
 * The object is the same canvas as the home: a disc to open an account, an arch to come
 * back in. It is decoration in the strict sense. Without it, the form has not moved.
 */
export function ModernLoginSignup({
  title,
  subtitle,
  scene,
  pose,
  children,
  footer,
}: {
  title: string;
  subtitle?: string;
  /** Two short lines set over the painted object. */
  scene: readonly [string, string];
  pose: "hero" | "flow";
  children: ReactNode;
  footer?: ReactNode;
}) {
  const { t, locale, setLocale } = useI18n();
  return (
    <div className="st-auth" data-theme="dark">
      <main id="main" className="st-auth-sheet" data-theme="light">
        <div className="st-auth-top">
          <Link to="/" aria-label={t("mkt.homeLabel")} className="st-auth-home">
            <Wordmark size={20} animate />
          </Link>
          <button
            type="button"
            className="st-lang"
            onClick={() => setLocale(locale === "en" ? "fr" : "en")}
          >
            {locale === "en" ? "Français" : "English"}
          </button>
        </div>
        <div className="st-auth-body st-enter">
          <h1 className="v2-heading">{title}</h1>
          {subtitle ? <p className="st-auth-sub">{subtitle}</p> : null}
          {children}
          {footer}
        </div>
      </main>
      <div className="st-auth-scene" data-shape={pose === "hero" ? "auth" : pose} key={pose}>
        <PaintStage />
        <p className="v2-display">
          <span>{scene[0]}</span> <span>{scene[1]}</span>
        </p>
      </div>
    </div>
  );
}

export default ModernLoginSignup;
