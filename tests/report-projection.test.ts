import assert from "node:assert/strict";
import test from "node:test";
import {
  projectReportData,
  REPORT_PROJECTION_LIMITS,
  type ReportProjectionNode,
} from "../lib/reportProjection.ts";
import type { JsonSchema, JsonValue } from "../types/domain.ts";

function flatten(nodes: ReportProjectionNode[]): ReportProjectionNode[] {
  return nodes.flatMap((node) => [node, ...flatten(node.children ?? [])]);
}

function hasUnpairedSurrogate(value: string) {
  for (let index = 0; index < value.length; index += 1) {
    const unit = value.charCodeAt(index);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (next < 0xdc00 || next > 0xdfff) return true;
      index += 1;
    } else if (unit >= 0xdc00 && unit <= 0xdfff) {
      return true;
    }
  }
  return false;
}

function assertProjectionBounds(nodes: ReportProjectionNode[]) {
  const flattened = flatten(nodes);
  assert.ok(flattened.length <= REPORT_PROJECTION_LIMITS.maxNodes);
  for (const node of flattened) {
    assert.ok(node.label.length <= REPORT_PROJECTION_LIMITS.maxTextLength);
    assert.equal(hasUnpairedSurrogate(node.label), false);
    if (node.value !== undefined) {
      assert.ok(node.value.length <= REPORT_PROJECTION_LIMITS.maxTextLength);
      assert.equal(hasUnpairedSurrogate(node.value), false);
    }
  }
}

test("generic report projection renders schema labels and property order", () => {
  const projection = projectReportData({
    second: [1, null, "<img src=x onerror=alert(1)>"] ,
    first: true,
  }, {
    type: "object",
    title: "Pinned report",
    properties: {
      first: { type: "boolean", title: "First label" },
      second: { type: "array", title: "Second label", items: {} },
    },
  });
  assert.equal(projection.schemaDriven, true);
  assert.equal(projection.schemaStatus, "schema_driven");
  assert.equal(projection.nodes[0]?.label, "Pinned report");
  assert.deepEqual(projection.nodes[0]?.children?.map((item) => item.label), [
    "First label",
    "Second label",
  ]);
  assert.equal(
    projection.nodes[0]?.children?.[1]?.children?.[2]?.value,
    "<img src=x onerror=alert(1)>",
  );
});

test("malformed and unsupported schemas fail safe to the bounded generic projection", () => {
  const data = {
    safe: "<img src=x onerror=alert(1)>",
    nested: { value: 7 },
  };
  const invalidSchemas = [
    { type: "object", title: 42 },
    { $ref: 42 },
    { $ref: "" },
    { $ref: "#/$defs/missing", $defs: {} },
    { type: "object", unknownKeyword: true },
    { type: "object", properties: { nested: { $ref: "https://example.invalid/schema" } } },
    { type: "object", properties: null },
    { type: "object", properties: [] },
    { type: "array", items: "not-a-schema" },
    { type: "array", items: [] },
    { type: "object", additionalProperties: null },
    { type: "object", additionalProperties: [] },
    { type: "object", $defs: [] },
    { type: "object", $defs: { broken: 1 } },
    {
      type: "object",
      properties: {
        nested: {
          type: "array",
          items: {
            type: "object",
            properties: { broken: { title: { nested: "not-a-string" } } },
          },
        },
      },
    },
    {
      $ref: "#/$defs/cycle",
      $defs: { cycle: { $ref: "#/$defs/cycle" } },
    },
    {
      type: "object",
      properties: { nested: { $ref: "#/properties/nested" } },
    },
    "not-an-object",
  ] as unknown as JsonSchema[];

  for (const schema of invalidSchemas) {
    const projection = projectReportData(data, schema);
    assert.equal(projection.schemaDriven, false);
    assert.equal(projection.schemaStatus, "invalid_fallback");
    assert.match(projection.schemaWarning ?? "", /제한된 범용 보기/);
    assert.equal(flatten(projection.nodes).find((node) => node.label === "safe")?.value, data.safe);
    assertProjectionBounds(projection.nodes);
  }
});

