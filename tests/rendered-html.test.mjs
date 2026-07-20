import assert from "node:assert/strict";
import test from "node:test";

async function render() {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request("http://localhost/", {
      headers: { accept: "text/html" },
    }),
    {
      ASSETS: {
        fetch: async () => new Response("Not found", { status: 404 }),
      },
    },
    {
      waitUntil() {},
      passThroughOnException() {},
    },
  );
}

test("server-renders the Schedio dashboard", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>Schedio — AI 자동화 일정<\/title>/i);
  assert.match(html, /오늘의 실행 일정/);
  assert.match(html, /Morning IT\/AI Briefing/);
  assert.match(html, /주간 실행 캘린더/);
  assert.match(html, /확인이 필요한 작업/);
  assert.match(html, /새 일정 만들기/);
  assert.doesNotMatch(html, /codex-preview|react-loading-skeleton/i);
});

test("renders accessible interactive controls", async () => {
  const response = await render();
  const html = await response.text();

  assert.match(html, /aria-label="이전 주"/);
  assert.match(html, /aria-label="다음 주"/);
  assert.match(html, /aria-label="알림 보기"/);
  assert.match(html, /aria-pressed="true"/);
  assert.match(html, /data-testid="calendar-event-morning-briefing"/);
});
