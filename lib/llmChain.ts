import OpenAI from "openai";
import {
  getGlmCodingClient,
  getGlmPaasClient,
  isGlmConfigured,
  clearGlmClient,
} from "./glm";
import {
  getOpenAiCompatibleConfig,
  isConfigured as isCustomConfigured,
  createClient,
} from "./openai-compatible";

/**
 * Model identifiers for the fallback chain
 * "glm-4.7" = Z.AI (paid, primary)
 * "custom" = any OpenAI-compatible provider (free/alternative, fallback)
 */
export type ModelId = "glm-4.7" | "custom";

/**
 * Fallback order: tries Z.AI first, then the custom OpenAI-compatible provider
 */
const FALLBACK_ORDER: ModelId[] = ["glm-4.7", "custom"];

/**
 * Model information type
 */
export interface ModelInfo {
  id: ModelId;
  name: string;
  available: boolean;
}

/**
 * Response from the LLM call
 */
export interface LlmResponse {
  response: string;
  modelUsed: ModelId;
  tokensUsed?: number;
}

/**
 * Options for the LLM call
 */
export interface LlmCallOptions {
  maxTokens?: number;
  temperature?: number;
  systemPrompt?: string;
  preferredModel?: ModelId;
  userId?: string;
}

/**
 * Gets all models and their availability status for a specific user.
 */
export async function getAvailableModels(userId: string): Promise<ModelInfo[]> {
  const [glmAvailable, customAvailable] = await Promise.all([
    isGlmConfigured(userId),
    isCustomConfigured(userId),
  ]);

  return [
    {
      id: "glm-4.7",
      name: "GLM-4.7",
      available: glmAvailable,
    },
    {
      id: "custom",
      name: "OpenAI Compatible",
      available: customAvailable,
    },
  ];
}

/**
 * Calls an LLM with automatic fallback to the custom provider if primary fails.
 *
 * @param prompt - The user prompt to send
 * @param options - Must include userId
 * @returns LlmResponse with the response and which model was used
 */
export async function callWithFallback(
  prompt: string,
  options: LlmCallOptions = {}
): Promise<LlmResponse> {
  const { maxTokens = 4096, temperature = 0.7, systemPrompt, userId } = options;

  if (!userId) {
    throw new Error("userId is required for LLM calls");
  }

  const errors: { model: ModelId; error: string }[] = [];

  // Build model order: preferred first, then fallback chain
  const preferredModel = options.preferredModel;
  const modelOrder: ModelId[] = preferredModel
    ? [preferredModel, ...FALLBACK_ORDER.filter((m) => m !== preferredModel)]
    : FALLBACK_ORDER;

  for (const modelId of modelOrder) {
    try {
      const result = await callModel(modelId, prompt, {
        maxTokens,
        temperature,
        systemPrompt,
        userId,
      });
      if (result) {
        return result;
      }
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : "Unknown error";
      errors.push({ model: modelId, error: errorMessage });
      console.warn(`Model ${modelId} failed:`, errorMessage);
    }
  }

  throw new Error(
    `All models failed. Errors: ${errors
      .map((e) => `${e.model}: ${e.error}`)
      .join("; ")}`
  );
}

/**
 * Clears cached GLM client for a user.
 */
export function clearAllClients(userId: string): void {
  clearGlmClient(userId);
}

async function callModel(
  modelId: ModelId,
  prompt: string,
  options: {
    maxTokens: number;
    temperature: number;
    systemPrompt?: string;
    userId: string;
  }
): Promise<LlmResponse | null> {
  switch (modelId) {
    case "glm-4.7":
      return callGlm(prompt, options);
    case "custom":
      return callCustomProvider(prompt, options);
    default:
      return null;
  }
}

/**
 * Call GLM-4.7 via Z.AI
 * Tries Coding Subscription first (Anthropic format), falls back to PAAS (OpenAI format)
 */
async function callGlm(
  prompt: string,
  options: {
    maxTokens: number;
    temperature: number;
    systemPrompt?: string;
    userId: string;
  }
): Promise<LlmResponse | null> {
  const apiModelName = "glm-4.7";

  // Try Coding Subscription first
  try {
    const codingClient = await getGlmCodingClient(options.userId);
    if (codingClient) {
      const response = await codingClient.messages.create({
        model: apiModelName,
        max_tokens: options.maxTokens,
        system: options.systemPrompt,
        messages: [{ role: "user", content: prompt }],
      });

      const textBlock = response.content.find((block) => block.type === "text");
      if (textBlock && textBlock.type === "text") {
        return {
          response: textBlock.text,
          modelUsed: "glm-4.7",
          tokensUsed:
            response.usage.input_tokens + response.usage.output_tokens,
        };
      }
    }
  } catch (error) {
    console.warn(
      "GLM Coding Subscription failed, trying PAAS:",
      error instanceof Error ? error.message : "Unknown error"
    );
  }

  // Fallback to PAAS API
  const paasClient = await getGlmPaasClient(options.userId);
  if (!paasClient) return null;

  const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [];
  if (options.systemPrompt) {
    messages.push({ role: "system", content: options.systemPrompt });
  }
  messages.push({ role: "user", content: prompt });

  const completion = await paasClient.chat.completions.create({
    model: apiModelName,
    messages,
    max_tokens: options.maxTokens,
    temperature: options.temperature,
  });

  const content = completion.choices[0]?.message?.content;
  if (!content) {
    throw new Error("No content in GLM response");
  }

  return {
    response: content,
    modelUsed: "glm-4.7",
    tokensUsed: completion.usage?.total_tokens,
  };
}

/**
 * Call custom OpenAI-compatible provider (e.g., Groq, Gemini, OpenRouter)
 * configured by the user via base URL + API key + model name.
 */
async function callCustomProvider(
  prompt: string,
  options: {
    maxTokens: number;
    temperature: number;
    systemPrompt?: string;
    userId: string;
  }
): Promise<LlmResponse | null> {
  const config = await getOpenAiCompatibleConfig(options.userId);
  if (!config) return null;

  const client = createClient(config);

  const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [];
  if (options.systemPrompt) {
    messages.push({ role: "system", content: options.systemPrompt });
  }
  messages.push({ role: "user", content: prompt });

  const completion = await client.chat.completions.create({
    model: config.model,
    messages,
    max_tokens: options.maxTokens,
    temperature: options.temperature,
  });

  const content = completion.choices[0]?.message?.content;
  if (!content) {
    throw new Error("No content in custom provider response");
  }

  return {
    response: content,
    modelUsed: "custom",
    tokensUsed: completion.usage?.total_tokens,
  };
}