test("safe local refs remain schema-driven while malformed nested ref combinations never throw", () => {
  const projection = projectReportData({ safe: "x" }, {
    type: "object",
    title: "Root",
    properties: {
      safe: { $ref: "#/$defs/value" },
    },
    $defs: {
      value: { type: "string", title: "Resolved label" },
    },
  });
  assert.equal(projection.schemaStatus, "schema_driven");
  assert.equal(flatten(projection.nodes).find((node) => node.label === "Resolved label")?.value, "x");

  const malformed = {
    type: "object",
    properties: {
      safe: {
        $ref: "#/$defs/outer/properties/value",
      },
    },
    $defs: {
      outer: {
        type: "object",
        properties: {
          value: {
            type: "string",
            additionalProperties: { items: null },
          },
        },
      },
    },
  } as unknown as JsonSchema;
  const fallback = projectReportData({ safe: "x" }, malformed);
  assert.equal(fallback.schemaStatus, "invalid_fallback");
  assert.match(fallback.schemaWarning ?? "", /제한된 범용 보기/);
  assert.equal(flatten(fallback.nodes).find((node) => node.label === "safe")?.value, "x");
  assertProjectionBounds(fallback.nodes);
});

test("schemaless projection covers object, array, scalar, and null with bounds", () => {
  for (const value of [{ nested: { value: 1 } }, [true, "text"], 42, null]) {
    const projection = projectReportData(value);
    assert.equal(projection.nodes.length, 1);
    assert.equal(projection.schemaDriven, false);
    assert.equal(projection.schemaStatus, "generic");
  }
  const projection = projectReportData(Array.from(
    { length: REPORT_PROJECTION_LIMITS.maxArrayItems + 5 },
    (_, index) => index,
  ));
  assert.equal(projection.truncated, true);
  assert.equal(
    projection.nodes[0]?.children?.filter((node) => node.kind !== "truncated").length,
    REPORT_PROJECTION_LIMITS.maxArrayItems,
  );
  assert.equal(
    projection.nodes[0]?.children?.filter((node) => node.kind === "truncated").length,
    1,
  );
  assertProjectionBounds(projection.nodes);
});

test("global node budget stops wide and mixed sibling traversal deterministically", () => {
  const wide = Object.fromEntries(Array.from({ length: 100 }, (_, outer) => [
    `group-${String(outer).padStart(3, "0")}`,
    Object.fromEntries(Array.from({ length: 100 }, (_, inner) => [
      `value-${String(inner).padStart(3, "0")}`,
      `${outer}:${inner}`,
    ])),
  ]));
  const mixed = {
    wide,
    arrays: Array.from({ length: 100 }, (_, index) => ({
      index,
      values: Array.from({ length: 100 }, (_item, child) => [index, child]),
    })),
    tail: "must not force traversal after exhaustion",
  };

  const first = projectReportData(mixed);
  const second = projectReportData(mixed);
  assert.deepEqual(first, second);
  assert.equal(first.truncated, true);
  assertProjectionBounds(first.nodes);
  assert.equal(flatten(first.nodes).length, REPORT_PROJECTION_LIMITS.maxNodes);
  assert.ok((first.nodes[0]?.children?.length ?? 0) < Object.keys(mixed).length + 1);
});

test("deep truncation and all output text stay inside strict code-unit bounds", () => {
  let deep: JsonValue = "leaf";
  for (let depth = 0; depth < REPORT_PROJECTION_LIMITS.maxDepth + 20; depth += 1) {
    deep = { [`depth-${depth}`]: [deep, { sibling: depth }] };
  }
  const hostile = "<script>globalThis.compromised=true</script>";
  const projection = projectReportData({
    deep,
    hostile,
    long: "a".repeat(REPORT_PROJECTION_LIMITS.maxTextLength + 1),
    unicodeBoundary: `${"a".repeat(REPORT_PROJECTION_LIMITS.maxTextLength - 2)}😀tail`,
  }, {
    type: "object",
    title: "😀".repeat(200),
  });
  const nodes = flatten(projection.nodes);
  assert.equal(projection.truncated, true);
  assertProjectionBounds(projection.nodes);
  assert.equal(nodes.find((node) => node.label === "hostile")?.value, hostile);
  const long = nodes.find((node) => node.label === "long")?.value;
  assert.equal(long?.length, REPORT_PROJECTION_LIMITS.maxTextLength);
  assert.ok(long?.endsWith("…"));
  const unicode = nodes.find((node) => node.label === "unicodeBoundary")?.value;
  assert.ok((unicode?.length ?? 0) <= REPORT_PROJECTION_LIMITS.maxTextLength);
  assert.equal(hasUnpairedSurrogate(unicode ?? ""), false);
  assert.ok(nodes.some((node) => node.kind === "truncated"));
});
