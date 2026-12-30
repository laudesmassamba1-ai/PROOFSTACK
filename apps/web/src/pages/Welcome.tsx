import { Link } from "react-router";
import { Band, SitePage } from "../components/marketing/Site.js";
import { useI18n } from "../i18n/index.js";

export function Welcome() {
  const { locale } = useI18n();
  const fr = locale === "fr";
  return (
    <SitePage>
      <header className="st-hero" data-compact>
        <div className="st-wrap">
          <div className="st-enter">
            <h1 className="v2-title">{fr ? "Bienvenue dans PROOFCORE" : "Welcome to PROOFCORE"}</h1>
            <p className="st-lede">
              {fr
                ? "Votre paiement Paddle est confirmé. L'activation de votre abonnement prend quelques secondes ; vous pouvez retrouver votre espace et son état de facturation."
                : "Your Paddle payment is confirmed. Your subscription activates within seconds; you can return to your workspace and its billing status."}
            </p>
            <p>
              <Link to="/app/billing" className="v2-btn v2-btn-primary">
                {fr ? "Voir ma facturation" : "View my billing"}
              </Link>{" "}
              <Link to="/app" className="v2-btn v2-btn-quiet">
                {fr ? "Ouvrir l'espace" : "Open workspace"}
              </Link>
            </p>
          </div>
        </div>
      </header>
      <Band tone="paper">
        <p>
          {fr
            ? "Si l'accès n'est pas encore actif, rechargez la page de facturation dans un instant : Paddle confirme le paiement par webhook signé."
            : "If access is not active yet, reload the billing page in a moment: Paddle confirms payment through a signed webhook."}
        </p>
      </Band>
    </SitePage>
  );
}
