import { env } from "cloudflare:workers";

export interface SchedioEnv {
  DB?: D1Database;
  ARTIFACTS?: R2Bucket;
  OPENAI_API_KEY?: string;
  OPENAI_MODEL?: string;
  SCHEDIO_INTERNAL_SECRET?: string;
  SCHEDIO_SIMULATOR_MODE?: string;
  SCHEDIO_ENVIRONMENT?: string;
  SCHEDIO_NOTIFICATION_WEBHOOK_URL?: string;
  SCHEDIO_TRUST_TAILSCALE_HEADERS?: string;
}

export function getRuntimeEnv() {
  return env as unknown as SchedioEnv;
}
