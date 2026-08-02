import assert from "node:assert/strict";
import test from "node:test";
import {
  applyMemoryPreviewContract,
  buildMemoryUiActionInput,
  buildMemoryUiRecordPatch,
  defaultMemoryUiSchema,
  formatMemoryUiValue,
  recordMatchesMemoryUiView,
  validateMemoryUiSchema,
} from "../lib/memoryUiSchema.ts";
import type { MemoryRecord, MemoryUiAction, MemoryUiSchema } from "../types/domain.ts";

const record: MemoryRecord = {
  id: "record-1",
  automationId: "automation-1",
  namespace: "example",
  recordType: "item",
  key: "one",
  label: "Item one",
  value: { count: 5, title: "Alpha" },
  managementState: "tracking",
  priority: 50,
  tags: [],
  schemaVersion: 1,
  provenance: { source: "user", actorId: "owner" },
  updatedBy: "user",
  updatedById: "owner",
  updatedAt: "2026-07-29T00:00:00.000Z",
};

const schema: MemoryUiSchema = {
  contractVersion: "1.0",
  title: "Example",
  recordViews: [{
    id: "items",
    title: "Items",
    selector: { namespace: "example", recordType: "item" },
    columns: [{ id: "count", label: "Count", path: "/value/count", format: "number" }],
    editFields: [{ id: "count-edit", label: "Count", path: "/value/count", control: "number", required: true, min: 0 }],
  }],
  actions: [{
    id: "add",
    title: "Add",
    submitLabel: "Preview",
    inputSchema: {
      type: "object",
      required: ["amount"],
      properties: { amount: { type: "number", exclusiveMinimum: 0 } },
      additionalProperties: false,
    },
    fields: [{ id: "amount", label: "Amount", path: "/amount", control: "number", required: true, min: 0.01 }],
  }],
};

test("memory UI schema validates strict bounded JSON and provides a generic fallback", () => {
  assert.deepEqual(validateMemoryUiSchema(schema), []);
  assert.deepEqual(validateMemoryUiSchema(defaultMemoryUiSchema()), []);
  assert.match(validateMemoryUiSchema({ ...schema, execute: "code" })[0].message, /허용되지/);
  assert.match(validateMemoryUiSchema({ ...schema, actions: [() => undefined] })[0].message, /JSON|함수/);
  assert.match(validateMemoryUiSchema({ ...schema, actions: [{ ...schema.actions[0], fields: [{ ...schema.actions[0].fields[0], min: Number.NaN }] }] })[0].message, /유한/);
});

test("memory UI validation inspects descriptors without executing hostile getters", () => {
  let getterCalls = 0;
  const hostile = { ...schema } as unknown as Record<string, unknown>;
  Object.defineProperty(hostile, "title", {
    enumerable: true,
    get() {
      getterCalls += 1;
      return "Hostile";
    },
  });
  assert.match(validateMemoryUiSchema(hostile)[0].message, /accessor/);
  assert.equal(getterCalls, 0);

  const hidden = { ...schema } as unknown as Record<string, unknown>;
  Object.defineProperty(hidden, "hidden", { enumerable: false, value: true });
  assert.match(validateMemoryUiSchema(hidden)[0].message, /non-enumerable/);

  const symbol = { ...schema } as unknown as Record<PropertyKey, unknown>;
  symbol[Symbol("execute")] = true;
  assert.match(validateMemoryUiSchema(symbol)[0].message, /symbol/);
});

test("memory UI validation rejects sparse, cyclic, unsafe, over-budget, and non-resolving data", () => {
  const sparse = { ...schema, actions: new Array(1) };
  assert.match(validateMemoryUiSchema(sparse)[0].message, /sparse/);

  const cyclic = { ...schema } as unknown as Record<string, unknown>;
  cyclic.description = cyclic;
  assert.match(validateMemoryUiSchema(cyclic)[0].message, /순환|공유/);

  const unsafe = Object.assign(Object.create({ inherited: true }), schema);
  assert.match(validateMemoryUiSchema(unsafe)[0].message, /plain JSON/);

  const deep: Record<string, unknown> = {};
  let cursor = deep;
  for (let index = 0; index < 100; index += 1) {
    const next: Record<string, unknown> = {};
    cursor.next = next;
    cursor = next;
  }
  assert.doesNotThrow(() => validateMemoryUiSchema(deep));
  assert.match(validateMemoryUiSchema(deep)[0].message, /깊이/);

  const invalidEdit = structuredClone(schema);
  invalidEdit.recordViews[0].editFields![0].path = "/managementState";
  assert.match(validateMemoryUiSchema(invalidEdit).find((issue) => issue.path.endsWith("/path"))!.message, /\/value/);

  const invalidAction = structuredClone(schema);
  invalidAction.actions[0].fields[0].path = "/missing";
  assert.match(validateMemoryUiSchema(invalidAction).find((issue) => issue.path.endsWith("/path"))!.message, /inputSchema/);

  assert.match(validateMemoryUiSchema({ ...schema, description: "x".repeat(60_000) })[0].message, /bytes/);
});

