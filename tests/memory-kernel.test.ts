import assert from "node:assert/strict";
import test from "node:test";
import {
  listDomainPacks,
  registerDomainPack,
  resolveDomainPack,
  resolveDomainPackPublicationEvaluator,
  type DomainPack,
} from "../lib/domainRegistry.ts";
import { evidenceAdapterRegistry } from "../lib/evidenceFabric.ts";
import { DEFAULT_DECLARATIVE_PUBLICATION_POLICY } from "../lib/declarativePublicationPolicy.ts";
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
  JsonValue,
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

function registryContractPack(id: string): DomainPack {
  return {
    id,
    name: "Registry contract test",
    description: "Declarative test pack",
    kind: "predefined",
    manifest: {
      id,
      version: "1.0.0",
      contractVersion: "1.0",
      implementationDigest: `sha256:${"b".repeat(64)}`,
      capabilities: ["validator"],
    },
    dataRequirements: [],
    evidenceRequirements: [],
    evidenceQualityPolicy: structuredClone(resolveDomainPack("generic").evidenceQualityPolicy),
  };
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
      market: "KR",
      side: "buy",
      quantity: 12,
      price: 104.5,
      fees: 0,
      currency: "KRW",
      executedAt: "2026-07-26T09:00:00+09:00",
    },
    managementState: "important",
    priority: 90,
  }], pack.memorySchema);

  assert.equal(reduced.records[0].recordType, "transaction");
  assert.equal(reduced.records[0].managementState, "important");
  assert.deepEqual(reduced.records[0].value, {
    symbol: "EXAMPLE",
    market: "KR",
    side: "buy",
    quantity: 12,
    price: 104.5,
    fees: 0,
    currency: "KRW",
    executedAt: "2026-07-26T09:00:00+09:00",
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

test("Domain Pack resolution pins the full historical identity including contract version", () => {
  const legacy = resolveDomainPack({
    id: "portfolio-tracker",
    version: "1.0.0",
    contractVersion: "1.0",
    implementationDigest: "sha256:cd8ca9de05056c81f19c36279e225b0baeb8b4bf950f18eb6a5f10c36bcf1be8",
  });
  const latest = resolveDomainPack("portfolio-tracker");
  assert.equal(legacy.manifest.version, "1.0.0");
  assert.equal(latest.manifest.version, "2.6.0");
  assert.throws(() => resolveDomainPack({
    id: "portfolio-tracker",
    version: "1.0.0",
    contractVersion: "forged" as "1.0",
    implementationDigest: legacy.manifest.implementationDigest,
  }), /찾을 수 없습니다/);
  assert.throws(() => resolveDomainPack({ ...legacy.manifest, id: "portfolio-tracker", version: "0.9.9" }), /찾을 수 없습니다/);
  assert.throws(() => resolveDomainPack({ ...legacy.manifest, id: "portfolio-tracker", implementationDigest: `sha256:${"0".repeat(64)}` }), /찾을 수 없습니다/);
});

test("Domain registry snapshots, detaches, and freezes pinned declarative graphs", () => {
  const generic = resolveDomainPack("generic");
  const source: DomainPack = {
    id: "snapshot-test-pack",
    name: "Snapshot test",
    description: "Mutation cannot alter registered behavior",
    kind: "predefined",
    manifest: {
      id: "snapshot-test-pack",
      version: "1.0.0",
      contractVersion: "1.0",
      implementationDigest: `sha256:${"a".repeat(64)}`,
      capabilities: ["validator"],
    },
    memorySchema: { type: "object", properties: { value: { type: "string" } } },
    memoryUiSchema: { contractVersion: "1.0", title: "Snapshot", recordViews: [], actions: [] },
    dataRequirements: ["original"],
    evidenceRequirements: [],
    evidenceQualityPolicy: structuredClone(generic.evidenceQualityPolicy),
    validateRecord: () => [],
  };
  const exactRef = { ...source.manifest };
  registerDomainPack(source);
  source.manifest.version = "forged";
  source.dataRequirements.push("mutated");
  (source.memorySchema!.properties!.value as JsonSchema).type = "number";

  const resolved = resolveDomainPack(exactRef);
  assert.equal(resolved.manifest.version, "1.0.0");
  assert.deepEqual(resolved.dataRequirements, ["original"]);
  assert.equal(resolved.memorySchema!.properties!.value.type, "string");
  assert.ok(Object.isFrozen(resolved));
  assert.ok(Object.isFrozen(resolved.memorySchema));
  assert.throws(() => { (resolved.dataRequirements as string[]).push("forged"); }, TypeError);

  const listed = listDomainPacks().find((pack) => pack.id === "snapshot-test-pack")!;
  listed.dataRequirements.push("list-only");
  listed.manifest.capabilities.push("reducer");
  assert.deepEqual(resolveDomainPack(exactRef).dataRequirements, ["original"]);
  assert.deepEqual(resolveDomainPack(exactRef).manifest.capabilities, ["validator"]);
});

test("Domain registry rejects malformed declarative contract surfaces before registration", () => {
  const cases: Array<{ id: string; mutate(pack: DomainPack): void }> = [
    {
      id: "registry-invalid-memory-schema",
      mutate: (pack) => { pack.memorySchema = { type: "object", unsupportedKeyword: true } as JsonSchema; },
    },
    {
      id: "registry-invalid-report-schema",
      mutate: (pack) => { pack.reportSchema = { type: "object", unsupportedKeyword: true } as JsonSchema; },
    },
    {
      id: "registry-invalid-feedback-schema",
      mutate: (pack) => { pack.feedbackInputSchema = { type: "object", unsupportedKeyword: true } as JsonSchema; },
    },
    {
      id: "registry-invalid-prompt",
      mutate: (pack) => { pack.promptFragment = "p".repeat(8_001); },
    },
    {
      id: "registry-invalid-sample-operation",
      mutate: (pack) => {
        pack.sampleMemoryOperations = [{ operation: "drop" } as unknown as MemoryMutationOperation];
      },
    },
    {
      id: "registry-invalid-data-requirement",
      mutate: (pack) => { pack.dataRequirements = [42 as unknown as string]; },
    },
    {
      id: "registry-invalid-evidence-requirement",
      mutate: (pack) => {
        pack.evidenceRequirements = [{
          id: "unknown-evidence",
          adapterId: "not-registered",
          title: "Unknown evidence",
          required: true,
          trustTier: "primary",
        }];
      },
    },
    {
      id: "registry-invalid-evidence-policy",
      mutate: (pack) => {
        pack.evidenceQualityPolicy.actions.adapterRefMismatch = "allow" as "fail";
      },
    },
    {
      id: "registry-invalid-publication-policy",
      mutate: (pack) => {
        pack.declarativePublicationPolicy = {
          ...structuredClone(DEFAULT_DECLARATIVE_PUBLICATION_POLICY),
          minimumCitationCoverage: 2,
        };
      },
    },
  ];

  for (const scenario of cases) {
    const pack = registryContractPack(scenario.id);
    scenario.mutate(pack);
    const beforeCount = listDomainPacks().length;
    assert.throws(() => registerDomainPack(pack), scenario.id);
    assert.equal(listDomainPacks().length, beforeCount, scenario.id);
    assert.throws(() => resolveDomainPack(scenario.id), scenario.id);
  }
});

test("Domain registry accepts boundary-valid declarative contracts and preserves detached frozen projections", () => {
  const id = "registry-boundary-valid";
  const pack = registryContractPack(id);
  pack.promptFragment = "p".repeat(8_000);
  pack.dataRequirements = Array.from(
    { length: 20 },
    (_, index) => `${String(index).padStart(2, "0")}${"d".repeat(118)}`,
  );
  pack.memorySchema = {
    type: "object",
    required: ["namespace", "recordType", "label", "value"],
    properties: {
      namespace: { type: "string", maxLength: 120 },
      recordType: { type: "string", maxLength: 120 },
      key: { type: "string", maxLength: 160 },
      label: { type: "string", maxLength: 160 },
      value: { type: "object", additionalProperties: true },
    },
    additionalProperties: false,
  };
  pack.reportSchema = { type: "object", additionalProperties: true };
  pack.feedbackInputSchema = { type: "object", additionalProperties: false };
  pack.memoryUiSchema = {
    contractVersion: "1.0",
    title: "Boundary UI",
    recordViews: [],
    actions: [],
  };
  pack.sampleMemoryOperations = [{
    operation: "create",
    recordId: "i".repeat(160),
    namespace: "n".repeat(120),
    recordType: "t".repeat(120),
    key: "k".repeat(160),
    label: "l".repeat(160),
    value: { payload: "v".repeat(32_754) },
    managementState: "tracking",
    managementNote: "m".repeat(2_000),
    priority: 100,
    tags: Array.from({ length: 20 }, (_, index) => `${index}${"x".repeat(78)}`),
  }];
  pack.declarativePublicationPolicy = structuredClone(DEFAULT_DECLARATIVE_PUBLICATION_POLICY);

  registerDomainPack(pack);
  const resolved = resolveDomainPack(id);
  pack.dataRequirements[0] = "mutated";
  pack.sampleMemoryOperations[0].value = { accepted: false };
  pack.memoryUiSchema.title = "mutated";

  assert.equal(resolved.promptFragment?.length, 8_000);
  assert.equal(resolved.dataRequirements.length, 20);
  assert.equal(resolved.dataRequirements[0].length, 120);
  assert.equal(
    (resolved.sampleMemoryOperations?.[0].value as { payload: string }).payload.length,
    32_754,
  );
  assert.equal(resolved.memoryUiSchema?.title, "Boundary UI");
  assert.ok(Object.isFrozen(resolved));
  assert.ok(Object.isFrozen(resolved.sampleMemoryOperations));
  assert.ok(Object.isFrozen(resolved.sampleMemoryOperations?.[0].value));

  const listed = listDomainPacks().find((candidate) => candidate.id === id)!;
  listed.dataRequirements[0] = "list mutation";
  listed.sampleMemoryOperations![0].value = { accepted: false };
  assert.equal(resolveDomainPack(id).dataRequirements[0].length, 120);
  assert.equal(
    (resolveDomainPack(id).sampleMemoryOperations?.[0].value as { payload: string }).payload.length,
    32_754,
  );
});

test("semantic preflight failure leaves pack, adapter, and evaluator registries unchanged", () => {
  const id = "portfolio-tracker";
  const candidateAdapterId = "registry-semantic-rollback-adapter";
  const candidateEvaluatorId = "registry-semantic-rollback-evaluator";
  const pack = registryContractPack(id);
  const currentPack = resolveDomainPack("portfolio-tracker");
  const currentEvaluator = resolveDomainPackPublicationEvaluator(
    currentPack,
    currentPack.publicationEvaluatorRef!,
  );
  const adapterCount = evidenceAdapterRegistry.registrations().length;
  const packCount = listDomainPacks().length;
  pack.promptFragment = "p".repeat(8_001);
  pack.manifest.capabilities = ["validator", "evaluator"];
  pack.publicationEvaluator = {
    id: candidateEvaluatorId,
    version: "1.0.0",
    implementationDigest: `sha256:${"c".repeat(64)}`,
    evaluate: () => ({ outcome: "pass", violations: [] }),
  };
  pack.evidenceAdapters = [{
    ...evidenceAdapterRegistry.registrations()[0],
    id: candidateAdapterId,
    version: "1.0.0",
    defaultVersion: "1.0.0",
  }];

  assert.throws(() => registerDomainPack(pack), /promptFragment/);
  assert.equal(listDomainPacks().length, packCount);
  assert.equal(evidenceAdapterRegistry.registrations().length, adapterCount);
  assert.throws(() => resolveDomainPack(pack.manifest));
  assert.throws(() => evidenceAdapterRegistry.resolve(candidateAdapterId, "1.0.0"));
  assert.equal(resolveDomainPack("portfolio-tracker"), currentPack);
  assert.equal(
    resolveDomainPackPublicationEvaluator(currentPack, currentPack.publicationEvaluatorRef!),
    currentEvaluator,
  );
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
    records: [],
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
    records: [],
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
        market: "KR",
        side: "buy",
        quantity: 2,
        price: 130,
        fees: 1,
        currency: "KRW",
        accountLabel: "기본",
        executedAt: "2026-07-27T10:00:00+09:00",
      },
    },
    context: {
      runId: "run-portfolio",
      capturedAt: "2026-07-27T00:00:00.000Z",
      createKey: () => "transaction-key",
      records: [{
        id: "position-1",
        automationId: "automation-1",
        namespace: "portfolio",
        recordType: "position",
        key: "example-krw-primary",
        label: "EXAMPLE 현재 보유",
        value: { symbol: "EXAMPLE", market: "KR", quantity: 5, averageCost: 100, currency: "KRW", accountLabel: "기본" },
        managementState: "tracking",
        priority: 70,
        tags: ["position"],
        schemaVersion: 1,
        provenance: { source: "user", actorId: "owner" },
        updatedBy: "user",
        updatedById: "owner",
        updatedAt: "2026-07-27T00:00:00.000Z",
      }],
    },
  });
  assert.equal(adapted.operations[0].recordType, "transaction");
  assert.equal((adapted.operations[0].value as { symbol: string }).symbol, "EXAMPLE");
  assert.equal(adapted.operations.length, 2);
  assert.deepEqual(adapted.operations[1], {
    operation: "patch",
    recordId: "position-1",
    patch: [
      { op: "replace", path: "/value/quantity", value: 7 },
      { op: "replace", path: "/value/averageCost", value: 108.714286 },
    ],
  });
});

