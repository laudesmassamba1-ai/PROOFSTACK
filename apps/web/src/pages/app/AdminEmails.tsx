import { ArrowLeft, ArrowRight, RefreshCw, Send } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { Card, Empty, ErrorState, Loading, Metric } from "../../components/app/ui.js";
import { useI18n } from "../../i18n/index.js";
import { PageHeader } from "../../layouts/AppLayout.js";
import { type ApiError, apiFetch } from "../../lib/api.js";
import { formatDate, relativeTime } from "../../lib/format.js";

/**
 * Every message the application sent, or tried to send.
 *
 * The operator reads here what failed and why, sends a failure again, and checks the
 * delivery with a message to their own address. The API refuses anybody who is not in the
 * administrator list, whatever this page shows.
 */

interface EmailRow {
  id: string;
  to: string;
  subject: string;
  kind: string;
  status: string;
  attempts: number;
  nextAttemptAt: string | null;
  expired: boolean;
  error: string | null;
  createdAt: string;
  sentAt: string | null;
  canResend: boolean;
}

interface EmailList {
  configured: boolean;
  provider: string;
  sendsTo: string;
  total: number;
  counts: { sent: number; waiting: number; failed: number };
  items: EmailRow[];
}

const PAGE = 25;
const FILTERS = [
  { id: "all", fr: "Tous", en: "All" },
  { id: "failed", fr: "Échecs", en: "Failed" },
  { id: "waiting", fr: "En attente", en: "Waiting" },
  { id: "sent", fr: "Envoyés", en: "Sent" },
] as const;
type Filter = (typeof FILTERS)[number]["id"];

const KINDS: Record<string, { fr: string; en: string }> = {
  account_deleted: { fr: "Compte supprimé", en: "Account deleted" },
  email_verify: { fr: "Confirmation d'adresse", en: "Address confirmation" },
  identity_linked: { fr: "Connexion reliée", en: "Sign-in linked" },
  new_device: { fr: "Nouvel appareil", en: "New device" },
  password_changed: { fr: "Mot de passe changé", en: "Password changed" },
  password_reset: { fr: "Mot de passe oublié", en: "Password reset" },
  payment_failed: { fr: "Paiement refusé", en: "Payment failed" },
  payment_receipt: { fr: "Reçu", en: "Receipt" },
  period_ending: { fr: "Fin de période", en: "Period ending" },
  run_failed: { fr: "Contrôle échoué", en: "Failed check" },
  support: { fr: "Assistance reçue", en: "Support request" },
  support_ack: { fr: "Accusé d'assistance", en: "Support receipt" },
  support_reply: { fr: "Réponse d'assistance", en: "Support reply" },
  test: { fr: "Essai", en: "Test" },
  welcome: { fr: "Bienvenue", en: "Welcome" },
  workspace_invitation: { fr: "Invitation", en: "Invitation" },
};

function state(row: EmailRow, fr: boolean): { label: string; tone: string } {
  if (row.status === "sent") return { label: fr ? "envoyé" : "sent", tone: "app-badge-success" };
  if (row.status === "sending") {
    return { label: fr ? "en cours" : "sending", tone: "app-badge-warning" };
  }
  if (row.nextAttemptAt) {
    return { label: fr ? "en attente" : "waiting", tone: "app-badge-warning" };
  }
  if (row.expired) return { label: fr ? "expiré" : "expired", tone: "app-badge-danger" };
  if (row.status === "unconfigured") {
    return { label: fr ? "non envoyé" : "not sent", tone: "app-badge-danger" };
  }
  return { label: fr ? "échec" : "failed", tone: "app-badge-danger" };
}

