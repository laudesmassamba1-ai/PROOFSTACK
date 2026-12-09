import { useEffect, useState } from "react";
import { Link } from "react-router";
import { useI18n } from "../../i18n/index.js";

/**
 * Consentement cookies — une bande de pied de page, pas une carte flottante.
 *
 * Elle apparaît au premier lancement de l'espace de travail (donc tout de
 * suite après la création d'un compte) et reste jusqu'à ce que la personne
 * fasse un choix, mémorisé localement. Les deux boutons ferment la bande : un
 * consentement qu'on ne peut pas refuser n'est pas un consentement.
 *
 * La carte flottante de 300 px recouvrait le formulaire qu'elle chevauchait et
 * laissait une illustration décorative au milieu du travail ; la bande tient
 * sur la largeur, sous le contenu, et ne cache plus rien de ce qu'on lit.
 */

const STORAGE_KEY = "proofcore.cookies";

export function CookieConsent() {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    let choice: string | null = null;
    try {
      choice = window.localStorage.getItem(STORAGE_KEY);
    } catch {
      choice = null;
    }
    if (!choice) setOpen(true);
  }, []);

  const close = (value: "accepted" | "declined"): void => {
    try {
      window.localStorage.setItem(STORAGE_KEY, value);
    } catch {
      /* mode privé : le choix vit pour la session */
    }
    setLeaving(true);
    window.setTimeout(() => setOpen(false), 200);
  };

  if (!open) return null;

  return (
    <aside
      className={`cookie-band${leaving ? " is-leaving" : ""}`}
      role="dialog"
      aria-live="polite"
      aria-label={t("cookie.title")}
    >
      <p className="cookie-band-index" aria-hidden="true">
        COOKIES
      </p>
      <div className="cookie-band-body">
        <p className="cookie-heading">{t("cookie.title")}</p>
        <p className="cookie-description">
          {t("cookie.body")} <Link to="/legal/cookies">{t("cookie.policy")}</Link>.
        </p>
      </div>
      <div className="cookie-actions">
        <button type="button" className="cookie-accept" onClick={() => close("accepted")}>
          {t("cookie.allow")}
        </button>
        <button type="button" className="cookie-decline" onClick={() => close("declined")}>
          {t("cookie.decline")}
        </button>
      </div>
    </aside>
  );
}
