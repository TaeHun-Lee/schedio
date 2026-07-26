import assert from "node:assert/strict";
import test from "node:test";
import { resolveDomainPack } from "../lib/domainRegistry.ts";
import {
  adaptGenericFeedback,
  applyDeclarativeFeedbackMapping,
  validateDeclarativeFeedbackMappings,
} from "../lib/feedbackContract.ts";
import {
  createMutationPreview,
  projectMemoryRecords,
  reduceMemory,
  validateDeclarativeRules,
  validateJsonSchema,
  validateSchemaDefinition,
} from "../lib/memoryKernel.ts";
import type {
  JsonSchema,
  MemoryMutationOperation,
  MemoryRecord,
} from "../types/domain.ts";

function apply(
  operations: MemoryMutationOperation[],
  schema?: JsonSchema,
  records: MemoryRecord[] = [],
) {
  let sequence = 0;
  return reduceMemory({
    automationId: "automation-generic",
    records,
    operations,
    schemaVersion: schema ? 2 : 1,
    schema,
    actorId: "tester@example.com",
    now: "2026-07-26T00:00:00.000Z",
    createId: () => `memory-${++sequence}`,
    source: "user",
  });
}

test("금융 포트폴리오 데이터도 전용 코어 타입 없이 범용 레코드로 저장한다", () => {
  const pack = resolveDomainPack("portfolio-tracker");
  const reduced = apply([{
    operation: "create",
    namespace: "my-assets",
    recordType: "transaction",
    key: "order-20260726-1",
    label: "첫 번째 매수",
    value: {
      symbol: "EXAMPLE",
      side: "buy",
      quantity: 12,
      price: 104.5,
    },
    managementState: "important",
    priority: 90,
  }], pack.memorySchema);

  assert.equal(reduced.records[0].recordType, "transaction");
  assert.equal(reduced.records[0].managementState, "important");
  assert.deepEqual(reduced.records[0].value, {
    symbol: "EXAMPLE",
    side: "buy",
    quantity: 12,
    price: 104.5,
  });
});

test("IT 동향의 도메인 상태와 Schedio 관리 상태를 분리한다", () => {
  const reduced = apply([{
    operation: "create",
    namespace: "radar",
    recordType: "topic",
    key: "edge-runtime",
    label: "Edge runtime",
    value: { domainState: "emerging", lastObservedAt: "2026-07-25" },
    managementState: "blocked",
    priority: 70,
  }]);

  assert.equal(reduced.records[0].managementState, "blocked");
  assert.equal((reduced.records[0].value as { domainState: string }).domainState, "emerging");
  assert.match(projectMemoryRecords(reduced.records), /radar\/topic/);
});

test("사용자 정의 설비 스키마를 표준 레코드 봉투에 적용한다", () => {
  const schema: JsonSchema = {
    type: "object",
    required: ["namespace", "recordType", "label", "value"],
    properties: {
      namespace: { const: "plant" },
      recordType: { const: "maintenance-observation" },
      label: { type: "string" },
      value: {
        type: "object",
        required: ["equipmentId", "measurement"],
        properties: {
          equipmentId: { type: "string", minLength: 1 },
          measurement: { type: "number", minimum: 0 },
        },
        additionalProperties: false,
      },
    },
    additionalProperties: false,
  };
  const reduced = apply([{
    operation: "create",
    namespace: "plant",
    recordType: "maintenance-observation",
    label: "Pump 12 vibration",
    value: { equipmentId: "pump-12", measurement: 7.4 },
  }], schema);
  assert.equal(reduced.records.length, 1);

  assert.throws(() => apply([{
    operation: "create",
    namespace: "plant",
    recordType: "maintenance-observation",
    label: "Broken input",
    value: { equipmentId: "pump-12", measurement: -1 },
  }], schema), /0 이상/);
});