export function AdminEmails() {
  const { locale } = useI18n();
  const fr = locale === "fr";
  const [filter, setFilter] = useState<Filter>("all");
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState<EmailList | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; bad: boolean } | null>(null);
  const [opened, setOpened] = useState<{ id: string; body: string; erased: boolean } | null>(null);

  const load = useCallback(async () => {
    try {
      setData(
        await apiFetch<EmailList>(
          `/api/v1/admin/emails?status=${filter}&limit=${PAGE}&offset=${offset}`,
          { cache: "no-store" }
        )
      );
      setError(null);
    } catch (caught) {
      setError(caught as ApiError);
    }
  }, [filter, offset]);

  useEffect(() => {
    void load();
  }, [load]);

  /** One action at a time, then the list again: the journal is the answer. */
  const act = async (id: string, work: () => Promise<{ text: string; bad: boolean }>) => {
    setBusy(id);
    setNotice(null);
    try {
      setNotice(await work());
    } catch (caught) {
      const failure = caught as ApiError;
      const known =
        failure.code === "email_not_resendable"
          ? fr
            ? "Ce message ne peut plus être renvoyé : il est déjà parti, ou son lien a expiré."
            : "This message can no longer be sent: it already left, or its link expired."
          : failure.code === "too_many_attempts"
            ? fr
              ? "Cinq essais en dix minutes au maximum. Attendez un peu."
              : "Five tests in ten minutes at most. Wait a little."
            : failure.message;
      setNotice({ text: known, bad: true });
    } finally {
      await load();
      setBusy(null);
    }
  };

  const outcome = (to: string, result: { delivered: boolean; willRetry: boolean }) =>
    result.delivered
      ? {
          text: fr ? `Message remis au serveur pour ${to}.` : `Message handed over for ${to}.`,
          bad: false,
        }
      : result.willRetry
        ? {
            text: fr
              ? "Pas encore parti. Un nouvel essai est prévu automatiquement."
              : "Not sent yet. Another try is scheduled.",
            bad: true,
          }
        : {
            text: fr
              ? "L'envoi a échoué. La raison est dans la liste."
              : "The send failed. The reason is in the list.",
            bad: true,
          };

  const sendTest = () =>
    act("test", async () => {
      const result = await apiFetch<{ to: string; delivered: boolean; willRetry: boolean }>(
        "/api/v1/admin/emails/test",
        { method: "POST", body: {}, timeoutMs: 40_000 }
      );
      return outcome(result.to, result);
    });

  const resend = (row: EmailRow) =>
    act(row.id, async () =>
      outcome(
        row.to,
        await apiFetch<{ delivered: boolean; willRetry: boolean }>(
          `/api/v1/admin/emails/${encodeURIComponent(row.id)}/resend`,
          { method: "POST", body: {}, timeoutMs: 40_000 }
        )
      )
    );

  const read = async (row: EmailRow) => {
    if (opened?.id === row.id) {
      setOpened(null);
      return;
    }
    try {
      setOpened(
        await apiFetch<{ id: string; body: string; erased: boolean }>(
          `/api/v1/admin/emails/${encodeURIComponent(row.id)}`,
          { cache: "no-store" }
        )
      );
    } catch (caught) {
      setNotice({ text: (caught as ApiError).message, bad: true });
    }
  };

  if (error && !data) return <ErrorState error={error} onRetry={() => void load()} />;
  if (!data) return <Loading label={fr ? "Chargement des e-mails…" : "Loading e-mails…"} />;

  const last = Math.min(offset + PAGE, data.total);

  return (
    <div className="ws-enter">
      <PageHeader
        title={fr ? "E-mails envoyés" : "Sent e-mails"}
        description={
          fr
            ? "Chaque message de l'application, ce qui a échoué et ce qui sera réessayé."
            : "Every message from the application, what failed and what will be tried again."
        }
        actions={
          <>
            <Link to="/app/admin" className="app-btn">
              <ArrowLeft size={14} aria-hidden /> {fr ? "Opérations" : "Operations"}
            </Link>
            <button
              type="button"
              className="app-btn"
              disabled={busy !== null}
              onClick={() => void load()}
            >
              <RefreshCw size={14} aria-hidden /> {fr ? "Actualiser" : "Refresh"}
            </button>
            <button
              type="button"
              className="app-btn app-btn-primary"
              disabled={busy !== null || !data.configured}
              onClick={() => void sendTest()}
            >
              <Send size={14} aria-hidden />{" "}
              {busy === "test"
                ? fr
                  ? "Envoi…"
                  : "Sending…"
                : fr
                  ? "M'envoyer un essai"
                  : "Send me a test"}
            </button>
          </>
        }
      />

      {data.configured ? (
        <p className="mb-4 text-xs text-muted">
          {fr
            ? `L'essai part vers ${data.sendsTo}, jamais vers une autre adresse.`
            : `The test goes to ${data.sendsTo}, never to another address.`}
        </p>
      ) : (
        <p className="mb-4 border border-warning/40 bg-warning/8 px-4 py-3 text-xs leading-relaxed">
          {fr
            ? "Aucun serveur d'envoi n'est configuré : rien ne part. Ouvrez un message pour le remettre à la main."
            : "No mail server is configured: nothing leaves. Open a message to deliver it by hand."}
        </p>
      )}

      <div role="status" aria-live="polite">
        {notice ? (
          <p
            className={`mb-4 border px-4 py-3 text-sm ${
              notice.bad ? "border-warning/40 bg-warning/8" : "border-line bg-surface-alt"
            }`}
          >
            {notice.text}
          </p>
        ) : null}
      </div>

      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Metric label={fr ? "Envoyés" : "Sent"} value={data.counts.sent} />
        <Metric label={fr ? "En attente" : "Waiting"} value={data.counts.waiting} />
        <Metric label={fr ? "Échecs" : "Failed"} value={data.counts.failed} />
      </div>

      <Card
        title={fr ? "Journal" : "Journal"}
        actions={
          <div className="flex flex-wrap gap-2">
            {FILTERS.map((entry) => (
              <button
                key={entry.id}
                type="button"
                aria-pressed={filter === entry.id}
                className={`app-btn app-btn-sm ${filter === entry.id ? "app-btn-primary" : ""}`}
                onClick={() => {
                  setFilter(entry.id);
                  setOffset(0);
                  setOpened(null);
                }}
              >
                {fr ? entry.fr : entry.en}
              </button>
            ))}
          </div>
        }
      >
        {data.items.length === 0 ? (
          <Empty
            title={null}
            tester={false}
            body={fr ? "Aucun message dans cette liste." : "No message in this list."}
          />
        ) : (
          <ul className="divide-y divide-line">
            {data.items.map((row) => {
              const badge = state(row, fr);
              const kind = KINDS[row.kind];
              const isOpen = opened?.id === row.id;
              return (
                <li key={row.id} className="px-5 py-3.5">
                  <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
                    <div className="min-w-0 flex-1 basis-64">
                      <p className="text-sm font-semibold break-words">{row.subject}</p>
                      <p className="mt-0.5 text-xs text-muted break-words">
                        {row.to} · {kind ? (fr ? kind.fr : kind.en) : row.kind} ·{" "}
                        <time dateTime={row.createdAt} title={formatDate(row.createdAt)}>
                          {relativeTime(row.createdAt)}
                        </time>
                        {row.attempts > 1
                          ? fr
                            ? ` · ${row.attempts} essais`
                            : ` · ${row.attempts} tries`
                          : ""}
                      </p>
                      {row.error ? <p className="mt-1 text-xs break-words">{row.error}</p> : null}
                      {row.nextAttemptAt ? (
                        <p className="mt-1 text-xs text-muted">
                          {fr ? "Prochain essai : " : "Next try: "}
                          {formatDate(row.nextAttemptAt)}
                        </p>
                      ) : null}
                    </div>
                    <span className={`app-badge ${badge.tone}`}>{badge.label}</span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        className="app-btn app-btn-sm"
                        aria-expanded={isOpen}
                        onClick={() => void read(row)}
                      >
                        {isOpen ? (fr ? "Fermer" : "Close") : fr ? "Lire" : "Read"}
                      </button>
                      {row.canResend ? (
                        <button
                          type="button"
                          className="app-btn app-btn-sm"
                          disabled={busy !== null}
                          onClick={() => void resend(row)}
                        >
                          {busy === row.id
                            ? fr
                              ? "Envoi…"
                              : "Sending…"
                            : fr
                              ? "Renvoyer"
                              : "Send again"}
                        </button>
                      ) : null}
                    </div>
                  </div>
                  {isOpen ? (
                    opened.erased ? (
                      <p className="mt-3 text-xs text-muted">
                        {fr
                          ? "Le contenu portait un lien personnel. Il est effacé après l'envoi."
                          : "This message carried a personal link. It is erased once sent."}
                      </p>
                    ) : (
                      <pre className="mt-3 max-h-72 overflow-auto border border-line bg-surface-alt p-3 text-xs leading-relaxed whitespace-pre-wrap break-words">
                        {opened.body}
                      </pre>
                    )
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
        {data.total > PAGE ? (
          <div className="flex items-center justify-between gap-3 border-t border-line px-5 py-3 text-xs text-muted">
            <span>
              {offset + 1}–{last} {fr ? "sur" : "of"} {data.total}
            </span>
            <span className="flex gap-2">
              <button
                type="button"
                className="app-btn app-btn-sm"
                disabled={offset === 0}
                onClick={() => setOffset(Math.max(0, offset - PAGE))}
              >
                <ArrowLeft size={14} aria-hidden /> {fr ? "Plus récents" : "Newer"}
              </button>
              <button
                type="button"
                className="app-btn app-btn-sm"
                disabled={last >= data.total}
                onClick={() => setOffset(offset + PAGE)}
              >
                {fr ? "Plus anciens" : "Older"} <ArrowRight size={14} aria-hidden />
              </button>
            </span>
          </div>
        ) : null}
      </Card>
    </div>
  );
}
