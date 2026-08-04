import { generateMockStructuredResult } from "@/lib/mockModelGateway";
import {
  createReviewRequiredResult,
  createStructuredResultJsonSchema,
  parseStructuredResult,
} from "@/lib/resultSchema";
import { getRuntimeEnv } from "@/lib/server/runtimeEnv";
import {
  codexCliModelUsage,
  evaluatePinnedModelCostLimit,
  MODEL_MAX_OUTPUT_TOKENS,
  observeOpenAIModelUsage,
  OPENAI_REQUESTED_SERVICE_TIER,
  simulatorModelUsage,
} from "@/lib/modelPricing";
import type { ModelCostGateDecision } from "@/lib/modelPricing";
import type {
  ModelStructuredResult,
  ModelUsage,
} from "@/types/automation";
import type { EvidenceItem, JsonSchema, MemoryRecord } from "@/types/domain";
import type { ModelProfileRef } from "@/types/platform";

export type ModelProvider = "openai" | "codex_cli" | "simulator";
export type ModelErrorCode =
  | "MODEL_CREDENTIALS_MISSING"
  | "MODEL_CALL_FAILED"
  | "MODEL_TIMEOUT"
  | "MODEL_RATE_LIMITED"
  | "MODEL_TOKEN_LIMIT"
  | "MODEL_REFUSED"
  | "EMPTY_MODEL_OUTPUT"
  | "MODEL_COST_POLICY_UNVERIFIED"
  | "MODEL_PRICING_UNKNOWN"
  | "MODEL_COST_LIMIT_EXCEEDED";

export interface ModelExecutionResult {
  structuredResult: ModelStructuredResult;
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
    readonly costGateDecision?: ModelCostGateDecision,
  ) {
    super(message);
    this.name = "ModelGatewayError";
  }
}

export function assertModelExecutionCost(input: {
  compiledPrompt: string;
  pinnedProfile?: ModelProfileRef;
}) {
  const decision = evaluatePinnedModelCostLimit({
    profile: input.pinnedProfile,
    compiledPrompt: input.compiledPrompt,
  });
  if (decision.status === "allowed") return decision;
  const code: ModelErrorCode = decision.status === "pricing_unknown"
    ? "MODEL_PRICING_UNKNOWN"
    : decision.status === "limit_exceeded"
      ? "MODEL_COST_LIMIT_EXCEEDED"
      : "MODEL_COST_POLICY_UNVERIFIED";
  throw new ModelGatewayError(
    code === "MODEL_PRICING_UNKNOWN"
      ? "Pinned model pricing is unknown"
      : code === "MODEL_COST_LIMIT_EXCEEDED"
        ? "Pinned model request exceeds the server cost limit"
        : "Pinned model cost policy is missing or unverifiable",
    code,
    false,
    decision,
  );
}

