import { LoaderCircle } from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { Field } from "../components/marketing/Field.js";
import { Band, FormPage, Notice, SitePage, Split } from "../components/marketing/Site.js";
import { useI18n } from "../i18n/index.js";
import { apiFetch, postJson } from "../lib/api.js";
import { errorText } from "../lib/errorText.js";
import { useSession } from "../lib/session.js";

/**
 * Account recovery and support.
 *
 * The shared rule: the interface repeats exactly what the server did. When no mail
 * provider is configured, the page says so instead of printing "check your inbox":
 * a dead-end claim is worse than an honest one, because the user cannot tell whether
 * to wait or to write to support.
 */

/** The API answers these in one language: said here in the reader's. */
const PROBLEMS: Record<string, { fr: string; en: string }> = {
  invalid_token: {
    fr: "Ce lien a expiré ou a déjà servi.",
    en: "This link has expired or has already been used.",
  },
  too_many_attempts: {
    fr: "Trop de demandes. Réessayez dans quelques minutes.",
    en: "Too many requests. Try again in a few minutes.",
  },
  support_not_found: {
    fr: "Aucun message ne correspond à cette référence et à cette adresse.",
    en: "No message matches this reference and this address.",
  },
};

function problemText(failure: unknown, fr: boolean): string {
  const known = PROBLEMS[(failure as { code?: string } | null)?.code ?? ""];
  return known ? known[fr ? "fr" : "en"] : errorText(failure, fr);
}

function Submit({
  busy,
  quiet,
  children,
}: {
  busy: boolean;
  quiet?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="submit"
      className={`v2-btn ${quiet ? "v2-btn-quiet" : "v2-btn-primary"} st-submit`}
      aria-busy={busy || undefined}
      disabled={busy}
    >
      {busy ? <LoaderCircle size={18} className="animate-spin" aria-hidden="true" /> : null}
      {children}
    </button>
  );
}

function BackToSignin() {
  const { locale } = useI18n();
  return (
    <Link to="/signin" className="v2-link">
      {locale === "fr" ? "Revenir à la connexion" : "Back to sign in"}
    </Link>
  );
}

/** The token travels in the fragment, so it never reaches a server log or a Referer. */
function tokenFromHash(): string {
  return new URLSearchParams(window.location.hash.replace(/^#/, "")).get("token") ?? "";
}

export function ForgotPassword() {
  const { locale } = useI18n();
  const fr = locale === "fr";
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "done">("idle");
  const [emailConfigured, setEmailConfigured] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setState("sending");
    setError("");
    try {
      const data = await postJson<{ emailConfigured?: boolean }>("/api/account/forgot-password", {
        email,
      });
      setEmailConfigured(data.emailConfigured === true);
      setState("done");
    } catch (failure) {
      setError(problemText(failure, fr));
      setState("idle");
    }
  }

  return (
    <SitePage>
      <FormPage
        title={fr ? "Mot de passe oublié" : "Forgotten password"}
        lede={
          fr
            ? "Donnez l'adresse de votre compte. Un lien, valable une heure, vous permet d'en choisir un nouveau."
            : "Give the address of your account. A link, valid for one hour, lets you choose a new one."
        }
        note={<BackToSignin />}
      >
        {state === "done" ? (
          <>
            <h2 className="v2-heading">{fr ? "Demande enregistrée" : "Request recorded"}</h2>
            {emailConfigured ? (
              <Notice>
                {fr
                  ? `Si un compte existe pour ${email}, le lien arrive par e-mail. Regardez aussi les indésirables.`
                  : `If an account exists for ${email}, the link is on its way by email. Check the spam folder too.`}
              </Notice>
            ) : (
              <Notice error>
                {fr
                  ? "Aucun e-mail n'est parti : l'envoi n'est pas encore en place sur ce site. Si un compte existe, son lien doit être remis par une personne. "
                  : "No email was sent: sending is not set up on this site yet. If an account exists, a person has to hand its link over. "}
                <Link to="/support">{fr ? "Écrivez à l'assistance" : "Write to support"}</Link>.
              </Notice>
            )}
          </>
        ) : (
          <form onSubmit={submit} className="st-form">
            <Field
              id="forgot-email"
              name="email"
              type="email"
              label={fr ? "Adresse e-mail" : "Email address"}
              required
              autoComplete="email"
              value={email}
              onChange={setEmail}
            />
            {error ? <Notice error>{error}</Notice> : null}
            <Submit busy={state === "sending"}>
              {fr ? "Demander le lien" : "Request the link"}
            </Submit>
          </form>
        )}
      </FormPage>
    </SitePage>
  );
}

export function ResetPassword() {
  const { locale } = useI18n();
  const fr = locale === "fr";
  const navigate = useNavigate();
  const [token] = useState(tokenFromHash);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "done">("idle");
  const [mismatch, setMismatch] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (password !== confirm) {
      setMismatch(true);
      document.getElementById("reset-confirm")?.focus();
      return;
    }
    setState("sending");
    setError("");
    try {
      await postJson("/api/account/reset-password", { token, password });
      setState("done");
      setTimeout(() => navigate("/app"), 900);
    } catch (failure) {
      setError(problemText(failure, fr));
      setState("idle");
    }
  }

  if (!token) {
    return (
      <SitePage>
        <FormPage
          title={fr ? "Ce lien est incomplet" : "This link is incomplete"}
          lede={
            fr
              ? "Votre messagerie l'a peut-être coupé. Demandez-en un nouveau, il arrive de la même façon."
              : "Your mail app may have cut it short. Ask for a new one, it arrives the same way."
          }
          note={<BackToSignin />}
        >
          <Link to="/forgot-password" className="v2-btn v2-btn-primary st-submit">
            {fr ? "Demander un nouveau lien" : "Request a new link"}
          </Link>
        </FormPage>
      </SitePage>
    );
  }

  return (
    <SitePage>
      <FormPage
        title={fr ? "Choisissez un nouveau mot de passe" : "Choose a new password"}
        lede={
          fr
            ? "Il remplace l'ancien tout de suite et ferme vos autres sessions."
            : "It replaces the old one at once and closes your other sessions."
        }
        note={<BackToSignin />}
      >
        {state === "done" ? (
          <Notice>
            {fr
              ? "Mot de passe changé. Votre espace s'ouvre."
              : "Password changed. Your workspace is opening."}
          </Notice>
        ) : (
          <form onSubmit={submit} className="st-form">
            <Field
              id="reset-password"
              name="password"
              type="password"
              label={fr ? "Nouveau mot de passe" : "New password"}
              hint={fr ? "10 caractères ou plus" : "10 characters or more"}
              required
              minLength={10}
              autoComplete="new-password"
              value={password}
              onChange={setPassword}
            />
            <Field
              id="reset-confirm"
              name="confirm"
              type="password"
              label={fr ? "Écrivez-le encore une fois" : "Type it once more"}
              required
              minLength={10}
              autoComplete="new-password"
              value={confirm}
              onChange={(value) => {
                setConfirm(value);
                setMismatch(false);
              }}
              error={
                mismatch
                  ? fr
                    ? "Les deux mots de passe sont différents."
                    : "The two passwords are different."
                  : undefined
              }
            />
            {error ? <Notice error>{error}</Notice> : null}
            <Submit busy={state === "sending"}>
              {fr ? "Enregistrer le mot de passe" : "Save the password"}
            </Submit>
          </form>
        )}
      </FormPage>
    </SitePage>
  );
}

