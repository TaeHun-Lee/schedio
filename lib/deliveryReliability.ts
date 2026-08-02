export const MAX_DELIVERY_ATTEMPTS = 3;

export interface DeliveryTransportResult {
  responseCode?: number;
  errorCode?: string;
}

export interface DeliveryAttemptFinalization extends DeliveryTransportResult {
  status: "succeeded" | "retrying" | "failed";
  nextAttemptAt?: string;
  completedAt?: string;
}

export function isDeliveryPublicationEligible(validationSummary: unknown, runStatus: unknown) {
  if (runStatus !== "succeeded") return false;
  if (!validationSummary || typeof validationSummary !== "object" || Array.isArray(validationSummary)) {
    return false;
  }
  const decision = (validationSummary as { publicationDecision?: unknown }).publicationDecision;
  return Boolean(decision)
    && typeof decision === "object"
    && !Array.isArray(decision)
    && (decision as { outcome?: unknown }).outcome === "pass";
}

export function deliveryTransportResponse(response: { ok: boolean; status: number }): DeliveryTransportResult {
  return {
    responseCode: response.status,
    ...(response.ok ? {} : { errorCode: `HTTP_${response.status}` }),
  };
}

export function deliveryTransportFailure(error: unknown): DeliveryTransportResult {
  return {
    errorCode: error instanceof Error && error.name === "AbortError"
      ? "DELIVERY_TIMEOUT"
      : "DELIVERY_FAILED",
  };
}

export function projectDeliveryAttemptFinalization(input: {
  attempt: number;
  transport: DeliveryTransportResult;
  finalizedAt: string;
}): DeliveryAttemptFinalization {
  const shouldRetry = Boolean(input.transport.errorCode) && input.attempt < MAX_DELIVERY_ATTEMPTS;
  if (!input.transport.errorCode) {
    return {
      status: "succeeded",
      ...(input.transport.responseCode === undefined ? {} : {
        responseCode: input.transport.responseCode,
      }),
      completedAt: input.finalizedAt,
    };
  }
  if (!shouldRetry) {
    return {
      status: "failed",
      ...(input.transport.responseCode === undefined ? {} : {
        responseCode: input.transport.responseCode,
      }),
      errorCode: input.transport.errorCode,
      completedAt: input.finalizedAt,
    };
  }
  const finalizedAtMs = Date.parse(input.finalizedAt);
  if (!Number.isFinite(finalizedAtMs)) throw new TypeError("finalizedAt must be a valid timestamp");
  return {
    status: "retrying",
    ...(input.transport.responseCode === undefined ? {} : {
      responseCode: input.transport.responseCode,
    }),
    errorCode: input.transport.errorCode,
    nextAttemptAt: new Date(finalizedAtMs + 2 ** input.attempt * 60_000).toISOString(),
  };
}

export async function executeClaimedWebhookAttempt(input: {
  attempt: number;
  claim: () => Promise<boolean>;
  send: () => Promise<{ ok: boolean; status: number }>;
  finalizedAt: () => string;
  finalize: (finalization: DeliveryAttemptFinalization) => Promise<void>;
}) {
  if (!await input.claim()) return { outcome: "duplicate" as const };
  let transport: DeliveryTransportResult;
  try {
    transport = deliveryTransportResponse(await input.send());
  } catch (error) {
    transport = deliveryTransportFailure(error);
  }
  const finalization = projectDeliveryAttemptFinalization({
    attempt: input.attempt,
    transport,
    finalizedAt: input.finalizedAt(),
  });
  await input.finalize(finalization);
  return { outcome: "finalized" as const, finalization };
}
