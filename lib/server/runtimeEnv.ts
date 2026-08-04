import { env } from "cloudflare:workers";

export interface CodexCliExecutionRequest {
  compiledPrompt: string;
  model: string;
  outputSchema: unknown;
  timeoutMs: number;
}

export interface CodexCliExecutionResponse {
  output: string;
}

export interface SchedioEnv {
  DB?: D1Database;
  ARTIFACTS?: R2Bucket;
  OPENAI_API_KEY?: string;
  OPENAI_MODEL?: string;
  SCHEDIO_MODEL_GATEWAY?: string;
  SCHEDIO_CODEX_CLI_PATH?: string;
  SCHEDIO_CODEX_HOME?: string;
  SCHEDIO_CODEX_MODEL?: string;
  SCHEDIO_CODEX_CLI_EXECUTOR?: (
    input: CodexCliExecutionRequest,
  ) => Promise<CodexCliExecutionResponse>;
  SCHEDIO_INTERNAL_SECRET?: string;
  SCHEDIO_SIMULATOR_MODE?: string;
  SCHEDIO_ENVIRONMENT?: string;
  SCHEDIO_NOTIFICATION_WEBHOOK_URL?: string;
  SCHEDIO_TRUST_TAILSCALE_HEADERS?: string;
  SCHEDIO_SCHEDULER_FRESHNESS_SECONDS?: string;
  SCHEDIO_SCHEDULER_OBSERVATION_RETENTION_DAYS?: string;
  /** JSON object of binding name to secret. Values must never be logged or persisted. */
  SCHEDIO_EVIDENCE_PROVIDER_CREDENTIALS?: string;
}

export function getRuntimeEnv() {
  return env as unknown as SchedioEnv;
}
