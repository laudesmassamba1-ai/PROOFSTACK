import { useEffect, useState } from "react";
import { Link } from "react-router";
import { useI18n } from "../../i18n/index.js";

/**
 * Consentement cookies : une petite carte dans le coin, les deux choix à égalité.
 *
 * Elle reste jusqu'à ce que la personne choisisse, et le choix est mémorisé localement.
 * Un consentement qu'on ne peut pas refuser n'est pas un consentement.
 */

const STORAGE_KEY = "proofcore.cookies";

export function CookieConsent() {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    // The installed app is not a website: nothing here is read by another party.
    if (window.proofcoreDesktop) return;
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
      <div className="cookie-band-body">
        <p className="cookie-heading">{t("cookie.title")}</p>
        <p className="cookie-description">
          {t("cookie.body")} <Link to="/legal/cookies">{t("cookie.policy")}</Link>.
        </p>
      </div>
      <div className="cookie-actions">
        <button type="button" className="app-btn app-btn-sm" onClick={() => close("accepted")}>
          {t("cookie.allow")}
        </button>
        <button type="button" className="app-btn app-btn-sm" onClick={() => close("declined")}>
          {t("cookie.decline")}
        </button>
      </div>
    </aside>
  );
}