test("action field paths resolve through local refs and compositions while dangling refs fail closed", () => {
  const localRefSchema = structuredClone(schema);
  localRefSchema.actions[0].inputSchema = {
    type: "object",
    allOf: [{ $ref: "#/$defs/request" }],
    $defs: {
      request: {
        type: "object",
        properties: { order: { $ref: "#/$defs/order" } },
      },
      order: {
        type: "object",
        allOf: [{ properties: { amount: { type: "number", exclusiveMinimum: 0 } } }],
      },
    },
  };
  localRefSchema.actions[0].fields = [{
    id: "amount",
    label: "Amount",
    path: "/order/amount",
    control: "number",
    required: true,
    min: 0.01,
  }];
  assert.deepEqual(validateMemoryUiSchema(localRefSchema), []);

  const danglingRefSchema = structuredClone(localRefSchema);
  danglingRefSchema.actions[0].inputSchema.$defs!.order = { $ref: "#/$defs/missing" };
  assert.match(
    validateMemoryUiSchema(danglingRefSchema).find((issue) => issue.path.includes("$ref"))!.message,
    /찾을 수 없/,
  );
});

test("action schemas enforce portable patterns, strict local refs, and acyclic traversal", () => {
  const withInputSchema = (inputSchema: MemoryUiSchema["actions"][number]["inputSchema"]) => {
    const candidate = structuredClone(schema);
    candidate.actions[0].inputSchema = inputSchema;
    candidate.actions[0].fields = [{
      id: "code",
      label: "Code",
      path: "/code",
      control: "text",
      required: true,
    }];
    return candidate;
  };
  const rootWithCode = {
    type: "object" as const,
    properties: { code: { type: "string" as const } },
  };

  assert.deepEqual(validateMemoryUiSchema(withInputSchema({
    ...rootWithCode,
    allOf: [{ $ref: "#/$defs/rules" }],
    $defs: {
      rules: {
        properties: { code: { type: "string", pattern: "^[A-Za-z0-9._-]{2}$" } },
      },
    },
  })), []);

  const invalidRefs = [
    { label: "malformed escape", ref: "#/$defs/ord~2er" },
    { label: "trailing tilde", ref: "#/$defs/order~" },
    { label: "external ref", ref: "https://example.test/schema" },
    { label: "unsafe decoded segment", ref: "#/$defs/constructor" },
    { label: "dangling ref", ref: "#/$defs/missing" },
  ];
  for (const { label, ref } of invalidRefs) {
    const candidate = withInputSchema({
      ...rootWithCode,
      $defs: { probe: { $ref: ref } },
    });
    assert.notDeepEqual(validateMemoryUiSchema(candidate), [], label);
  }

  const directCycle = withInputSchema({
    ...rootWithCode,
    $defs: { loop: { $ref: "#/$defs/loop" } },
  });
  assert.match(validateMemoryUiSchema(directCycle).map((issue) => issue.message).join("\n"), /순환/);

  const compositionCycle = withInputSchema({
    ...rootWithCode,
    $defs: {
      first: { allOf: [{ $ref: "#/$defs/second" }] },
      second: { anyOf: [{ $ref: "#/$defs/first" }] },
    },
  });
  assert.match(validateMemoryUiSchema(compositionCycle).map((issue) => issue.message).join("\n"), /순환/);

  const invalidPatterns = [
    { label: "lookaround", pattern: "(?=a)" },
    { label: "nested repetition", pattern: "(a+)+$" },
    { label: "backreference", pattern: "(a)\\1" },
    { label: "repeated dot wildcard", pattern: ".*.*" },
    { label: "overlength", pattern: "a".repeat(257) },
    { label: "malformed", pattern: "[z-a" },
  ];
  for (const { label, pattern } of invalidPatterns) {
    const candidate = withInputSchema({
      ...rootWithCode,
      properties: { code: { type: "string", pattern } },
    });
    assert.notDeepEqual(validateMemoryUiSchema(candidate), [], label);
  }

  const nulPatterns = [
    "\u0000",
    "\u0000**",
    "\u0000^",
    "\u0000{00001}",
    "\u0000]",
    `\u0000${"a".repeat(300)}`,
  ];
  for (const pattern of nulPatterns) {
    const propertyPattern = withInputSchema({
      ...rootWithCode,
      properties: { code: { type: "string", pattern } },
    });
    assert.match(
      validateMemoryUiSchema(propertyPattern).map((issue) => issue.message).join("\n"),
      /U\+0000/,
      `pattern ${JSON.stringify(pattern)}`,
    );

    const patternProperty = withInputSchema({
      ...rootWithCode,
      patternProperties: { [pattern]: { type: "string" } },
    });
    assert.match(
      validateMemoryUiSchema(patternProperty).map((issue) => issue.message).join("\n"),
      /U\+0000/,
      `patternProperties ${JSON.stringify(pattern)}`,
    );
  }
});