test("Portfolio v2 sell is deterministic and rejects oversell and nonfinite input", () => {
  const pack = resolveDomainPack("portfolio-tracker");
  const record = {
    id: "position-sell",
    automationId: "automation-1",
    namespace: "portfolio",
    recordType: "position",
    key: "example-usd",
    label: "EXAMPLE current",
    value: { symbol: "EXAMPLE", market: "US", quantity: 5, averageCost: 42.25, currency: "USD" },
    managementState: "tracking" as const,
    priority: 70,
    tags: ["position"],
    schemaVersion: 1,
    provenance: { source: "user" as const, actorId: "owner" },
    updatedBy: "user" as const,
    updatedById: "owner",
    updatedAt: "2026-07-27T00:00:00.000Z",
  };
  const adapt = (quantity: number) => pack.feedbackAdapter!({
    feedback: { mode: "structured", input: { symbol: "EXAMPLE", market: "US", side: "sell", quantity, price: 50, fees: 0.5, currency: "USD", executedAt: "2026-07-27T12:00:00Z" } },
    context: { runId: "run-sell", capturedAt: "2026-07-27T00:00:00Z", createKey: () => "sell-key", records: [record] },
  });
  assert.deepEqual((adapt(2).operations[1] as { patch: unknown }).patch, [
    { op: "replace", path: "/value/quantity", value: 3 },
    { op: "replace", path: "/value/averageCost", value: 42.25 },
  ]);
  assert.deepEqual((adapt(5).operations[1] as { patch: unknown }).patch, [
    { op: "replace", path: "/value/quantity", value: 0 },
    { op: "replace", path: "/value/averageCost", value: 0 },
  ]);
  assert.throws(() => adapt(6), /Cannot sell more|많이 매도/);
  assert.throws(() => adapt(-1), /커야|양수/);
  assert.throws(() => adapt(Number.POSITIVE_INFINITY), /finite|유한|number/);
});

