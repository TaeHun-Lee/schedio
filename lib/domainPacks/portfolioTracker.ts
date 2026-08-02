import {
  projectMemoryRecords,
  reduceMemory,
  validateJsonSchema,
  validateMemoryRecord,
} from "../memoryKernel.ts";
import type { DomainPack } from "../domainRegistry.ts";
import { defineImmutableBuiltIn } from "../immutableBuiltInDefinition.ts";
import { DEFAULT_EVIDENCE_QUALITY_POLICY } from "../evidenceQuality.ts";
import type { JsonSchema, JsonValue, MemoryRecord, MemoryUiSchema } from "@/types/domain";

const valueFields = {
  symbol: { type: "string", minLength: 1, maxLength: 24 },
  market: { type: "string", minLength: 1, maxLength: 40 },
  quantity: { type: "number", minimum: 0, maximum: 1_000_000_000_000 },
  averageCost: { type: "number", minimum: 0, maximum: 1_000_000_000_000 },
  currency: { type: "string", minLength: 3, maxLength: 8 },
  accountLabel: { type: "string", minLength: 1, maxLength: 80 },
} satisfies Record<string, JsonSchema>;

const transactionFields = {
  symbol: valueFields.symbol,
  market: valueFields.market,
  side: { type: "string", enum: ["buy", "sell"] },
  quantity: { type: "number", exclusiveMinimum: 0, maximum: 1_000_000_000_000 },
  price: { type: "number", exclusiveMinimum: 0, maximum: 1_000_000_000_000 },
  fees: { type: "number", minimum: 0, maximum: 1_000_000_000_000 },
  currency: valueFields.currency,
  accountLabel: valueFields.accountLabel,
  executedAt: { type: "string", minLength: 1, maxLength: 64 },
} satisfies Record<string, JsonSchema>;

const memorySchema: JsonSchema = {
  type: "object",
  required: ["namespace", "recordType", "label", "value"],
  properties: {
    namespace: { type: "string", minLength: 1 },
    recordType: { type: "string", enum: ["transaction", "position", "constraint", "note"] },
    key: { type: "string" },
    label: { type: "string", minLength: 1 },
    value: {},
  },
  additionalProperties: false,
  allOf: [
    {
      if: { type: "object", properties: { recordType: { const: "position" } }, required: ["recordType"] },
      then: {
        type: "object",
        properties: {
          value: {
            type: "object",
            required: ["symbol", "market", "quantity", "averageCost", "currency"],
            properties: valueFields,
            additionalProperties: false,
          },
        },
      },
    },
    {
      if: { type: "object", properties: { recordType: { const: "transaction" } }, required: ["recordType"] },
      then: {
        type: "object",
        properties: {
          value: {
            type: "object",
            required: ["symbol", "market", "side", "quantity", "price", "fees", "currency", "executedAt"],
            properties: transactionFields,
            additionalProperties: false,
          },
        },
      },
    },
  ],
};

const feedbackInputSchema: JsonSchema = {
  type: "object",
  required: ["symbol", "market", "side", "quantity", "price", "fees", "currency", "executedAt"],
  properties: transactionFields,
  additionalProperties: false,
};

const memoryUiSchema: MemoryUiSchema = {
  contractVersion: "1.0",
  title: "현재 보유 현황",
  description: "현재 수량과 평균 단가를 확인하고, 승인 전 거래 영향을 미리 봅니다.",
  recordViews: [{
    id: "current-holdings",
    title: "현재 보유",
    description: "승인된 메모리 스냅샷 기준입니다.",
    selector: { namespace: "portfolio", recordType: "position" },
    columns: [
      { id: "symbol", label: "종목", path: "/value/symbol" },
      { id: "market", label: "시장", path: "/value/market" },
      { id: "quantity", label: "수량", path: "/value/quantity", format: "number" },
      { id: "average-cost", label: "평균 단가", path: "/value/averageCost", format: "number" },
      { id: "currency", label: "통화", path: "/value/currency" },
      { id: "account", label: "계좌", path: "/value/accountLabel" },
    ],
    editLabel: "수량 직접 변경",
    editFields: [{
      id: "quantity-edit",
      label: "새 수량",
      path: "/value/quantity",
      control: "number",
      required: true,
      min: 0,
      step: 0.000001,
    }],
  }],
  actions: [{
    id: "trade",
    title: "매수·매도 기록",
    description: "자동 주문은 실행하지 않으며, 메모리 변경 제안만 만듭니다.",
    submitLabel: "변경 미리보기",
    inputSchema: feedbackInputSchema,
    fields: [
      { id: "symbol", label: "종목", path: "/symbol", control: "text", required: true },
      { id: "market", label: "시장", path: "/market", control: "text", required: true },
      { id: "side", label: "구분", path: "/side", control: "select", required: true, options: [{ label: "매수", value: "buy" }, { label: "매도", value: "sell" }] },
      { id: "quantity", label: "수량", path: "/quantity", control: "number", required: true, min: 0.000001, step: 0.000001 },
      { id: "price", label: "체결 단가", path: "/price", control: "number", required: true, min: 0.000001, step: 0.000001 },
      { id: "fees", label: "수수료", path: "/fees", control: "number", required: true, min: 0, step: 0.000001 },
      { id: "currency", label: "통화", path: "/currency", control: "text", required: true },
      { id: "account", label: "계좌", path: "/accountLabel", control: "text" },
      { id: "executed-at", label: "체결 시각", path: "/executedAt", control: "datetime-local", required: true },
    ],
  }],
};

