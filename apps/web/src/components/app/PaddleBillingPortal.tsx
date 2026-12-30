import { ExternalLink } from "lucide-react";
import { useState } from "react";
import { useI18n } from "../../i18n/index.js";
import { type ApiError, postJson } from "../../lib/api.js";
import { errorText } from "../../lib/errorText.js";

/**
 * "Manage subscription" link into Paddle's hosted customer portal.
 *
 * The URL is minted per click by the API: Paddle portal URLs are temporary and
 * sensitive, so nothing is cached in the browser. Errors are named instead of hidden:
 * no linked customer yet (404) means checkout has not been completed, and an
 * unconfigured deployment (503) says so plainly.
 */
export function PaddleBillingPortal() {
  const { locale } = useI18n();
  const fr = locale === "fr";
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const openPortal = async () => {
    setBusy(true);
    setNote(null);
    try {
      const { url } = await postJson<{ url: string }>("/api/v1/paddle/portal", {});
      window.location.assign(url);
    } catch (caught) {
      const code = (caught as ApiError)?.code;
      setNote(
        code === "paddle_customer_missing"
          ? fr
            ? "Aucun abonnement Paddle n'est encore rattaché à cette adresse. Il apparaît après le premier paiement."
            : "No Paddle subscription is linked to this address yet. It appears after the first payment."
          : code === "paddle_not_configured"
            ? fr
              ? "Le portail de facturation Paddle n'est pas configuré sur cet environnement."
              : "The Paddle billing portal is not configured on this deployment."
            : errorText(caught, fr)
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="scr-line scr-line-top">
      <div>
        <p>{fr ? "Abonnement et factures" : "Subscription and invoices"}</p>
        <small>
          {note ??
            (fr
              ? "Moyens de paiement, factures et annulation, gérés par Paddle."
              : "Payment methods, invoices and cancellation, handled by Paddle.")}
        </small>
      </div>
      <button
        type="button"
        className="app-btn"
        data-haptic="light"
        onClick={() => void openPortal()}
        disabled={busy}
      >
        <ExternalLink size={16} />
        {busy ? (fr ? "Ouverture…" : "Opening…") : fr ? "Portail Paddle" : "Paddle portal"}
      </button>
    </div>
  );
}