test("Portfolio v2 uses six-decimal half-up arithmetic, includes fees once, and rejects duplicate normalized identities", () => {
  const pack = resolveDomainPack("portfolio-tracker");
  const base: MemoryRecord = {
    id: "fractional-position",
    automationId: "automation-1",
    namespace: "portfolio",
    recordType: "position",
    key: "fractional",
    label: "Fractional",
    value: { symbol: "sample", market: "us", quantity: 0.1, averageCost: 0.1, currency: "usd" },
    managementState: "tracking",
    priority: 70,
    tags: ["position"],
    schemaVersion: 1,
    provenance: { source: "user", actorId: "owner" },
    updatedBy: "user",
    updatedById: "owner",
    updatedAt: "2026-07-27T00:00:00Z",
  };
  const feedback = { mode: "structured" as const, input: { symbol: " SAMPLE ", market: "US", side: "buy", quantity: 0.2, price: 0.2, fees: 0.01, currency: "USD", executedAt: "2026-07-27T12:00:00Z" } };
  const adapted = pack.feedbackAdapter!({ feedback, context: { runId: "fractional", capturedAt: "2026-07-27T00:00:00Z", createKey: () => "fractional", records: [base] } });
  assert.deepEqual((adapted.operations[1] as { patch: unknown }).patch, [
    { op: "replace", path: "/value/symbol", value: "SAMPLE" },
    { op: "replace", path: "/value/market", value: "US" },
    { op: "replace", path: "/value/currency", value: "USD" },
    { op: "replace", path: "/value/quantity", value: 0.3 },
    { op: "replace", path: "/value/averageCost", value: 0.2 },
  ]);
  assert.equal((adapted.operations[0].value as { fees: number }).fees, 0.01);
  assert.throws(() => pack.feedbackAdapter!({
    feedback,
    context: {
      runId: "duplicate",
      capturedAt: "2026-07-27T00:00:00Z",
      createKey: () => "duplicate",
      records: [base, { ...base, id: "duplicate", value: { ...base.value as object, symbol: " SAMPLE ", market: "US", currency: "USD" } }],
    },
  }), /multiple matching|여러 개/);
});

