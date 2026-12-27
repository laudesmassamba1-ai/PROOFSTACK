import { type ReactNode, useEffect, useRef, useState } from "react";
import { useI18n } from "../../i18n/index.js";
import { API_BASE } from "../../lib/api.js";
import "./OAuthButtons.css";

type Provider = "google" | "github";

interface ProvidersAnswer {
  providers: Record<Provider, boolean>;
  /** The host that receives the callback: the flow has to start there too. */
  callbackOrigin: string;
}

const LABELS: Record<Provider, { fr: string; en: string }> = {
  google: { fr: "Continuer avec Google", en: "Continue with Google" },
  github: { fr: "Continuer avec GitHub", en: "Continue with GitHub" },
};

/** The marks of both companies, drawn here: no request leaves for a logo. */
const MARKS: Record<Provider, ReactNode> = {
  google: (
    <svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true" focusable="false">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  ),
  github: (
    <svg viewBox="0 0 16 16" width="20" height="20" aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z"
      />
    </svg>
  ),
};

/**
 * Not `apiFetch`: it would serve yesterday's answer during an outage, hence a button that
 * cannot work.
 */
async function askProviders(): Promise<ProvidersAnswer | null> {
  try {
    const response = await fetch(`${API_BASE}/api/auth/providers`);
    const value = response.ok ? ((await response.json()) as ProvidersAnswer) : null;
    return value?.providers && value.callbackOrigin ? value : null;
  } catch {
    return null;
  }
}

/**
 * "Continuer avec Google" and "Continuer avec GitHub".
 *
 * Both are always there. A configured provider is a link, because the provider has to take
 * over the whole page. One the server has no keys for stays a button that says so in place:
 * a click never lands on an error page. The native window opens other sites in the system
 * browser, where the session would land in the wrong place: no button there.
 */
export function OAuthButtons({ next }: { next?: string }) {
  const { locale } = useI18n();
  const [answer, setAnswer] = useState<ProvidersAnswer | null>(null);
  const [unavailable, setUnavailable] = useState<{ provider: Provider; silent: boolean } | null>(
    null
  );
  const [opening, setOpening] = useState<Provider | null>(null);
  const asked = useRef<Promise<ProvidersAnswer | null> | null>(null);

  useEffect(() => {
    if (window.proofcoreDesktop) return;
    let here = true;
    asked.current = askProviders();
    void asked.current.then((value) => {
      if (here && value) setAnswer(value);
    });
    return () => {
      here = false;
    };
  }, []);

  if (typeof window !== "undefined" && window.proofcoreDesktop) return null;
  const fr = locale === "fr";
  const query = `?${new URLSearchParams({ lang: locale, ...(next ? { next } : {}) })}`;
  const startOf = (from: ProvidersAnswer, provider: Provider) =>
    `${from.callbackOrigin}/api/auth/oauth/${provider}/start${query}`;

  /** On a slow line the click comes before the answer: wait for it instead of saying no. */
  const choose = async (provider: Provider) => {
    if (opening) return;
    setUnavailable(null);
    setOpening(provider);
    // A first question that got no answer is asked again: the line may be back.
    const known = answer ?? (await asked.current) ?? (await askProviders());
    if (known) setAnswer(known);
    if (known?.providers[provider] === true) {
      window.location.assign(startOf(known, provider));
      return;
    }
    setOpening(null);
    setUnavailable({ provider, silent: known === null });
  };
  const named = unavailable?.provider === "google" ? "Google" : "GitHub";

  return (
    <div className="oauth">
      {(Object.keys(LABELS) as Provider[]).map((provider) =>
        answer?.providers[provider] === true ? (
          <a
            key={provider}
            className="v2-btn v2-btn-quiet oauth-btn"
            href={startOf(answer, provider)}
          >
            {MARKS[provider]}
            <span>{LABELS[provider][fr ? "fr" : "en"]}</span>
          </a>
        ) : (
          <button
            key={provider}
            type="button"
            className="v2-btn v2-btn-quiet oauth-btn"
            aria-busy={opening === provider}
            aria-describedby={unavailable?.provider === provider ? "oauth-unavailable" : undefined}
            onClick={() => void choose(provider)}
          >
            {MARKS[provider]}
            <span>{LABELS[provider][fr ? "fr" : "en"]}</span>
          </button>
        )
      )}
      {unavailable ? (
        <p id="oauth-unavailable" className="oauth-unavailable" role="status">
          {unavailable.silent
            ? fr
              ? "PROOFCORE ne répond pas. Vérifiez votre connexion, puis réessayez."
              : "PROOFCORE is not answering. Check your connection, then try again."
            : fr
              ? `La connexion avec ${named} n'est pas encore ouverte. Utilisez votre e-mail en attendant.`
              : `Signing in with ${named} is not open yet. Use your email for now.`}
        </p>
      ) : null}
      <p className="oauth-or">{locale === "fr" ? "ou avec votre e-mail" : "or with your email"}</p>
    </div>
  );
}

const ERRORS: Record<string, { fr: string; en: string }> = {
  access_denied: {
    fr: "Vous avez refusé l'accès. Réessayez, ou connectez-vous avec votre e-mail.",
    en: "You declined access. Try again, or sign in with your email.",
  },
  state_mismatch: {
    fr: "Cette connexion n'a pas été lancée depuis cette page. Relancez-la d'ici.",
    en: "This sign-in was not started from this page. Start it again from here.",
  },
  expired: {
    fr: "La connexion a pris trop de temps. Relancez-la.",
    en: "The sign-in took too long. Start it again.",
  },
  provider_unavailable: {
    fr: "Google ou GitHub ne répond pas. Réessayez dans un instant, ou utilisez votre e-mail.",
    en: "Google or GitHub is not answering. Try again shortly, or use your email.",
  },
  email_unverified: {
    fr: "Ce compte n'a pas d'adresse e-mail principale vérifiée. Vérifiez-la chez Google ou GitHub, puis réessayez.",
    en: "This account has no verified primary email. Verify it with Google or GitHub, then try again.",
  },
  account_exists: {
    fr: "Un compte existe déjà avec cette adresse, qui n'est pas encore confirmée. Connectez-vous avec votre mot de passe, ou confirmez-la avec « Mot de passe oublié ».",
    en: "An account already uses this address, which is not confirmed yet. Sign in with your password, or confirm it through “Forgot your password?”.",
  },
  not_configured: {
    fr: "Cette connexion n'est pas disponible. Utilisez votre e-mail.",
    en: "This sign-in is not available. Use your email.",
  },
  rate_limited: {
    fr: "Trop de tentatives de connexion. Attendez quelques minutes, puis réessayez.",
    en: "Too many sign-in attempts. Wait a few minutes, then try again.",
  },
};

/** The sentence for `?oauth_error=`. An unknown code never shows what the URL says. */
export function oauthErrorText(code: string | null, fr: boolean): string {
  if (!code) return "";
  const known = Object.hasOwn(ERRORS, code) ? ERRORS[code] : undefined;
  if (known) return fr ? known.fr : known.en;
  return fr
    ? "La connexion n'a pas abouti. Réessayez, ou utilisez votre e-mail."
    : "The sign-in did not go through. Try again, or use your email.";
}
