import { findPlan } from "@proofcore/billing";
import { CircleAlert, LoaderCircle } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { OAuthButtons, oauthErrorText } from "../components/auth/OAuthButtons.js";
import { Field } from "../components/marketing/Field.js";
import { ModernLoginSignup } from "../components/ui/modern-login-signup.js";
import { useI18n } from "../i18n/index.js";
import { API_BASE, type Probe, postJson, probeApi } from "../lib/api.js";
import { validateAuthValues } from "../lib/auth-schemas.js";
import { errorText } from "../lib/errorText.js";
import { useSession } from "../lib/session.js";

type Mode = "in" | "up";

/**
 * Auth is one page in two modes because the fields, the validation and the failure
 * explanation are the same problem. It probes the API on mount and reports the
 * truth: no mock session, no "demo user", no silently disabled button.
 */
export function Auth({ mode }: { mode: Mode }) {
  const { t, locale } = useI18n();
  const session = useSession();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [probe, setProbe] = useState<Probe>({ status: "checking" });
  // Re-probe used when a stale verdict would block a form the visitor has filled.
  const refreshProbe = async (): Promise<Probe> => {
    const result = await probeApi();
    setProbe(result);
    return result;
  };
  const [values, setValues] = useState({ email: "", password: "", name: "", workspace: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [state, setState] = useState<"idle" | "sending" | "sent" | "failed">("idle");
  const [message, setMessage] = useState<string>("");
  const [shown, setShown] = useState(false);
  const form = useRef<HTMLFormElement | null>(null);
  const fr = locale === "fr";

  const plan = useMemo(() => {
    const key = params.get("plan");
    return key ? findPlan(key) : undefined;
  }, [params]);

  useEffect(() => {
    let cancelled = false;
    probeApi().then((result) => {
      if (!cancelled) setProbe(result);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (state === "sending") return;
    setErrors({});
    setMessage("");
    setState("sending");
    let next: Record<string, string> | null;
    try {
      next = await validateAuthValues(mode, values, {
        email: t("auth.error.email"),
        required: t("auth.error.required"),
        min2: t("auth.error.min2"),
        password10: t("auth.error.password10"),
      });
    } catch (error) {
      setState("failed");
      setMessage(errorText(error, locale === "fr"));
      return;
    }
    if (next) {
      setState("idle");
      setErrors(next);
      // The person is taken to the first field that needs them, in the order they see.
      const first = ["name", "workspace", "email", "password"].find((field) => next?.[field]);
      if (first) form.current?.querySelector<HTMLInputElement>(`[name="${first}"]`)?.focus();
      return;
    }
    // `probe` is a verdict from page load. A tab left open for an hour, or a probe
    // that raced a deploy, would refuse a filled-in form for a server that answers
    // fine right now. Ask again before refusing; refuse only on a fresh "unreachable".
    if (probe.status !== "reachable" && (await refreshProbe()).status !== "reachable") {
      setState("failed");
      setMessage(t("auth.noBackend"));
      return;
    }
    try {
      await postJson(
        mode === "in" ? "/api/auth/sign-in/email" : "/api/auth/sign-up/email",
        mode === "in"
          ? { email: values.email, password: values.password }
          : {
              email: values.email,
              password: values.password,
              name: values.name,
              ...(values.workspace.trim() ? { workspace: values.workspace.trim() } : {}),
            }
      );
      setState("sent");
      // The session cookie is HttpOnly; re-read who the API says we are before routing.
      await session.refresh();
      // When this page runs inside the native window, the local shell keeps a vault copy
      // of the session. Copy the freshly issued cookie there before the window reloads.
      await window.proofcoreDesktop?.sessionUpdated().catch(() => undefined);
      const next = params.get("next");
      // A brand-new account is shown what the product does, then scans: four screens, each
      // one skippable. An explicit `next` (a visitor who already scanned a site on the home
      // page) goes straight to that scan. Someone who came from the prices with a plan in mind lands
      // on that plan, and a sign-in goes straight to the workspace.
      const destination = next?.startsWith("/app")
        ? next
        : plan
          ? `/app/billing?plan=${plan.key}`
          : mode === "up"
            ? "/app/onboarding"
            : "/app";
      navigate(destination, { replace: true });
    } catch (error) {
      setState("failed");
      const code = (error as { code?: string }).code;
      setMessage(
        code === "email_taken"
          ? fr
            ? "Un compte existe déjà avec cette adresse. Connectez-vous, ou changez d'adresse."
            : "An account already uses this address. Sign in, or use another address."
          : code === "too_many_signups" && fr
            ? "Trop de comptes créés depuis cette connexion. Réessayez plus tard."
            : errorText(error, fr)
      );
    }
  };

  const set = (field: keyof typeof values) => (value: string) => {
    setValues((current) => ({ ...current, [field]: value }));
    // A corrected field stops complaining at once; the next submit judges it again.
    if (errors[field]) setErrors(({ [field]: _gone, ...rest }) => rest);
  };
  const kept = new URLSearchParams(params);
  kept.delete("oauth_error");
  const other = kept.size > 0 ? `?${kept}` : "";
  // What a return from Google or GitHub left to say, until the form has something newer.
  const oauthProblem =
    state === "idle" && Object.keys(errors).length === 0
      ? oauthErrorText(params.get("oauth_error"), fr)
      : "";
  const problem =
    message ||
    (probe.status === "unreachable" ? t(`auth.unreachable.${mode}` as const) : oauthProblem);
  const asked = params.get("next");
  // Same order as the e-mail form. Without either, the server picks: the onboarding for a
  // new account, the workspace for a known one.
  const oauthNext = asked?.startsWith("/app")
    ? asked
    : plan
      ? `/app/billing?plan=${plan.key}`
      : undefined;

  return (
    <ModernLoginSignup
      pose={mode === "in" ? "flow" : "hero"}
      scene={
        mode === "in"
          ? fr
            ? ["Vos rapports", "sont là."]
            : ["Your reports", "are here."]
          : fr
            ? ["On visite.", "Vous corrigez."]
            : ["We visit.", "You fix."]
      }
      title={mode === "in" ? t("auth.signin.title") : t("auth.signup.title")}
      subtitle={
        mode === "in"
          ? undefined
          : fr
            ? "Ensuite, donnez l'adresse de votre site : un navigateur la visite et montre ce qui casse."
            : "Then give your site's address: a browser visits it and shows what breaks."
      }
      footer={
        <p className="st-auth-switch">
          {mode === "up" ? (
            <span className="st-auth-terms">
              {fr
                ? "En créant un compte, vous acceptez les "
                : "By creating an account, you accept the "}
              <Link className="v2-link" to="/legal/terms">
                {fr ? "conditions d'utilisation" : "terms of use"}
              </Link>
              {fr ? " et la " : " and the "}
              <Link className="v2-link" to="/legal/privacy">
                {fr ? "politique de confidentialité" : "privacy policy"}
              </Link>
              .
            </span>
          ) : null}
          {mode === "in" ? t("auth.noAccount") : t("auth.haveAccount")}{" "}
          <Link className="v2-link" to={`${mode === "in" ? "/signup" : "/signin"}${other}`}>
            {mode === "in" ? t("nav.cta") : t("nav.signin")}
          </Link>
        </p>
      }
    >
      {plan ? (
        <p className="st-auth-plan">
          {fr ? "Offre choisie : " : "Chosen plan: "}
          <strong>{plan.name}</strong>.{" "}
          {fr
            ? "Vous la réglerez à l'étape suivante, dans Facturation."
            : "You pay for it in the next step, under Billing."}
        </p>
      ) : null}

      <OAuthButtons next={oauthNext} />

      <form ref={form} onSubmit={submit} className="st-form" noValidate>
        {mode === "up" ? (
          <>
            <Field
              id="auth-name"
              name="name"
              label={t("auth.name")}
              autoComplete="name"
              value={values.name}
              onChange={set("name")}
              error={errors.name}
            />
            <Field
              id="auth-workspace"
              name="workspace"
              label={t("auth.company")}
              hint={fr ? "Entreprise ou projet" : "Company or project"}
              autoComplete="organization"
              value={values.workspace}
              onChange={set("workspace")}
              error={errors.workspace}
            />
          </>
        ) : null}

        <Field
          id="auth-email"
          name="email"
          type="email"
          label={t("auth.email")}
          required
          autoComplete="email"
          value={values.email}
          onChange={set("email")}
          error={errors.email}
        />

        <Field
          id="auth-password"
          name="password"
          type={shown ? "text" : "password"}
          label={t("auth.password")}
          required
          hint={
            mode === "up" ? (fr ? "10 caractères ou plus" : "10 characters or more") : undefined
          }
          autoComplete={mode === "in" ? "current-password" : "new-password"}
          value={values.password}
          onChange={set("password")}
          error={errors.password}
          end={
            <button
              type="button"
              aria-pressed={shown}
              aria-controls="auth-password"
              onClick={() => setShown((value) => !value)}
            >
              {shown ? (fr ? "Masquer" : "Hide") : fr ? "Afficher" : "Show"}
            </button>
          }
        />

        {mode === "in" ? (
          <Link to="/forgot-password" className="v2-link st-forgot">
            {t("auth.forgot")}
          </Link>
        ) : null}

        {/* One live region: empty and invisible until there is something to say. */}
        <div role="status" aria-live="polite">
          {problem ? (
            <p className="st-notice" data-kind="error">
              <CircleAlert size={18} aria-hidden="true" />
              <span>
                {problem}
                {import.meta.env.DEV && probe.status === "unreachable" ? (
                  <code>
                    {" "}
                    {API_BASE}
                    {probe.detail ? ` · ${probe.detail}` : ""}
                  </code>
                ) : null}
              </span>
            </p>
          ) : null}
        </div>

        <button
          type="submit"
          className="v2-btn v2-btn-primary st-submit"
          aria-busy={state === "sending" || undefined}
          aria-disabled={state === "sending" || undefined}
        >
          {state === "sending" ? (
            <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />
          ) : null}
          {mode === "in" ? t("auth.submit.in") : t("auth.submit.up")}
        </button>
      </form>

      {mode === "up" ? (
        <p className="st-auth-note">
          {fr
            ? "Deux analyses gratuites, avec un aperçu du rapport. Sans carte bancaire."
            : "Two free analyses, with a preview of the report. No card."}
        </p>
      ) : null}
    </ModernLoginSignup>
  );
}
