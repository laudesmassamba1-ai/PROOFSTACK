import { ArrowUp, Maximize2, MessageSquareText, Plug, Plus, X } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import { useI18n } from "../../i18n/index.js";
import { apiFetch } from "../../lib/api.js";
import { type AssistantRequest, onAssistantRequest } from "../../lib/assistant.js";
import {
  type AssistantAction,
  askAssistant,
  contextOfScreen,
  type LiveStep,
  type ScreenContext,
  suggestionsFor,
  type TurnPhase,
  turnActions,
} from "../../lib/assistantTurn.js";
import { errorText } from "../../lib/errorText.js";
import { isModule, MODULE_COPY } from "../../lib/modules.js";
import { useSession } from "../../lib/session.js";
import { AssistantActions, LiveSteps, MeasuredFacts } from "./AssistantTurn.js";
import { ChatMarkdown } from "./ChatMarkdown.js";

type Message = {
  id: number;
  role: "user" | "assistant";
  text: string;
  facts?: { text: string; source: string }[];
  actions?: AssistantAction[];
};

interface PanelAnswer {
  conversationId?: string;
  message?: string;
  trace?: { tool: string; summary: string; actions?: AssistantAction[] }[];
  error?: { code?: string; message?: string; details?: Record<string, unknown> };
}
type Availability = "loading" | "ready" | "missing";

/**
 * The assistant, beside whatever the person is doing.
 *
 * It talks to the same endpoint as the full page and opens the same conversations. When no
 * model is connected it says so and shows the one step that fixes it: an empty chat that
 * refuses the first question is worse than no chat.
 */