test("Portfolio v2.1 resolves omitted accounts safely, normalizes identity, separates currency, and validates instants", () => {
  const pack = resolveDomainPack("portfolio-tracker");
  const position = (id: string, accountLabel: string | undefined, currency = "usd"): MemoryRecord => ({
    id,
    automationId: "automation-identity",
    namespace: "portfolio",
    recordType: "position",
    key: id,
    label: id,
    value: {
      symbol: "Ａｂｃ",
      market: " us ",
      quantity: 5,
      averageCost: 10,
      currency,
      ...(accountLabel ? { accountLabel } : {}),
    },
    managementState: "tracking",
    priority: 70,
    tags: ["position"],
    schemaVersion: 1,
    provenance: { source: "user", actorId: "owner" },
    updatedBy: "user",
    updatedById: "owner",
    updatedAt: "2026-07-29T00:00:00Z",
  });
  const feedback = (overrides: Record<string, JsonValue> = {}) => ({
    mode: "structured" as const,
    input: {
      symbol: " abc ", market: "US", side: "buy", quantity: 1, price: 12, fees: 0.25,
      currency: "USD", executedAt: "2026-07-29T09:30", ...overrides,
    },
  });
  const adapt = (records: MemoryRecord[], overrides: Record<string, JsonValue> = {}) => pack.feedbackAdapter!({
    feedback: feedback(overrides),
    context: { runId: "identity", capturedAt: "2026-07-29T00:00:00Z", createKey: () => "identity", records },
  });

  const sole = adapt([position("sole", " Primary ")]);
  assert.equal((sole.operations[0].value as { accountLabel: string }).accountLabel, "Primary");
  assert.equal((sole.operations[0].value as { executedAt: string }).executedAt, "2026-07-29T09:30:00.000Z");
  assert.equal((sole.operations[1] as { recordId: string }).recordId, "sole");
  assert.throws(() => adapt([position("a", "One"), position("b", "Two")]), /accountLabel is required/);

  const selected = adapt([position("a", "One"), position("b", "Two")], { accountLabel: " two " });
  assert.equal((selected.operations[1] as { recordId: string }).recordId, "b");

  const crossCurrency = adapt([position("krw", undefined, "KRW")]);
  assert.equal(crossCurrency.operations[1].operation, "create");
  assert.match((crossCurrency.operations[1] as { key: string }).key, /:usd:/);
  assert.throws(() => adapt([], { executedAt: "2026-02-30T10:00:00Z" }), /valid calendar instant/);
  assert.throws(() => adapt([], { executedAt: "not-a-time" }), /ISO date-time/);
});