export function VerifyEmail() {
  const { locale } = useI18n();
  const fr = locale === "fr";
  const [token] = useState(tokenFromHash);
  const [state, setState] = useState<"sending" | "done" | "failed">(token ? "sending" : "failed");
  const [failure, setFailure] = useState<unknown>(null);
  const sent = useRef(false);
  const { refresh } = useSession();

  // A verification link works once: the request must not leave twice.
  useEffect(() => {
    if (!token || sent.current) return;
    sent.current = true;
    postJson("/api/account/verify-email/confirm", { token })
      .then(() => {
        setState("done");
        // The workspace opened from here would still show the address as not confirmed.
        void refresh();
      })
      .catch((error) => {
        setFailure(error);
        setState("failed");
      });
  }, [token, refresh]);

  return (
    <SitePage>
      <FormPage
        title={fr ? "Vérification de votre adresse" : "Checking your address"}
        lede={
          fr
            ? "Ce lien confirme que cette adresse e-mail est bien la vôtre."
            : "This link confirms that this email address is yours."
        }
        note={<BackToSignin />}
      >
        {state === "sending" ? (
          <p className="st-waiting" role="status">
            <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />
            {fr ? "Vérification en cours" : "Checking"}
          </p>
        ) : state === "done" ? (
          <div className="st-form">
            <Notice>{fr ? "Votre adresse est confirmée." : "Your address is confirmed."}</Notice>
            <Link to="/app" className="v2-btn v2-btn-primary st-submit">
              {fr ? "Ouvrir mon espace" : "Open my workspace"}
            </Link>
          </div>
        ) : (
          <Notice error>
            {failure
              ? problemText(failure, fr)
              : fr
                ? "Ce lien est incomplet : votre messagerie l'a peut-être coupé."
                : "This link is incomplete: your mail app may have cut it short."}{" "}
            <Link to="/app/settings">
              {fr
                ? "Demandez un nouveau lien dans vos paramètres"
                : "Ask for a new link in settings"}
            </Link>
            .
          </Notice>
        )}
      </FormPage>
    </SitePage>
  );
}

interface Ticket {
  reference: string;
  subject: string;
  status: "open" | "in_progress" | "resolved" | string;
  reply: string | null;
  repliedAt: string | null;
  createdAt: string;
}

const TICKET_STATUS: Record<string, { fr: string; en: string }> = {
  open: { fr: "Reçu, pas encore lu", en: "Received, not read yet" },
  in_progress: { fr: "En cours de traitement", en: "Being handled" },
  resolved: { fr: "Réponse disponible", en: "Answer available" },
};

