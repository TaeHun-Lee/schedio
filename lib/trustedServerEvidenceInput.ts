import { isEvidenceIdentifier } from "./evidenceIdentity.ts";
import { snapshotStrictJsonData } from "./memoryUiSchema.ts";
import { AppError } from "./server/errors.ts";
import type { EvidenceAdapterInputAuthority, JsonValue } from "@/types/domain";

export interface TrustedServerEvidenceInput {
  readonly namespace: string;
  readonly publisher: string;
  readonly values: Readonly<Record<string, JsonValue>>;
}

const trustedServerEvidenceInputs = new WeakSet<object>();

function deepFreeze<T>(value: T, seen = new WeakSet<object>()): T {
  if (typeof value !== "object" || value === null || seen.has(value)) return value;
  seen.add(value);
  for (const descriptor of Object.values(Object.getOwnPropertyDescriptors(value))) {
    if ("value" in descriptor) deepFreeze(descriptor.value, seen);
  }
  return Object.freeze(value);
}

/** Creates a non-serializable, process-local boundary for trusted provider input. */
export function createTrustedServerEvidenceInput(input: {
  namespace: string;
  publisher: string;
  values: Record<string, JsonValue>;
}): TrustedServerEvidenceInput {
  if (!isEvidenceIdentifier(input.namespace)
    || !input.publisher.trim()
    || input.publisher.length > 160) {
    throw new AppError("EVIDENCE_SERVER_INPUT_INVALID", "Trusted server evidence input identity is invalid.", 400);
  }
  let values: Record<string, JsonValue>;
  try {
    values = snapshotStrictJsonData(input.values, "Trusted server evidence input values");
  } catch {
    throw new AppError("EVIDENCE_SERVER_INPUT_INVALID", "Trusted server evidence input values are invalid.", 400);
  }
  const boundary = deepFreeze({ namespace: input.namespace, publisher: input.publisher, values });
  trustedServerEvidenceInputs.add(boundary);
  return boundary;
}

export function resolveTrustedServerEvidenceInput(
  authority: EvidenceAdapterInputAuthority,
  inputs: readonly TrustedServerEvidenceInput[],
) {
  if (authority.kind !== "server_owned") return undefined;
  return inputs.find((item) => (
    trustedServerEvidenceInputs.has(item as object)
    && item.namespace === authority.namespace
    && item.publisher === authority.publisher
  ));
}
