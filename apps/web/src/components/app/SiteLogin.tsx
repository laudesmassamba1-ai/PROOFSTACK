import { Eye, EyeOff, Loader2, X } from "lucide-react";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router";
import { useI18n } from "../../i18n/index.js";

/** What the scan needs to sign in to somebody's site, sent once and never stored. */
export interface SiteCredentials {
  url: string;
  email: string;
  password: string;
  endpoint?: string;
  verifyUrl?: string;
  emailField?: string;
  passwordField?: string;
  /** A session already open in a browser, used instead of the account. */
  cookie?: string;
}

export interface LoginWall {
  detected: boolean;
  loginUrl: string | null;
  emailField: string | null;
  passwordField: string | null;
}

interface Props {
  open: boolean;
  host: string;
  wall: LoginWall | null;
  /** Why the last attempt failed, in the words of the report. */
  refusal: string | null;
  /** Public pages the running scan has already read, when it is the scan that asks. */
  publicPages?: number | undefined;
  /** The scan still runs: a refused password may have to be corrected. */
  running: boolean;
  /** False when the current plan reads public pages only. */
  included: boolean;
  onSubmit: (credentials: SiteCredentials) => void;
  /** Scan what any visitor can see. */
  onPublic: () => void;
  onClose: () => void;
}

/**
 * The site asks for an account: so does the scan, at the moment it matters.
 *
 * The password lives in this component's memory, never in storage. It is sent with the one
 * request that uses it, kept only to be corrected after a refusal, and emptied when the
 * dialog opens for another scan.
 */
