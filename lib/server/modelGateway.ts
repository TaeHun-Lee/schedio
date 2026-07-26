import { generateMockStructuredResult } from "@/lib/mockModelGateway";
import {
  createReviewRequiredResult,
  createStructuredResultJsonSchema,
  parseStructuredResult,
} from "@/lib/resultSchema";
import { getRuntimeEnv } from "@/lib/server/runtimeEnv";
import type {
  ModelUsage,
  StructuredResult,
} from "@/types/automation";
import type { JsonSchema, MemoryRecord } from "@/types/domain";

export type ModelProvider = "openai" | "simulator";
export type ModelErrorCode =
  | "MODEL_CREDENTIALS_MISSING"
  | "MODEL_CALL_FAILED"
  | "MODEL_TIMEOUT"
  | "MODEL_RATE_LIMITED"
  | "MODEL_TOKEN_LIMIT"
  | "MODEL_REFUSED"
  | "EMPTY_MODEL_OUTPUT";

export interface ModelExecutionResult {
  structuredResult: StructuredResult;
  rawOutput: string;
  provider: ModelProvider;
  model: string;
  needsReview: boolean;
  normalizationStatus: "strict" | "repaired" | "review_required";
  usage: ModelUsage;
}

export class ModelGatewayError extends Error {
  constructor(
    message: string,
    readonly code: ModelErrorCode,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = "ModelGatewayError";
  }
}

interface ResponsePayload {
  output_text?: unknown;
  output?: Array<{
    type?: unknown;
    content?: Array<{
      type?: unknown;
      text?: unknown;
      refusal?: unknown;
    }>;
  }>;
  usage?: {
    input_tokens?: unknown;
    output_tokens?: unknown;
    total_tokens?: unknown;
  };
}

function extractOutput(payload: ResponsePayload) {
  if (typeof payload.output_text === "string") {
    return { text: payload.output_text, refused: false };
  }
  for (const item of payload.output ?? []) {
    for (const content of item.content ?? []) {
      if (content.type === "refusal" && typeof content.refusal === "string") {
        return { text: content.refusal, refused: true };
      }
      if (content.type === "output_text" && typeof content.text === "string") {
        return { text: content.text, refused: false };
      }
    }
  }
  return undefined;
}

function numberOrZero(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function usageFrom(payload: ResponsePayload): ModelUsage {
  const inputTokens = numberOrZero(payload.usage?.input_tokens);
  const outputTokens = numberOrZero(payload.usage?.output_tokens);
  return {
    inputTokens,
    outputTokens,
    totalTokens: numberOrZero(payload.usage?.total_tokens)
      || inputTokens + outputTokens,
    // Conservative configurable-model estimate: $2.50/M input,
    // $10/M output, represented as integer micro-dollars.
    estimatedCostMicros: Math.ceil(inputTokens * 2.5 + outputTokens * 10),
  };
}

function emptyUsage(): ModelUsage {
  return {
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    estimatedCostMicros: 0,
  };
}

export async function executeModel(input: {
  compiledPrompt: string;
  memoryRecords: MemoryRecord[];
  memoryVersion: number;
  reportSchema?: JsonSchema;
  configuredModel: string;
  timeoutMs?: number;
}): Promise<ModelExecutionResult> {
  const bindings = getRuntimeEnv();
  const apiKey = bindings.OPENAI_API_KEY?.trim();
  const model = bindings.OPENAI_MODEL?.trim()
    || input.configuredModel
    || "gpt-5.6-sol";

  if (!apiKey) {
    if (bindings.SCHEDIO_SIMULATOR_MODE !== "enabled") {
      throw new ModelGatewayError(
        "OpenAI credentials are not configured",
        "MODEL_CREDENTIALS_MISSING",
        false,
      );
    }
    const structuredResult = generateMockStructuredResult(
      input.memoryRecords,
      input.memoryVersion,
    );
    return {
      structuredResult,
      rawOutput: JSON.stringify(structuredResult),
      provider: "simulator",
      model: "schedio-deterministic-v1",
      needsReview: false,
      normalizationStatus: "strict",
      usage: emptyUsage(),
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    input.timeoutMs ?? 45_000,
  );

  try {
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model,
        input: input.compiledPrompt,
        max_output_tokens: 8_000,
        text: {
          format: {
            type: "json_schema",
            name: "schedio_structured_result",
            strict: true,
            schema: createStructuredResultJsonSchema(input.reportSchema),
          },
        },
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const errorBody = await response.text();
      if (response.status === 429) {
        throw new ModelGatewayError(
          "OpenAI rate limit",
          "MODEL_RATE_LIMITED",
          true,
        );
      }
      if (/context_length|token/i.test(errorBody)) {
        throw new ModelGatewayError(
          "OpenAI token limit",
          "MODEL_TOKEN_LIMIT",
          false,
        );
      }
      throw new ModelGatewayError(
        `OpenAI HTTP ${response.status}`,
        "MODEL_CALL_FAILED",
        response.status >= 500,
      );
    }

    const payload = await response.json() as ResponsePayload;
    const output = extractOutput(payload);
    if (!output) {
      throw new ModelGatewayError(
        "OpenAI response did not contain output text",
        "EMPTY_MODEL_OUTPUT",
        true,
      );
    }
    if (output.refused) {
      throw new ModelGatewayError(
        "OpenAI refused the request",
        "MODEL_REFUSED",
        false,
      );
    }

    const normalized = parseStructuredResult(output.text, input.reportSchema);
    const valid = Boolean(normalized.value);
    return {
      structuredResult: valid
        ? normalized.value as StructuredResult
        : createReviewRequiredResult(output.text),
      rawOutput: output.text,
      provider: "openai",
      model,
      needsReview: !valid,
      normalizationStatus: normalized.normalizationStatus,
      usage: usageFrom(payload),
    };
  } catch (error) {
    if (error instanceof ModelGatewayError) throw error;
    if (error instanceof Error && error.name === "AbortError") {
      throw new ModelGatewayError(
        "OpenAI model execution exceeded the timeout",
        "MODEL_TIMEOUT",
        true,
      );
    }
    throw new ModelGatewayError(
      "OpenAI model execution failed",
      "MODEL_CALL_FAILED",
      true,
    );
  } finally {
    clearTimeout(timeout);
  }
}
