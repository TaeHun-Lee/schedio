import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.describe("IT Trend exact Pack authoring fixture", () => {
  test("desktop and exact mobile viewports preview, save, and reload the trusted Pack without overflow", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByText("자동화 상태를 불러오는 중입니다")).toBeHidden();
    await page.getByRole("button", { name: "새 자동화", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "새 자동화 만들기" })).toBeVisible();

    await page.getByLabel("도메인 형태").selectOption("predefined");
    await page.getByLabel("생성 Domain Pack").selectOption("it-trend");
    await expect(page.getByLabel("생성 Domain Pack")).toHaveValue("it-trend");
    const automationName = `IT Trend fixture ${test.info().project.name} ${Date.now()}`;
    await page.getByLabel("자동화 이름", { exact: true }).fill(automationName);
    await page.getByLabel("기본 프롬프트").fill("Explain the exact deterministic Top 5 only.");
    await page.getByLabel("출력 지침").fill("Return the exact pinned report schema and sources.");

    const contract = page.getByTestId("selected-pack-contract");
    await contract.locator("summary").click();
    await expect(contract).toContainText('"id": "it-trend"');
    await expect(contract).toContainText('"version": "1.0.0"');
    await expect(contract).toContainText('"adapterId": "it_trend_rss"');
    await expect(contract).toContainText('"version": "it-trend-rss-v1"');
    await expect(contract).toContainText('"const": "it-trend-report-v1"');
    await expect(contract).toContainText("server-ranked pinned RSS items");

    await page.getByTestId("preview-automation").click();
    const preview = page.getByTestId("automation-preview");
    await expect(preview).toBeVisible();
    await expect(preview).toContainText("it_trend_rss@it-trend-rss-v1");
    await expect(preview).toContainText("1440분 이내");
    await page.getByTestId("save-automation").click();
    await expect(page.getByRole("dialog", { name: "새 자동화 만들기" })).toBeHidden();
    await page.reload();
    await expect(page.getByText(automationName, { exact: true }).first()).toBeVisible();

    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    const accessibility = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(accessibility.violations).toEqual([]);
  });
});
