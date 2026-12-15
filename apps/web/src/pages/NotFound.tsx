import { Link } from "react-router";
import { SiteHero, SitePage } from "../components/marketing/Site.js";
import { useI18n } from "../i18n/index.js";

export function AppNotFound() {
  const { t } = useI18n();
  return (
    <div className="app-page">
      <p className="app-eyebrow">404 / PROOFCORE</p>
      <h1 className="app-display mt-3 text-[clamp(2rem,5vw,3.4rem)]">{t("notfound.title")}</h1>
      <p className="mt-3 max-w-[560px] text-sm leading-relaxed text-muted">{t("notfound.body")}</p>
      <div className="mt-6 flex flex-wrap gap-2">
        <Link to="/app" className="app-btn app-btn-primary">
          {t("notfound.cta")}
        </Link>
        <Link to="/app/cli/docs" className="app-btn">
          CLI / guide
        </Link>
      </div>
    </div>
  );
}

/** The dashed disc is the sign for "nobody has checked this": here, nothing is there. */
export function NotFound() {
  const { t, locale } = useI18n();
  const fr = locale === "fr";
  return (
    <SitePage>
      <SiteHero
        pose="problem"
        title={fr ? "Il n'y a rien à cette adresse" : "There is nothing at this address"}
        lede={
          fr
            ? "La page a changé de place, ou l'adresse contient une faute de frappe."
            : "The page has moved, or the address has a typo in it."
        }
      >
        <div className="st-actions">
          <Link to="/" className="v2-btn v2-btn-primary">
            {t("notfound.cta")}
          </Link>
          <Link to="/support" className="v2-link">
            {fr ? "Signaler un lien cassé" : "Report a broken link"}
          </Link>
        </div>
      </SiteHero>
    </SitePage>
  );
}
