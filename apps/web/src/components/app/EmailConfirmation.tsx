import { useEffect, useState } from "react";
import { useI18n } from "../../i18n/index.js";
import { postJson } from "../../lib/api.js";
import {
  answerState,
  type ConfirmationAnswer,
  type ConfirmationState,
  confirmationText,
  refusalState,
} from "../../lib/emailConfirmation.js";
import { useSession } from "../../lib/session.js";

/**
 * Asks for a new confirmation link. Shown only while the address is not confirmed: the link
 * opens in another tab, so coming back here re-reads the account and the row goes away.
 */
export function EmailConfirmation() {
  const { user, refresh } = useSession();
  const { locale } = useI18n();
  const fr = locale === "fr";
  const [state, setState] = useState<ConfirmationState>("idle");
  const waiting = user !== null && !user.emailVerified;

  // Not `useAutoRefresh`: it also runs after every answer of the API, and its delay then
  // swallows the one return that matters, right after the link was opened.
  useEffect(() => {
    if (!waiting) return;
    const reread = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    window.addEventListener("focus", reread);
    document.addEventListener("visibilitychange", reread);
    return () => {
      window.removeEventListener("focus", reread);
      document.removeEventListener("visibilitychange", reread);
    };
  }, [waiting, refresh]);

  if (!user || user.emailVerified) return null;

  const busy = state === "sending";
  const asked = state === "sent" || state === "queued";
  const bad = state === "failed" || state === "limited";

  const ask = async () => {
    if (busy) return;
    setState("sending");
    try {
      const next = answerState(
        // The answer waits for the mail server: cutting it short would announce a failure
        // for a message that left.
        await postJson<ConfirmationAnswer>("/api/account/verify-email/request", {}, 30_000)
      );
      setState(next);
      if (next === "confirmed") await refresh();
    } catch (error) {
      setState(refusalState(error));
    }
  };

  return (
    <div className="scr-line scr-line-top">
      <div>
        <p>{fr ? "Confirmez votre adresse" : "Confirm your address"}</p>
        <small className={bad ? "scr-bad" : undefined} role="status">
          {confirmationText(state, user.email, fr)}
        </small>
      </div>
      <button
        type="button"
        className="app-btn"
        disabled={busy}
        aria-busy={busy || undefined}
        onClick={() => void ask()}
      >
        {busy
          ? fr
            ? "Envoi…"
            : "Sending…"
          : asked
            ? fr
              ? "Renvoyer le lien"
              : "Send it again"
            : fr
              ? "Recevoir le lien"
              : "Send me the link"}
      </button>
    </div>
  );
}