export function AssistantPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { workspaceId } = useSession();
  const { locale } = useI18n();
  const fr = locale === "fr";
  const location = useLocation();
  const [availability, setAvailability] = useState<Availability>("loading");
  const [messages, setMessages] = useState<Message[]>([]);
  const [conversation, setConversation] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [live, setLive] = useState<{ steps: LiveStep[]; phase: TurnPhase | null }>({
    steps: [],
    phase: null,
  });
  const [error, setError] = useState<string | null>(null);
  const [focus, setFocus] = useState<Pick<AssistantRequest, "context" | "label">>({});
  const input = useRef<HTMLTextAreaElement>(null);
  const thread = useRef<HTMLDivElement>(null);
  const counter = useRef(0);

  useEffect(
    () =>
      onAssistantRequest((request) => {
        if (request.message) setDraft(request.message);
        setFocus({ context: request.context, label: request.label });
      }),
    []
  );

  // A module page is about that module without the person having to say so.
  const routeModule = /^\/app\/modules\/([a-z]+)/.exec(location.pathname)?.[1];
  const screen: ScreenContext | null = isModule(routeModule)
    ? { kind: "module", module: routeModule }
    : contextOfScreen(location.pathname, location.search);
  const context: ScreenContext | undefined = focus.context ?? screen ?? undefined;
  const contextKey = JSON.stringify(context ?? null);
  const label =
    focus.label ??
    (isModule(routeModule)
      ? MODULE_COPY[routeModule].name[locale]
      : screen?.kind === "report"
        ? fr
          ? "ce rapport"
          : "this report"
        : screen?.kind === "project"
          ? fr
            ? "ce site"
            : "this site"
          : undefined);

  // What was handed over belongs to the screen it came from.
  // biome-ignore lint/correctness/useExhaustiveDependencies: leaving the screen is the trigger
  useEffect(() => setFocus({}), [location.pathname, location.search]);

  useEffect(() => {
    if (!open || !workspaceId) return;
    let alive = true;
    Promise.all([
      apiFetch<{ configured: boolean }>("/api/v1/ai/profile"),
      apiFetch<{ managed: { callsPerMonth: number | null } }>(
        `/api/v1/ai/usage?workspaceId=${encodeURIComponent(workspaceId)}`
      ),
    ])
      .then(([profile, usage]) => {
        if (alive)
          setAvailability(
            profile.configured || usage.managed.callsPerMonth !== null ? "ready" : "missing"
          );
      })
      // Unknown is not "missing": let the question go and report what the server answers.
      .catch(() => alive && setAvailability("ready"));
    return () => {
      alive = false;
    };
  }, [open, workspaceId]);

  useEffect(() => {
    if (open && availability === "ready") input.current?.focus();
  }, [open, availability]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new message is the trigger
  useEffect(() => {
    thread.current?.scrollTo({ top: thread.current.scrollHeight });
  }, [messages, busy, live]);

  const suggestions = useMemo(
    () => suggestionsFor({ kind: context?.kind, pathname: location.pathname }, fr),
    [context?.kind, location.pathname, fr]
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: `contextKey` is `context` by value
  const send = useCallback(
    async (text: string, about?: ScreenContext) => {
      const message = text.trim();
      if (!message || busy || !workspaceId) return;
      const asked = about ?? context;
      setDraft("");
      setError(null);
      setBusy(true);
      setLive({ steps: [], phase: null });
      counter.current += 1;
      setMessages((items) => [...items, { id: counter.current, role: "user", text: message }]);
      const giveBack = () => {
        // The question goes back in the field: a failure must not cost what was typed.
        setMessages((items) => items.slice(0, -1));
        setDraft(message);
      };
      try {
        const reply = await askAssistant<PanelAnswer>(
          {
            workspaceId,
            message,
            effort: "balanced",
            ...(conversation ? { conversationId: conversation } : {}),
            ...(asked ? { context: asked } : {}),
          },
          {
            onStep: (index, step) =>
              setLive((current) => {
                const steps = [...current.steps];
                steps[index] = step;
                return { ...current, steps };
              }),
            onPhase: (phase) => setLive((current) => ({ ...current, phase })),
          }
        );
        if (!reply.ok) {
          if (reply.data.error?.code === "ai_not_configured") setAvailability("missing");
          else setError(errorText(reply.data.error ?? { message: `HTTP ${reply.status}` }, fr));
          giveBack();
          return;
        }
        const { conversationId, message: answer, trace } = reply.data;
        if (conversationId) setConversation(conversationId);
        counter.current += 1;
        setMessages((items) => [
          ...items,
          {
            id: counter.current,
            role: "assistant",
            text: answer ?? "",
            facts: (trace ?? []).map((step) => ({ text: step.summary, source: step.tool })),
            actions: turnActions(trace),
          },
        ]);
      } catch {
        setError(
          fr
            ? "La connexion s'est coupée avant la réponse. Votre question est gardée."
            : "The connection was cut before the answer. Your question is kept."
        );
        giveBack();
      } finally {
        setBusy(false);
      }
    },
    [busy, workspaceId, conversation, contextKey, fr]
  );

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void send(draft);
  };

  return (
    <aside
      className="ws-assistant"
      data-open={open || undefined}
      inert={!open}
      aria-label={fr ? "Assistant" : "Assistant"}
    >
      <header className="ws-assistant-head">
        <MessageSquareText size={18} aria-hidden="true" />
        <h2>Assistant</h2>
        {messages.length > 0 ? (
          <button
            type="button"
            className="ws-icon"
            aria-label={fr ? "Nouvelle conversation" : "New conversation"}
            onClick={() => {
              setMessages([]);
              setConversation(null);
              setError(null);
            }}
          >
            <Plus size={17} aria-hidden="true" />
          </button>
        ) : null}
        <Link
          to={conversation ? `/app/ai?conversation=${conversation}` : "/app/ai"}
          className="ws-icon"
          aria-label={fr ? "Ouvrir en grand" : "Open full page"}
          onClick={onClose}
        >
          <Maximize2 size={16} aria-hidden="true" />
        </Link>
        <button
          type="button"
          className="ws-icon"
          aria-label={fr ? "Fermer l'assistant" : "Close the assistant"}
          onClick={onClose}
        >
          <X size={18} aria-hidden="true" />
        </button>
      </header>

      <div className="ws-assistant-thread" ref={thread} aria-live="polite">
        {availability === "missing" ? (
          <div className="ws-assistant-connect">
            <span className="ws-glyph" aria-hidden="true">
              <Plug size={22} />
            </span>
            <h3>{fr ? "Connectez un modèle d'IA" : "Connect an AI model"}</h3>
            <p>
              {fr
                ? "L'assistant lit vos rapports et vous répond avec le modèle de votre choix : OpenAI, Claude, Gemini ou un autre. Il vous faut une clé d'accès. Elle est chiffrée et ne revient jamais dans le navigateur."
                : "The assistant reads your reports and answers with the model you choose: OpenAI, Claude, Gemini or another. You need an access key. It is encrypted and never comes back to the browser."}
            </p>
            <Link to="/app/ai?connect=1" className="app-btn app-btn-primary" onClick={onClose}>
              {fr ? "Connecter un modèle" : "Connect a model"}
            </Link>
            <p className="ws-hint">
              {fr
                ? "Les scans et les rapports fonctionnent sans IA."
                : "Scans and reports work without AI."}
            </p>
          </div>
        ) : messages.length === 0 ? (
          <div className="ws-assistant-empty">
            <p>
              {fr
                ? "Posez votre question. Je réponds à partir de ce que vos scans ont mesuré."
                : "Ask your question. I answer from what your scans measured."}
            </p>
            <ul>
              {suggestions.map((suggestion) => (
                <li key={suggestion}>
                  <button type="button" onClick={() => void send(suggestion)}>
                    {suggestion}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          messages.map((message) => (
            <div key={message.id} className="ws-message" data-role={message.role}>
              {message.role === "user" ? (
                <p>{message.text}</p>
              ) : (
                <>
                  <MeasuredFacts facts={message.facts ?? []} fr={fr} level="h3" />
                  <ChatMarkdown text={message.text} />
                  {workspaceId ? (
                    <AssistantActions
                      actions={message.actions ?? []}
                      workspaceId={workspaceId}
                      fr={fr}
                      disabled={busy}
                      onAsk={(text, about) => void send(text, about)}
                    />
                  ) : null}
                </>
              )}
            </div>
          ))
        )}
        {busy ? <LiveSteps steps={live.steps} phase={live.phase} fr={fr} /> : null}
        {error ? (
          <p className="ws-assistant-error" role="alert">
            {error}
          </p>
        ) : null}
      </div>

      {availability === "missing" ? null : (
        <form className="ws-composer" onSubmit={submit}>
          {label ? (
            <p className="ws-composer-context">
              {fr ? "À propos de" : "About"} {label}
            </p>
          ) : null}
          <textarea
            ref={input}
            value={draft}
            rows={2}
            maxLength={8000}
            aria-label={fr ? "Votre question" : "Your question"}
            placeholder={fr ? "Votre question" : "Your question"}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                void send(draft);
              }
            }}
          />
          <button
            type="submit"
            className="ws-send"
            disabled={busy || draft.trim().length === 0}
            aria-label={fr ? "Envoyer" : "Send"}
          >
            <ArrowUp size={18} aria-hidden="true" />
          </button>
        </form>
      )}
    </aside>
  );
}