test("local refs preserve trailing and consecutive empty RFC 6901 tokens", () => {
  const withSchema = (inputSchema: MemoryUiSchema["actions"][number]["inputSchema"]) => {
    const candidate = structuredClone(schema);
    candidate.actions[0].inputSchema = inputSchema;
    candidate.actions[0].fields = [{
      id: "code",
      label: "Code",
      path: "/code",
      control: "text",
      required: true,
    }];
    return candidate;
  };
  const code = { type: "object" as const, properties: { code: { type: "string" as const } } };

  assert.deepEqual(validateMemoryUiSchema(withSchema({
    ...code,
    allOf: [{ $ref: "#/$defs/" }],
    $defs: { "": { properties: { code: { type: "string" } } } },
  })), []);
  assert.deepEqual(validateMemoryUiSchema(withSchema({
    ...code,
    allOf: [{ $ref: "#/$defs/holder/const//" }],
    $defs: {
      holder: { const: { "": { "": { properties: { code: { type: "string" } } } } } },
    },
  })), []);
  const danglingSchemas: MemoryUiSchema["actions"][number]["inputSchema"][] = [
    { ...code, $defs: { group: { type: "object" as const }, probe: { $ref: "#/$defs/group/" } } },
    { ...code, $defs: { "": { type: "object" as const }, probe: { $ref: "#/$defs//" } } },
  ];
  for (const inputSchema of danglingSchemas) {
    assert.match(
      validateMemoryUiSchema(withSchema(inputSchema)).map((issue) => issue.message).join("\n"),
      /찾을 수 없/,
    );
  }
});

test("generic projector helpers match records, coerce fields, and build safe patches", () => {
  assert.equal(recordMatchesMemoryUiView(record, schema.recordViews[0]), true);
  assert.equal(formatMemoryUiValue(1234.5, "number"), "1,234.5");
  assert.deepEqual(buildMemoryUiRecordPatch(record, schema.recordViews[0].editFields!, { "count-edit": "7" }), [
    { op: "replace", path: "/value/count", value: 7 },
  ]);
  assert.throws(() => buildMemoryUiRecordPatch(record, schema.recordViews[0].editFields!, { "count-edit": "-1" }), /이상/);
});

test("declarative action forms build JSON input without accepting executable behavior", () => {
  assert.deepEqual(buildMemoryUiActionInput(schema.actions[0] as MemoryUiAction, { amount: "2" }), { amount: 2 });
  assert.throws(() => buildMemoryUiActionInput(schema.actions[0] as MemoryUiAction, { amount: "Infinity" }), /유한/);
});

test("human preview names field changes and states the pinned-intent application boundary", () => {
  const after = [{ ...record, value: { count: 7, title: "Alpha" } }];
  const preview = applyMemoryPreviewContract({
    summary: "변경 1건",
    before: [record],
    after,
    promptImpact: "count 7",
    warnings: [],
  }, [record], after, 1, schema);
  assert.deepEqual(preview.humanChanges, [{
    recordId: "record-1",
    recordLabel: "Item one",
    fieldLabel: "Count",
    path: "/value/count",
    before: 5,
    after: 7,
  }]);
  assert.equal(preview.targetMemoryVersion, 2);
  assert.match(preview.applicationBoundary!, /RunIntent.*v1.*v2/);
});
