import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  listDomainPacks,
  resolveDomainPack,
  validateDomainPackScheduleTemplates,
} from "../lib/domainRegistry.ts";
import { validateScheduleDefinition } from "../lib/schedule.ts";

const validTemplate = [{
  id: "morning",
  version: "1.0.0",
  label: "Morning report",
  scheduleTriggers: [{
    label: "Morning",
    scheduleKind: "weekdays",
    weekdays: [1, 2, 3, 4, 5],
    time: "08:00",
    timezone: "Asia/Seoul",
    holidayPolicy: "run",
    holidays: [],
    missedRunPolicy: "run_once",
    contextVariables: { reportWindow: "morning" },
  }],
}];

test("Pack schedule suggestions are bounded, canonical, immutable registry metadata", () => {
  const first = validateDomainPackScheduleTemplates(validTemplate);
  const repeated = validateDomainPackScheduleTemplates(structuredClone(validTemplate));
  const drifted = validateDomainPackScheduleTemplates([{ ...validTemplate[0], version: "1.0.1" }]);
  assert.match(first[0].templateDigest ?? "", /^sha256:[a-f0-9]{64}$/);
  assert.equal(first[0].templateDigest, repeated[0].templateDigest);
  assert.notEqual(first[0].templateDigest, drifted[0].templateDigest);

  const portfolio = listDomainPacks().find((pack) => pack.id === "portfolio-tracker");
  assert.deepEqual(portfolio?.scheduleTemplates?.map((template) => [template.id, template.scheduleTriggers.length]), [
    ["kr-market-sessions", 3],
    ["us-market-sessions", 3],
    ["us-open-plus-30", 1],
  ]);
  assert.ok(portfolio?.scheduleTemplates?.every((template) => /^sha256:[a-f0-9]{64}$/.test(template.templateDigest ?? "")));

  const projected = portfolio?.scheduleTemplates?.[0];
  assert.ok(projected);
  projected.scheduleTriggers[0].label = "mutated client copy";
  assert.equal(
    listDomainPacks().find((pack) => pack.id === "portfolio-tracker")?.scheduleTemplates?.[0].scheduleTriggers[0].label,
    "한국 장 시작 전",
  );
  const registered = resolveDomainPack("portfolio-tracker").scheduleTemplates;
  assert.ok(Object.isFrozen(registered));
  assert.ok(Object.isFrozen(registered?.[0]));
  assert.ok(Object.isFrozen(registered?.[0].scheduleTriggers[0]));
});

test("Pack schedule suggestion validation rejects duplicate, executable-looking and unsafe shapes", () => {
  assert.throws(() => validateDomainPackScheduleTemplates([
    validTemplate[0],
    { ...validTemplate[0], version: "2.0.0" },
  ]), /duplicated/);
  assert.throws(() => validateDomainPackScheduleTemplates([{
    ...validTemplate[0],
    arbitraryCode: "return process.env",
  }]), /unknown property/);
  assert.throws(() => validateDomainPackScheduleTemplates([{
    ...validTemplate[0],
    scheduleTriggers: [{
      ...validTemplate[0].scheduleTriggers[0],
      contextVariables: { scheduledFor: "spoofed" },
    }],
  }]), /invalid key/);
  assert.throws(() => validateDomainPackScheduleTemplates([{
    ...validTemplate[0],
    scheduleTriggers: new Array(21).fill(validTemplate[0].scheduleTriggers[0]),
  }]), /1 to 20/);
});

test("an external exact calendar ref is only authoring metadata until runtime resolution", () => {
  const calendarRef = `calendar-provider/not-installed/1.0.0/sha256:${"a".repeat(64)}`;
  const accepted = validateDomainPackScheduleTemplates([{
    ...validTemplate[0],
    scheduleTriggers: [{ ...validTemplate[0].scheduleTriggers[0], calendarRef }],
  }]);
  assert.equal(accepted[0].scheduleTriggers[0].calendarRef, calendarRef);
  assert.throws(() => validateScheduleDefinition(accepted[0].scheduleTriggers[0]), /calendar/i);
});

test("Create UI exposes the exact six stages and copies templates into generic editable schedules only", async () => {
  const root = new URL("../", import.meta.url);
  const [ui, repository, types, css] = await Promise.all([
    readFile(new URL("components/CreateScheduleDialog.tsx", root), "utf8"),
    readFile(new URL("lib/server/schedioRepository.ts", root), "utf8"),
    readFile(new URL("types/domain.ts", root), "utf8"),
    readFile(new URL("app/globals.css", root), "utf8"),
  ]);
  const headings = [
    "목적과 도메인 템플릿 선택",
    "사용자 프롬프트와 리포트 형식",
    "복수 일정",
    "초기 메모리",
    "데이터·근거 요구사항 확인",
    "일정별 최종 실행 미리보기",
  ];
  let cursor = -1;
  for (const heading of headings) {
    const next = ui.indexOf(heading, cursor + 1);
    assert.ok(next > cursor, `${heading} must follow the previous creation stage in DOM source order`);
    cursor = next;
  }
  assert.match(ui, /template\.scheduleTriggers\.map\(\(trigger\) => structuredClone\(trigger\)\)/);
  assert.match(ui, /setDraft\(\(current\) => \(\{[\s\S]*scheduleTriggers,[\s\S]*scheduleKind: primary\.scheduleKind/);
  assert.match(ui, /setSelectedScheduleTemplateId\(""\);[\s\S]*setPreview\(undefined\)/);
  assert.match(ui, /<ol className="creation-step-rail" aria-label="자동화 생성 단계" tabIndex=\{0\}>/);
  assert.match(ui, /<select[\s\S]*aria-label="Pack 일정 템플릿"[\s\S]*onChange=\{\(event\) => applyScheduleTemplate\(event\.target\.value\)\}/);
  assert.match(css, /\.creation-step-rail \{[\s\S]*grid-template-columns: repeat\(6, minmax\(0, 1fr\)\)/);
  assert.match(css, /@media \(max-width: 760px\)[\s\S]*\.creation-step-rail \{[\s\S]*overflow-x: auto;[\s\S]*repeat\(6, minmax\(108px, 1fr\)\)/);
  assert.doesNotMatch(repository, /scheduleTemplateId|templateDigest/);
  assert.match(types, /Applying a template copies its generic[\s\S]*runtime never trusts[\s\S]*template identity/);
});