interface ResponsePayload {
  model?: unknown;
  service_tier?: unknown;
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
    input_tokens_details?: {
      cached_tokens?: unknown;
    };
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

function runtimeErrorCode(error: unknown) {
  if (!error || typeof error !== "object" || !("code" in error)) return undefined;
  return typeof error.code === "string" ? error.code : undefined;
}

function normalizedExecution(input: {
  output: string;
  provider: ModelProvider;
  model: string;
  reportSchema?: JsonSchema;
  usage: ModelUsage;
}): ModelExecutionResult {
  const normalized = parseStructuredResult(input.output, input.reportSchema);
  const valid = Boolean(normalized.value);
  return {
    structuredResult: valid
      ? normalized.value as ModelStructuredResult
      : createReviewRequiredResult(input.output),
    rawOutput: input.output,
    provider: input.provider,
    model: input.model,
    needsReview: !valid,
    normalizationStatus: normalized.normalizationStatus,
    usage: input.usage,
  };
}

export async function executeModel(input: {
  compiledPrompt: string;
  memoryRecords: MemoryRecord[];
  memoryVersion: number;
  evidenceItems?: EvidenceItem[];
  reportSchema?: JsonSchema;
  pinnedProfile?: ModelProfileRef;
  timeoutMs?: number;
}): Promise<ModelExecutionResult> {
  assertModelExecutionCost({
    compiledPrompt: input.compiledPrompt,
    pinnedProfile: input.pinnedProfile,
  });
  const profile = input.pinnedProfile!;
  const bindings = getRuntimeEnv();
  const apiKey = bindings.OPENAI_API_KEY?.trim();
  const model = profile.model;

  if (profile.provider === "simulator") {
    if (bindings.SCHEDIO_SIMULATOR_MODE !== "enabled") {
      throw new ModelGatewayError(
        "Pinned simulator model profile is unavailable",
        "MODEL_CREDENTIALS_MISSING",
        false,
      );
    }
    const structuredResult = generateMockStructuredResult(
      input.memoryRecords,
      input.memoryVersion,
      input.evidenceItems,
      input.reportSchema,
    );
    return {
      structuredResult,
      rawOutput: JSON.stringify(structuredResult),
      provider: "simulator",
      model: "schedio-deterministic-v1",
      needsReview: false,
      normalizationStatus: "strict",
      usage: simulatorModelUsage(profile),
    };
  }
  if (profile.provider === "codex_cli") {
    const executor = bindings.SCHEDIO_CODEX_CLI_EXECUTOR;
    if (
      bindings.SCHEDIO_MODEL_GATEWAY !== "codex_cli"
      || typeof executor !== "function"
    ) {
      throw new ModelGatewayError(
        "Pinned Codex CLI model profile is unavailable",
        "MODEL_CREDENTIALS_MISSING",
        false,
      );
    }
    let output: string;
    try {
      const response = await executor({
        compiledPrompt: input.compiledPrompt,
        model,
        outputSchema: createStructuredResultJsonSchema(input.reportSchema),
        timeoutMs: input.timeoutMs ?? 45_000,
      });
      output = response.output;
    } catch (error) {
      const code = runtimeErrorCode(error);
      if ([
        "CODEX_CLI_AUTH_FAILED",
        "CODEX_CLI_AUTH_MISSING",
        "CODEX_CLI_AUTH_INVALID",
        "CODEX_CLI_EXECUTABLE_MISSING",
        "CODEX_CLI_NOT_CONFIGURED",
        "CODEX_CLI_PATH_INVALID",
        "CODEX_CLI_SPAWN_FAILED",
      ].includes(code ?? "")) {
        throw new ModelGatewayError(
          "Codex CLI runtime configuration is unavailable",
          "MODEL_CREDENTIALS_MISSING",
          false,
        );
      }
      if (code === "CODEX_CLI_RATE_LIMITED") {
        throw new ModelGatewayError(
          "Codex CLI rate limit",
          "MODEL_RATE_LIMITED",
          true,
        );
      }
      if (code === "CODEX_CLI_TOKEN_LIMIT") {
        throw new ModelGatewayError(
          "Codex CLI token limit",
          "MODEL_TOKEN_LIMIT",
          false,
        );
      }
      if (code === "CODEX_CLI_TIMEOUT") {
        throw new ModelGatewayError(
          "Codex CLI model execution exceeded the timeout",
          "MODEL_TIMEOUT",
          true,
        );
      }
      throw new ModelGatewayError(
        "Codex CLI model execution failed",
        "MODEL_CALL_FAILED",
        ![
          "CODEX_CLI_MODEL_INVALID",
          "CODEX_CLI_MODEL_UNAVAILABLE",
          "CODEX_CLI_DIAGNOSTIC_LIMIT",
          "CODEX_CLI_RESULT_LIMIT",
        ].includes(code ?? ""),
      );
    }
    if (typeof output !== "string" || !output.trim()) {
      throw new ModelGatewayError(
        "Codex CLI did not produce output",
        "EMPTY_MODEL_OUTPUT",
        true,
      );
    }
    return normalizedExecution({
      output,
      provider: "codex_cli",
      model,
      reportSchema: input.reportSchema,
      usage: codexCliModelUsage(profile),
    });
  }
  if (!apiKey) {
    throw new ModelGatewayError(
      "Pinned OpenAI model profile credentials are not configured",
      "MODEL_CREDENTIALS_MISSING",
      false,
    );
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
        service_tier: OPENAI_REQUESTED_SERVICE_TIER,
        input: input.compiledPrompt,
        max_output_tokens: MODEL_MAX_OUTPUT_TOKENS,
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

    return normalizedExecution({
      output: output.text,
      provider: "openai",
      model,
      reportSchema: input.reportSchema,
      usage: observeOpenAIModelUsage({
        profile,
        actualModel: payload.model,
        actualServiceTier: payload.service_tier,
        usage: payload.usage,
      }),
    });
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
