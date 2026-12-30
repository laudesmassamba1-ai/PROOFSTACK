import { ChevronDown, Moon, RefreshCw, Sun, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { EmailConfirmation } from "../../components/app/EmailConfirmation.js";
import { GitHubConnection } from "../../components/app/GitHubConnection.js";
import { PaddleBillingPortal } from "../../components/app/PaddleBillingPortal.js";
import { Empty, ErrorState, Loading } from "../../components/app/ui.js";
import { useI18n } from "../../i18n/index.js";
import { PageHeader } from "../../layouts/AppLayout.js";
import { type ApiError, apiFetch } from "../../lib/api.js";
import { planLabel } from "../../lib/appLabels.js";
import { errorText } from "../../lib/errorText.js";
import { formatDay, relativeTime } from "../../lib/format.js";
import {
  getHapticsEnabled,
  haptic,
  hapticsSupported,
  setHapticsEnabled,
} from "../../lib/haptics.js";
import { useSession } from "../../lib/session.js";
import { useTheme } from "../../lib/theme.js";

interface Member {
  userId: string;
  name: string;
  email: string;
  role: string;
  joinedAt: string;
}
interface ApiKey {
  id: string;
  label: string;
  prefix: string;
  scopes: string[];
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

interface WebhookEntry {
  id: string;
  url: string;
  events: string[];
  secretPrefix: string;
  createdAt: string;
  lastStatus: number | null;
  lastStatusAt: string | null;
  lastError: string | null;
}

interface BillingStatus {
  planName: string;
  planKey: string;
  state: string;
  entitled: boolean;
  currentPeriodEnd: string | null;
  renewalDueAt: string | null;
}

type DesktopInfo = Awaited<ReturnType<NonNullable<Window["proofcoreDesktop"]>["info"]>>;

/** "Chrome · Linux" is enough context to recognise a device; the full UA is noise. */
function describeUserAgent(userAgent: string | null, fr: boolean): string {
  if (!userAgent) return fr ? "Appareil inconnu" : "Unknown device";
  const browser = /Edg\//.test(userAgent)
    ? "Edge"
    : /Chrome\//.test(userAgent)
      ? "Chrome"
      : /Safari\//.test(userAgent)
        ? "Safari"
        : /Firefox\//.test(userAgent)
          ? "Firefox"
          : fr
            ? "Navigateur"
            : "Browser";
  const os = /Windows/.test(userAgent)
    ? "Windows"
    : /Mac OS X/.test(userAgent)
      ? "macOS"
      : /Android/.test(userAgent)
        ? "Android"
        : /iPhone|iPad/.test(userAgent)
          ? "iOS"
          : /Linux/.test(userAgent)
            ? "Linux"
            : "";
  return os ? `${browser} · ${os}` : browser;
}

export function Settings() {
  const { theme, setTheme } = useTheme();
  const { locale, setLocale, t } = useI18n();
  const fr = locale === "fr";
  const session = useSession();
  const [hapticsOn, setHapticsOn] = useState(() => getHapticsEnabled());
  const [hapticsAvailable] = useState(() => hapticsSupported());
  const [savingHaptics, setSavingHaptics] = useState(false);
  const [hapticsSaveFailed, setHapticsSaveFailed] = useState(false);
  const [members, setMembers] = useState<Member[] | null>(null);
  const [workspace, setWorkspace] = useState<{ name: string; slug: string; myRole: string } | null>(
    null
  );
  const [keys, setKeys] = useState<ApiKey[] | null>(null);
  const [webhooks, setWebhooks] = useState<WebhookEntry[] | null>(null);
  const [showWhForm, setShowWhForm] = useState(false);
  const [whUrl, setWhUrl] = useState("https://");
  const [whEvents, setWhEvents] = useState<string[]>(["run.completed"]);
  const [whSecret, setWhSecret] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | Error | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sessions, setSessions] = useState<
    | {
        id: string;
        createdAt: string;
        lastSeenAt: string | null;
        userAgent: string | null;
        ip: string | null;
        current: boolean;
      }[]
    | null
  >(null);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [changingPassword, setChangingPassword] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [billing, setBilling] = useState<BillingStatus | null>(null);
  const [billingError, setBillingError] = useState(false);
  const [machine, setMachine] = useState<DesktopInfo | null>(null);
  const [update, setUpdate] = useState<UpdateState | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);

  /**
   * Account self-service. Every call here is destructive or security-relevant, so each
   * one reports what actually happened ("3 sessions closed") instead of a generic
   * "saved" that would hide a no-op.
   */
  const loadSessions = useCallback(async () => {
    try {
      const body = await apiFetch<{
        items: {
          id: string;
          createdAt: string;
          lastSeenAt: string | null;
          userAgent: string | null;
          ip: string | null;
          current: boolean;
        }[];
      }>("/api/account/sessions");
      setSessions(body.items);
    } catch (caught) {
      setError(caught as ApiError);
    }
  }, []);

  const changePassword = async () => {
    if (!currentPassword || newPassword.length < 10 || changingPassword) return;
    if (newPassword !== confirmPassword) {
      setError(
        new Error(
          fr
            ? "Les deux nouveaux mots de passe ne correspondent pas."
            : "The two new passwords do not match."
        )
      );
      return;
    }
    setChangingPassword(true);
    setError(null);
    setNotice(null);
    try {
      const body = await apiFetch<{ revokedSessions: number }>("/api/account/password", {
        method: "POST",
        body: { currentPassword, newPassword },
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setNotice(
        body.revokedSessions > 0
          ? fr
            ? `Mot de passe modifié. ${body.revokedSessions} autre(s) session(s) fermée(s) : cette session reste ouverte.`
            : `Password changed. ${body.revokedSessions} other session(s) closed; this one stays open.`
          : fr
            ? "Mot de passe modifié. Aucune autre session n'était ouverte."
            : "Password changed. No other session was open."
      );
      await loadSessions();
    } catch (caught) {
      setError(caught as ApiError);
    } finally {
      setChangingPassword(false);
    }
  };

  const revokeSession = async (id: string) => {
    setError(null);
    try {
      await apiFetch(`/api/account/sessions/${id}`, { method: "DELETE" });
      setSessions((items) => (items ?? []).filter((item) => item.id !== id));
      setNotice(fr ? "Session fermée." : "Session closed.");
    } catch (caught) {
      setError(caught as ApiError);
    }
  };

  const deleteAccount = async () => {
    if (deleteConfirm !== "DELETE" || !deletePassword || deletingAccount) return;
    setDeletingAccount(true);
    setError(null);
    try {
      await apiFetch("/api/account", {
        method: "DELETE",
        body: { password: deletePassword, confirm: "DELETE" },
      });
      await session.signOut();
      window.location.assign("/");
    } catch (caught) {
      setError(caught as ApiError);
    } finally {
      setDeletingAccount(false);
    }
  };

  const load = useCallback(async () => {
    if (!session.workspaceId) return;
    setError(null);
    try {
      const body = await apiFetch<{
        name: string;
        slug: string;
        myRole: string;
        members: Member[];
      }>(`/api/v1/workspaces/${session.workspaceId}`);
      setWorkspace({ name: body.name, slug: body.slug, myRole: body.myRole });
      setMembers(body.members);
      if (body.myRole === "owner" || body.myRole === "admin") {
        const keyBody = await apiFetch<{ items: ApiKey[] }>(
          `/api/v1/api-keys?workspaceId=${session.workspaceId}`
        );
        setKeys(keyBody.items);
      } else {
        setKeys([]);
      }
      if (body.myRole === "owner" || body.myRole === "admin") {
        const webhookBody = await apiFetch<{ items: WebhookEntry[] }>(
          `/api/v1/webhooks?workspaceId=${session.workspaceId}`
        );
        setWebhooks(webhookBody.items);
      } else {
        setWebhooks([]);
      }
    } catch (caught) {
      setError(caught as ApiError);
    }
  }, [session.workspaceId]);

  // `loadSessions` is stable (useCallback over the workspace), and adding it here would
  // refetch on every render the id changes — which is the same bug, one level up.
  // biome-ignore lint/correctness/useExhaustiveDependencies: intentional, see above.
  useEffect(() => {
    void loadSessions();
    void load();
  }, [load]);

  // Billing is a separate read on purpose: an unavailable subscription status must not
  // blank the whole settings page. The card then says it could not verify instead.
  useEffect(() => {
    if (!session.workspaceId) {
      setBilling(null);
      return;
    }
    let alive = true;
    setBillingError(false);
    apiFetch<{ subscription: BillingStatus }>(`/api/v1/billing?workspaceId=${session.workspaceId}`)
      .then((body) => {
        if (alive) setBilling(body.subscription);
      })
      .catch(() => {
        if (alive) setBillingError(true);
      });
    return () => {
      alive = false;
    };
  }, [session.workspaceId]);

  // The native shell owns this machine's facts. Reading them through the bridge keeps
  // the page free of Node access and makes the section disappear on the website.
  useEffect(() => {
    const bridge = window.proofcoreDesktop;
    if (!bridge) return;
    let alive = true;
    void bridge
      .info()
      .then((info) => {
        if (alive) setMachine(info);
      })
      .catch(() => undefined);
    void bridge
      .updateState()
      .then((state) => {
        if (alive) setUpdate(state);
      })
      .catch(() => undefined);
    const off = bridge.onUpdate((state) => {
      if (alive) setUpdate(state);
    });
    return () => {
      alive = false;
      off();
    };
  }, []);

  const checkForUpdate = async () => {
    const bridge = window.proofcoreDesktop;
    if (!bridge || checkingUpdate) return;
    setCheckingUpdate(true);
    try {
      await bridge.action("check-app-update");
    } finally {
      setCheckingUpdate(false);
    }
  };

  const revoke = async (id: string) => {
    if (!session.workspaceId) return;
    setBusy(true);
    try {
      await apiFetch(`/api/v1/api-keys/${id}?workspaceId=${session.workspaceId}`, {
        method: "DELETE",
      });
      setNotice(
        fr
          ? "Jeton révoqué. La CI qui l'utilise recevra 401 à son prochain envoi."
          : "Token revoked. CI using it will receive 401 on its next upload."
      );
      await load();
    } catch (caught) {
      setError(caught as ApiError);
    } finally {
      setBusy(false);
    }
  };

  const createWebhook = async () => {
    if (!session.workspaceId) return;
    setBusy(true);
    setError(null);
    try {
      const created = await apiFetch<{
        id: string;
        secret: string;
      }>("/api/v1/webhooks", {
        method: "POST",
        body: {
          workspaceId: session.workspaceId,
          url: whUrl.trim(),
          events: whEvents,
        },
      });
      setWhSecret(created.secret);
      setShowWhForm(false);
      setWhUrl("https://");
      setWhEvents(["run.completed"]);
      setNotice(fr ? "Webhook créé." : "Webhook created.");
      await load();
    } catch (caught) {
      setError(caught as ApiError);
    } finally {
      setBusy(false);
    }
  };

  const deleteWebhook = async (id: string) => {
    if (!session.workspaceId) return;
    setBusy(true);
    try {
      await apiFetch(`/api/v1/webhooks/${id}?workspaceId=${session.workspaceId}`, {
        method: "DELETE",
      });
      await load();
    } catch (caught) {
      setError(caught as ApiError);
    } finally {
      setBusy(false);
    }
  };

  if (!session.workspaceId)
    return (
      <Empty
        title={fr ? "Aucun espace de travail" : "No workspace"}
        body={fr ? "Créez d'abord un espace de travail." : "Create a workspace first."}
      />
    );
  // Only a failed first load replaces the page. A refused action (a wrong current password,
  // a webhook the API rejects) is reported in place: blanking the page threw away everything
  // the person had typed.
  if (error && !workspace) return <ErrorState error={error} onRetry={() => void load()} />;

  const canManage = workspace ? ["owner", "admin"].includes(workspace.myRole) : false;
  const roleLabel = (role: string) =>
    fr
      ? ({ owner: "propriétaire", admin: "administrateur", member: "membre" }[role] ?? role)
      : role;
  const platformLabel = machine
    ? ({ linux: "Linux", win32: "Windows", darwin: "macOS" }[machine.platform] ?? machine.platform)
    : "";
  const subscriptionLabel = billing
    ? billing.entitled
      ? fr
        ? "Abonnement actif"
        : "Subscription active"
      : billing.state === "NONE"
        ? fr
          ? "Offre gratuite"
          : "Free plan"
        : fr
          ? "Abonnement inactif"
          : "Subscription inactive"
    : billingError
      ? fr
        ? "Statut indisponible"
        : "Status unavailable"
      : fr
        ? "Vérification…"
        : "Checking…";

  const sections = [
    { id: "account", label: fr ? "Compte" : "Account" },
    { id: "display", label: fr ? "Affichage" : "Display" },
    { id: "security", label: fr ? "Sécurité" : "Security" },
    { id: "team", label: fr ? "Équipe" : "Team" },
    { id: "developers", label: fr ? "Développeurs" : "Developers" },
    ...(window.proofcoreDesktop
      ? [{ id: "machine", label: fr ? "Ce poste" : "This machine" }]
      : []),
    { id: "delete", label: fr ? "Suppression" : "Deletion" },
  ];

  return (
    <div className="scr scr-settings ws-enter">
      <PageHeader title={t("ws.settings.title")} description={t("ws.settings.description")} />

      {notice || error ? (
        <div
          className="scr-flash"
          data-tone={error ? "bad" : "ok"}
          role={error ? "alert" : "status"}
        >
          <p>{error ? errorText(error, fr) : notice}</p>
          <button
            type="button"
            className="ws-icon"
            aria-label={fr ? "Masquer ce message" : "Dismiss this message"}
            onClick={() => {
              setNotice(null);
              setError(null);
            }}
          >
            <X size={18} aria-hidden />
          </button>
        </div>
      ) : null}

      <div className="scr-split">
        <SectionNav
          sections={sections}
          label={fr ? "Sections des paramètres" : "Settings sections"}
        />

        <div className="scr-sections">
          <section id="account" className="scr-section" aria-labelledby="account-title">
            <header className="scr-head">
              <h2 id="account-title">{fr ? "Compte" : "Account"}</h2>
            </header>
            <div className="ws-panel scr-flush">
              <dl className="scr-facts scr-pad">
                <div>
                  <dt>{fr ? "Nom" : "Name"}</dt>
                  <dd>{session.user?.name}</dd>
                </div>
                <div>
                  <dt>{fr ? "Adresse e-mail" : "Email"}</dt>
                  <dd>{session.user?.email}</dd>
                </div>
                <div>
                  <dt>{fr ? "Vérification de l'e-mail" : "Email verification"}</dt>
                  <dd>
                    {session.user?.emailVerified
                      ? fr
                        ? "Vérifiée"
                        : "Verified"
                      : fr
                        ? "Non vérifiée"
                        : "Not verified"}
                  </dd>
                </div>
                <div>
                  <dt>{fr ? "Membre depuis" : "Member since"}</dt>
                  <dd>{formatDay(session.user?.createdAt)}</dd>
                </div>
              </dl>
              <EmailConfirmation />
              <div className="scr-line scr-line-top">
                <div>
                  <p>{fr ? "Offre" : "Plan"}</p>
                  <small>
                    {billing ? planLabel(billing.planKey, billing.planName, fr) : subscriptionLabel}
                    {billing && billing.state !== "NONE" ? ` · ${subscriptionLabel}` : ""}
                    {billing?.currentPeriodEnd
                      ? fr
                        ? `, jusqu'au ${formatDay(billing.currentPeriodEnd)}`
                        : `, through ${formatDay(billing.currentPeriodEnd)}`
                      : ""}
                  </small>
                </div>
                <Link to="/app/billing" className="app-btn">
                  {fr ? "Gérer" : "Manage"}
                </Link>
              </div>
              <PaddleBillingPortal />
            </div>
            <p className="scr-foot-note">
              {fr
                ? "Pour changer votre nom ou votre adresse, écrivez à l'assistance."
                : "To change your name or your email, write to support."}
            </p>
          </section>

          <section id="display" className="scr-section" aria-labelledby="display-title">
            <header className="scr-head">
              <h2 id="display-title">{fr ? "Affichage" : "Display"}</h2>
            </header>
            <div className="ws-panel scr-flush">
              <div className="scr-line">
                <div>
                  <p>{fr ? "Thème" : "Theme"}</p>
                  <small>{fr ? "Pour ce navigateur." : "For this browser."}</small>
                </div>
                <fieldset className="ws-segment" aria-label={fr ? "Thème" : "Theme"}>
                  {(
                    [
                      { value: "light", label: fr ? "Clair" : "Light", icon: Sun },
                      { value: "dark", label: fr ? "Sombre" : "Dark", icon: Moon },
                    ] as const
                  ).map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={theme === option.value}
                      data-haptic="selection"
                      onClick={() => setTheme(option.value)}
                    >
                      <option.icon size={16} aria-hidden /> {option.label}
                    </button>
                  ))}
                </fieldset>
              </div>
              <div className="scr-line">
                <div>
                  <p>{fr ? "Langue" : "Language"}</p>
                  <small>
                    {fr
                      ? "Pour l'interface. Les rapports gardent la langue de leur projet."
                      : "For the interface. Reports keep the language of their project."}
                  </small>
                </div>
                <fieldset className="ws-segment" aria-label={fr ? "Langue" : "Language"}>
                  {(
                    [
                      { value: "en", label: "English" },
                      { value: "fr", label: "Français" },
                    ] as const
                  ).map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      lang={option.value}
                      aria-pressed={locale === option.value}
                      data-haptic="selection"
                      onClick={() => setLocale(option.value)}
                    >
                      {option.label}
                    </button>
                  ))}
                </fieldset>
              </div>
              <div className="scr-line">
                <div>
                  <p>{fr ? "Retour haptique" : "Haptic feedback"}</p>
                  <small data-testid="haptics-support">
                    {hapticsAvailable
                      ? fr
                        ? "Vibrations courtes sur les appareils tactiles compatibles."
                        : "Short vibrations on supported touch devices."
                      : fr
                        ? "Cet appareil n'expose pas le retour haptique. Le réglage reste enregistré pour vos autres appareils."
                        : "This device does not expose haptic feedback (desktop or iOS Safari). The setting stays saved for your other devices."}
                  </small>
                  {hapticsSaveFailed ? (
                    <small role="alert" className="scr-bad">
                      {fr
                        ? "Réglage non enregistré. Le choix précédent reste actif : réessayez."
                        : "Could not save this setting. The previous choice stays active; try again."}
                    </small>
                  ) : null}
                </div>
                <button
                  type="button"
                  className="scr-switch"
                  aria-pressed={hapticsOn}
                  aria-busy={savingHaptics}
                  aria-label={`${fr ? "Retour haptique" : "Haptic feedback"} : ${
                    hapticsOn ? (fr ? "activé" : "on") : fr ? "désactivé" : "off"
                  }`}
                  disabled={savingHaptics}
                  onClick={() => {
                    const next = !hapticsOn;
                    setSavingHaptics(true);
                    setHapticsSaveFailed(false);
                    void apiFetch<{ haptics: boolean }>("/api/account/preferences", {
                      method: "PATCH",
                      body: { haptics: next },
                    })
                      .then((stored) => {
                        setHapticsEnabled(stored.haptics);
                        setHapticsOn(stored.haptics);
                        if (stored.haptics) haptic("selection");
                      })
                      .catch(() => setHapticsSaveFailed(true))
                      .finally(() => setSavingHaptics(false));
                  }}
                >
                  <span aria-hidden>
                    {hapticsOn ? (fr ? "Activé" : "On") : fr ? "Désactivé" : "Off"}
                  </span>
                  <i aria-hidden />
                </button>
              </div>
            </div>
          </section>

          <section id="security" className="scr-section" aria-labelledby="security-title">
            <header className="scr-head">
              <h2 id="security-title">{fr ? "Sécurité" : "Security"}</h2>
              <p>
                {fr
                  ? "Changer le mot de passe ferme vos autres sessions."
                  : "Changing the password closes your other sessions."}
              </p>
            </header>
            <div className="ws-panel scr-flush">
              <form
                className="scr-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  void changePassword();
                }}
              >
                <label>
                  {fr ? "Mot de passe actuel" : "Current password"}
                  <input
                    type="password"
                    autoComplete="current-password"
                    className="app-input"
                    value={currentPassword}
                    onChange={(event) => setCurrentPassword(event.target.value)}
                  />
                </label>
                <label>
                  {fr
                    ? "Nouveau mot de passe (10 caractères min.)"
                    : "New password (10 characters min.)"}
                  <input
                    type="password"
                    autoComplete="new-password"
                    className="app-input"
                    value={newPassword}
                    onChange={(event) => setNewPassword(event.target.value)}
                  />
                </label>
                <label>
                  {fr ? "Confirmer le nouveau mot de passe" : "Confirm the new password"}
                  <input
                    type="password"
                    autoComplete="new-password"
                    className="app-input"
                    value={confirmPassword}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                  />
                </label>
                <div className="scr-actions">
                  <button
                    type="submit"
                    className="app-btn"
                    disabled={
                      changingPassword ||
                      !currentPassword ||
                      newPassword.length < 10 ||
                      newPassword !== confirmPassword
                    }
                  >
                    {fr ? "Changer le mot de passe" : "Change password"}
                  </button>
                  <span className="ws-hint" aria-live="polite">
                    {newPassword.length > 0 && newPassword.length < 10
                      ? fr
                        ? `Encore ${10 - newPassword.length} caractères.`
                        : `${10 - newPassword.length} more characters.`
                      : confirmPassword && newPassword !== confirmPassword
                        ? fr
                          ? "Les deux nouveaux mots de passe diffèrent."
                          : "The two new passwords differ."
                        : ""}
                  </span>
                </div>
              </form>
              <div className="scr-block">
                <h3>{fr ? "Sessions ouvertes" : "Open sessions"}</h3>
                {sessions === null ? (
                  <Loading label={fr ? "Chargement des sessions…" : "Loading sessions…"} />
                ) : (
                  <ul className="scr-list ws-arrive">
                    {sessions.map((entry) => (
                      <li key={entry.id}>
                        <div>
                          <p>
                            {describeUserAgent(entry.userAgent, fr)}
                            {entry.current ? (
                              <span className="app-badge app-badge-success">
                                {fr ? "cette session" : "this session"}
                              </span>
                            ) : null}
                          </p>
                          <small>
                            {entry.lastSeenAt
                              ? `${fr ? "Vue" : "Seen"} ${relativeTime(entry.lastSeenAt)}`
                              : `${fr ? "Ouverte" : "Opened"} ${relativeTime(entry.createdAt)}`}
                            {entry.ip ? ` · ${entry.ip}` : ""}
                          </small>
                        </div>
                        {entry.current ? null : (
                          <button
                            type="button"
                            className="app-btn app-btn-sm"
                            onClick={() => void revokeSession(entry.id)}
                          >
                            {fr ? "Fermer" : "Close"}
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </section>

          <section id="team" className="scr-section" aria-labelledby="team-title">
            <header className="scr-head scr-head-row">
              <div>
                <h2 id="team-title">{fr ? "Équipe" : "Team"}</h2>
                <p>
                  {workspace
                    ? fr
                      ? `Espace ${workspace.name}. Vous êtes ${roleLabel(workspace.myRole)}.`
                      : `Workspace ${workspace.name}. You are ${workspace.myRole}.`
                    : ""}
                </p>
              </div>
              <Link to="/app/workspace" className="app-btn">
                {fr ? "Inviter ou modifier" : "Invite or edit"}
              </Link>
            </header>
            <div className="app-card">
              {!members ? (
                <Loading label={fr ? "Chargement des membres…" : "Loading members…"} />
              ) : (
                <section
                  className="overflow-x-auto app-table-stack-wrap"
                  aria-label={fr ? "Membres" : "Members"}
                  // Scrollable on narrow cards: the keyboard must be able to scroll it too.
                  // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable region
                  tabIndex={0}
                >
                  <table className="app-table app-table-stack">
                    <thead>
                      <tr>
                        <th>{fr ? "Membre" : "Member"}</th>
                        <th>{fr ? "Rôle" : "Role"}</th>
                        <th>{fr ? "Arrivée" : "Joined"}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {members.map((member) => (
                        <tr key={member.userId}>
                          <td data-label={fr ? "Membre" : "Member"}>
                            <p className="font-medium">{member.name}</p>
                            <p className="break-all text-muted">{member.email}</p>
                          </td>
                          <td data-label={fr ? "Rôle" : "Role"}>
                            <span className="app-badge">{roleLabel(member.role)}</span>
                          </td>
                          <td data-label={fr ? "Arrivée" : "Joined"} className="ws-muted">
                            {formatDay(member.joinedAt)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              )}
            </div>
          </section>

          {session.workspaceId ? (
            <section id="github" className="scr-section" aria-labelledby="github-title">
              <header className="scr-head">
                <h2 id="github-title">GitHub</h2>
                <p>
                  {fr
                    ? "Pour que l'assistant corrige le code de vos projets en pull request."
                    : "So the assistant can fix your projects' code through pull requests."}
                </p>
              </header>
              <GitHubConnection workspaceId={session.workspaceId} canManage={canManage} fr={fr} />
            </section>
          ) : null}
          <section id="developers" className="scr-section" aria-labelledby="developers-title">
            <header className="scr-head">
              <h2 id="developers-title">{fr ? "Développeurs" : "Developers"}</h2>
              <p>
                {canManage || !workspace
                  ? fr
                    ? "Pour relier le CLI, votre CI ou vos automatisations."
                    : "To connect the CLI, your CI or your automations."
                  : fr
                    ? `Seuls les propriétaires et administrateurs gèrent les jetons. Votre rôle : ${roleLabel(workspace.myRole)}.`
                    : `Only owners and admins can manage tokens. Your role is ${workspace.myRole}.`}
              </p>
            </header>
            {canManage || !workspace ? (
              <div className="ws-panel scr-flush">
                <div className="scr-line">
                  <div>
                    <p>{fr ? "Jetons API" : "API keys"}</p>
                    <small>
                      {keys?.length === 0
                        ? fr
                          ? "Aucun jeton. Vous en créez un depuis la page d'un projet ; il ne s'affiche qu'une fois."
                          : "No token yet. Create one from a project page; it is shown once."
                        : fr
                          ? "Un jeton ouvre un seul projet. Nous n'en gardons que l'empreinte."
                          : "A token opens one project only. We keep nothing but its hash."}
                    </small>
                  </div>
                  <Link to="/app/projects" className="app-btn">
                    {fr ? "Ouvrir un projet" : "Open a project"}
                  </Link>
                </div>
                {!keys ? (
                  <Loading label={fr ? "Chargement des jetons…" : "Loading tokens…"} />
                ) : keys.length > 0 ? (
                  <section
                    className="overflow-x-auto app-table-stack-wrap"
                    aria-label={fr ? "Clés d'accès" : "Access keys"}
                    // Scrollable on narrow cards: the keyboard must be able to scroll it too.
                    // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable region
                    tabIndex={0}
                  >
                    <table className="app-table app-table-stack">
                      <thead>
                        <tr>
                          <th>{fr ? "Libellé" : "Label"}</th>
                          <th>{fr ? "Préfixe" : "Prefix"}</th>
                          <th>{fr ? "Portées" : "Scopes"}</th>
                          <th>{fr ? "Dernier usage" : "Last used"}</th>
                          <th>
                            <span className="sr-only">{fr ? "Action" : "Action"}</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {keys.map((key) => (
                          <tr key={key.id}>
                            <td data-label={fr ? "Libellé" : "Label"} className="font-medium">
                              {key.label}
                            </td>
                            <td data-label={fr ? "Préfixe" : "Prefix"} className="scr-mono">
                              {key.prefix}…
                            </td>
                            <td data-label={fr ? "Portées" : "Scopes"} className="ws-muted">
                              {key.scopes.join(", ")}
                            </td>
                            <td
                              data-label={fr ? "Dernier usage" : "Last used"}
                              className="ws-muted"
                            >
                              {key.revokedAt
                                ? fr
                                  ? "révoqué"
                                  : "revoked"
                                : relativeTime(key.lastUsedAt)}
                            </td>
                            <td data-label={fr ? "Action" : "Action"}>
                              {key.revokedAt ? (
                                <span className="app-badge">{fr ? "révoqué" : "revoked"}</span>
                              ) : (
                                <button
                                  type="button"
                                  className="app-btn app-btn-sm app-btn-danger"
                                  onClick={() => void revoke(key.id)}
                                  disabled={busy}
                                >
                                  <Trash2 size={16} /> {fr ? "Révoquer" : "Revoke"}
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </section>
                ) : null}

                {canManage ? (
                  <>
                    <div className="scr-line scr-line-top">
                      <div>
                        <p>{t("wh.title")}</p>
                        <small>
                          {fr
                            ? "Votre adresse reçoit un événement signé après chaque exécution. Vérifiez l'en-tête x-proofcore-signature (HMAC-SHA256)."
                            : "Your endpoint receives a signed event after each run. Check the x-proofcore-signature header (HMAC-SHA256)."}
                        </small>
                      </div>
                      {showWhForm ? null : (
                        <button
                          type="button"
                          className="app-btn"
                          disabled={!webhooks}
                          onClick={() => setShowWhForm(true)}
                        >
                          {t("wh.add")}
                        </button>
                      )}
                    </div>
                    {whSecret ? (
                      <div className="scr-secret" role="alert">
                        <p>
                          {fr
                            ? "Copiez ce secret maintenant. Il ne s'affichera plus."
                            : "Copy this secret now. It will not be shown again."}
                        </p>
                        <code>{whSecret}</code>
                        <button type="button" className="app-btn" onClick={() => setWhSecret(null)}>
                          {fr ? "Je l'ai copié" : "Done, I copied it"}
                        </button>
                      </div>
                    ) : null}
                    {!webhooks ? (
                      <Loading label={fr ? "Chargement des webhooks…" : "Loading webhooks…"} />
                    ) : null}
                    {showWhForm ? (
                      <form
                        className="scr-form"
                        onSubmit={(event) => {
                          event.preventDefault();
                          void createWebhook();
                        }}
                      >
                        <label>
                          {t("wh.url")}
                          <input
                            className="app-input"
                            value={whUrl}
                            onChange={(event) => setWhUrl(event.target.value)}
                            placeholder="https://exemple.com/webhook/proofcore"
                            inputMode="url"
                            spellCheck={false}
                            dir="ltr"
                          />
                        </label>
                        <fieldset className="scr-checks">
                          <legend>{t("wh.events")}</legend>
                          {(["run.completed", "findings.failed"] as const).map((eventKey) => (
                            <label key={eventKey}>
                              <input
                                type="checkbox"
                                checked={whEvents.includes(eventKey)}
                                onChange={(event) =>
                                  setWhEvents((current) =>
                                    event.target.checked
                                      ? [...current, eventKey]
                                      : current.filter((e) => e !== eventKey)
                                  )
                                }
                              />
                              {t(`wh.event.${eventKey}`)}
                            </label>
                          ))}
                        </fieldset>
                        <div className="scr-actions">
                          <button
                            type="submit"
                            className="app-btn app-btn-primary"
                            disabled={busy || !/^https:\/\/\S+/.test(whUrl.trim())}
                          >
                            {t("wh.create")}
                          </button>
                          <button
                            type="button"
                            className="app-btn"
                            onClick={() => setShowWhForm(false)}
                          >
                            {t("wh.cancel")}
                          </button>
                        </div>
                      </form>
                    ) : null}
                    {webhooks && webhooks.length > 0 ? (
                      <section
                        className="overflow-x-auto app-table-stack-wrap"
                        aria-label="Webhooks"
                        // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable region
                        tabIndex={0}
                      >
                        <table className="app-table app-table-stack">
                          <thead>
                            <tr>
                              <th>{t("wh.url")}</th>
                              <th>{t("wh.events")}</th>
                              <th>{t("wh.lastDelivery")}</th>
                              <th>
                                <span className="sr-only">{fr ? "Action" : "Action"}</span>
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {webhooks.map((webhook) => (
                              <tr key={webhook.id}>
                                <td data-label={t("wh.url")} className="max-w-[24rem]">
                                  <code className="app-mono break-all">{webhook.url}</code>
                                </td>
                                <td data-label={t("wh.events")}>{webhook.events.join(", ")}</td>
                                <td data-label={t("wh.lastDelivery")} className="ws-muted">
                                  {webhook.lastStatus === null
                                    ? t("wh.never")
                                    : `HTTP ${webhook.lastStatus} · ${relativeTime(webhook.lastStatusAt)}`}
                                  {webhook.lastError ? (
                                    <p className="scr-bad">{webhook.lastError}</p>
                                  ) : null}
                                </td>
                                <td data-label={fr ? "Action" : "Action"}>
                                  <button
                                    type="button"
                                    className="app-btn app-btn-sm app-btn-danger"
                                    onClick={() => void deleteWebhook(webhook.id)}
                                    disabled={busy}
                                  >
                                    <Trash2 size={16} /> {t("wh.delete")}
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </section>
                    ) : null}
                  </>
                ) : null}
              </div>
            ) : null}
          </section>

          {window.proofcoreDesktop ? (
            <section id="machine" className="scr-section" aria-labelledby="machine-title">
              <header className="scr-head">
                <h2 id="machine-title">{fr ? "Ce poste" : "This machine"}</h2>
              </header>
              <div className="ws-panel scr-flush">
                {machine ? (
                  <div className="scr-pad">
                    <dl className="scr-facts">
                      <div>
                        <dt>{fr ? "Système" : "System"}</dt>
                        <dd>
                          {platformLabel} · {machine.arch}
                        </dd>
                      </div>
                      <div>
                        <dt>{fr ? "Processeur" : "Processor"}</dt>
                        <dd title={machine.cpu ?? undefined}>
                          {machine.cpu ?? "—"} · {machine.cores} {fr ? "cœurs" : "cores"}
                        </dd>
                      </div>
                      <div>
                        <dt>{fr ? "Mémoire" : "Memory"}</dt>
                        <dd>{machine.memoryGb} GB</dd>
                      </div>
                      <div>
                        <dt>{fr ? "Moteur" : "Engine"}</dt>
                        <dd>
                          v{machine.version} · Electron {machine.electron}
                        </dd>
                      </div>
                      <div>
                        <dt>{fr ? "Dossier ouvert" : "Opened folder"}</dt>
                        <dd className="scr-mono" title={machine.root}>
                          {machine.root}
                        </dd>
                      </div>
                    </dl>
                    <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-4">
                      <span className="text-xs text-muted">
                        {update?.status === "ready"
                          ? fr
                            ? `Version ${update.version ?? ""} prête`
                            : `Version ${update.version ?? ""} ready`
                          : update?.status === "available" || update?.status === "downloading"
                            ? fr
                              ? `Téléchargement ${update.percent} %`
                              : `Downloading ${update.percent}%`
                            : update?.status === "current"
                              ? fr
                                ? "Application à jour"
                                : "App up to date"
                              : update?.status === "manual"
                                ? fr
                                  ? "Mise à jour depuis le site"
                                  : "Update from the releases page"
                                : update?.status === "error"
                                  ? fr
                                    ? "Vérification impossible"
                                    : "Check failed"
                                  : fr
                                    ? "Mise à jour automatique"
                                    : "Automatic updates"}
                      </span>
                      <button
                        type="button"
                        className="app-btn ml-auto"
                        onClick={() => void checkForUpdate()}
                        disabled={
                          checkingUpdate ||
                          update?.status === "ready" ||
                          update?.status === "manual"
                        }
                      >
                        <RefreshCw size={16} className={checkingUpdate ? "app-spin" : ""} />
                        {fr ? "Vérifier" : "Check"}
                      </button>
                      {update?.status === "ready" ? (
                        <button
                          type="button"
                          className="app-btn"
                          onClick={() => void window.proofcoreDesktop?.action("install-update")}
                        >
                          {fr ? "Installer" : "Install"}
                        </button>
                      ) : null}
                      {update?.status === "manual" ? (
                        <button
                          type="button"
                          className="app-btn"
                          onClick={() => void window.proofcoreDesktop?.action("open-releases")}
                        >
                          {fr ? "Télécharger" : "Download"}
                        </button>
                      ) : null}
                    </div>
                  </div>
                ) : (
                  <p className="px-5 py-4 text-xs text-muted">
                    {fr ? "Lecture de la machine…" : "Reading this machine…"}
                  </p>
                )}
              </div>
            </section>
          ) : null}

          <section id="delete" className="scr-section" aria-labelledby="delete-title">
            <header className="scr-head">
              <h2 id="delete-title">{fr ? "Suppression du compte" : "Account deletion"}</h2>
              <p>
                {fr
                  ? "Elle efface votre profil, vos sessions et les espaces dont vous êtes le seul membre. Un espace partagé la bloque : transférez-le ou retirez ses membres d'abord."
                  : "It erases your profile, your sessions and the workspaces where you are the only member. A shared workspace blocks it: transfer it or remove its members first."}
              </p>
            </header>
            <details className="scr-more scr-foot">
              <summary>
                {fr ? "Supprimer mon compte" : "Delete my account"}
                <ChevronDown size={18} aria-hidden />
              </summary>
              <form
                className="scr-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  void deleteAccount();
                }}
              >
                <label>
                  {fr ? "Votre mot de passe" : "Your password"}
                  <input
                    type="password"
                    autoComplete="current-password"
                    className="app-input"
                    value={deletePassword}
                    onChange={(event) => setDeletePassword(event.target.value)}
                  />
                </label>
                <label>
                  {fr ? "Tapez DELETE pour confirmer" : "Type DELETE to confirm"}
                  <input
                    type="text"
                    className="app-input"
                    autoComplete="off"
                    spellCheck={false}
                    value={deleteConfirm}
                    onChange={(event) => setDeleteConfirm(event.target.value)}
                  />
                </label>
                <div className="scr-actions">
                  <button
                    type="submit"
                    className="app-btn app-btn-danger"
                    disabled={deleteConfirm !== "DELETE" || !deletePassword || deletingAccount}
                  >
                    <Trash2 size={16} aria-hidden />{" "}
                    {fr ? "Supprimer définitivement mon compte" : "Permanently delete my account"}
                  </button>
                </div>
              </form>
            </details>
          </section>
        </div>
      </div>
    </div>
  );
}

/**
 * In-page navigation. Every section stays in the page: the browser's own search, a deep link
 * and a screen reader all reach each setting without opening a tab first.
 */
function SectionNav({
  sections,
  label,
}: {
  sections: { id: string; label: string }[];
  label: string;
}) {
  const [active, setActive] = useState(sections[0]?.id);
  const ids = sections.map((section) => section.id).join(" ");

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) if (entry.isIntersecting) setActive(entry.target.id);
      },
      { rootMargin: "-15% 0px -75% 0px" }
    );
    for (const id of ids.split(" ")) {
      const node = document.getElementById(id);
      if (node) observer.observe(node);
    }
    // The route renders after the browser looked for the anchor, so a deep link is honoured here.
    if (window.location.hash)
      document.getElementById(window.location.hash.slice(1))?.scrollIntoView();
    return () => observer.disconnect();
  }, [ids]);

  return (
    <nav className="scr-nav" aria-label={label}>
      {sections.map((section) => (
        <a
          key={section.id}
          href={`#${section.id}`}
          aria-current={active === section.id ? "true" : undefined}
          onClick={() => setActive(section.id)}
        >
          {section.label}
        </a>
      ))}
    </nav>
  );
}
