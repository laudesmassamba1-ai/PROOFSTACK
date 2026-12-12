import { findPlan } from "@proofcore/billing";
import { CircleAlert, CircleCheck, LoaderCircle } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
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
    setErrors({});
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
      // A brand-new account lands where the promise was made: the hero says "analyse my
      // site", so the first screen asks for the address and returns a result. The six-screen
      // dossier is still one link away, for the person who wants to configure the target
      // properly; it is no longer the price of admission. An explicit `next` still wins,
      // and a sign-in (mode "in") always goes straight to the workspace.
      const destination = next?.startsWith("/app") ? next : mode === "up" ? "/app/start" : "/app";
      navigate(destination, { replace: true });
    } catch (error) {
      setState("failed");
      setMessage(errorText(error, locale === "fr"));
    }
  };

  return (
    <ModernLoginSignup
      title={mode === "in" ? t("auth.signin.title") : t("auth.signup.title")}
      footer={
        <div className="mt-5 w-full text-center text-[0.8rem] text-[var(--da-fond)]/62">
          {mode === "in" ? t("auth.noAccount") : t("auth.haveAccount")}{" "}
          <Link
            className="font-medium text-[var(--da-fond)] underline-offset-2 hover:underline"
            to={mode === "in" ? "/signup" : "/signin"}
          >
            {mode === "in" ? t("nav.signup") : t("nav.signin")}
          </Link>
        </div>
      }
    >
      {mode === "up" ? (
        <p className="mt-4 w-full max-w-[360px] text-left text-[0.82rem] leading-relaxed text-[var(--da-fond)]/62">
          {t("auth.signup.subtitle")}
        </p>
      ) : null}

      {plan ? (
        <p className="mt-4 w-full  border border-line/12 bg-surface px-3 py-2 text-[0.82rem] leading-normal text-ink/74">
          {t("mkt.auth.selected")
            .replace("{plan}", plan.name)
            .replace("{period}", params.get("period") ? ` · ${params.get("period")}` : "")
            .replace("{currency}", params.get("currency") ? ` · ${params.get("currency")}` : "")}
        </p>
      ) : null}

      <form onSubmit={submit} className="mt-6 w-full max-w-[360px] space-y-4" noValidate>
        {mode === "up" ? (
          <>
            <Field label={t("auth.name")} htmlFor="auth-name" error={errors.name}>
              <input
                id="auth-name"
                className="field-dark"
                name="name"
                autoComplete="name"
                value={values.name}
                onChange={(event) => setValues({ ...values, name: event.target.value })}
              />
            </Field>
            <Field label={t("auth.company")} htmlFor="auth-workspace" error={errors.workspace}>
              <input
                id="auth-workspace"
                className="field-dark"
                name="workspace"
                autoComplete="organization"
                value={values.workspace}
                onChange={(event) => setValues({ ...values, workspace: event.target.value })}
              />
            </Field>
          </>
        ) : null}

        <Field label={t("auth.email")} htmlFor="auth-email" error={errors.email}>
          <input
            id="auth-email"
            className="field-dark"
            type="email"
            name="email"
            autoComplete="email"
            required
            value={values.email}
            onChange={(event) => setValues({ ...values, email: event.target.value })}
          />
        </Field>

        <Field label={t("auth.password")} htmlFor="auth-password" error={errors.password}>
          <input
            id="auth-password"
            className="field-dark"
            type="password"
            name="password"
            autoComplete={mode === "in" ? "current-password" : "new-password"}
            required
            value={values.password}
            onChange={(event) => setValues({ ...values, password: event.target.value })}
          />
        </Field>

        {mode === "in" && (
          <p className="-mt-1 text-right text-[0.8rem]">
            <Link
              to="/forgot-password"
              className="inline-block py-1 text-[var(--da-fond)]/62 underline-offset-2 hover:text-[var(--da-fond)] hover:underline"
            >
              {t("auth.forgot")}
            </Link>
          </p>
        )}

        <button
          type="submit"
          className="w-full bg-[var(--da-fond)] py-2.5 text-[0.9rem] font-semibold text-[var(--da-encre)] transition-colors hover:bg-[var(--da-surface-alt)] active:translate-y-px disabled:cursor-not-allowed disabled:opacity-60"
          disabled={state === "sending"}
        >
          {state === "sending" ? (
            <LoaderCircle size={16} className="mr-2 inline animate-spin" />
          ) : null}
          {mode === "in" ? t("auth.submit.in") : t("auth.submit.up")}
        </button>
      </form>

      <div
        className="mt-4 flex w-full max-w-[360px] items-start gap-2.5  border px-4 py-3 text-left text-[0.8rem] leading-relaxed"
        role="status"
        aria-live="polite"
        style={{
          borderColor:
            probe.status === "reachable"
              ? "rgba(115,214,139,0.35)"
              : probe.status === "checking"
                ? "rgba(255,255,255,0.12)"
                : "rgba(233,180,90,0.35)",
          background:
            probe.status === "reachable"
              ? "rgba(115,214,139,0.07)"
              : probe.status === "checking"
                ? "rgba(255,255,255,0.03)"
                : "rgba(233,180,90,0.07)",
        }}
      >
        {probe.status === "checking" ? (
          <LoaderCircle size={15} className="mt-0.5 shrink-0 animate-spin" />
        ) : null}
        {probe.status === "reachable" ? (
          <CircleCheck size={15} className="mt-0.5 shrink-0 text-success" />
        ) : null}
        {probe.status === "unreachable" ? (
          <CircleAlert size={15} className="mt-0.5 shrink-0 text-warning" />
        ) : null}
        <span className="text-[var(--da-fond)]/72">
          {probe.status === "checking"
            ? t("auth.checking")
            : probe.status === "reachable"
              ? mode === "up"
                ? t("auth.reachable.up")
                : t("auth.reachable.in")
              : mode === "up"
                ? t("auth.unreachable.up")
                : t("auth.unreachable.in")}
          {import.meta.env.DEV && probe.status === "unreachable" ? (
            <code className="mt-1 block text-[0.75rem] opacity-65">
              {API_BASE}
              {probe.detail ? ` · ${probe.detail}` : ""}
            </code>
          ) : null}
          {message ? (
            <strong className="mt-1 block text-[var(--da-fond)]/88">{message}</strong>
          ) : null}
        </span>
      </div>
    </ModernLoginSignup>
  );
}

function Field({
  label,
  htmlFor,
  error,
  children,
}: {
  label: string;
  /** Id of the control passed as children; an explicit association beats a wrapper. */
  htmlFor: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="text-left">
      <label
        className="mb-1.5 block text-[0.78rem] font-medium text-[var(--da-fond)]/62"
        htmlFor={htmlFor}
      >
        {label}
      </label>
      {children}
      {error ? <span className="mt-1.5 block text-[0.8125rem] text-danger">{error}</span> : null}
    </div>
  );
}
