import { validateJsonSchema } from "../memoryKernel.ts";
import { portfolioTrackerPack } from "./portfolioTracker.ts";
import type { DomainPack } from "../domainRegistry.ts";
import { defineImmutableBuiltIn } from "../immutableBuiltInDefinition.ts";
import type { JsonSchema, JsonValue, MemoryRecord } from "@/types/domain";

const zero = BigInt(0);
const two = BigInt(2);
const ten = BigInt(10);
const decimalScale = BigInt(1_000_000);
const maxScaledDecimal = BigInt(1_000_000_000_000) * decimalScale;

function objectValue(value: JsonValue): value is Record<string, JsonValue> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function recordValue(record: MemoryRecord) {
  return objectValue(record.value) ? record.value : undefined;
}

function finiteNumber(value: JsonValue | undefined, label: string) {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${label} must be a finite number.`);
  return value;
}

function scaledDecimal(value: number, label: string) {
  finiteNumber(value, label);
  const match = value.toString().toLowerCase().match(/^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/);
  if (!match) throw new Error(`${label} cannot be represented as a fixed decimal.`);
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
  if (result > maxScaledDecimal || result < -maxScaledDecimal) throw new Error(`${label} is outside the supported decimal range.`);
  return result;
}

function divideHalfUp(numerator: bigint, denominator: bigint) {
  if (denominator <= zero || numerator < zero) throw new Error("Fixed-decimal calculation is outside the supported range.");
  return (numerator + denominator / two) / denominator;
}

function scaledNumber(value: bigint) {
  const negative = value < zero;
  const absolute = negative ? -value : value;
  const whole = absolute / decimalScale;
  const fraction = (absolute % decimalScale).toString().padStart(6, "0").replace(/0+$/, "");
  return Number(`${negative ? "-" : ""}${whole}${fraction ? `.${fraction}` : ""}`);
}

function normalizedText(value: JsonValue | undefined, label: string, uppercase = false) {
  const normalized = typeof value === "string" ? value.normalize("NFKC").trim() : "";
  if (!normalized) throw new Error(`${label} is required.`);
  return uppercase ? normalized.toLocaleUpperCase("en-US") : normalized;
}

function optionalAccount(value: JsonValue | undefined) {
  if (value === undefined) return undefined;
  return normalizedText(value, "accountLabel");
}

function identityText(value: JsonValue | undefined) {
  return typeof value === "string" ? value.normalize("NFKC").trim().toLocaleUpperCase("en-US") : "";
}

function canonicalInstant(value: JsonValue | undefined) {
  const input = normalizedText(value, "executedAt");
  const match = input.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})?$/);
  if (!match) throw new Error("executedAt must be an ISO date-time with an optional Z/offset.");
  const [year, month, day, hour, minute, second] = match.slice(1, 7).map((part, index) => Number(part ?? (index === 5 ? "0" : "")));
  const wall = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (wall.getUTCFullYear() !== year || wall.getUTCMonth() !== month - 1 || wall.getUTCDate() !== day
    || wall.getUTCHours() !== hour || wall.getUTCMinutes() !== minute || wall.getUTCSeconds() !== second) {
    throw new Error("executedAt is not a valid calendar instant.");
  }
  const withZone = match[8] ? input : `${input}Z`;
  const timestamp = Date.parse(withZone);
  if (!Number.isFinite(timestamp)) throw new Error("executedAt is not a valid instant.");
  return new Date(timestamp).toISOString();
}

function positionIdentity(value: Record<string, JsonValue>) {
  return {
    symbol: identityText(value.symbol),
    market: identityText(value.market),
    currency: identityText(value.currency),
    account: identityText(value.accountLabel),
    accountLabel: typeof value.accountLabel === "string" && value.accountLabel.trim()
      ? value.accountLabel.normalize("NFKC").trim()
      : undefined,
  };
}

const feedbackInputSchema = portfolioTrackerPack.feedbackInputSchema as JsonSchema;

/**
 * V2.1 is a new exact implementation identity. V2.0 remains registered and
 * resolvable unchanged for historical DomainDefinition/RunIntent refs.
 */
export const portfolioTrackerPackV21: DomainPack = defineImmutableBuiltIn({
  ...portfolioTrackerPack,
  manifest: {
    ...portfolioTrackerPack.manifest,
    version: "2.1.0",
    implementationDigest: "sha256:4f81a67653849bd9e9598e6b3c11ead01991b13edce0297b41c5e80c6ddfe693",
  },
  feedbackAdapter({ feedback, context }) {
    if (feedback.mode !== "structured") throw new Error("Portfolio feedback must be structured.");
    if (!objectValue(feedback.input)) throw new Error("Trade input must be a JSON object.");
    for (const [key, value] of Object.entries(feedback.input)) {
      if (typeof value === "number" && !Number.isFinite(value)) throw new Error(`/${key}: must be finite.`);
    }
    const issues = validateJsonSchema(feedback.input, feedbackInputSchema);
    if (issues.length) throw new Error(issues.map((issue) => `${issue.path || "/"}: ${issue.message}`).join("\n"));

    const input = feedback.input;
    const symbol = normalizedText(input.symbol, "symbol", true);
    const market = normalizedText(input.market, "market", true);
    const currency = normalizedText(input.currency, "currency", true);
    const requestedAccount = optionalAccount(input.accountLabel);
    const requestedAccountIdentity = identityText(requestedAccount);
    const side = input.side === "buy" || input.side === "sell" ? input.side : undefined;
    if (!side) throw new Error("side must be buy or sell.");
    const quantity = scaledDecimal(finiteNumber(input.quantity, "quantity"), "quantity");
    const price = scaledDecimal(finiteNumber(input.price, "price"), "price");
    const fees = scaledDecimal(finiteNumber(input.fees, "fees"), "fees");
    if (quantity <= zero || price <= zero || fees < zero) throw new Error("quantity and price must be positive and fees must be nonnegative.");
    const executedAt = canonicalInstant(input.executedAt);

    const candidates = context.records.filter((record) => {
      if (record.recordType !== "position") return false;
      const value = recordValue(record);
      if (!value) return false;
      const identity = positionIdentity(value);
      return identity.symbol === symbol && identity.market === market && identity.currency === currency;
    });
    const matches = requestedAccount === undefined
      ? candidates
      : candidates.filter((record) => positionIdentity(recordValue(record)!).account === requestedAccountIdentity);
    if (matches.length > 1) {
      throw new Error(requestedAccount === undefined
        ? "accountLabel is required because multiple matching positions exist."
        : "Multiple records match the exact position identity.");
    }
    const current = matches[0];
    const currentValue = current ? recordValue(current) : undefined;
    const resolvedAccount = requestedAccount ?? (currentValue ? positionIdentity(currentValue).accountLabel : undefined);
    const resolvedAccountIdentity = identityText(resolvedAccount);
    const currentQuantity = currentValue ? scaledDecimal(finiteNumber(currentValue.quantity, "current quantity"), "current quantity") : zero;
    const currentAverageCost = currentValue ? scaledDecimal(finiteNumber(currentValue.averageCost, "current averageCost"), "current averageCost") : zero;
    if (currentQuantity < zero || currentAverageCost < zero) throw new Error("Current position values are invalid.");
    if (side === "sell" && !current) throw new Error("A sell requires an existing position.");
    if (side === "sell" && quantity > currentQuantity) throw new Error("Cannot sell more than the current quantity.");

    const nextQuantity = side === "buy" ? currentQuantity + quantity : currentQuantity - quantity;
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
      ...(resolvedAccount ? { accountLabel: resolvedAccount } : {}),
    };
    const positionValue: Record<string, JsonValue> = {
      symbol,
      market,
      quantity: scaledNumber(nextQuantity),
      averageCost: scaledNumber(nextAverageCost),
      currency,
      ...(resolvedAccount ? { accountLabel: resolvedAccount } : {}),
    };
    const positionOperation = current
      ? {
          operation: "patch" as const,
          recordId: current.id,
          patch: [
            ...(currentValue!.symbol === symbol ? [] : [{ op: "replace" as const, path: "/value/symbol", value: symbol }]),
            ...(currentValue!.market === market ? [] : [{ op: "replace" as const, path: "/value/market", value: market }]),
            ...(currentValue!.currency === currency ? [] : [{ op: "replace" as const, path: "/value/currency", value: currency }]),
            { op: "replace" as const, path: "/value/quantity", value: scaledNumber(nextQuantity) },
            { op: "replace" as const, path: "/value/averageCost", value: scaledNumber(nextAverageCost) },
            ...(resolvedAccount && Object.hasOwn(currentValue!, "accountLabel") && currentValue!.accountLabel !== resolvedAccount
              ? [{ op: "replace" as const, path: "/value/accountLabel", value: resolvedAccount }]
              : []),
          ],
        }
      : {
          operation: "create" as const,
          namespace: "portfolio",
          recordType: "position",
          key: ["position", market, symbol, currency, resolvedAccountIdentity || "DEFAULT"]
            .map((part) => encodeURIComponent(part.toLocaleLowerCase("en-US"))).join(":"),
          label: `${symbol} current position`,
          value: positionValue,
          managementState: "tracking" as const,
          priority: 70,
          tags: ["position"],
        };
    return {
      normalizedFeedback: { mode: "structured", adapter: "portfolio-tracker@2.1", input: transactionValue },
      operations: [{
        operation: "create",
        namespace: "portfolio",
        recordType: "transaction",
        key: `transaction-${context.createKey()}`,
        label: `${symbol} ${side}`,
        value: transactionValue,
        managementState: "tracking",
        priority: 70,
        tags: ["transaction"],
      }, positionOperation],
    };
  },
}, "portfolio-tracker@2.1.0");