export function Support() {
  const { locale } = useI18n();
  const fr = locale === "fr";
  const [form, setForm] = useState({ email: "", subject: "", body: "" });
  const [state, setState] = useState<"idle" | "sending" | "done">("idle");
  const [error, setError] = useState("");
  const [lookup, setLookup] = useState({ reference: "", email: "" });
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [lookupError, setLookupError] = useState("");
  const [lookingUp, setLookingUp] = useState(false);

  async function lookupTicket(event: FormEvent) {
    event.preventDefault();
    setLookingUp(true);
    setLookupError("");
    setTicket(null);
    try {
      setTicket(
        await apiFetch<Ticket>(
          `/api/account/support/${encodeURIComponent(lookup.reference.trim())}?email=${encodeURIComponent(lookup.email.trim())}`
        )
      );
    } catch (failure) {
      setLookupError(problemText(failure, fr));
    } finally {
      setLookingUp(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setState("sending");
    setError("");
    try {
      const data = await postJson<{ reference: string }>("/api/account/support", form);
      // The follow-up form below is ready to use: the reference is the only key to the answer.
      setLookup({ reference: data.reference, email: form.email });
      setState("done");
    } catch (failure) {
      setError(problemText(failure, fr));
      setState("idle");
    }
  }

  return (
    <SitePage>
      <FormPage
        title={fr ? "Dites-nous ce qui bloque" : "Tell us what is stuck"}
        lede={
          fr
            ? "Une personne lit chaque message. Gardez la référence affichée après l'envoi : elle ouvre la réponse."
            : "A person reads every message. Keep the reference shown after sending: it opens the answer."
        }
        note={
          <Link to="/docs" className="v2-link">
            {fr ? "Chercher d'abord dans la documentation" : "Look in the documentation first"}
          </Link>
        }
      >
        {state === "done" ? (
          <div className="st-form">
            <h2 className="v2-heading">{fr ? "Message enregistré" : "Message recorded"}</h2>
            <Notice>
              {fr ? "Votre référence : " : "Your reference: "}
              <code>{lookup.reference}</code>
            </Notice>
            <a href="#suivi" className="v2-link">
              {fr ? "Suivre la réponse plus bas" : "Follow the answer below"}
            </a>
          </div>
        ) : (
          <form onSubmit={submit} className="st-form">
            <Field
              id="support-email"
              name="email"
              type="email"
              label={fr ? "Votre adresse e-mail" : "Your email address"}
              required
              autoComplete="email"
              value={form.email}
              onChange={(email) => setForm({ ...form, email })}
            />
            <Field
              id="support-subject"
              name="subject"
              label={fr ? "Sujet" : "Subject"}
              hint={fr ? "Compte, paiement, analyse…" : "Account, payment, analysis…"}
              required
              minLength={3}
              value={form.subject}
              onChange={(subject) => setForm({ ...form, subject })}
            />
            <Field
              id="support-body"
              name="body"
              label={fr ? "Ce qui s'est passé" : "What happened"}
              hint={fr ? "Et ce que vous attendiez" : "And what you expected"}
              required
              minLength={10}
              rows={6}
              value={form.body}
              onChange={(body) => setForm({ ...form, body })}
            />
            {error ? <Notice error>{error}</Notice> : null}
            <Submit busy={state === "sending"}>
              {fr ? "Envoyer le message" : "Send the message"}
            </Submit>
          </form>
        )}
      </FormPage>

      <Band tone="paper" id="suivi">
        <Split
          title={fr ? "Suivre un message" : "Follow a message"}
          lede={
            fr
              ? "Il faut la référence et l'adresse qui a écrit. Les deux ensemble prouvent que l'échange est à vous."
              : "You need the reference and the address that wrote. Together they prove the exchange is yours."
          }
        >
          <form onSubmit={lookupTicket} className="st-form st-form-inline">
            <Field
              id="lookup-reference"
              name="reference"
              label={fr ? "Référence" : "Reference"}
              hint="sup_…"
              required
              autoComplete="off"
              spellCheck={false}
              value={lookup.reference}
              onChange={(reference) => setLookup({ ...lookup, reference })}
            />
            <Field
              id="lookup-email"
              name="email"
              type="email"
              label={fr ? "Adresse utilisée" : "Address used"}
              required
              autoComplete="email"
              value={lookup.email}
              onChange={(email) => setLookup({ ...lookup, email })}
            />
            <Submit busy={lookingUp} quiet>
              {fr ? "Voir la réponse" : "See the answer"}
            </Submit>
          </form>
          {lookupError ? <Notice error>{lookupError}</Notice> : null}
          {ticket ? (
            <article className="st-ticket" aria-live="polite">
              <h3 className="v2-heading">{ticket.subject}</h3>
              <p>
                {TICKET_STATUS[ticket.status]?.[locale] ?? ticket.status},{" "}
                <code>{ticket.reference}</code>
              </p>
              <p>{ticket.reply ?? (fr ? "Pas encore de réponse." : "No answer yet.")}</p>
              {ticket.reply && ticket.repliedAt ? (
                <p>{new Date(ticket.repliedAt).toLocaleString(fr ? "fr-FR" : "en-GB")}</p>
              ) : null}
            </article>
          ) : null}
        </Split>
      </Band>
    </SitePage>
  );
}
