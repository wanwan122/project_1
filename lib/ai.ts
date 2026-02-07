import { getModelConfig } from "./model-config";
import { traceLog } from "./trace";

export type ChatMessageInput = {
  role: "system" | "user" | "assistant";
  content: string;
};

function clipText(text: string, max = 12000) {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}...[truncated:${text.length - max}]`;
}

async function callOpenAI(
  messages: ChatMessageInput[],
  modelConfig: { model: string; base_url: string; api_key: string },
  temperature = 0.7,
  maxTokens = 128
) {
  if (!modelConfig?.api_key) {
    traceLog("model.skip.no_api_key", {
      model: modelConfig?.model || "",
      baseUrl: modelConfig?.base_url || "",
    });
    return null;
  }

  const normalizedBaseUrl = modelConfig.base_url.replace(/\/+$/, "");
  traceLog("model.request", {
    model: modelConfig.model,
    baseUrl: normalizedBaseUrl,
    temperature,
    messages: messages.map((message) => ({
      role: message.role,
      content: clipText(message.content),
      length: message.content.length,
    })),
  });
  const response = await fetch(`${normalizedBaseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${modelConfig.api_key}`,
    },
    body: JSON.stringify({
      model: modelConfig.model,
      messages,
      temperature,
      max_tokens: maxTokens,
      stream: false,
    }),
  });

  if (!response.ok) {
    const text = await response.text();
    traceLog("model.response.error", {
      model: modelConfig.model,
      status: response.status,
      statusText: response.statusText,
      body: clipText(text),
    });
    throw new Error(`OpenAI error ${response.status}: ${text}`);
  }
  const data = await response.json();
  const content = data?.choices?.[0]?.message?.content;
  traceLog("model.response.ok", {
    model: modelConfig.model,
    usage: data?.usage || null,
    finishReason: data?.choices?.[0]?.finish_reason,
    content: content ? clipText(String(content)) : "",
    contentLength: content ? String(content).length : 0,
  });
  if (!content) return null;
  return String(content).trim();
}

const MODEL_MIN_INTERVAL_MS = Number(process.env.AI_MIN_INTERVAL_MS || "120");
const modelQueues = new Map<string, Promise<void>>();
const modelLastAt = new Map<string, number>();

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function withModelGate<T>(modelId: string, fn: () => Promise<T>) {
  const prev = modelQueues.get(modelId) || Promise.resolve();
  let release: (() => void) | null = null;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  modelQueues.set(modelId, prev.then(() => gate));
  await prev;
  const lastAt = modelLastAt.get(modelId) || 0;
  const now = Date.now();
  const waitMs = MODEL_MIN_INTERVAL_MS > 0 ? MODEL_MIN_INTERVAL_MS - (now - lastAt) : 0;
  if (waitMs > 0) {
    await sleep(waitMs);
  }
  try {
    return await fn();
  } finally {
    modelLastAt.set(modelId, Date.now());
    if (release) release();
  }
}

export async function aiGenerateText(params: {
  system: string;
  user: string;
  modelId: string;
  temperature?: number;
  fallback?: string;
  maxTokens?: number;
}) {
  const { system, user, modelId, temperature = 0.7, fallback = "", maxTokens = 128 } = params;
  const modelConfig = getModelConfig(modelId);
  if (!modelConfig) {
    traceLog("model.config.missing", { modelId });
    return fallback;
  }
  try {
    const content = await withModelGate(modelId, () =>
      callOpenAI(
        [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        modelConfig,
        temperature,
        maxTokens
      )
    );
    traceLog("model.generate.result", {
      modelId,
      usedFallback: !content,
      fallbackLength: fallback.length,
    });
    return content || fallback;
  } catch (error) {
    traceLog("model.generate.exception", {
      modelId,
      error: error instanceof Error ? error.message : String(error),
      fallbackLength: fallback.length,
    });
    return fallback;
  }
}
