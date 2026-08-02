import AxeBuilder from "@axe-core/playwright";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  expect,
  test,
  type Page,
} from "@playwright/test";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const wrangler = path.join(repoRoot, "node_modules", "wrangler", "bin", "wrangler.js");
const wranglerConfig = path.join(repoRoot, "dist", "server", "wrangler.json");

function d1Rows(command: string) {
  const result = spawnSync(process.execPath, [
    wrangler,
    "d1",
    "execute",
    "site-creator-d1",
    "--local",
    "--config",
    wranglerConfig,
    "--command",
    command,
    "--json",
  ], {
    cwd: repoRoot,
    encoding: "utf8",
  });
  if (result.status !== 0) {
    throw new Error(`D1 assertion failed.\n${result.stdout}\n${result.stderr}`);
  }
  return JSON.parse(result.stdout)[0].results as Array<Record<string, string | number | null>>;
}

function sqlText(value: string) {
  return value.replaceAll("'", "''");
}

function automationName(prefix: string) {
  return `${prefix} ${Date.now()} ${Math.floor(Math.random() * 10_000)}`;
}

async function createAutomation(page: Page, name: string) {
  await page.getByRole("button", { name: "새 자동화", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "새 자동화 만들기" })).toBeVisible();
  await page.getByLabel("자동화 이름", { exact: true }).fill(name);
  await page.getByLabel("작업 목적", { exact: true }).fill("브라우저 핵심 흐름과 결과 가독성 검증");
  await page.getByLabel("기본 프롬프트", { exact: true }).fill(
    "기업용 AI 에이전트의 실제 배포 사례와 운영 통제 변화를 분석하세요.",
  );
  await page.getByRole("button", { name: "추적 대상 추가" }).click();
  await page.getByLabel("메모리 1 주제").fill("기업용 AI 에이전트");
  await page.getByLabel("메모리 1 메모").fill("운영 통제 사례 우선");
  await page.getByTestId("preview-automation").click();
  await expect(page.getByTestId("automation-preview")).toBeVisible();
  await expect(page.getByTestId("save-automation")).toBeEnabled();
  await page.getByTestId("save-automation").click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.locator("#selected-result-title")).toHaveText(name);
}

