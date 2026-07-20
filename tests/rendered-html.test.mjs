import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import test, { after, before } from "node:test";

const serverUrl = "http://127.0.0.1:3219";
let server;
let serverOutput = "";

before(async () => {
  server = spawn(process.execPath, [
    "node_modules/wrangler/bin/wrangler.js",
    "dev",
    "--local",
    "--port",
    "3219",
    "--config",
    "dist/server/wrangler.json",
  ], {
    cwd: new URL("..", import.meta.url),
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.stdout.on("data", (chunk) => { serverOutput += chunk.toString(); });
  server.stderr.on("data", (chunk) => { serverOutput += chunk.toString(); });

  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const response = await fetch(serverUrl);
      if (response.ok) return;
    } catch {
      // Wrangler is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Wrangler preview did not start.\n${serverOutput}`);
});

after(async () => {
  if (server && server.exitCode === null) {
    server.kill();
    await Promise.race([
      once(server, "exit"),
      new Promise((resolve) => setTimeout(resolve, 3000)),
    ]);
  }
});

async function render() {
  return fetch(serverUrl, { headers: { accept: "text/html" } });
}

test("server-renders the Schedio dashboard", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>Schedio — 결과가 다음 실행을 바꾸는 AI 자동화<\/title>/i);
  assert.match(html, /오늘의 실행 일정/);
  assert.match(html, /Morning IT\/AI Briefing/);
  assert.match(html, /선택된 실행 결과/);
  assert.match(html, /이번 실행의 결론/);
  assert.match(html, /이전 실행 이후 변경점/);
  assert.match(html, /추천 행동/);
  assert.match(html, /다음 실행 메모리 제안/);
  assert.match(html, /근거와 출처/);
  assert.match(html, /다음 실행 메모리/);
  assert.match(html, /주간 실행 캘린더/);
  assert.match(html, /확인이 필요한 작업/);
  assert.match(html, /새 자동화/);
  assert.doesNotMatch(html, /codex-preview|react-loading-skeleton/i);
});

test("renders accessible interactive controls", async () => {
  const response = await render();
  const html = await response.text();

  assert.match(html, /aria-label="이전 주"/);
  assert.match(html, /aria-label="다음 주"/);
  assert.match(html, /aria-label="알림 보기"/);
  assert.match(html, /aria-pressed="true"/);
  assert.match(html, /data-testid="manual-run-button"/);
  assert.match(html, /data-testid="memory-action-change-agent-8-important"/);
  assert.match(html, /data-testid="compiled-prompt"/);
  assert.match(html, /data-testid="memory-suggestion-suggestion-agent-8"/);
  assert.match(html, /data-testid="calendar-event-morning-briefing"/);
});
