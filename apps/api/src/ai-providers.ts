/**
 * AI provider registry and catalogue discovery.
 *
 * The product's promise to the user is: pick a provider, paste a key, done. The model
 * is an implementation detail chosen from the provider's own catalogue — never a string
 * the user has to know, and never one we hard-code (a preset shipping a retired model id
 * breaks every conversation with an upstream 404).
 *
 * Two wire formats exist in practice:
 *  - `openai`: POST {base}/chat/completions, `Authorization: Bearer`, tool_calls.
 *  - `anthropic`: POST {base}/messages, `x-api-key` + `anthropic-version`, content blocks.
 */

export type ProviderKind = "openai" | "anthropic";

export interface ProviderDefinition {
  id: string;
  label: string;
  kind: ProviderKind;
  baseUrl: string;
  /** Some providers expose the catalogue at a different path. */
  modelsPath?: string;
  docsUrl?: string;
  /**
   * What a person who has never created an API key needs to know, in their words.
   *
   * The panel used to list eleven provider names and a field. Someone who does not know
   * what an API key is had no way to choose, no idea which ones are free, and no idea
   * where the key is created. These fields answer those three questions, and they are
   * served by the API so adding a provider never needs a web release.
   */
  guide?: {
    /** Where the key is created, straight to the page. */
    keysUrl: string;
    /** Free tier exists, in plain words. `null` means "no free tier we can promise". */
    freeTier: { fr: string; en: string } | null;
    /** Roughly how long creating the key takes. */
    minutes: number;
    /** One line on when to pick this one. */
    why: { fr: string; en: string };
  };
}

export const PROVIDERS: ProviderDefinition[] = [
  {
    id: "groq",
    label: "Groq",
    kind: "openai",
    baseUrl: "https://api.groq.com/openai/v1",
    guide: {
      keysUrl: "https://console.groq.com/keys",
      freeTier: { fr: "Gratuit, sans carte bancaire", en: "Free, no credit card" },
      minutes: 2,
      why: {
        fr: "Le plus simple pour commencer : gratuit et très rapide.",
        en: "The easiest start: free and very fast.",
      },
    },
  },
  {
    id: "google",
    label: "Google Gemini",
    kind: "openai",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    guide: {
      keysUrl: "https://aistudio.google.com/apikey",
      freeTier: { fr: "Gratuit, sans carte bancaire", en: "Free, no credit card" },
      minutes: 3,
      why: {
        fr: "Gratuit et généreux, si vous avez déjà un compte Google.",
        en: "Free and generous, if you already have a Google account.",
      },
    },
  },
  {
    id: "cerebras",
    label: "Cerebras",
    kind: "openai",
    baseUrl: "https://api.cerebras.ai/v1",
    guide: {
      keysUrl: "https://cloud.cerebras.ai/",
      freeTier: { fr: "Gratuit, sans carte bancaire", en: "Free, no credit card" },
      minutes: 3,
      why: { fr: "Très rapide, gratuit pour essayer.", en: "Very fast, free to try." },
    },
  },
  {
    id: "openai",
    label: "OpenAI",
    kind: "openai",
    baseUrl: "https://api.openai.com/v1",
    guide: {
      keysUrl: "https://platform.openai.com/api-keys",
      freeTier: null,
      minutes: 4,
      why: {
        fr: "Payant à l'usage. Le plus connu, très fiable.",
        en: "Pay per use. The best known, very reliable.",
      },
    },
  },
  {
    id: "anthropic",
    label: "Anthropic (Claude)",
    kind: "anthropic",
    baseUrl: "https://api.anthropic.com/v1",
    guide: {
      keysUrl: "https://console.anthropic.com/settings/keys",
      freeTier: null,
      minutes: 4,
      why: {
        fr: "Payant à l'usage. Excellent pour lire et expliquer du code.",
        en: "Pay per use. Excellent at reading and explaining code.",
      },
    },
  },
  {
    id: "mistral",
    label: "Mistral",
    kind: "openai",
    baseUrl: "https://api.mistral.ai/v1",
    guide: {
      keysUrl: "https://console.mistral.ai/api-keys/",
      freeTier: { fr: "Offre gratuite limitée", en: "Limited free tier" },
      minutes: 3,
      why: { fr: "Européen, données en Europe.", en: "European, data in Europe." },
    },
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    kind: "openai",
    baseUrl: "https://api.deepseek.com/v1",
    guide: {
      keysUrl: "https://platform.deepseek.com/api_keys",
      freeTier: null,
      minutes: 3,
      why: { fr: "Très bon marché à l'usage.", en: "Very cheap per use." },
    },
  },
  {
    id: "xai",
    label: "xAI (Grok)",
    kind: "openai",
    baseUrl: "https://api.x.ai/v1",
    guide: {
      keysUrl: "https://console.x.ai/",
      freeTier: null,
      minutes: 4,
      why: { fr: "Payant à l'usage.", en: "Pay per use." },
    },
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    kind: "openai",
    baseUrl: "https://openrouter.ai/api/v1",
    guide: {
      keysUrl: "https://openrouter.ai/keys",
      freeTier: { fr: "Quelques modèles gratuits", en: "A few free models" },
      minutes: 3,
      why: {
        fr: "Une seule clé pour tous les modèles du marché.",
        en: "One key for every model on the market.",
      },
    },
  },
  {
    id: "together",
    label: "Together",
    kind: "openai",
    baseUrl: "https://api.together.xyz/v1",
    guide: {
      keysUrl: "https://api.together.xyz/settings/api-keys",
      freeTier: { fr: "Crédits offerts au départ", en: "Starting credits" },
      minutes: 4,
      why: { fr: "Beaucoup de modèles ouverts.", en: "Many open models." },
    },
  },
  {
    id: "custom",
    label: "Autre (compatible OpenAI)",
    kind: "openai",
    baseUrl: "",
    guide: {
      keysUrl: "",
      freeTier: null,
      minutes: 5,
      why: {
        fr: "Un serveur local (Ollama, LM Studio) ou un fournisseur non listé.",
        en: "A local server (Ollama, LM Studio) or an unlisted provider.",
      },
    },
  },
];