test("스키마 없는 개인 연구 노트는 문자열과 임의 JSON을 함께 보존한다", () => {
  const reduced = apply([
    {
      operation: "create",
      namespace: "research",
      recordType: "note",
      label: "자유 메모",
      value: "아직 분류하지 않은 관찰",
    },
    {
      operation: "create",
      namespace: "research",
      recordType: "reference",
      label: "참고 자료",
      value: { title: "Paper", questions: ["재현 가능한가?", "후속 연구는?"] },
    },
  ]);
  assert.equal(reduced.records.length, 2);
  assert.equal(typeof reduced.records[0].value, "string");
  assert.deepEqual(reduced.records[1].value, {
    title: "Paper",
    questions: ["재현 가능한가?", "후속 연구는?"],
  });
});

test("사용자 정의 검증 규칙은 코드 실행 없이 오류와 경고를 판정한다", () => {
  const record = apply([{
    operation: "create",
    namespace: "lab",
    recordType: "sample",
    label: "Sample A",
    value: { owner: "team-a", tags: ["review"] },
  }]).records[0];
  const issues = validateDeclarativeRules(record, [
    {
      id: "owner-required",
      description: "담당자가 필요합니다.",
      severity: "error",
      jsonPointer: "/value/owner",
      operator: "required",
    },
    {
      id: "production-tag",
      description: "production 태그를 검토하세요.",
      severity: "warning",
      jsonPointer: "/value/tags",
      operator: "contains",
      value: "production",
    },
  ]);

  assert.deepEqual(issues.map((issue) => issue.ruleId), ["production-tag"]);
  assert.equal(issues[0].severity, "warning");
});

test("변경 미리보기는 원본을 훼손하지 않고 전후 상태와 프롬프트 영향을 만든다", () => {
  const initial = apply([{
    operation: "create",
    namespace: "general",
    recordType: "note",
    label: "검토 대상",
    value: "초기 값",
  }]).records;
  const updated = apply([{
    operation: "patch",
    recordId: initial[0].id,
    patch: [
      { op: "replace", path: "/value", value: "변경 값" },
      { op: "replace", path: "/managementState", value: "important" },
    ],
  }], undefined, initial).records;
  const preview = createMutationPreview(initial, updated);

  assert.equal(initial[0].value, "초기 값");
  assert.equal(updated[0].value, "변경 값");
  assert.match(preview.summary, /변경 1건/);
  assert.match(preview.promptImpact, /important/);
});

test("missing pinned packs fail closed and legacy fallback is explicit", () => {
  assert.throws(() => resolveDomainPack("not-installed"), /찾을 수 없습니다/);
  assert.equal(resolveDomainPack("not-installed", { allowLegacyFallback: true }).id, "generic");
  assert.deepEqual(validateJsonSchema("anything", undefined), []);
});

test("JSON Patch blocks prototype paths and protected envelope fields", () => {
  const initial = apply([{
    operation: "create",
    namespace: "security",
    recordType: "note",
    label: "Security test",
    value: { safe: true },
  }]).records;

  assert.throws(() => apply([{
    operation: "patch",
    recordId: initial[0].id,
    patch: [{ op: "add", path: "/value/__proto__/schedioPolluted", value: true }],
  }], undefined, initial), /JSON Pointer/);
  assert.equal((Object.prototype as Record<string, unknown>).schedioPolluted, undefined);

  assert.throws(() => apply([{
    operation: "patch",
    recordId: initial[0].id,
    patch: [{ op: "replace", path: "/provenance/actorId", value: "attacker" }],
  }], undefined, initial), /JSON Patch/);
});

test("JSON Patch enforces RFC 6902 existence and array index rules", () => {
  const initial = apply([{
    operation: "create",
    namespace: "security",
    recordType: "list",
    label: "List",
    value: { items: ["a"] },
  }]).records;

  assert.throws(() => apply([{
    operation: "patch",
    recordId: initial[0].id,
    patch: [{ op: "replace", path: "/value/missing", value: true }],
  }], undefined, initial), /경로/);
  assert.throws(() => apply([{
    operation: "patch",
    recordId: initial[0].id,
    patch: [{ op: "remove", path: "/value/items/-" }],
  }], undefined, initial), /배열/);
});

