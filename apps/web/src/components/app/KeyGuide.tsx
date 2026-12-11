import { ArrowRight, Check, ExternalLink, KeyRound, Sparkles } from "lucide-react";
import { useMemo, useState } from "react";
import { useI18n } from "../../i18n/index.js";

/**
 * The guided path to an API key.
 *
 * The panel used to open on eleven provider names and an empty field. Someone who has
 * never created an API key had three questions and no answers: which one do I pick, does
 * it cost anything, and where do I even get a key. This walks those three questions in
 * order, recommends the free one, and links straight to the page where the key is made.
 *
 * It is a guide, not a wizard that hides the form: the key field stays visible the whole
 * time, because someone who already has a key must not be walked through a tutorial.
 */

export interface ProviderGuide {
  keysUrl: string;
  freeTier: { fr: string; en: string } | null;
  minutes: number;
  why: { fr: string; en: string };
}

export interface ProviderOption {
  id: string;
  label: string;
  kind: string;
  guide?: ProviderGuide | null;
}

/** Free providers first, then the rest: the recommendation is the order, not a badge. */
function rank(provider: ProviderOption): number {
  if (provider.id === "custom") return 3;
  return provider.guide?.freeTier ? 0 : 1;
}

export function KeyGuide({
  providers,
  activeId,
  onPick,
  fr: frProp,
}: {
  providers: readonly ProviderOption[];
  activeId: string;
  onPick: (id: string) => void;
  fr?: boolean;
}) {
  const { locale } = useI18n();
  const fr = frProp ?? locale === "fr";
  const [showAll, setShowAll] = useState(false);

  const ordered = useMemo(() => {
    const sorted = [...providers].sort((a, b) => rank(a) - rank(b));
    // The free ones and the current pick are always visible; the rest fold away, so the
    // first screen is a choice between three things rather than eleven.
    if (showAll) return sorted;
    return sorted.filter((provider, index) => index < 3 || provider.id === activeId);
  }, [providers, activeId, showAll]);

  const active = providers.find((provider) => provider.id === activeId) ?? null;
  const hidden = providers.length - ordered.length;

  return (
    <div className="keyguide">
      <ol className="keyguide-steps">
        <li className="keyguide-step">
          <span className="keyguide-num" aria-hidden>
            1
          </span>
          <div className="keyguide-body">
            <p className="keyguide-title">{fr ? "Choisissez un fournisseur" : "Pick a provider"}</p>
            <p className="keyguide-hint">
              {fr
                ? "Les trois premiers sont gratuits : vous n'avez pas besoin de carte bancaire pour essayer."
                : "The first three are free: no credit card needed to try."}
            </p>
            <div className="keyguide-grid">
              {ordered.map((provider) => {
                const isActive = provider.id === activeId;
                const guide = provider.guide;
                return (
                  <button
                    key={provider.id}
                    type="button"
                    onClick={() => onPick(provider.id)}
                    aria-pressed={isActive}
                    data-haptic="selection"
                    className={`keyguide-card${isActive ? " is-active" : ""}`}
                  >
                    <span className="keyguide-card-head">
                      <span className="keyguide-card-name">{provider.label}</span>
                      {isActive ? <Check size={13} aria-hidden /> : null}
                    </span>
                    {guide?.freeTier ? (
                      <span className="keyguide-free">
                        <Sparkles size={11} aria-hidden />
                        {guide.freeTier[fr ? "fr" : "en"]}
                      </span>
                    ) : (
                      <span className="keyguide-paid">
                        {fr ? "Payant à l'usage" : "Pay per use"}
                      </span>
                    )}
                    {guide ? (
                      <span className="keyguide-why">{guide.why[fr ? "fr" : "en"]}</span>
                    ) : null}
                  </button>
                );
              })}
            </div>
            {hidden > 0 || showAll ? (
              <button
                type="button"
                className="keyguide-more"
                onClick={() => setShowAll((value) => !value)}
              >
                {showAll
                  ? fr
                    ? "Voir moins"
                    : "Show fewer"
                  : fr
                    ? `Voir les ${hidden} autres fournisseurs`
                    : `Show ${hidden} more providers`}
              </button>
            ) : null}
          </div>
        </li>

        <li className="keyguide-step">
          <span className="keyguide-num" aria-hidden>
            2
          </span>
          <div className="keyguide-body">
            <p className="keyguide-title">
              {fr ? "Créez votre clé chez le fournisseur" : "Create your key at the provider"}
            </p>
            {active?.guide?.keysUrl ? (
              <>
                <p className="keyguide-hint">
                  {fr
                    ? `Ouvrez la page, créez une clé, copiez-la. Environ ${active.guide.minutes} minute${active.guide.minutes > 1 ? "s" : ""}.`
                    : `Open the page, create a key, copy it. About ${active.guide.minutes} minute${active.guide.minutes > 1 ? "s" : ""}.`}
                </p>
                <a
                  className="keyguide-link"
                  href={active.guide.keysUrl}
                  target="_blank"
                  rel="noreferrer noopener"
                  data-haptic="light"
                >
                  <ExternalLink size={13} aria-hidden />
                  {fr
                    ? `Ouvrir ${active.label} dans un nouvel onglet`
                    : `Open ${active.label} in a new tab`}
                </a>
              </>
            ) : (
              <p className="keyguide-hint">
                {fr
                  ? "Fournisseur personnalisé : utilisez l'URL de base et la clé de votre propre serveur."
                  : "Custom provider: use your own server's base URL and key."}
              </p>
            )}
          </div>
        </li>

        <li className="keyguide-step">
          <span className="keyguide-num" aria-hidden>
            3
          </span>
          <div className="keyguide-body">
            <p className="keyguide-title">
              <KeyRound size={13} aria-hidden /> {fr ? "Collez-la ci-dessous" : "Paste it below"}
            </p>
            <p className="keyguide-hint">
              {fr
                ? "Elle est chiffrée sur le serveur et n'apparaît jamais en clair. PROOFCORE choisit le modèle tout seul."
                : "It is encrypted on the server and never shown in clear. PROOFCORE picks the model itself."}
            </p>
          </div>
        </li>
      </ol>

      <p className="keyguide-privacy">
        <ArrowRight size={12} aria-hidden />
        {fr
          ? "Vous gardez la main : la clé se remplace ou se supprime à tout moment, et elle ne quitte pas ce serveur."
          : "You stay in control: the key can be replaced or deleted at any time, and it never leaves this server."}
      </p>
    </div>
  );
}
