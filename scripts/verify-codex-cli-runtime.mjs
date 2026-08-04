import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const testRoot = await fsp.mkdtemp(path.join(os.tmpdir(), "schedio-codex-verify-"));
process.env.SCHEDIO_SQLITE_PATH = path.join(testRoot, "verify.sqlite3");
process.env.SCHEDIO_ARTIFACT_DIR = path.join(testRoot, "artifacts");

const model = process.env.SCHEDIO_CODEX_MODEL?.trim();
if (!process.env.SCHEDIO_CODEX_CLI_PATH?.trim() || !model) {
  throw new Error("SCHEDIO_CODEX_CLI_PATH and SCHEDIO_CODEX_MODEL are required.");
}

const runtime = await import("./node-cloudflare-runtime.mjs");
try {
  const response = await runtime.env.SCHEDIO_CODEX_CLI_EXECUTOR({
    compiledPrompt: "Return a JSON object confirming the runtime check. Do not use tools.",
    model,
    outputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["status"],
      properties: {
        status: { type: "string", const: "ok" },
      },
    },
    timeoutMs: 45_000,
  });
  const parsed = JSON.parse(response.output);
  if (parsed?.status !== "ok" || Object.keys(parsed).length !== 1) {
    throw new Error("Codex CLI returned an unexpected verification payload.");
  }
  process.stdout.write(`${JSON.stringify({ ready: true, model, schemaValid: true })}\n`);
} finally {
  runtime.env.DB.database.close();
  fs.rmSync(testRoot, { recursive: true, force: true });
}