test("recursive, oversized, and unsafe-regex schemas are rejected before validation", () => {
  const recursiveSchema: JsonSchema = {
    type: "object",
    properties: { child: { $ref: "#" } },
  };
  assert.match(
    validateSchemaDefinition(recursiveSchema).map((issue) => issue.message).join(" "),
    /순환/,
  );
  assert.match(
    validateJsonSchema({ child: {} }, recursiveSchema).map((issue) => issue.message).join(" "),
    /순환/,
  );

  const unsafePattern: JsonSchema = { type: "string", pattern: "(a+)+$" };
  assert.match(
    validateSchemaDefinition(unsafePattern).map((issue) => issue.message).join(" "),
    /반복/,
  );

  let deep: JsonSchema = { type: "string" };
  for (let index = 0; index < 40; index += 1) deep = { items: deep };
  assert.match(
    validateSchemaDefinition(deep).map((issue) => issue.message).join(" "),
    /깊이/,
  );
});

test("the JSON Schema dialect and supported keyword subset are pinned", () => {
  assert.match(
    validateSchemaDefinition({
      $schema: "http://json-schema.org/draft-07/schema#",
      type: "string",
    }).map((issue) => issue.message).join(" "),
    /dialect/,
  );
  assert.match(
    validateSchemaDefinition({ type: "string", format: "email" } as JsonSchema)
      .map((issue) => issue.message).join(" "),
    /키워드/,
  );
});

test("Generic feedback preserves the user's exact text without inferring domain facts", () => {
  const adapted = adaptGenericFeedback({
    mode: "free_text",
    text: "feedback-marker-closed-loop-2026: 공급망 위험을 다음 실행에서 확인",
    resultItemId: "finding-1",
  }, {
    runId: "run-1",
    resultItemId: "finding-1",
    capturedAt: "2026-07-27T00:00:00.000Z",
    createKey: () => "feedback-key-1",
  });

  assert.equal(adapted.operations[0].recordType, "user_feedback");
  assert.equal(
    (adapted.operations[0].value as { text: string }).text,
    "feedback-marker-closed-loop-2026: 공급망 위험을 다음 실행에서 확인",
  );
  assert.equal(adapted.operations[0].managementState, "tracking");
});

test("User-defined feedback mapping performs only declared template substitution", () => {
  const mapping = {
    id: "maintenance-entry",
    label: "설비 작업 기록",
    operation: "create" as const,
    namespace: "plant",
    recordType: "maintenance",
    keyTemplate: "{{feedback.structured.part}}-{{context.runId}}",
    labelTemplate: "{{feedback.structured.part}} 작업",
    valueTemplate: {
      part: "{{feedback.structured.part}}",
      action: "{{feedback.structured.action}}",
      performedAt: "{{feedback.structured.performedAt}}",
    },
    inputSchema: {
      type: "object" as const,
      required: ["part", "action", "performedAt"],
      properties: {
        part: { type: "string" as const },
        action: { type: "string" as const },
        performedAt: { type: "string" as const },
      },
      additionalProperties: false,
    },
  };
  assert.deepEqual(validateDeclarativeFeedbackMappings([mapping]), []);
  const adapted = applyDeclarativeFeedbackMapping(mapping, {
    part: "pump-12",
    action: "seal replaced",
    performedAt: "2026-07-27T09:00:00+09:00",
  }, {
    runId: "run-2",
    capturedAt: "2026-07-27T00:00:00.000Z",
    createKey: () => "unused",
  });
  assert.equal(adapted.operations[0].key, "pump-12-run-2");
  assert.deepEqual(adapted.operations[0].value, {
    part: "pump-12",
    action: "seal replaced",
    performedAt: "2026-07-27T09:00:00+09:00",
  });
});

test("Predefined Domain Pack may expose a trusted structured feedback adapter", () => {
  const pack = resolveDomainPack("portfolio-tracker");
  assert.ok(pack.feedbackAdapter);
  const adapted = pack.feedbackAdapter({
    feedback: {
      mode: "structured",
      input: {
        symbol: "example",
        side: "buy",
        quantity: 3,
        price: 42.5,
        executedAt: "2026-07-27T10:00:00+09:00",
      },
    },
    context: {
      runId: "run-portfolio",
      capturedAt: "2026-07-27T00:00:00.000Z",
      createKey: () => "transaction-key",
    },
  });
  assert.equal(adapted.operations[0].recordType, "transaction");
  assert.equal((adapted.operations[0].value as { symbol: string }).symbol, "EXAMPLE");
});