export function findProvider(id: string): ProviderDefinition | undefined {
  return PROVIDERS.find((provider) => provider.id === id);
}

/** Model families that are not chat models; offering them as a chat model looks broken. */
const NON_CHAT =
  /whisper|tts|orpheus|embed|rerank|guard|moderation|dall-e|stable-diffusion|imagen|veo|sora|transcribe|audio/i;

export function chatModelsOf(models: string[]): string[] {
  return models.filter((id) => !NON_CHAT.test(id));
}

/**
 * Picks a sensible default from a real catalogue.
 *
 * Preference is by family quality, then by catalogue order. It only ever returns an id
 * the provider itself listed.
 */
export function suggestModel(chatModels: string[]): string | undefined {
  const preference = [
    /gpt-5/i,
    /claude.*(opus|sonnet)/i,
    /gpt-4\.1/i,
    /gpt-oss-120b/i,
    /gemini.*(2\.5|3).*pro/i,
    /gpt-4o(?!-mini)/i,
    /claude/i,
    /gemini/i,
    /mistral-large/i,
    /qwen3/i,
    /llama-4/i,
    /gpt-oss/i,
    /gpt-4o-mini/i,
    /llama/i,
  ];
  for (const pattern of preference) {
    const hit = chatModels.find((id) => pattern.test(id));
    if (hit) return hit;
  }
  return chatModels[0];
}

export interface CatalogueResult {
  ok: boolean;
  status: number;
  latencyMs: number;
  models: string[];
  chatModels: string[];
  suggested?: string;
  message: string;
}

/** Reads the provider's own model catalogue. This is the only authority on model ids. */
export async function fetchCatalogue(
  provider: ProviderDefinition,
  baseUrl: string,
  apiKey: string
): Promise<CatalogueResult> {
  const root = (baseUrl || provider.baseUrl).replace(/\/+$/, "");
  const path = provider.modelsPath ?? (provider.kind === "anthropic" ? "/models" : "/models");
  const started = Date.now();
  const headers: Record<string, string> =
    provider.kind === "anthropic"
      ? { "x-api-key": apiKey, "anthropic-version": "2023-06-01" }
      : { authorization: `Bearer ${apiKey}` };

  let response: Response;
  try {
    // A provider endpoint never needs a redirect; following one would let a
    // configured base URL pivot the request to an internal address. Workers reject
    // `redirect: "error"`, so `manual` keeps the response visible and the status is
    // refused below like any other non-2xx answer.
    response = await fetch(`${root}${path}`, {
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    return {
      ok: false,
      status: 0,
      latencyMs: Date.now() - started,
      models: [],
      chatModels: [],
      message:
        error instanceof Error && error.name === "TimeoutError"
          ? "Le fournisseur n'a pas répondu en 15 secondes."
          : `Réseau injoignable : ${error instanceof Error ? error.message : "erreur inconnue"}`,
    };
  }

  const latencyMs = Date.now() - started;
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    return {
      ok: false,
      status: response.status,
      latencyMs,
      models: [],
      chatModels: [],
      message: explainStatus(response.status, text),
    };
  }

  let models: string[] = [];
  try {
    const payload = (await response.json()) as {
      data?: { id?: string }[];
      models?: { id?: string; name?: string }[];
    };
    const raw: ({ id?: string; name?: string } | undefined)[] =
      payload.data ?? payload.models ?? [];
    models = raw
      .map((entry) => entry?.id ?? entry?.name)
      .filter((id): id is string => typeof id === "string" && id.length > 0);
  } catch {
    models = [];
  }

  const chatModels = chatModelsOf(models);
  const suggested = suggestModel(chatModels);
  return {
    ok: true,
    status: response.status,
    latencyMs,
    models,
    chatModels,
    ...(suggested ? { suggested } : {}),
    message: `Connexion établie · ${chatModels.length} modèle(s) de conversation disponibles.`,
  };
}

export function explainStatus(status: number, body: string): string {
  const detail = body.replace(/\s+/g, " ").slice(0, 220);
  if (status === 401 || status === 403) {
    return `La clé a été refusée (HTTP ${status}). Vérifiez qu'elle est complète, active et autorisée. ${detail}`;
  }
  if (status === 404) {
    return `HTTP 404 : l'URL de base est incorrecte. ${detail}`;
  }
  if (status === 429) {
    return `HTTP 429 : quota ou débit dépassé sur cette clé. ${detail}`;
  }
  return `Le fournisseur a répondu HTTP ${status}. ${detail}`;
}