export function SiteLogin({
  open,
  host,
  wall,
  refusal,
  publicPages,
  running,
  included,
  onSubmit,
  onPublic,
  onClose,
}: Props) {
  const { locale } = useI18n();
  const fr = locale === "fr";
  const dialog = useRef<HTMLDialogElement>(null);
  const first = useRef<HTMLInputElement>(null);
  const id = useId();
  const [page, setPage] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [shown, setShown] = useState(false);
  const [missing, setMissing] = useState(false);
  const [endpoint, setEndpoint] = useState("");
  const [verify, setVerify] = useState("");
  const [cookie, setCookie] = useState("");
  const [sending, setSending] = useState(false);
  /** Closed by the screen while the scan runs, not by the person: nothing to forget. */
  const shut = useRef(false);
  /** The last site the fields were typed for. */
  const typedFor = useRef("");

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) {
      setSending(false);
      setMissing(false);
      // Asked again after a scan that worked: the password is not kept for the next one.
      if (!refusal) {
        setPassword("");
        setCookie("");
      }
      setPage(wall?.loginUrl ?? "");
      element.showModal();
      first.current?.focus();
    } else if (open && refusal) {
      setSending(false);
    } else if (!open && element.open) {
      shut.current = true;
      element.close();
    }
  }, [open, wall, refusal]);

  // Nobody needs the password any more once the scan is over: it leaves the page.
  useEffect(() => {
    if (open || running) return;
    setPassword("");
    setCookie("");
  }, [open, running]);

  // Another site is another account. Closing the dialog is not another site.
  useEffect(() => {
    if (!host || host === typedFor.current) return;
    typedFor.current = host;
    setEmail("");
    setPassword("");
    setEndpoint("");
    setVerify("");
    setCookie("");
  }, [host]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (cookie.trim()) {
      setMissing(false);
      setSending(true);
      onSubmit({ url: page.trim(), email: "", password: "", cookie: cookie.trim() });
      return;
    }
    if (!email.trim() || !password || !/^https?:\/\/\S+$/i.test(page.trim())) {
      setMissing(true);
      return;
    }
    setMissing(false);
    setSending(true);
    onSubmit({
      url: page.trim(),
      email: email.trim(),
      password,
      ...(endpoint.trim() ? { endpoint: endpoint.trim() } : {}),
      ...(verify.trim() ? { verifyUrl: verify.trim() } : {}),
      ...(wall?.emailField ? { emailField: wall.emailField } : {}),
      ...(wall?.passwordField ? { passwordField: wall.passwordField } : {}),
    });
  };

  return (
    <dialog
      ref={dialog}
      className="site-login"
      aria-labelledby={`${id}-title`}
      onClose={() => {
        if (shut.current) {
          shut.current = false;
          return;
        }
        onClose();
      }}
      onMouseDown={(event) => {
        if (event.target === dialog.current) onClose();
      }}
    >
      <form className="site-login-body" onSubmit={submit} noValidate>
        <header>
          <h2 id={`${id}-title`}>
            {wall
              ? fr
                ? "Ce site demande une connexion"
                : "This site asks you to sign in"
              : fr
                ? "Scanner derrière une connexion"
                : "Scan behind a login"}
          </h2>
          <button type="button" className="ws-icon" onClick={onClose}>
            <X size={18} aria-hidden="true" />
            <span className="sr-only">{fr ? "Fermer" : "Close"}</span>
          </button>
        </header>
        <p className="site-login-host">{host}</p>
        <p className="ws-muted">
          {publicPages !== undefined
            ? fr
              ? `${publicPages > 1 ? `Les ${publicPages} pages publiques sont lues.` : "La page publique est lue."} Donnez un compte pour ouvrir et contrôler aussi les pages privées.`
              : `${publicPages > 1 ? `The ${publicPages} public pages are read.` : "The public page is read."} Give an account to open and check the private pages too.`
            : included
              ? fr
                ? "Sans compte, le scan ne voit que les pages publiques. Avec un compte, il entre, ouvre chaque page et la contrôle."
                : "Without an account, the scan only sees the public pages. With one, it goes in, opens every page and checks it."
              : fr
                ? "Votre formule actuelle contrôle une page publique. Entrer avec un compte et lire toutes les pages demande un abonnement."
                : "Your current plan checks one public page. Signing in and reading every page needs a subscription."}
        </p>

        {included ? (
          <>
            {refusal ? (
              <p className="site-login-refusal" role="alert">
                {refusal}
              </p>
            ) : null}
            <label htmlFor={`${id}-email`}>
              {fr ? "E-mail ou identifiant" : "Email or username"}
            </label>
            <input
              ref={first}
              id={`${id}-email`}
              type="text"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-invalid={(missing && !email.trim()) || undefined}
              aria-describedby={missing ? `${id}-missing` : undefined}
            />
            <label htmlFor={`${id}-password`}>{fr ? "Mot de passe" : "Password"}</label>
            <span className="site-login-password">
              <input
                id={`${id}-password`}
                type={shown ? "text" : "password"}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="off"
                spellCheck={false}
                aria-invalid={(missing && !password) || undefined}
                aria-describedby={missing ? `${id}-missing` : undefined}
              />
              <button
                type="button"
                className="ws-icon"
                aria-pressed={shown}
                onClick={() => setShown((value) => !value)}
              >
                {shown ? (
                  <EyeOff size={18} aria-hidden="true" />
                ) : (
                  <Eye size={18} aria-hidden="true" />
                )}
                <span className="sr-only">
                  {fr ? "Afficher le mot de passe" : "Show the password"}
                </span>
              </button>
            </span>
            <details open={!wall?.loginUrl || undefined}>
              <summary>{fr ? "Réglages de connexion" : "Sign-in settings"}</summary>
              <label htmlFor={`${id}-page`}>
                {fr ? "Adresse de la page de connexion" : "Address of the login page"}
              </label>
              <input
                id={`${id}-page`}
                type="url"
                value={page}
                onChange={(event) => setPage(event.target.value)}
                placeholder={`https://${host || "votresite.com"}/login`}
                autoComplete="off"
                spellCheck={false}
                aria-invalid={(missing && !/^https?:\/\/\S+$/i.test(page.trim())) || undefined}
              />
              <label htmlFor={`${id}-endpoint`}>
                {fr
                  ? "Adresse d'envoi du formulaire, si elle est différente"
                  : "Address the form is sent to, if different"}
              </label>
              <input
                id={`${id}-endpoint`}
                type="url"
                value={endpoint}
                onChange={(event) => setEndpoint(event.target.value)}
                autoComplete="off"
                spellCheck={false}
              />
              <label htmlFor={`${id}-verify`}>
                {fr
                  ? "Une page visible seulement une fois connecté"
                  : "A page only visible once signed in"}
              </label>
              <input
                id={`${id}-verify`}
                type="url"
                value={verify}
                onChange={(event) => setVerify(event.target.value)}
                autoComplete="off"
                spellCheck={false}
              />
              {publicPages === undefined ? (
                <>
                  <label htmlFor={`${id}-cookie`}>
                    {fr
                      ? "Ou le cookie d'une session ouverte, à la place du compte"
                      : "Or the cookie of an open session, instead of the account"}
                  </label>
                  <input
                    id={`${id}-cookie`}
                    type="password"
                    value={cookie}
                    onChange={(event) => setCookie(event.target.value)}
                    placeholder="session=…"
                    autoComplete="off"
                    spellCheck={false}
                  />
                </>
              ) : null}
            </details>
            {missing ? (
              <p id={`${id}-missing`} className="ws-field-error" role="alert">
                {fr
                  ? "Indiquez l'identifiant, le mot de passe et l'adresse de la page de connexion."
                  : "Enter the username, the password and the address of the login page."}
              </p>
            ) : null}
            <p className="site-login-promise">
              {fr
                ? "Utilisez un compte de test sur un site que vous avez le droit de contrôler. Le mot de passe sert à ce scan et n'est pas enregistré."
                : "Use a test account on a site you are allowed to check. The password is used for this scan and is not stored."}
            </p>
          </>
        ) : null}

        <footer>
          <button type="button" className="app-btn app-btn-lg" onClick={onPublic}>
            {publicPages !== undefined
              ? fr
                ? "Terminer sans connexion"
                : "Finish without signing in"
              : fr
                ? "Pages publiques seulement"
                : "Public pages only"}
          </button>
          {included ? (
            <button
              type="submit"
              className="app-btn app-btn-primary app-btn-lg"
              disabled={sending}
              aria-busy={sending || undefined}
            >
              {sending ? <Loader2 size={18} className="animate-spin" aria-hidden="true" /> : null}
              {publicPages !== undefined
                ? fr
                  ? "Se connecter et continuer"
                  : "Sign in and continue"
                : fr
                  ? "Se connecter et scanner"
                  : "Sign in and scan"}
            </button>
          ) : (
            <Link to="/app/billing" className="app-btn app-btn-primary app-btn-lg">
              {fr ? "Voir les abonnements" : "See the plans"}
            </Link>
          )}
        </footer>
      </form>
    </dialog>
  );
}