function isObject(value: JsonValue): value is Record<string, JsonValue> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function finiteNumber(value: JsonValue | undefined, label: string) {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${label} 값은 유한한 숫자여야 합니다.`);
  return value;
}

const zero = BigInt(0);
const two = BigInt(2);
const ten = BigInt(10);
const decimalScale = BigInt(1_000_000);
const maxScaledDecimal = BigInt(1_000_000_000_000) * decimalScale;

function scaledDecimal(value: number, label: string) {
  finiteNumber(value, label);
  const match = value.toString().toLowerCase().match(/^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/);
  if (!match) throw new Error(`${label} 값을 고정 소수로 변환할 수 없습니다.`);
  const negative = match[1] === "-";
  const digits = BigInt(`${match[2]}${match[3] ?? ""}`);
  const exponent = Number(match[4] ?? 0) - (match[3]?.length ?? 0) + 6;
  let scaled: bigint;
  if (exponent >= 0) scaled = digits * (ten ** BigInt(exponent));
  else {
    const divisor = ten ** BigInt(-exponent);
    scaled = (digits + divisor / two) / divisor;
  }
  const result = negative ? -scaled : scaled;
  if (result > maxScaledDecimal || result < -maxScaledDecimal) throw new Error(`${label} 값이 허용 범위를 벗어났습니다.`);
  return result;
}

function divideHalfUp(numerator: bigint, denominator: bigint) {
  if (denominator <= zero || numerator < zero) throw new Error("고정 소수 계산 범위가 올바르지 않습니다.");
  return (numerator + denominator / two) / denominator;
}

function scaledNumber(value: bigint) {
  const negative = value < zero;
  const absolute = negative ? -value : value;
  const whole = absolute / decimalScale;
  const fraction = (absolute % decimalScale).toString().padStart(6, "0").replace(/0+$/, "");
  return Number(`${negative ? "-" : ""}${whole}${fraction ? `.${fraction}` : ""}`);
}

function normalizedText(value: JsonValue | undefined, label: string) {
  const result = typeof value === "string" ? value.trim() : "";
  if (!result) throw new Error(`${label} 값이 필요합니다.`);
  return result;
}

function recordValue(record: MemoryRecord) {
  return isObject(record.value) ? record.value : undefined;
}

export const portfolioTrackerPack: DomainPack = defineImmutableBuiltIn({
  id: "portfolio-tracker",
  manifest: {
    id: "portfolio-tracker",
    version: "2.0.0",
    contractVersion: "1.0",
    implementationDigest: "sha256:930cfd55084ad9f8dcdd17adb1dbe95d8d91f87ea8c5069a2cf5c9178b1038f3",
    capabilities: ["validator", "reducer", "projector", "input_adapter", "feedback_adapter"],
  },
  name: "포트폴리오 추적",
  description: "거래·포지션·제약 조건을 범용 메모리 레코드로 관리하는 사전 정의 pack입니다.",
  kind: "predefined",
  evidenceQualityPolicy: DEFAULT_EVIDENCE_QUALITY_POLICY,
  memorySchema,
  feedbackInputSchema,
  memoryUiSchema,
  scheduleTemplates: [{
    id: "kr-market-sessions",
    version: "1.0.0",
    label: "한국 장 전·장 중·마감 전",
    description: "한국 시장의 세 시점에서 같은 포트폴리오 메모리를 기준으로 분석합니다.",
    scheduleTriggers: [{
      label: "한국 장 시작 전",
      scheduleKind: "weekdays",
      weekdays: [1, 2, 3, 4, 5],
      time: "08:30",
      timezone: "Asia/Seoul",
      holidayPolicy: "run",
      holidays: [],
      missedRunPolicy: "run_once",
      contextVariables: { market: "KR", session: "pre_open" },
    }, {
      label: "한국 장 중",
      scheduleKind: "weekdays",
      weekdays: [1, 2, 3, 4, 5],
      time: "12:00",
      timezone: "Asia/Seoul",
      holidayPolicy: "run",
      holidays: [],
      missedRunPolicy: "run_once",
      contextVariables: { market: "KR", session: "intraday" },
    }, {
      label: "한국 장 마감 전",
      scheduleKind: "weekdays",
      weekdays: [1, 2, 3, 4, 5],
      time: "15:10",
      timezone: "Asia/Seoul",
      holidayPolicy: "run",
      holidays: [],
      missedRunPolicy: "run_once",
      contextVariables: { market: "KR", session: "pre_close" },
    }],
  }, {
    id: "us-market-sessions",
    version: "1.0.0",
    label: "미국 장 전·장 중·마감 전",
    description: "미국 동부 현지 시각을 기준으로 세 번 포트폴리오 전략을 분석합니다.",
    scheduleTriggers: [{
      label: "미국 장 시작 전",
      scheduleKind: "weekdays",
      weekdays: [1, 2, 3, 4, 5],
      time: "08:30",
      timezone: "America/New_York",
      holidayPolicy: "run",
      holidays: [],
      missedRunPolicy: "run_once",
      contextVariables: { market: "US", session: "pre_open" },
    }, {
      label: "미국 장 중",
      scheduleKind: "weekdays",
      weekdays: [1, 2, 3, 4, 5],
      time: "12:30",
      timezone: "America/New_York",
      holidayPolicy: "run",
      holidays: [],
      missedRunPolicy: "run_once",
      contextVariables: { market: "US", session: "intraday" },
    }, {
      label: "미국 장 마감 전",
      scheduleKind: "weekdays",
      weekdays: [1, 2, 3, 4, 5],
      time: "15:30",
      timezone: "America/New_York",
      holidayPolicy: "run",
      holidays: [],
      missedRunPolicy: "run_once",
      contextVariables: { market: "US", session: "pre_close" },
    }],
  }],
  sampleMemoryOperations: [{
    operation: "create",
    namespace: "portfolio",
    recordType: "position",
    key: "example-krw-primary",
    label: "EXAMPLE 현재 보유",
    value: {
      symbol: "EXAMPLE",
      market: "KR",
      quantity: 5,
      averageCost: 100,
      currency: "KRW",
      accountLabel: "기본",
    },
    managementState: "tracking",
    priority: 70,
    tags: ["position"],
  }],
  dataRequirements: ["portfolio_state", "market_context"],
  evidenceRequirements: [{
    id: "runtime-variables",
    adapterId: "runtime_variables",
    title: "Portfolio state and market context",
    required: true,
    trustTier: "primary",
  }],
  validateRecord(record, schema) {
    const issues = validateMemoryRecord(record, schema);
    if (isObject(record.value)) {
      for (const [key, value] of Object.entries(record.value)) {
        if (typeof value === "number" && !Number.isFinite(value)) issues.push({ path: `/value/${key}`, message: "유한한 숫자여야 합니다." });
      }
    }
    return issues;
  },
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
  feedbackAdapter({ feedback, context }) {
    if (feedback.mode !== "structured") throw new Error("포트폴리오 구조화 피드백 형식이 필요합니다.");
    if (!isObject(feedback.input)) throw new Error("거래 입력은 JSON 객체여야 합니다.");
    for (const [key, value] of Object.entries(feedback.input)) {
      if (typeof value === "number" && !Number.isFinite(value)) throw new Error(`/${key}: 유한한 숫자여야 합니다.`);
    }
    const issues = validateJsonSchema(feedback.input, feedbackInputSchema);
    if (issues.length) throw new Error(issues.map((issue) => `${issue.path || "/"}: ${issue.message}`).join("\n"));

    const input = feedback.input;
    const symbol = normalizedText(input.symbol, "종목").toUpperCase();
    const market = normalizedText(input.market, "시장").toUpperCase();
    const currency = normalizedText(input.currency, "통화").toUpperCase();
    const accountLabel = typeof input.accountLabel === "string" && input.accountLabel.trim() ? input.accountLabel.trim() : undefined;
    const side = input.side === "buy" || input.side === "sell" ? input.side : undefined;
    if (!side) throw new Error("매수·매도 구분이 올바르지 않습니다.");
    const quantity = scaledDecimal(finiteNumber(input.quantity, "수량"), "수량");
    const price = scaledDecimal(finiteNumber(input.price, "체결 단가"), "체결 단가");
    const fees = scaledDecimal(finiteNumber(input.fees, "수수료"), "수수료");
    if (quantity <= zero || price <= zero || fees < zero) throw new Error("수량·단가는 양수이고 수수료는 0 이상이어야 합니다.");
    const executedAt = normalizedText(input.executedAt, "체결 시각");

    const matches = context.records.filter((record) => {
      if (record.recordType !== "position") return false;
      const value = recordValue(record);
      const storedSymbol = typeof value?.symbol === "string" ? value.symbol.trim().toUpperCase() : "";
      const storedMarket = typeof value?.market === "string" ? value.market.trim().toUpperCase() : "";
      const storedCurrency = typeof value?.currency === "string" ? value.currency.trim().toUpperCase() : "";
      const storedAccount = typeof value?.accountLabel === "string" && value.accountLabel.trim() ? value.accountLabel.trim() : undefined;
      return storedSymbol === symbol && storedMarket === market && storedCurrency === currency && storedAccount === accountLabel;
    });
    if (matches.length > 1) throw new Error("동일한 보유 식별자에 해당하는 레코드가 여러 개입니다.");
    const current = matches[0];
    const currentValue = current ? recordValue(current) : undefined;
    const currentQuantity = currentValue ? scaledDecimal(finiteNumber(currentValue.quantity, "현재 수량"), "현재 수량") : zero;
    const currentAverageCost = currentValue ? scaledDecimal(finiteNumber(currentValue.averageCost, "현재 평균 단가"), "현재 평균 단가") : zero;
    if (currentQuantity < zero || currentAverageCost < zero) throw new Error("현재 보유 값이 올바르지 않습니다.");
    if (side === "sell" && !current) throw new Error("매도할 현재 보유 레코드가 없습니다.");
    if (side === "sell" && quantity > currentQuantity) throw new Error("현재 수량보다 많이 매도할 수 없습니다.");

    const nextQuantity = side === "buy" ? currentQuantity + quantity : currentQuantity - quantity;
    if (nextQuantity < zero) throw new Error("변경 후 수량은 음수가 될 수 없습니다.");
    const nextAverageCost = side === "buy"
      ? divideHalfUp((currentQuantity * currentAverageCost) + (quantity * price) + (fees * decimalScale), nextQuantity)
      : nextQuantity === zero ? zero : currentAverageCost;
    const transactionValue: Record<string, JsonValue> = {
      symbol,
      market,
      side,
      quantity: scaledNumber(quantity),
      price: scaledNumber(price),
      fees: scaledNumber(fees),
      currency,
      executedAt,
      ...(accountLabel ? { accountLabel } : {}),
    };
    const positionValue: Record<string, JsonValue> = {
      symbol,
      market,
      quantity: scaledNumber(nextQuantity),
      averageCost: scaledNumber(nextAverageCost),
      currency,
      ...(accountLabel ? { accountLabel } : {}),
    };
    const positionOperation = current
      ? {
          operation: "patch" as const,
          recordId: current.id,
          patch: [
            { op: "replace" as const, path: "/value/quantity", value: scaledNumber(nextQuantity) },
            { op: "replace" as const, path: "/value/averageCost", value: scaledNumber(nextAverageCost) },
          ],
        }
      : {
          operation: "create" as const,
          namespace: "portfolio",
          recordType: "position",
          key: `position-${market}-${symbol}-${accountLabel ?? "default"}`.toLowerCase(),
          label: `${symbol} 현재 보유`,
          value: positionValue,
          managementState: "tracking" as const,
          priority: 70,
          tags: ["position"],
        };
    return {
      normalizedFeedback: { mode: "structured", adapter: "portfolio-tracker@2", input: transactionValue },
      operations: [{
        operation: "create",
        namespace: "portfolio",
        recordType: "transaction",
        key: `transaction-${context.createKey()}`,
        label: `${symbol} ${side === "buy" ? "매수" : "매도"}`,
        value: transactionValue,
        managementState: "tracking",
        priority: 70,
        tags: ["transaction"],
      }, positionOperation],
    };
  },
}, "portfolio-tracker@2.0.0");
