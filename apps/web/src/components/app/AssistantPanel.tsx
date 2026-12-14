import { ArrowUp, Maximize2, MessageSquareText, Plug, Plus, X } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import { useI18n } from "../../i18n/index.js";
import { type ApiError, apiFetch } from "../../lib/api.js";
import { type AssistantRequest, onAssistantRequest } from "../../lib/assistant.js";
import { errorText } from "../../lib/errorText.js";
import { isModule, MODULE_COPY } from "../../lib/modules.js";
import { useSession } from "../../lib/session.js";
import { ChatMarkdown } from "./ChatMarkdown.js";

type Message = { id: number; role: "user" | "assistant"; text: string };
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
  const context =
    focus.context ??
    (isModule(routeModule) ? ({ kind: "module", module: routeModule } as const) : undefined);
  const label =
    focus.label ?? (isModule(routeModule) ? MODULE_COPY[routeModule].name[locale] : undefined);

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
  }, [messages, busy]);

  const suggestions = useMemo(
    () =>
      fr
        ? [
            "Que dois-je corriger en premier ?",
            "Explique-moi mon dernier rapport simplement.",
            "Qu'est-ce qui n'a pas pu être testé ?",
          ]
        : [
            "What should I fix first?",
            "Explain my latest report in plain words.",
            "What could not be tested?",
          ],
    [fr]
  );

  const send = useCallback(
    async (text: string) => {
      const message = text.trim();
      if (!message || busy || !workspaceId) return;
      setDraft("");
      setError(null);
      setBusy(true);
      counter.current += 1;
      setMessages((items) => [...items, { id: counter.current, role: "user", text: message }]);
      try {
        const body = await apiFetch<{ conversationId: string; message: string }>(
          "/api/v1/ai/chat",
          {
            method: "POST",
            body: {
              workspaceId,
              message,
              effort: "balanced",
              ...(conversation ? { conversationId: conversation } : {}),
              ...(context ? { context } : {}),
            },
          }
        );
        setConversation(body.conversationId);
        counter.current += 1;
        setMessages((items) => [
          ...items,
          { id: counter.current, role: "assistant", text: body.message },
        ]);
      } catch (caught) {
        const apiError = caught as ApiError;
        if (apiError.code === "ai_not_configured") setAvailability("missing");
        else setError(errorText(apiError, fr));
        // The question goes back in the field: a failure must not cost what was typed.
        setMessages((items) => items.slice(0, -1));
        setDraft(message);
      } finally {
        setBusy(false);
      }
    },
    [busy, workspaceId, conversation, context, fr]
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
          to="/app/ai"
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
                ? "Posez votre question en français. Je réponds à partir de vos rapports."
                : "Ask in plain words. I answer from your reports."}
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
                <ChatMarkdown text={message.text} />
              )}
            </div>
          ))
        )}
        {busy ? (
          <p className="ws-thinking" role="status">
            <span aria-hidden="true" />
            <span aria-hidden="true" />
            <span aria-hidden="true" />
            {fr ? "Lecture de vos rapports" : "Reading your reports"}
          </p>
        ) : null}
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
