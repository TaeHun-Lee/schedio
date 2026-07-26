import AxeBuilder from "@axe-core/playwright";
import {
  expect,
  test,
  type Page,
} from "@playwright/test";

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

  test("모바일 한 열 흐름, 상태 확인 시트와 허용된 캘린더 스크롤", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== "mobile-chromium", "mobile project only");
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
});
