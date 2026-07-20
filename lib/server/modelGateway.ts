import { env } from "cloudflare:workers";
import { generateMockStructuredResult } from "@/lib/mockModelGateway";
import {
  createReviewRequiredResult,
  isStructuredResult,
  structuredResultJsonSchema,
} from "@/lib/resultSchema";
import type { MemoryItem, StructuredResult } from "@/types/automation";

export type ModelProvider = "openai" | "simulator";

export interface ModelExecutionResult {
  structuredResult: StructuredResult;
  rawOutput: string;
  provider: ModelProvider;
  model: string;
  needsReview: boolean;
}

export class ModelGatewayError extends Error {
  constructor(
    message: string,
    readonly code: "MODEL_CALL_FAILED" | "MODEL_TIMEOUT" | "EMPTY_MODEL_OUTPUT",
  ) {
    super(message);
    this.name = "ModelGatewayError";
  }
}

function extractOutputText(payload: unknown) {
  if (!payload || typeof payload !== "object") return undefined;
  const response = payload as {
    output_text?: unknown;
    output?: Array<{ type?: unknown; content?: Array<{ type?: unknown; text?: unknown }> }>;
  };
  if (typeof response.output_text === "string") return response.output_text;

  for (const item of response.output ?? []) {
    if (item.type !== "message") continue;
    const text = item.content?.find((content) => content.type === "output_text")?.text;
    if (typeof text === "string") return text;
  }
  return undefined;
}

export async function executeModel(input: {
  compiledPrompt: string;
  memoryItems: MemoryItem[];
  memoryVersion: number;
  configuredModel: string;
}): Promise<ModelExecutionResult> {
  const bindings = env as unknown as {
    OPENAI_API_KEY?: string;
    OPENAI_MODEL?: string;
  };
  const apiKey = bindings.OPENAI_API_KEY?.trim();
  const model = bindings.OPENAI_MODEL?.trim() || input.configuredModel || "gpt-5.6-sol";

  if (!apiKey) {
    const structuredResult = generateMockStructuredResult(input.memoryItems, input.memoryVersion);
    return {
      structuredResult,
      rawOutput: JSON.stringify(structuredResult),
      provider: "simulator",
      model: "schedio-deterministic-v1",
      needsReview: false,
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45_000);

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
        text: {
          format: {
            type: "json_schema",
            name: "schedio_structured_result",
            strict: true,
            schema: structuredResultJsonSchema,
          },
        },
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new ModelGatewayError(
        `OpenAI Responses API returned HTTP ${response.status}`,
        "MODEL_CALL_FAILED",
      );
    }

    const payload = await response.json() as unknown;
    const rawOutput = extractOutputText(payload);
    if (!rawOutput) {
      throw new ModelGatewayError("OpenAI response did not contain output_text", "EMPTY_MODEL_OUTPUT");
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawOutput);
    } catch {
      return {
        structuredResult: createReviewRequiredResult(rawOutput),
        rawOutput,
        provider: "openai",
        model,
        needsReview: true,
      };
    }

    const valid = isStructuredResult(parsed);
    return {
      structuredResult: valid ? parsed as StructuredResult : createReviewRequiredResult(rawOutput),
      rawOutput,
      provider: "openai",
      model,
      needsReview: !valid,
    };
  } catch (error) {
    if (error instanceof ModelGatewayError) throw error;
    if (error instanceof Error && error.name === "AbortError") {
      throw new ModelGatewayError("OpenAI model execution exceeded 45 seconds", "MODEL_TIMEOUT");
    }
    throw new ModelGatewayError(
      error instanceof Error ? error.message : "OpenAI model execution failed",
      "MODEL_CALL_FAILED",
    );
  } finally {
    clearTimeout(timeout);
  }
}