test.describe("Schedio 핵심 사용자 흐름", () => {
  test("occurrence 중심 Today와 상세 IA가 latest와 next를 동시에 보존한다", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "desktop project only");
    await page.goto("/");
    await expect(page.getByText("자동화 상태를 불러오는 중입니다")).toBeHidden();
    await expect(page.getByRole("navigation", { name: "제품 주요 화면" })).toBeVisible();
    await expect(page.getByRole("button", { name: "오늘", exact: true })).toHaveAttribute("aria-current", "page");

    const name = automationName("Occurrence Shell");
    await createAutomation(page, name);
    await page.getByTestId("manual-run-button").click();
    await expect(page.getByText("이번 실행의 결론")).toBeVisible();

    const dashboardRange = new URLSearchParams({
      from: new Date(Date.now() - 24 * 60 * 60 * 1_000).toISOString(),
      to: new Date(Date.now() + 2 * 24 * 60 * 60 * 1_000).toISOString(),
    });
    const response = await page.request.get(`/api/dashboard?${dashboardRange.toString()}`);
    expect(response.ok()).toBeTruthy();
    const payload = await response.json() as {
      occurrences: Array<{
        id: string;
        identity: string;
        kind: string;
        automationName: string;
        status: string;
        runId?: string;
        artifactId?: string;
      }>;
    };
    const latest = payload.occurrences.find((occurrence) => (
      occurrence.automationName === name
      && occurrence.status === "succeeded"
      && Boolean(occurrence.artifactId)
    ));
    const next = payload.occurrences.find((occurrence) => (
      occurrence.automationName === name && occurrence.kind === "expected"
    ));
    expect(latest?.runId).toBeTruthy();
    expect(next?.identity).toMatch(/^schedule:/);

    await page.getByRole("button", { name: "리포트", exact: true }).click();
    await expect(page.getByRole("heading", { name: "완료된 리포트" })).toBeVisible();
    await page.getByRole("region", { name: "Reports history" })
      .getByTestId(`occurrence-${latest!.id}`).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("result-selection-context")).toContainText(latest!.runId!);

    await page.getByRole("button", { name: "오늘", exact: true }).click();
    const today = page.getByRole("region", { name: "Today occurrence overview" });
    await expect(today.getByTestId(`occurrence-${latest!.id}`)).toBeVisible();
    await expect(today.getByTestId(`occurrence-${next!.id}`)).toBeVisible();

    await today.getByTestId(`occurrence-${next!.id}`).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "자동화", exact: true })).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("tab", { name: "일정", exact: true })).toHaveAttribute("aria-selected", "true");

    await page.getByRole("button", { name: "오늘", exact: true }).click();
    await today.getByTestId(`occurrence-${latest!.id}`).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("tab", { name: "개요·최신 결과", exact: true })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("result-selection-context")).toContainText(latest!.runId!);
    for (const label of [
      "개요·최신 결과",
      "일정",
      "프롬프트",
      "메모리",
      "리포트·실행 이력",
      "근거",
      "고급",
    ]) {
      await expect(page.getByRole("tab", { name: label })).toBeVisible();
    }

    const accessibility = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(accessibility.violations).toEqual([]);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });

  test("데스크톱 생성→실행→메모리 반영→버전 이력", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "desktop project only");
    const errors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    page.on("pageerror", (error) => errors.push(error.message));

    await page.goto("/");
    await expect(page.getByText("자동화 상태를 불러오는 중입니다")).toBeHidden();
    const name = automationName("E2E Briefing");
    await createAutomation(page, name);

    await page.getByTestId("manual-run-button").click();
    await expect(page.getByText("이번 실행의 결론")).toBeVisible();
    await expect(page.getByText("이전 실행 이후 변경점")).toBeVisible();
    await expect(page.getByRole("heading", { name: "권장 행동" })).toBeVisible();
    await expect(page.getByText("근거와 출처")).toBeVisible();
    await expect(page.getByText("사용자 승인 전에는 적용되지 않습니다")).toBeVisible();

    await expect(page.getByRole("button", { name: "승인 검토" })).toBeVisible();
    const feedbackMarker = "feedback-marker-e2e-closed-loop-2026";
    await page.getByTestId("feedback-text").fill(`${feedbackMarker}: 실제 도입 수치와 비용을 우선 확인`);
    await page.getByTestId("preview-free-text-feedback").click();
    await expect(page.getByTestId("server-proposal-preview")).toBeVisible();
    await expect(page.getByTestId("server-proposal-preview")).toContainText(feedbackMarker);
    await expect(page.getByText("Memory v1").first()).toBeVisible();
    await page.getByTestId("approve-server-proposal").click();
    await expect(page.getByText("승인한 변경을 새 메모리 버전으로 반영했습니다.")).toBeVisible();
    await expect(page.getByRole("region", { name: "다음 실행 메모리" }).getByText("v2", { exact: true })).toBeVisible();

    await page.getByTestId("manual-run-button").click();
    await expect(page.getByText(feedbackMarker, { exact: false }).first()).toBeVisible();

    await page.getByRole("tab", { name: "프롬프트" }).click();
    await page.getByLabel("작업 지시").fill(
      "실제 도입 수치, 운영 통제와 비용 변화를 공식 출처로 분석하세요.",
    );
    await page.getByLabel("변경 이유").fill("메모리 반영 이후 분석 기준 강화");
    await page.getByRole("button", { name: "새 버전 저장" }).click();
    await expect(page.getByText("새 프롬프트 버전을 저장했습니다.")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("Prompt v2").first()).toBeVisible();

    await page.getByRole("tab", { name: "메모리" }).click();
    await expect(page.getByText("변경 감사 이력")).toBeVisible();
    await expect(page.getByText("Memory v2").first()).toBeVisible();
    await page.getByText("도메인 정의를 새 버전으로 변경").click();
    await page.getByLabel("Domain pack").selectOption("portfolio-tracker");
    await page.getByRole("button", { name: "사전 정의 Pack을 사용자 정의형으로 복제" }).click();
    await expect(page.getByLabel("제공 형태")).toHaveValue("user_defined");
    await expect(page.getByLabel("Domain pack")).toHaveValue("generic");
    await expect(page.getByLabel("메모리 JSON Schema")).not.toHaveValue("");

    await page.getByRole("tab", { name: "실행 이력" }).click();
    await expect(page.getByRole("columnheader", { name: "고정 버전" })).toBeVisible();
    await expect(page.getByText(/simulator · schedio-deterministic-v1/i).first()).toBeVisible();

    const accessibility = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(accessibility.violations).toEqual([]);

    await page.getByText("전체 주간 일정").click();
    await expect(page.getByRole("region", { name: "주간 실행 일정" })).toBeVisible();
    await page.getByRole("button", { name: "다음 주" }).click();
    await page.getByRole("button", { name: "오늘", exact: true }).click();
    expect(errors).toEqual([]);
  });

  test("두 IANA 시간대의 여섯 일정 preview→save→reload→immutable edit", async ({ page }, testInfo) => {
    if (testInfo.project.name === "mobile-chromium") {
      await page.setViewportSize({ width: 360, height: 800 });
    }
    await page.goto("/");
    await expect(page.getByText("자동화 상태를 불러오는 중입니다")).toBeHidden();
    const name = automationName("Six Schedule");
    await page.getByRole("button", { name: "새 자동화", exact: true }).click();
    const calendarResponse = await page.request.get("/api/calendar-providers");
    expect(calendarResponse.ok()).toBe(true);
    const calendarProviders = (await calendarResponse.json()).calendarProviders as Array<{
      id: string;
      version: string;
      implementationDigest: string;
    }>;
    const calendarValue = (id: string) => {
      const provider = calendarProviders.find((candidate) => candidate.id === id);
      expect(provider).toBeTruthy();
      return `calendar-provider/${provider!.id}/${provider!.version}/${provider!.implementationDigest}`;
    };
    const xkrxCalendarRef = calendarValue("xkrx_official_sessions");
    const xnysCalendarRef = calendarValue("xnys_official_sessions");
    await page.getByLabel("자동화 이름", { exact: true }).fill(name);
    await page.getByLabel("기본 프롬프트", { exact: true }).fill("여섯 일정이 공유하는 메모리로 범용 리포트를 작성하세요.");

    const labels = ["서울 1", "서울 2", "서울 3", "뉴욕 1", "뉴욕 2", "뉴욕 3"];
    const times = ["08:30", "12:00", "15:20", "08:30", "12:00", "15:20"];
    await page.getByLabel("일정 1 이름").fill(labels[0]);
    await page.getByLabel("일정 1 실행 시간").fill(times[0]);
    await page.getByLabel("일정 1 반복 규칙").selectOption("weekly");
    const firstCalendar = page.getByLabel("일정 1 calendar provider");
    await firstCalendar.focus();
    await expect(firstCalendar).toBeFocused();
    await firstCalendar.selectOption(xkrxCalendarRef);
    const fridayRadio = page.getByRole("radio", { name: "금", exact: true });
    await fridayRadio.focus();
    await page.keyboard.press("Space");
    await expect(fridayRadio).toBeChecked();
    for (let index = 1; index < labels.length; index += 1) {
      await page.getByRole("button", { name: "일정 추가" }).click();
      await page.getByLabel(`일정 ${index + 1} 이름`).fill(labels[index]);
      await page.getByLabel(`일정 ${index + 1} 실행 시간`).fill(times[index]);
      if (index >= 3) {
        await page.getByLabel(`일정 ${index + 1} 시간대`).selectOption("America/New_York");
      }
      await page.getByLabel(`일정 ${index + 1} 실행 변수 JSON`).fill(JSON.stringify({ phase: `phase-${index + 1}` }));
      await page.getByLabel(`일정 ${index + 1} 실행 변수 JSON`).blur();
    }
    await page.getByLabel("일정 4 calendar provider").selectOption(xnysCalendarRef);

    await page.getByTestId("preview-automation").click();
    await expect(page.getByTestId("automation-preview")).toBeVisible();
    for (let index = 0; index < labels.length; index += 1) {
      await expect(page.getByTestId(`schedule-trigger-preview-${index + 1}`)).toContainText(labels[index]);
    }
    await page.getByTestId("save-automation").click();
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(page.locator("#selected-result-title")).toHaveText(name);

    if (testInfo.project.name === "mobile-chromium") {
      await page.setViewportSize({ width: 390, height: 844 });
    }
    await page.reload();
    await expect(page.getByText("자동화 상태를 불러오는 중입니다")).toBeHidden();
    if (await page.locator("#selected-result-title").textContent() !== name) {
      await page.getByText(name, { exact: true }).first().click();
    }
    await page.getByRole("tab", { name: "일정", exact: true }).click();
    await expect(page.getByText("서울 1", { exact: true })).toBeVisible();
    await expect(page.getByRole("form", { name: "뉴욕 1 일정 편집" }).getByLabel("뉴욕 1 시간대"))
      .toHaveValue("America/New_York");
    await expect(page.getByRole("form", { name: "뉴욕 1 일정 편집" }).getByLabel("뉴욕 1 calendar provider"))
      .toHaveValue(xnysCalendarRef);
    const scheduleForm = page.getByRole("form", { name: "서울 1 일정 편집" });
    await expect(scheduleForm.getByLabel("서울 1 calendar provider")).toHaveValue(xkrxCalendarRef);
    await expect(scheduleForm.getByRole("checkbox", { name: "금", exact: true })).toBeChecked();
    await expect(scheduleForm.getByRole("checkbox", { name: "월", exact: true })).not.toBeChecked();
    await scheduleForm.getByLabel("서울 1 이름").fill("서울 1 수정");
    await scheduleForm.getByLabel("서울 1 실행 시간").fill("08:45");
    await scheduleForm.getByLabel("서울 1 변경 이유").fill("E2E immutable v2");
    await scheduleForm.getByRole("button", { name: "변경 미리보기" }).click();
    await expect(scheduleForm.getByRole("status", { name: "저장 전 일정 변경 미리보기" })).toBeVisible();
    await scheduleForm.getByRole("button", { name: "미리 본 새 버전 저장" }).click();
    await expect(page.getByText("새 일정 버전을 저장했습니다.")).toBeVisible();
    await expect(page.getByText("서울 1 수정", { exact: true })).toBeVisible();

    await page.reload();
    await expect(page.getByText("자동화 상태를 불러오는 중입니다")).toBeHidden();
    if (await page.locator("#selected-result-title").textContent() !== name) {
      await page.getByText(name, { exact: true }).first().click();
    }
    await page.getByRole("tab", { name: "일정", exact: true }).click();
    await expect(page.getByText("서울 1 수정", { exact: true })).toBeVisible();
    await expect(page.getByText("08:45", { exact: false }).first()).toBeVisible();
    const scheduledFor = "2000-01-03T00:00:00.000Z";
    const dueRows = d1Rows(
      `WITH latest AS (
         SELECT id FROM automations WHERE name='${sqlText(name)}' LIMIT 1
       )
       SELECT automation.id AS automation_id, trigger.id AS trigger_id,
              trigger.active_version_id AS trigger_version_id
       FROM latest
       JOIN automations AS automation ON automation.id=latest.id
       JOIN automation_triggers AS trigger
         ON trigger.automation_id=automation.id AND trigger.is_compatibility_primary=1`,
    );
    expect(dueRows).toHaveLength(1);
    d1Rows(
      `UPDATE automation_triggers SET next_run_at='${scheduledFor}'
       WHERE id='${sqlText(String(dueRows[0].trigger_id))}';
       UPDATE automations SET next_run_at='${scheduledFor}'
       WHERE id='${sqlText(String(dueRows[0].automation_id))}'`,
    );
    const dispatch = await page.request.post("/internal/scheduler/dispatch");
    expect(dispatch.ok()).toBe(true);
    const consume = await page.request.post("/internal/executions/consume");
    expect(consume.ok()).toBe(true);
    const scheduledRunRows = d1Rows(
      `SELECT id FROM execution_runs
       WHERE automation_id='${sqlText(String(dueRows[0].automation_id))}'
         AND trigger='scheduled' AND scheduled_for='${scheduledFor}'`,
    );
    expect(scheduledRunRows).toHaveLength(1);
    await page.reload();
    await expect(page.getByText("자동화 상태를 불러오는 중입니다")).toBeHidden();
    if (await page.locator("#selected-result-title").textContent() !== name) {
      await page.getByText(name, { exact: true }).first().click();
    }
    await page.getByRole("tab", { name: "실행 이력" }).click();
    await expect(page.getByTestId(`run-schedule-provenance-${scheduledRunRows[0].id}`)).toContainText(
      `${dueRows[0].trigger_id} · ${dueRows[0].trigger_version_id} · ${scheduledFor}`,
    );
    const accessibility = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(accessibility.violations).toEqual([]);
  });

  test("모바일 한 열 흐름, 상태 확인 시트와 허용된 캘린더 스크롤", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "mobile-chromium", "mobile project only");
    await page.setViewportSize({ width: 360, height: 800 });
    const errors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    page.on("pageerror", (error) => errors.push(error.message));

    await page.goto("/");
    await expect(page.getByText("자동화 상태를 불러오는 중입니다")).toBeHidden();
    const name = automationName("Mobile Briefing");
    await createAutomation(page, name);
    await page.getByTestId("manual-run-button").click();
    await expect(page.getByText("이번 실행의 결론")).toBeVisible();

    const bodyOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(bodyOverflow).toBeLessThanOrEqual(1);

    await page.getByRole("button", { name: "중요" }).first().click();
    const updateSheet = page.getByTestId("memory-update-preview");
    await expect(updateSheet).toBeVisible();
    const sheetBox = await updateSheet.boundingBox();
    expect(sheetBox?.y).toBeGreaterThanOrEqual(0);
    await updateSheet.getByRole("button", { name: "취소" }).click();

    await page.setViewportSize({ width: 390, height: 844 });

    await page.getByText("전체 주간 일정").click();
    const calendarScroller = page.getByLabel("주간 캘린더, 가로 스크롤 가능");
    await expect(calendarScroller).toBeVisible();
    expect(await calendarScroller.evaluate(
      (element) => element.scrollWidth > element.clientWidth,
    )).toBe(true);

    const accessibility = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(accessibility.violations).toEqual([]);
    expect(errors).toEqual([]);
  });

  test("모바일에서 복수 일정 생성→reload→edit를 직접 수행한다", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "mobile-chromium", "mobile project only");
    await page.goto("/");
    await expect(page.getByText("자동화 상태를 불러오는 중입니다")).toBeHidden();
    const name = automationName("Mobile Multi Schedule");
    await page.getByRole("button", { name: "새 자동화", exact: true }).click();
    await page.getByLabel("자동화 이름", { exact: true }).fill(name);
    await page.getByLabel("기본 프롬프트", { exact: true }).fill("모바일 복수 일정의 범용 리포트를 작성하세요.");
    await page.getByLabel("일정 1 이름").fill("모바일 서울");
    await page.getByRole("button", { name: "일정 추가" }).click();
    await page.getByLabel("일정 2 이름").fill("모바일 뉴욕");
    await page.getByLabel("일정 2 실행 시간").fill("18:20");
    await page.getByLabel("일정 2 시간대").selectOption("America/New_York");
    await page.getByTestId("preview-automation").click();
    await expect(page.getByTestId("schedule-trigger-preview-1")).toContainText("모바일 서울");
    await expect(page.getByTestId("schedule-trigger-preview-2")).toContainText("모바일 뉴욕");
    await page.getByTestId("save-automation").click();
    await expect(page.getByRole("dialog")).toBeHidden();

    await page.reload();
    await expect(page.getByText("자동화 상태를 불러오는 중입니다")).toBeHidden();
    if (await page.locator("#selected-result-title").textContent() !== name) {
      await page.getByText(name, { exact: true }).first().click();
    }
    await page.getByRole("tab", { name: "일정", exact: true }).click();
    const mobileScheduleForm = page.getByRole("form", { name: "모바일 뉴욕 일정 편집" });
    await expect(mobileScheduleForm.getByLabel("모바일 뉴욕 시간대")).toHaveValue("America/New_York");
    await mobileScheduleForm.getByLabel("모바일 뉴욕 이름").fill("모바일 뉴욕 수정");
    await mobileScheduleForm.getByLabel("모바일 뉴욕 실행 시간").fill("18:45");
    await mobileScheduleForm.getByLabel("모바일 뉴욕 변경 이유").fill("모바일 직접 편집");
    await mobileScheduleForm.getByRole("button", { name: "변경 미리보기" }).click();
    await expect(mobileScheduleForm.getByRole("status", { name: "저장 전 일정 변경 미리보기" })).toBeVisible();
    await mobileScheduleForm.getByRole("button", { name: "미리 본 새 버전 저장" }).click();
    await expect(page.getByText("새 일정 버전을 저장했습니다.")).toBeVisible();

    await page.reload();
    await expect(page.getByText("자동화 상태를 불러오는 중입니다")).toBeHidden();
    if (await page.locator("#selected-result-title").textContent() !== name) {
      await page.getByText(name, { exact: true }).first().click();
    }
    await page.getByRole("tab", { name: "일정", exact: true }).click();
    const reloadedMobileForm = page.getByRole("form", { name: "모바일 뉴욕 수정 일정 편집" });
    await expect(reloadedMobileForm.getByLabel("모바일 뉴욕 수정 실행 시간")).toHaveValue("18:45");
    await expect(reloadedMobileForm.getByLabel("모바일 뉴욕 수정 시간대")).toHaveValue("America/New_York");
    expect(await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )).toBeLessThanOrEqual(1);
  });

  for (const viewport of [
    { width: 360, height: 800, label: "360x800" },
    { width: 390, height: 844, label: "390x844" },
  ]) {
    test(`모바일 ${viewport.label} bottom nav·승인 상태·action sheet·새 보고서 exact routing`, async ({
      page,
    }, testInfo) => {
      test.skip(testInfo.project.name !== "mobile-chromium", "mobile project only");
      test.setTimeout(60_000);
      await page.setViewportSize(viewport);

      let approvalMode: "error" | "empty" | "populated" = "error";
      let releaseApproval: (() => void) | undefined;
      let syntheticRun: Record<string, unknown> | undefined;
      let syntheticArtifact: Record<string, unknown> | undefined;
      await page.route("**/api/automations/*/runs", async (route) => {
        if (route.request().method() !== "POST") {
          await route.continue();
          return;
        }
        const automationId = new URL(route.request().url()).pathname.split("/").at(-2)!;
        const now = new Date().toISOString();
        const runId = `mobile-run-${viewport.label}-${Date.now()}`;
        const artifactId = `mobile-artifact-${viewport.label}-${Date.now()}`;
        const structuredResult = {
          envelopeVersion: "2.0",
          headline: `Mobile exact report ${viewport.label}`,
          executiveSummary: "Exact mobile report routing fixture.",
          changes: [],
          findings: [],
          actionItems: [],
          nextRunSuggestions: [],
          claims: [],
          domainData: null,
          detail: "Fixture content is isolated to the browser test.",
          sources: [],
        };
        syntheticArtifact = {
          id: artifactId,
          runId,
          rawOutputBytes: 0,
          structuredResult,
          normalizationStatus: "strict",
          rendererVersion: "structured-result-v2",
          compatibility: { mode: "current_verified", message: "Verified fixture." },
          createdAt: now,
        };
        syntheticRun = {
          id: runId,
          automationId,
          trigger: "manual",
          status: "succeeded",
          promptVersion: 1,
          promptVersionId: "mobile-prompt-v1",
          memoryVersion: 1,
          memorySnapshotId: "mobile-memory-v1",
          memorySchemaVersion: 1,
          domainDefinitionVersion: 1,
          idempotencyKey: `mobile:${runId}`,
          input: { trigger: "manual", variables: {} },
          inputHash: `sha256:${"0".repeat(64)}`,
          attempt: 1,
          maxAttempts: 3,
          completedAt: now,
          createdAt: now,
          artifact: syntheticArtifact,
        };
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(syntheticRun) });
      });
      await page.route("**/api/runs/*/artifact*", async (route) => {
        if (!syntheticRun || !syntheticArtifact || !route.request().url().includes(String(syntheticRun.id))) {
          await route.continue();
          return;
        }
        const runId = String(syntheticRun.id);
        const automationId = String(syntheticRun.automationId);
        const body = {
          ...syntheticArtifact,
          artifactId: String(syntheticArtifact.id),
          automationId,
          provenance: {
            verification: "verified",
            unavailable: [],
            dataCapturedAt: syntheticRun.completedAt,
            trigger: {
              label: "Manual",
              definitionId: null,
              versionId: null,
              scheduledFor: null,
              contextVariables: {},
            },
            prompt: { version: 1, id: "mobile-prompt-v1" },
            memory: { version: 1, snapshotId: "mobile-memory-v1", schemaVersion: 1 },
            evidence: { snapshotId: null, capturedAt: null },
            domain: { definitionVersion: 1, definitionVersionId: null, kind: "generic", name: "Generic", packRef: null },
            reportSchema: { domainDefinitionVersionId: null, schema: null },
            publication: { pipelineIdentity: null, decision: null },
            compiler: {
              version: null,
              triggerVersion: null,
              inputContractVersion: null,
              baseInputFingerprint: null,
              resolvedInputFingerprint: null,
              derivationFingerprint: null,
              derivation: null,
            },
            checkpointId: null,
          },
          evidenceItems: [],
          reportSchema: null,
          runId,
        };
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
      });
      await page.route("**/api/dashboard?*", async (route) => {
        const response = await route.fetch();
        const payload = await response.json() as {
          selected?: { automation: { id: string }; runs: Array<Record<string, unknown>> };
          occurrences: Array<Record<string, unknown>>;
        };
        const selected = payload.selected;
        if (syntheticRun && syntheticArtifact && selected && selected.automation.id === syntheticRun.automationId) {
          selected.runs = [
            syntheticRun,
            ...selected.runs.filter((run) => run.id !== syntheticRun?.id),
          ];
          payload.occurrences = [
            {
              id: `mobile-occurrence-${syntheticRun.id}`,
              identity: `run:${syntheticRun.id}`,
              kind: "legacy_run",
              automationId: syntheticRun.automationId,
              automationName: name,
              triggerType: "manual",
              triggerLabel: "Manual",
              status: "succeeded",
              resultState: "available",
              rangeRelation: "in_range",
              evidenceStates: [],
              runId: syntheticRun.id,
              artifactId: syntheticArtifact.id,
              headline: `Mobile exact report ${viewport.label}`,
              completedAt: syntheticRun.completedAt,
              createdAt: syntheticRun.createdAt,
            },
            ...payload.occurrences.filter((occurrence) => occurrence.runId !== syntheticRun?.id),
          ];
        }
        await route.fulfill({ response, json: payload });
      });
      await page.route("**/api/approvals", async (route) => {
        if (approvalMode === "error") {
          await new Promise<void>((resolve) => { releaseApproval = resolve; });
          await route.fulfill({
            status: 503,
            contentType: "application/json",
            body: JSON.stringify({ error: { code: "APPROVAL_FIXTURE_UNAVAILABLE", message: "fixture unavailable" } }),
          });
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            items: approvalMode === "empty" ? [] : [{
              automationId: "fixture-automation",
              automationName: `긴 승인 이름 ${"가".repeat(80)}`,
              proposal: {
                id: "fixture-proposal",
                automationId: "fixture-automation",
                proposalType: "records",
                status: "pending",
                expectedRevision: 1,
                expectedMemoryVersion: 1,
                expectedSchemaVersion: 1,
                operations: [],
                preview: {
                  summary: `긴 변경 요약 ${"나".repeat(120)}`,
                  promptImpact: `다음 실행 영향 ${"다".repeat(120)}`,
                  before: [],
                  after: [],
                  warnings: [],
                },
                source: "user",
                evidenceIds: [],
                proposedById: "fixture-owner",
                createdAt: "2026-07-30T00:00:00.000Z",
                expiresAt: "2026-07-31T00:00:00.000Z",
              },
            }],
          }),
        });
      });

      await page.goto("/");
      await expect(page.getByText("자동화 상태를 불러오는 중입니다")).toBeHidden();
      const nav = page.getByRole("navigation", { name: "제품 주요 화면" });
      const navBox = await nav.boundingBox();
      expect(navBox).not.toBeNull();
      expect(Math.abs((navBox!.y + navBox!.height) - viewport.height)).toBeLessThanOrEqual(1);
      await page.getByRole("button", { name: "승인·주의 작업", exact: true }).click();
      await expect(page.getByTestId("approval-loading")).toBeVisible();
      await expect.poll(() => Boolean(releaseApproval)).toBe(true);
      releaseApproval?.();
      await expect(page.getByTestId("approval-error")).toBeVisible();

      approvalMode = "empty";
      await page.getByRole("button", { name: "다시 시도" }).click();
      await expect(page.getByTestId("approval-empty")).toBeVisible();

      approvalMode = "populated";
      await page.reload();
      await expect(page.getByText("자동화 상태를 불러오는 중입니다")).toBeHidden();
      await page.getByRole("button", { name: /승인·주의 작업/ }).click();
      await expect(page.getByTestId("approval-populated")).toBeVisible();
      const approvalTrigger = page.getByRole("button", { name: "전후 diff와 승인 열기" });
      await approvalTrigger.focus();
      await approvalTrigger.click();
      const approvalSheet = page.getByTestId("approval-diff-sheet");
      await expect(approvalSheet).toHaveAttribute("aria-modal", "true");
      await expect(approvalSheet.getByRole("button", { name: /닫기/ })).toBeFocused();
      expect(await page.locator("body > [inert]").count()).toBeGreaterThan(0);
      await page.keyboard.press("Shift+Tab");
      expect(await approvalSheet.evaluate((dialog) => dialog.contains(document.activeElement))).toBe(true);
      await page.keyboard.press("Tab");
      expect(await approvalSheet.evaluate((dialog) => dialog.contains(document.activeElement))).toBe(true);
      await page.keyboard.press("Escape");
      await expect(approvalSheet).toBeHidden();
      await expect(approvalTrigger).toBeFocused();

      const name = automationName(`Mobile discovery ${viewport.label}`);
      await createAutomation(page, name);
      const completedRunResponse = page.waitForResponse((response) => (
        response.request().method() === "POST"
        && /\/api\/automations\/[^/]+\/runs$/.test(new URL(response.url()).pathname)
      ), { timeout: 30_000 });
      const manualRunButton = page.getByTestId("manual-run-button");
      await manualRunButton.focus();
      await expect(manualRunButton).toBeFocused();
      await page.keyboard.press("Enter");
      const runResponse = await completedRunResponse;
      const exact = await runResponse.json() as { id: string; artifact?: { id: string } };
      expect(runResponse.ok(), JSON.stringify(exact)).toBe(true);
      expect(exact.artifact?.id).toBeTruthy();
      await page.evaluate(() => window.dispatchEvent(new Event("online")));
      await expect(page.getByTestId("new-artifact-notice")).toContainText("새 보고서");
      await expect(page.getByRole("button", { name: "리포트", exact: true })).toHaveAttribute("aria-describedby", "nav-badge-description-reports");
      await page.getByRole("button", { name: "새 보고서 열기" }).click();
      await expect(page.getByTestId("result-selection-context")).toContainText(exact.id);
      await expect(page.getByTestId("new-artifact-notice")).toBeHidden();

      await page.getByTestId("memory-quick-action").click();
      await expect(page.getByRole("tab", { name: "메모리" })).toHaveAttribute("aria-selected", "true");
      await expect(page.getByTestId("memory-update-focus")).toBeFocused();
      const quickCreate = page.locator("form.memory-ui-quick-create");
      await quickCreate.locator('input[name="namespace"]').fill("mobile");
      await quickCreate.locator('input[name="recordType"]').fill("note");
      await quickCreate.locator('input[name="label"]').fill(`Viewport ${viewport.label}`);
      await quickCreate.locator('input[name="value"]').fill("focus-only quick action");
      const memoryPreviewTrigger = page.getByTestId("memory-update-focus");
      await memoryPreviewTrigger.click();
      const memorySheet = page.getByTestId("server-proposal-preview");
      await expect(memorySheet).toHaveAttribute("aria-modal", "true");
      await page.keyboard.press("Escape");
      await expect(memorySheet).toBeHidden();
      await expect(memoryPreviewTrigger).toBeFocused();

      const touchTargets = page.locator([
        ".product-navigation button",
        ".memory-quick-action",
        ".detail-tabs button",
        "[data-testid=memory-update-focus]",
      ].join(","));
      const undersized = await touchTargets.evaluateAll((elements) => elements.flatMap((element) => {
        const box = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        if (style.display === "none" || style.visibility === "hidden" || !box.width || !box.height) return [];
        return box.width + 0.5 < 44 || box.height + 0.5 < 44
          ? [`${element.tagName}.${element.className}:${box.width}x${box.height}`]
          : [];
      }));
      expect(undersized).toEqual([]);
      expect(await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      )).toBeLessThanOrEqual(1);
      const accessibility = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();
      expect(accessibility.violations).toEqual([]);
      await page.screenshot({
        path: testInfo.outputPath(`mobile-${viewport.label}-memory.png`),
        fullPage: true,
      });
    });
  }

  test("선언형 메모리 UI에서 5→7 preview·cancel·approve와 후속 lineage를 검증한다", async ({ page }, testInfo) => {
    if (testInfo.project.name === "mobile-chromium") {
      await page.setViewportSize({ width: 360, height: 800 });
    }
    await page.goto("/");
    await expect(page.getByText("자동화 상태를 불러오는 중입니다")).toBeHidden();
    const name = automationName(`V05 Portfolio ${testInfo.project.name}`);
    const createdResponse = await page.request.post("/api/automations", {
      data: {
        name,
        description: "V05 declarative memory UI",
        scheduleKind: "daily",
        weekdays: [],
        time: "09:00",
        timezone: "Asia/Seoul",
        holidayPolicy: "run",
        holidays: [],
        scheduleTriggers: [{
          label: "V05 daily",
          scheduleKind: "daily",
          weekdays: [],
          time: "09:00",
          timezone: "Asia/Seoul",
          holidayPolicy: "run",
          holidays: [],
          missedRunPolicy: "run_once",
          contextVariables: { phase: "v05-e2e" },
        }],
        model: "gpt-4.1-mini",
        outputTemplate: "briefing",
        initialPromptInstruction: "현재 보유와 승인된 변경만 사용하세요.",
        initialOutputInstruction: "구조화 결과를 반환하세요.",
        initialMemoryRecords: [{
          namespace: "portfolio",
          recordType: "position",
          key: "example-krw-primary",
          label: "EXAMPLE 현재 보유",
          value: { symbol: "EXAMPLE", market: "KR", quantity: 5, averageCost: 100, currency: "KRW", accountLabel: "기본" },
          managementState: "tracking",
          priority: 70,
          tags: ["position"],
        }],
        activate: true,
        domain: {
          kind: "predefined",
          packId: "portfolio-tracker",
          name: "포트폴리오 추적",
          memorySchemaMode: "json_schema",
          dataRequirements: ["portfolio_state", "market_context"],
        },
      },
    });
    const created = await createdResponse.json();
    expect(createdResponse.status(), JSON.stringify(created)).toBe(201);
    const sourceRunResponse = await page.request.post(`/api/automations/${created.automation.id}/runs`, {
      data: { variables: { market_context: "neutral" } },
    });
    expect(sourceRunResponse.status()).toBe(201);

    await page.reload();
    await expect(page.getByText("자동화 상태를 불러오는 중입니다")).toBeHidden();
    if (await page.locator("#selected-result-title").textContent() !== name) await page.getByText(name, { exact: true }).first().click();
    await page.getByRole("tab", { name: "메모리" }).click();
    await expect(page.getByRole("heading", { name: "현재 보유 현황" })).toBeVisible();
    await expect(page.getByRole("cell", { name: "EXAMPLE" })).toBeVisible();
    const tableRegion = page.getByRole("region", { name: "현재 보유 표", exact: true });
    await tableRegion.focus();
    await expect(tableRegion).toBeFocused();
    await expect(page.locator(".advanced-memory-editor")).not.toHaveAttribute("open", "");

    const row = page.getByRole("row").filter({ hasText: "EXAMPLE" }).first();
    await row.getByText("수량 직접 변경", { exact: true }).click();
    await row.getByLabel("새 수량").fill("6");
    await row.getByRole("button", { name: "변경 미리보기" }).click();
    await expect(page.getByTestId("memory-human-changes")).toContainText("5 → 6");
    await page.locator(".kernel-proposal-card").getByRole("button", { name: "거절" }).click();
    await expect(page.getByText("변경 제안을 거절했습니다.")).toBeVisible();

    const action = page.locator(".memory-ui-action").filter({ hasText: "매수·매도 기록" });
    const fillAction = async () => {
      await action.getByLabel("종목").fill("EXAMPLE");
      await action.getByLabel("시장").fill("KR");
      await action.getByLabel("구분").selectOption("buy");
      await action.getByLabel("수량").fill("2");
      await action.getByLabel("체결 단가").fill("130");
      await action.getByLabel("수수료").fill("1");
      await action.getByLabel("통화").fill("KRW");
      await action.getByLabel("계좌").fill("기본");
      await action.getByLabel("체결 시각").fill("2026-07-29T12:00");
    };
    await fillAction();
    const actionSubmit = action.getByRole("button", { name: "변경 미리보기" });
    await actionSubmit.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("memory-human-changes")).toContainText("5 → 7");
    await expect(page.getByTestId("memory-human-changes")).toContainText("100 → 108.714286");
    await expect(page.getByTestId("memory-application-boundary")).toContainText(/RunIntent.*v1.*v2/);
    await page.locator(".kernel-proposal-card").getByRole("button", { name: "거절" }).click();
    await expect(row).toContainText("5");

    if (testInfo.project.name === "mobile-chromium") {
      await page.setViewportSize({ width: 390, height: 844 });
    }
    await fillAction();
    await actionSubmit.click();
    await expect(page.getByTestId("memory-human-changes")).toContainText("5 → 7");
    await page.locator(".kernel-proposal-card").getByRole("button", { name: "승인하고 적용" }).click();
    await expect(page.getByText("승인한 변경을 새 메모리 버전으로 반영했습니다.")).toBeVisible();
    await expect(page.getByRole("row").filter({ hasText: "EXAMPLE" }).first()).toContainText("7");

    const scheduledFor = `2000-05-${testInfo.project.name === "mobile-chromium" ? "02" : "01"}T00:00:00.000Z`;
    const triggerRows = d1Rows(`SELECT trigger.id AS trigger_id, automation.id AS automation_id
      FROM automations AS automation JOIN automation_triggers AS trigger ON trigger.automation_id=automation.id
      WHERE automation.id='${sqlText(created.automation.id)}' AND trigger.is_compatibility_primary=1`);
    expect(triggerRows).toHaveLength(1);
    d1Rows(`UPDATE automation_triggers SET next_run_at='${scheduledFor}' WHERE id='${sqlText(String(triggerRows[0].trigger_id))}';
      UPDATE automations SET next_run_at='${scheduledFor}' WHERE id='${sqlText(created.automation.id)}'`);
    expect((await page.request.post("/internal/scheduler/dispatch")).ok()).toBe(true);
    expect((await page.request.post("/internal/executions/consume", { timeout: 60_000 })).ok()).toBe(true);
    const lineage = d1Rows(`SELECT id, memory_version, compiled_prompt FROM execution_runs
      WHERE automation_id='${sqlText(created.automation.id)}' AND scheduled_for='${scheduledFor}'`);
    expect(lineage).toHaveLength(1);
    expect(lineage[0].memory_version).toBe(2);
    expect(String(lineage[0].compiled_prompt)).toContain('"quantity":7');

    const genericName = automationName(`V05 Generic ${testInfo.project.name}`);
    const genericResponse = await page.request.post("/api/automations", { data: {
      name: genericName,
      description: "generic fallback",
      scheduleKind: "daily",
      weekdays: [],
      time: "10:00",
      timezone: "UTC",
      holidayPolicy: "run",
      holidays: [],
      scheduleTriggers: [{ label: "Generic", scheduleKind: "daily", weekdays: [], time: "10:00", timezone: "UTC", holidayPolicy: "run", holidays: [], missedRunPolicy: "run_once", contextVariables: {} }],
      model: "gpt-4.1-mini",
      outputTemplate: "briefing",
      initialPromptInstruction: "Use generic memory.",
      initialOutputInstruction: "Return structured output.",
      initialMemoryRecords: [{ namespace: "general", recordType: "note", key: "fallback", label: "Fallback note", value: { owner: "team", count: 1 }, managementState: "tracking", priority: 50, tags: [] }],
      domain: { kind: "generic", packId: "generic", name: "Generic", memorySchemaMode: "schemaless" },
      activate: true,
    } });
    expect(genericResponse.status(), await genericResponse.text()).toBe(201);
    await page.reload();
    await expect(page.getByText("자동화 상태를 불러오는 중입니다")).toBeHidden();
    await page.getByText(genericName, { exact: true }).first().click();
    await page.getByRole("tab", { name: "메모리" }).click();
    await expect(page.getByRole("heading", { name: "현재 메모리" })).toBeVisible();
    await expect(page.getByRole("cell", { name: "Fallback note" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    const accessibility = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    expect(accessibility.violations).toEqual([]);
  });

  test("키보드로 복수 일정 생성→reload→요일 edit를 직접 수행한다", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "desktop project only");
    await page.goto("/");
    await expect(page.getByText("자동화 상태를 불러오는 중입니다")).toBeHidden();
    const name = automationName("Keyboard Multi Schedule");
    const createButton = page.getByRole("button", { name: "새 자동화", exact: true });
    await createButton.focus();
    await page.keyboard.press("Enter");
    const nameInput = page.getByLabel("자동화 이름", { exact: true });
    await nameInput.focus();
    await page.keyboard.insertText(name);
    const promptInput = page.getByLabel("기본 프롬프트", { exact: true });
    await promptInput.focus();
    await page.keyboard.insertText("키보드 복수 일정의 범용 리포트를 작성하세요.");
    const addScheduleButton = page.getByRole("button", { name: "일정 추가" });
    await addScheduleButton.focus();
    await page.keyboard.press("Enter");
    const firstName = page.getByLabel("일정 1 이름");
    await firstName.focus();
    await page.keyboard.press("Control+A");
    await page.keyboard.insertText("키보드 서울");
    const secondName = page.getByLabel("일정 2 이름");
    await secondName.focus();
    await page.keyboard.press("Control+A");
    await page.keyboard.insertText("키보드 뉴욕");
    const secondTimezone = page.getByLabel("일정 2 시간대");
    await secondTimezone.focus();
    await page.keyboard.press("ArrowDown");
    await expect(secondTimezone).toHaveValue("America/New_York");
    const previewButton = page.getByTestId("preview-automation");
    await previewButton.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("schedule-trigger-preview-2")).toContainText("키보드 뉴욕");
    const saveButton = page.getByTestId("save-automation");
    await saveButton.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog")).toBeHidden();

    await page.reload();
    await expect(page.getByText("자동화 상태를 불러오는 중입니다")).toBeHidden();
    if (await page.locator("#selected-result-title").textContent() !== name) {
      const automationButton = page.getByRole("button").filter({ hasText: name }).first();
      await automationButton.focus();
      await page.keyboard.press("Enter");
      await expect(page.locator("#selected-result-title")).toHaveText(name);
    }
    const scheduleTab = page.getByRole("tab", { name: "일정", exact: true });
    await scheduleTab.focus();
    await page.keyboard.press("Enter");
    const keyboardForm = page.getByRole("form", { name: "키보드 뉴욕 일정 편집" });
    const scheduleKind = keyboardForm.getByLabel("키보드 뉴욕 반복 규칙");
    await scheduleKind.focus();
    await page.keyboard.press("ArrowDown");
    await expect(scheduleKind).toHaveValue("weekly");
    for (const day of ["월", "화", "수", "목"]) {
      const checkbox = keyboardForm.getByRole("checkbox", { name: day, exact: true });
      await checkbox.focus();
      await page.keyboard.press("Space");
      await expect(checkbox).not.toBeChecked();
    }
    await expect(keyboardForm.getByRole("checkbox", { name: "금", exact: true })).toBeChecked();
    const editName = keyboardForm.getByLabel("키보드 뉴욕 이름");
    await editName.focus();
    await page.keyboard.press("Control+A");
    await page.keyboard.insertText("키보드 뉴욕 금요일");
    const reason = keyboardForm.getByLabel("키보드 뉴욕 변경 이유");
    await reason.focus();
    await page.keyboard.press("Control+A");
    await page.keyboard.insertText("키보드 요일 보존");
    const schedulePreviewButton = keyboardForm.getByRole("button", { name: "변경 미리보기" });
    await schedulePreviewButton.focus();
    await page.keyboard.press("Enter");
    await expect(keyboardForm.getByRole("status", { name: "저장 전 일정 변경 미리보기" })).toBeVisible();
    const versionButton = keyboardForm.getByRole("button", { name: "미리 본 새 버전 저장" });
    await versionButton.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByText("새 일정 버전을 저장했습니다.")).toBeVisible();

    await page.reload();
    await expect(page.getByText("자동화 상태를 불러오는 중입니다")).toBeHidden();
    if (await page.locator("#selected-result-title").textContent() !== name) {
      await page.getByText(name, { exact: true }).first().click();
    }
    await page.getByRole("tab", { name: "일정", exact: true }).click();
    const reloadedKeyboardForm = page.getByRole("form", { name: "키보드 뉴욕 금요일 일정 편집" });
    await expect(reloadedKeyboardForm.getByLabel("키보드 뉴욕 금요일 반복 규칙")).toHaveValue("weekly");
    await expect(reloadedKeyboardForm.getByRole("checkbox", { name: "금", exact: true })).toBeChecked();
    await expect(reloadedKeyboardForm.getByRole("checkbox", { name: "월", exact: true })).not.toBeChecked();
  });

  test("키보드로 생성 모달을 닫고 이전 포커스로 복귀한다", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "desktop project only");
    await page.goto("/");
    await expect(page.getByText("자동화 상태를 불러오는 중입니다")).toBeHidden();
    const createButton = page.getByRole("button", { name: "새 자동화", exact: true });
    await createButton.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(createButton).toBeFocused();
  });

  test("등록된 Evidence adapter를 키보드와 모바일에서 선택해 preview한다", async ({
    page,
  }, testInfo) => {
    await page.goto("/");
    await expect(page.getByText("자동화 상태를 불러오는 중입니다")).toBeHidden();
    const createButton = page.getByRole("button", { name: "새 자동화", exact: true });
    await createButton.focus();
    await page.keyboard.press("Enter");
    await page.getByLabel("자동화 이름", { exact: true }).fill(automationName("Registry UI"));
    await page.getByLabel("기본 프롬프트", { exact: true }).fill("등록된 범용 근거 adapter로 실행 컨텍스트를 확인하세요.");

    const domainKind = page.getByLabel("도메인 형태");
    await domainKind.focus();
    await page.keyboard.press("ArrowDown");
    await expect(domainKind).toHaveValue("user_defined");
    const adapters = page.getByRole("region", { name: "등록된 Evidence adapters" });
    await expect(adapters).toContainText("runtime_variables");
    await expect(adapters).toContainText("trusted_server_only");
    await expect(adapters).toContainText("기본 버전");
    const addRuntimeRequirement = adapters.getByRole("button", {
      name: /runtime_variables .* 근거 요구사항 추가/,
    });
    await addRuntimeRequirement.focus();
    await page.keyboard.press("Enter");
    const requirementsJson = page.getByLabel("근거 요구사항 JSON");
    await expect(requirementsJson).toContainText("runtime_variables");
    const requirements = JSON.parse(await requirementsJson.inputValue());
    expect(requirements).toHaveLength(1);
    expect(requirements[0]).toMatchObject({
      adapterId: "runtime_variables",
      required: true,
      trustTier: "primary",
      config: {},
    });
    expect(requirements[0].adapterVersion).toBeTruthy();

    const qualityPolicyEditor = page.getByLabel("Evidence quality policy JSON");
    await qualityPolicyEditor.focus();
    const qualityPolicy = JSON.parse(await qualityPolicyEditor.inputValue());
    qualityPolicy.policyVersion = "v04-e2e-preview-v1";
    qualityPolicy.actions.missingRequired = "data_insufficient";
    await qualityPolicyEditor.fill(JSON.stringify(qualityPolicy, null, 2));
    await expect(qualityPolicyEditor).toContainText("v04-e2e-preview-v1");

    const previewButton = page.getByTestId("preview-automation");
    await previewButton.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("automation-preview")).toBeVisible();
    if (testInfo.project.name === "mobile-chromium") {
      expect(await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      )).toBeLessThanOrEqual(1);
    }
    const accessibility = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(accessibility.violations).toEqual([]);
  });

  test("전체 E2E 완료 후 D1 primary projection을 직접 검증한다", async ({}, testInfo) => {
    test.skip(testInfo.project.name !== "mobile-chromium", "final mobile-project assertion only");
    const primaryRows = d1Rows(
      `WITH latest AS (
         SELECT id FROM automations WHERE name LIKE '${sqlText("Six Schedule")}%'
         ORDER BY created_at DESC LIMIT 1
       )
       SELECT automation.time AS automation_time, automation.timezone AS automation_timezone,
              automation.weekdays_json AS automation_weekdays_json,
              automation.next_run_at AS automation_next_run_at,
              trigger.is_compatibility_primary, trigger.next_run_at AS trigger_next_run_at,
              version.version, version.time AS version_time, version.timezone AS version_timezone,
              version.weekdays_json AS version_weekdays_json,
              (SELECT COUNT(*) FROM automation_triggers AS schedules
               WHERE schedules.automation_id=automation.id AND schedules.trigger_type='schedule') AS schedule_count
       FROM latest
       JOIN automations AS automation ON automation.id=latest.id
       JOIN automation_triggers AS trigger
         ON trigger.automation_id=automation.id AND trigger.is_compatibility_primary=1
       JOIN schedule_trigger_definition_versions AS version ON version.id=trigger.active_version_id`,
    );
    expect(primaryRows).toHaveLength(1);
    expect(primaryRows[0]).toMatchObject({
      automation_time: "08:45",
      version_time: "08:45",
      automation_timezone: "Asia/Seoul",
      version_timezone: "Asia/Seoul",
      automation_weekdays_json: "[5]",
      version_weekdays_json: "[5]",
      version: 2,
      is_compatibility_primary: 1,
      schedule_count: 6,
    });
    expect(primaryRows[0].automation_next_run_at).toBe(primaryRows[0].trigger_next_run_at);
  });

  test("evidence quality data-insufficient is distinct on desktop and mobile", async ({
    page,
  }, testInfo) => {
    test.setTimeout(90_000);
    await page.goto("/");
    const adaptersResponse = await page.request.get("/api/evidence-adapters");
    expect(adaptersResponse.ok()).toBe(true);
    const adapters = (await adaptersResponse.json()).evidenceAdapters as Array<{
      id: string;
      version: string;
    }>;
    const publicHttp = adapters.find((adapter) => adapter.id === "public_http");
    expect(publicHttp).toBeTruthy();
    const name = automationName(`V04 Quality ${testInfo.project.name}`);
    const created = await page.request.post("/api/automations", {
      data: {
        name,
        description: "E2E evidence quality blocked outcome",
        scheduleKind: "weekdays",
        weekdays: [1, 2, 3, 4, 5],
        time: "09:00",
        timezone: "Asia/Seoul",
        holidayPolicy: "skip",
        holidays: [],
        scheduleTriggers: [{
          label: "Quality schedule",
          scheduleKind: "weekdays",
          weekdays: [1, 2, 3, 4, 5],
          time: "09:00",
          timezone: "Asia/Seoul",
          holidayPolicy: "skip",
          holidays: [],
          missedRunPolicy: "run_once",
          contextVariables: {},
        }],
        model: "gpt-4.1-mini",
        outputTemplate: "briefing",
        initialPromptInstruction: "Create a generic report only with sufficient evidence.",
        initialOutputInstruction: "Return a structured generic result.",
        initialMemoryRecords: [{
          namespace: "general",
          recordType: "note",
          key: "report-history-seed",
          label: "Initial report history",
          value: { phase: "initial" },
          managementState: "tracking",
          priority: 50,
          tags: [],
        }],
        activate: true,
        domain: {
          kind: "user_defined",
          packId: "generic",
          name: "V04 E2E domain",
          memorySchemaMode: "schemaless",
          dataRequirements: ["required_external_evidence"],
          evidenceRequirements: [{
            id: "e2e-required-unavailable",
            adapterId: publicHttp?.id,
            adapterVersion: publicHttp?.version,
            title: "E2E unavailable evidence",
            required: true,
            trustTier: "trusted",
            maxAgeMinutes: 60,
            query: "unavailable evidence",
            config: { url: "https://evidence-quality.invalid/e2e.json" },
          }],
          evidenceQualityPolicy: {
            contractVersion: "1.0",
            policyVersion: "v04-e2e-data-insufficient-v1",
            defaultMaxAgeMinutes: 60,
            actions: {
              missingRequired: "data_insufficient",
              failedRequired: "data_insufficient",
              staleRequired: "data_insufficient",
              unknownFreshness: "data_insufficient",
              adapterRefMismatch: "fail",
            },
          },
          validationRules: [],
          feedbackMappings: [],
        },
      },
    });
    const workspace = await created.json();
    expect(created.status(), JSON.stringify(workspace)).toBe(201);
    const runResponse = await page.request.post(`/api/automations/${workspace.automation.id}/runs`, {
      data: { variables: { phase: "e2e-quality" } },
      timeout: 30_000,
    });
    const run = await runResponse.json();
    expect(runResponse.status(), JSON.stringify(run)).toBe(201);
    expect(run.status).toBe("review_required");
    expect(run.provider).toBeUndefined();
    expect(run.model).toBeUndefined();

    await page.reload();
    await expect(page.locator("#selected-result-title")).toBeVisible();
    if (await page.locator("#selected-result-title").textContent() !== name) {
      await page.getByText(name, { exact: true }).first().click();
    }
    const banner = page.getByTestId("evidence-quality-banner");
    await expect(banner).toBeVisible();
    await expect(banner).toContainText("Evidence data is insufficient");
    await expect(banner).toContainText("v04-e2e-data-insufficient-v1");
    await expect(page.getByRole("article", { name: "Data-insufficient artifact" })).toBeVisible();
    if (testInfo.project.name === "mobile-chromium") {
      expect(await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      )).toBeLessThanOrEqual(1);
    }
    const accessibility = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(accessibility.violations).toEqual([]);

    let qualityWorkspace = await (await page.request.get(
      `/api/automations/${workspace.automation.id}`,
    )).json();
    const runtimeVariables = adapters.find((adapter) => adapter.id === "runtime_variables");
    expect(runtimeVariables).toBeTruthy();
    const previewPolicy = async (input: {
      policyVersion: string;
      requirement: Record<string, unknown>;
      action: "fail" | "data_insufficient";
    }) => {
      const preview = await page.request.post(`/api/automations/${workspace.automation.id}/domain`, {
        data: {
          expectedRevision: qualityWorkspace.automation.revision,
          expectedMemoryVersion: qualityWorkspace.automation.memoryVersion,
          expectedSchemaVersion: qualityWorkspace.automation.memorySchemaVersion,
          kind: "user_defined",
          packId: "generic",
          name: qualityWorkspace.domainDefinition.name,
          description: qualityWorkspace.domainDefinition.description,
          memorySchemaMode: qualityWorkspace.memorySchema.mode,
          memorySchema: qualityWorkspace.memorySchema.schema,
          reportSchema: qualityWorkspace.domainDefinition.reportSchema,
          promptFragment: qualityWorkspace.domainDefinition.promptFragment,
          dataRequirements: ["required_evidence"],
          evidenceRequirements: [input.requirement],
          evidenceQualityPolicy: {
            contractVersion: "1.0",
            policyVersion: input.policyVersion,
            defaultMaxAgeMinutes: 60,
            actions: {
              missingRequired: input.action,
              failedRequired: input.action,
              staleRequired: input.action,
              unknownFreshness: input.action,
              adapterRefMismatch: "fail",
            },
          },
          validationRules: qualityWorkspace.domainDefinition.validationRules,
          migrationOperations: [],
          changeReason: `E2E policy ${input.policyVersion}`,
        },
      });
      const proposal = await preview.json();
      expect(preview.status(), JSON.stringify(proposal)).toBe(201);
      const approval = await page.request.post(
        `/api/automations/${workspace.automation.id}/memory-mutations/${proposal.id}/approve`,
      );
      expect(approval.status(), await approval.text()).toBe(200);
      qualityWorkspace = await (await page.request.get(
        `/api/automations/${workspace.automation.id}`,
      )).json();
    };

    await previewPolicy({
      policyVersion: "v04-e2e-pass-v2",
      action: "fail",
      requirement: {
        id: "e2e-runtime-evidence",
        adapterId: runtimeVariables?.id,
        adapterVersion: runtimeVariables?.version,
        title: "E2E runtime evidence",
        required: true,
        trustTier: "primary",
        query: "runtime",
        config: {},
      },
    });
    const successfulResponse = await page.request.post(
      `/api/automations/${workspace.automation.id}/runs`,
      { data: { variables: { phase: "e2e-success-before-fail" } } },
    );
    const successfulRun = await successfulResponse.json();
    expect(successfulResponse.status(), JSON.stringify(successfulRun)).toBe(201);
    expect(successfulRun.status).toBe("succeeded");
    const priorHeadline = successfulRun.artifact.structuredResult.headline as string;
    const priorArtifact = await (await page.request.get(
      `/api/runs/${successfulRun.id}/artifact`,
    )).json();

    const historyRecord = qualityWorkspace.memoryRecords[0];
    const historicalLabel = `Historical report ${Date.now()}`;
    const historyMemoryPreview = await page.request.post(
      `/api/automations/${workspace.automation.id}/memory-mutations/preview`,
      {
        data: {
          expectedRevision: qualityWorkspace.automation.revision,
          expectedMemoryVersion: qualityWorkspace.automation.memoryVersion,
          expectedSchemaVersion: qualityWorkspace.automation.memorySchemaVersion,
          operations: [{
            operation: "replace",
            recordId: historyRecord.id,
            namespace: historyRecord.namespace,
            recordType: historyRecord.recordType,
            key: historyRecord.key,
            label: historicalLabel,
            value: historyRecord.value,
            managementState: historyRecord.managementState,
            managementNote: historyRecord.managementNote,
            priority: historyRecord.priority,
            reason: "Create distinct immutable report history lineage",
          }],
        },
      },
    );
    const historyProposal = await historyMemoryPreview.json();
    expect(historyMemoryPreview.status(), JSON.stringify(historyProposal)).toBe(201);
    const historyApproval = await page.request.post(
      `/api/automations/${workspace.automation.id}/memory-mutations/${historyProposal.id}/approve`,
    );
    expect(historyApproval.status(), await historyApproval.text()).toBe(200);
    qualityWorkspace = await (await page.request.get(
      `/api/automations/${workspace.automation.id}`,
    )).json();
    const latestSuccessResponse = await page.request.post(
      `/api/automations/${workspace.automation.id}/runs`,
      { data: { variables: { phase: "e2e-success-after-memory-change" } } },
    );
    const latestSuccessRun = await latestSuccessResponse.json();
    expect(latestSuccessResponse.status(), JSON.stringify(latestSuccessRun)).toBe(201);
    expect(latestSuccessRun.status).toBe("succeeded");
    const latestArtifact = await (await page.request.get(
      `/api/runs/${latestSuccessRun.id}/artifact`,
    )).json();
    expect(latestArtifact.provenance.memory.snapshotId).not.toBe(
      priorArtifact.provenance.memory.snapshotId,
    );
    expect(latestArtifact.provenance.evidence.snapshotId).not.toBe(
      priorArtifact.provenance.evidence.snapshotId,
    );

    await page.reload();
    await expect(page.locator("#selected-result-title")).toBeVisible();
    if (await page.locator("#selected-result-title").textContent() !== name) {
      await page.getByText(name, { exact: true }).first().click();
    }
    await page.locator("#detail-tab-runs").click();
    const priorRunButton = page.getByTestId(`open-run-${successfulRun.id}`);
    await priorRunButton.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("artifact-provenance")).toContainText(
      priorArtifact.provenance.memory.snapshotId,
    );
    await expect(page.getByTestId("artifact-provenance")).toContainText(
      priorArtifact.provenance.evidence.snapshotId,
    );
    await expect(page.getByTestId("artifact-provenance")).toContainText(
      priorArtifact.provenance.prompt.id,
    );
    await expect(page.getByTestId("artifact-provenance")).toContainText(
      priorArtifact.provenance.trigger.label,
    );
    await expect(page.getByTestId("artifact-provenance")).toContainText(
      priorArtifact.provenance.dataCapturedAt,
    );
    await expect(page.locator(".result-document")).toContainText(priorHeadline);
    await expect(page.getByTestId("domain-data-report")).toBeVisible();
    await expect(page.getByTestId("artifact-evidence")).toContainText(
      priorArtifact.structuredResult.sources[0].evidenceId,
    );
    await expect(page.getByTestId("artifact-evidence")).toContainText(
      priorArtifact.evidenceItems[0].capturedAt,
    );
    await expect(page.getByTestId("artifact-evidence")).toContainText(
      priorArtifact.evidenceItems[0].fetchStatus,
    );
    await expect(page.getByTestId("artifact-evidence")).toContainText(
      priorArtifact.evidenceItems[0].freshness,
    );

    const priorRawArtifact = await (await page.request.get(
      `/api/runs/${successfulRun.id}/artifact?includeRaw=1`,
    )).json();
    const latestRawArtifact = await (await page.request.get(
      `/api/runs/${latestSuccessRun.id}/artifact?includeRaw=1`,
    )).json();
    expect(typeof priorRawArtifact.rawOutput).toBe("string");
    expect(typeof latestRawArtifact.rawOutput).toBe("string");
    expect(priorRawArtifact.rawOutput).not.toBe(latestRawArtifact.rawOutput);

    let releasePriorRaw = () => {};
    let markPriorRawSeen = () => {};
    let markPriorRawSettled = () => {};
    const priorRawRelease = new Promise<void>((resolve) => { releasePriorRaw = resolve; });
    const priorRawSeen = new Promise<void>((resolve) => { markPriorRawSeen = resolve; });
    const priorRawSettled = new Promise<void>((resolve) => { markPriorRawSettled = resolve; });
    let latestRawAttempts = 0;
    await page.route("**/api/runs/**/artifact?includeRaw=1", async (route) => {
      const pathname = new URL(route.request().url()).pathname;
      if (pathname === `/api/runs/${successfulRun.id}/artifact`) {
        const response = await route.fetch();
        markPriorRawSeen();
        await priorRawRelease;
        await route.fulfill({ response });
        markPriorRawSettled();
        return;
      }
      if (pathname === `/api/runs/${latestSuccessRun.id}/artifact`) {
        latestRawAttempts += 1;
        if (latestRawAttempts === 1) {
          await route.fulfill({
            status: 503,
            contentType: "application/json",
            body: JSON.stringify({
              error: {
                code: "E2E_RAW_RETRY",
                message: "Deterministic raw retry fixture",
                retryable: true,
                requestId: "e2e-raw-retry",
              },
            }),
          });
          return;
        }
      }
      await route.continue();
    });

    const priorDisclosure = page.locator("details.result-detail-disclosure");
    await priorDisclosure.locator("summary").click();
    await priorRawSeen;
    await page.locator("#detail-tab-runs").click();
    await page.getByTestId(`open-run-${latestSuccessRun.id}`).click();
    const latestDisclosure = page.locator("details.result-detail-disclosure");
    await latestDisclosure.locator("summary").click();
    await expect(latestDisclosure.locator("pre")).toHaveText("원본을 불러오지 못했습니다.");
    await latestDisclosure.locator("summary").click();
    await latestDisclosure.locator("summary").click();
    await expect(latestDisclosure.locator("pre")).toContainText(historicalLabel);
    expect(await latestDisclosure.locator("pre").textContent()).toBe(latestRawArtifact.rawOutput);
    releasePriorRaw();
    await priorRawSettled;
    expect(await latestDisclosure.locator("pre").textContent()).toBe(latestRawArtifact.rawOutput);
    expect(await latestDisclosure.locator("pre").textContent()).not.toBe(priorRawArtifact.rawOutput);
    await page.unroute("**/api/runs/**/artifact?includeRaw=1");

    await page.locator("#detail-tab-runs").click();
    await page.getByTestId(`open-run-${latestSuccessRun.id}`).click();
    await expect(page.getByTestId("artifact-provenance")).toContainText(
      latestArtifact.provenance.memory.snapshotId,
    );
    await expect(page.getByTestId("artifact-provenance")).toContainText(
      latestArtifact.provenance.evidence.snapshotId,
    );
    await expect(page.locator(".result-document")).toContainText(historicalLabel);
    await page.getByTestId("domain-data-report").focus();
    await expect(page.getByTestId("domain-data-report")).toBeFocused();
    expect(await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )).toBeLessThanOrEqual(1);
    const historyAccessibility = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(historyAccessibility.violations).toEqual([]);

    await previewPolicy({
      policyVersion: "v04-e2e-data-insufficient-v3",
      action: "data_insufficient",
      requirement: {
        id: "e2e-required-insufficient-after-success",
        adapterId: publicHttp?.id,
        adapterVersion: publicHttp?.version,
        title: "E2E insufficient evidence after success",
        required: true,
        trustTier: "trusted",
        maxAgeMinutes: 60,
        query: "insufficient evidence after success",
        config: { url: "https://evidence-quality.invalid/e2e-insufficient-after-success.json" },
      },
    });
    const insufficientAfterSuccessResponse = await page.request.post(
      `/api/automations/${workspace.automation.id}/runs`,
      { data: { variables: { phase: "e2e-policy-insufficient-after-success" } }, timeout: 30_000 },
    );
    const insufficientAfterSuccessRun = await insufficientAfterSuccessResponse.json();
    expect(
      insufficientAfterSuccessResponse.status(),
      JSON.stringify(insufficientAfterSuccessRun),
    ).toBe(201);
    expect(insufficientAfterSuccessRun.status).toBe("review_required");

    await page.reload();
    await expect(page.locator("#selected-result-title")).toBeVisible();
    if (await page.locator("#selected-result-title").textContent() !== name) {
      await page.getByText(name, { exact: true }).first().click();
    }
    await expect(banner).toBeVisible();
    await expect(banner).toContainText("Evidence data is insufficient");
    await expect(banner).toContainText("REQUIRED_EVIDENCE_FAILED");
    await expect(banner).toContainText("v04-e2e-data-insufficient-v3");
    await expect(page.getByRole("article", { name: "Data-insufficient artifact" })).toBeVisible();
    await expect(page.locator(".result-layout")).toHaveCount(0);
    await expect(page.locator(".result-document").filter({ hasText: priorHeadline })).toHaveCount(0);
    expect(await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )).toBeLessThanOrEqual(1);
    const insufficientAfterSuccessAccessibility = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(insufficientAfterSuccessAccessibility.violations).toEqual([]);

    await previewPolicy({
      policyVersion: "v04-e2e-fail-v4",
      action: "fail",
      requirement: {
        id: "e2e-required-failure",
        adapterId: publicHttp?.id,
        adapterVersion: publicHttp?.version,
        title: "E2E failed evidence",
        required: true,
        trustTier: "trusted",
        maxAgeMinutes: 60,
        query: "failed evidence",
        config: { url: "https://evidence-quality.invalid/e2e-fail.json" },
      },
    });
    const failedResponse = await page.request.post(
      `/api/automations/${workspace.automation.id}/runs`,
      { data: { variables: { phase: "e2e-policy-fail" } }, timeout: 30_000 },
    );
    const failedRun = await failedResponse.json();
    expect(failedResponse.status(), JSON.stringify(failedRun)).toBe(201);
    expect(failedRun.status).toBe("failed");
    expect(failedRun.artifact).toBeUndefined();

    await page.reload();
    await expect(page.locator("#selected-result-title")).toBeVisible();
    if (await page.locator("#selected-result-title").textContent() !== name) {
      await page.getByText(name, { exact: true }).first().click();
    }
    await expect(banner).toBeVisible();
    await expect(banner).toContainText("Evidence quality gate failed");
    await expect(banner).toContainText("REQUIRED_EVIDENCE_FAILED");
    await expect(banner).toContainText("v04-e2e-fail-v4");
    await expect(page.getByRole("article", { name: "구조화된 실행 결과" })).toHaveCount(0);
    await expect(page.getByRole("article", { name: "Data-insufficient artifact" })).toHaveCount(0);
    await expect(page.locator(".result-layout")).toHaveCount(0);
    await expect(page.locator(".result-document").filter({ hasText: priorHeadline })).toHaveCount(0);
    expect(await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )).toBeLessThanOrEqual(1);
    const failedAccessibility = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(failedAccessibility.violations).toEqual([]);
  });
});
