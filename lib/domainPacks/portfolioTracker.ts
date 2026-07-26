import {
  projectMemoryRecords,
  reduceMemory,
  validateMemoryRecord,
} from "../memoryKernel.ts";
import type { DomainPack } from "../domainRegistry.ts";
import type { JsonSchema } from "@/types/domain";

const memorySchema: JsonSchema = {
  type: "object",
  required: ["namespace", "recordType", "label", "value"],
  properties: {
    namespace: { type: "string", minLength: 1 },
    recordType: {
      type: "string",
      enum: ["transaction", "position", "constraint", "note"],
    },
    key: { type: "string" },
    label: { type: "string", minLength: 1 },
    value: {},
  },
  additionalProperties: false,
  allOf: [{
    if: {
      type: "object",
      properties: { recordType: { const: "transaction" } },
      required: ["recordType"],
    },
    then: {
      type: "object",
      properties: {
        value: {
          type: "object",
          required: ["symbol", "side", "quantity", "price"],
          properties: {
            symbol: { type: "string", minLength: 1 },
            side: { type: "string", enum: ["buy", "sell"] },
            quantity: { type: "number", exclusiveMinimum: 0 },
            price: { type: "number", minimum: 0 },
            executedAt: { type: "string" },
          },
          additionalProperties: false,
        },
      },
    },
  }],
};

export const portfolioTrackerPack: DomainPack = {
  id: "portfolio-tracker",
  manifest: {
    id: "portfolio-tracker",
    version: "1.0.0",
    contractVersion: "1.0",
    implementationDigest: "sha256:cd8ca9de05056c81f19c36279e225b0baeb8b4bf950f18eb6a5f10c36bcf1be8",
    capabilities: ["validator", "reducer", "projector", "input_adapter"],
  },
  name: "포트폴리오 추적",
  description: "거래·포지션·제약 조건을 범용 메모리 레코드로 관리하는 사전 정의 pack입니다.",
  kind: "predefined",
  memorySchema,
  dataRequirements: ["portfolio_state", "market_context"],
  evidenceRequirements: [{
    id: "runtime-variables",
    adapterId: "runtime_variables",
    title: "Portfolio state and market context",
    required: true,
    trustTier: "primary",
  }],
  validateRecord: validateMemoryRecord,
  reduceMemory,
  projectMemory(records) {
    return [
      "이 메모리는 포트폴리오 추적 pack의 선언형 레코드입니다. 거래 사실과 분석 결과를 구분하세요.",
      projectMemoryRecords(records),
    ].join("\n");
  },
  async collectInput({ variables, capturedAt }) {
    return Object.entries(variables).map(([key, value], index) => ({
      id: `runtime-variable-${index + 1}`,
      sourceType: "runtime_variable",
      title: key,
      value,
      capturedAt,
    }));
  },
};
