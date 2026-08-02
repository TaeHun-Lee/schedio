import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_DECLARATIVE_PUBLICATION_POLICY } from "../lib/declarativePublicationPolicy.ts";
import { validateAutomationPreview, validateCreateAutomation } from "../lib/server/validation.ts";
import { AppError } from "../lib/server/errors.ts";

function draft(policy: unknown) {
  return {
    name: "Declarative quality test",
    description: "no-write ingress",
    scheduleKind: "daily",
    weekdays: [],
    time: "09:00",
    timezone: "Asia/Seoul",
    holidayPolicy: "run",
    holidays: [],
    model: "gpt-test",
    outputTemplate: "report",
    initialPromptInstruction: "Summarize the pinned data.",
    initialOutputInstruction: "Return the required envelope.",
    domain: {
      kind: "user_defined",
      packId: "generic",
      name: "Equipment maintenance",
      description: "Unrelated generic domain",
      memorySchemaMode: "schemaless",
      dataRequirements: [],
      evidenceRequirements: [],
      declarativePublicationPolicy: policy,
      validationRules: [],
      feedbackMappings: [],
    },
    initialMemoryRecords: [],
    activate: false,
  };
}

test("public preview and create validators reject malicious declarative policies before a write callback", () => {
  const invalidPolicies = [
    { ...DEFAULT_DECLARATIVE_PUBLICATION_POLICY, execute: "return process.env" },
    { ...DEFAULT_DECLARATIVE_PUBLICATION_POLICY, minimumCitationCoverage: 2 },
    { ...DEFAULT_DECLARATIVE_PUBLICATION_POLICY, requiredSections: [{ pointer: "/constructor", operator: "exists" }] },
  ];
  let writeCalls = 0;
  for (const policy of invalidPolicies) {
    for (const [validate, value] of [
      [validateAutomationPreview, draft(policy)],
      [validateCreateAutomation, { ...draft(policy), compilerPreview: { contractVersion: "invalid" } }],
    ] as const) {
      assert.throws(() => {
        validate(value);
        writeCalls += 1;
      }, (error: unknown) => error instanceof AppError
        && error.status === 400
        && error.code === "DECLARATIVE_PUBLICATION_POLICY_INVALID");
    }
  }
  assert.equal(writeCalls, 0);
});
