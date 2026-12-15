import type { Invoice } from "@proofcore/contracts";
import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { Receipt } from "../../components/app/Receipt.js";
import { ErrorState, Loading } from "../../components/app/ui.js";
import { useI18n } from "../../i18n/index.js";
import { PageHeader } from "../../layouts/AppLayout.js";
import { apiFetch } from "../../lib/api.js";
import { useSession } from "../../lib/session.js";

/** One receipt: where the e-mail and the billing list lead. */
export function ReceiptPage() {
  const { id = "" } = useParams();
  const { workspaceId } = useSession();
  const { locale } = useI18n();
  const fr = locale === "fr";
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(() => {
    if (!workspaceId) return;
    setError(null);
    apiFetch<{ invoice: Invoice }>(
      `/api/v1/billing/invoices/${encodeURIComponent(id)}?workspaceId=${workspaceId}`
    ).then((data) => setInvoice(data.invoice), setError);
  }, [id, workspaceId]);
  useEffect(load, [load]);

  if (error) return <ErrorState error={error as Error} onRetry={load} />;
  if (!invoice) return <Loading />;
  return (
    <div className="scr ws-enter">
      <PageHeader
        title={fr ? "Votre reçu" : "Your receipt"}
        description={
          fr
            ? "Il prouve votre paiement. Gardez le PDF avec vos comptes."
            : "It proves your payment. Keep the PDF with your accounts."
        }
      />
      <Receipt invoice={invoice} />
      <Link className="scr-quiet" to="/app/billing">
        {fr ? "Revenir à la facturation" : "Back to billing"}
      </Link>
    </div>
  );
}