test("Portfolio 2.0 exact identity remains unchanged while latest resolves 2.6", () => {
  const historical = resolveDomainPack({
    id: "portfolio-tracker",
    version: "2.0.0",
    contractVersion: "1.0",
    implementationDigest: "sha256:930cfd55084ad9f8dcdd17adb1dbe95d8d91f87ea8c5069a2cf5c9178b1038f3",
  });
  assert.equal(historical.manifest.version, "2.0.0");
  assert.equal(resolveDomainPack("portfolio-tracker").manifest.version, "2.6.0");
  assert.notEqual(historical.feedbackAdapter, resolveDomainPack("portfolio-tracker").feedbackAdapter);
});

test("Portfolio 2.1 and 2.2 remain exactly replayable after the 2.6 registration", () => {
  const historical = resolveDomainPack({
    id: "portfolio-tracker",
    version: "2.1.0",
    contractVersion: "1.0",
    implementationDigest: "sha256:4f81a67653849bd9e9598e6b3c11ead01991b13edce0297b41c5e80c6ddfe693",
  });
  const latest = resolveDomainPack("portfolio-tracker");
  const historicalV22 = resolveDomainPack({
    id: "portfolio-tracker",
    version: "2.2.0",
    contractVersion: "1.0",
    implementationDigest: "sha256:1f83e8473ddd4c04bc163173ab8dea805073c7711b025bf209b63a51ff0e9532",
  });
  assert.equal(historical.publicationEvaluatorRef, undefined);
  assert.equal(historicalV22.publicationEvaluatorRef?.version, "1.0.0");
  assert.equal(historicalV22.evidenceAdapters, undefined);
  assert.equal(latest.manifest.version, "2.6.0");
  assert.equal(latest.publicationEvaluatorRef?.id, "portfolio-publication-quality");
});

test("Portfolio v1 exact implementation remains one-operation historical behavior", () => {
  const pack = resolveDomainPack({
    id: "portfolio-tracker",
    version: "1.0.0",
    contractVersion: "1.0",
    implementationDigest: "sha256:cd8ca9de05056c81f19c36279e225b0baeb8b4bf950f18eb6a5f10c36bcf1be8",
  });
  const adapted = pack.feedbackAdapter!({
    feedback: { mode: "structured", input: { symbol: "EXAMPLE", side: "buy", quantity: 2, price: 130, executedAt: "2026-07-27T10:00:00+09:00" } },
    context: { runId: "old-run", capturedAt: "2026-07-27T00:00:00Z", createKey: () => "old", records: [] },
  });
  assert.equal(adapted.operations.length, 1);
  assert.equal(adapted.operations[0].recordType, "transaction");
});
