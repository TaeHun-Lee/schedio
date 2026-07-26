import {
  projectMemoryRecords,
  reduceMemory,
  validateMemoryRecord,
  type ReduceMemoryInput,
  type ReducedMemory,
  type SchemaValidationIssue,
} from "./memoryKernel.ts";
import { portfolioTrackerPack } from "./domainPacks/portfolioTracker.ts";
import type { FeedbackSubmission } from "@/types/automation";
import type { AdaptedFeedback, FeedbackAdapterContext } from "./feedbackContract";
import type {
  DomainPackDescriptor,
  EvidenceItem,
  JsonSchema,
  MemoryRecord,
} from "@/types/domain";

export interface DomainPack extends DomainPackDescriptor {
  validateRecord?: (record: MemoryRecord, schema?: JsonSchema) => SchemaValidationIssue[];
  reduceMemory?: (input: ReduceMemoryInput) => ReducedMemory;
  projectMemory?: (records: MemoryRecord[]) => string;
  collectInput?: (input: {
    variables: Record<string, string>;
    capturedAt: string;
  }) => Promise<EvidenceItem[]>;
  feedbackAdapter?: (input: {
    feedback: FeedbackSubmission;
    context: FeedbackAdapterContext;
  }) => AdaptedFeedback;
}

export const genericDomainPack: DomainPack = {
  id: "generic",
  manifest: {
    id: "generic",
    version: "1.0.0",
    contractVersion: "1.0",
    implementationDigest: "sha256:8b9d01f6092c0d401dc48f5a1529d88b3c6de72e57269a632557438973bf2437",
    capabilities: ["validator", "reducer", "projector", "input_adapter"],
  },
  name: "범용 자유형",
  description: "스키마 없이 문자열과 JSON 메모리를 사용하는 기본 도메인입니다.",
  kind: "generic",
  dataRequirements: [],
  evidenceRequirements: [{
    id: "runtime-variables",
    adapterId: "runtime_variables",
    title: "Execution variables",
    required: false,
    trustTier: "primary",
  }],
  validateRecord: validateMemoryRecord,
  reduceMemory,
  projectMemory: projectMemoryRecords,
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

const packs = new Map<string, DomainPack>([
  [genericDomainPack.id, genericDomainPack],
  [portfolioTrackerPack.id, portfolioTrackerPack],
]);

export function registerDomainPack(pack: DomainPack) {
  if (!pack.id.trim() || pack.id === "generic") {
    throw new Error("도메인 pack ID가 올바르지 않습니다.");
  }
  if (packs.has(pack.id)) throw new Error(`Domain pack이 이미 등록되어 있습니다: ${pack.id}`);
  if (pack.manifest.id !== pack.id || !/^sha256:[a-f0-9]{64}$/.test(pack.manifest.implementationDigest)) {
    throw new Error("Domain pack manifest가 올바르지 않습니다.");
  }
  packs.set(pack.id, pack);
}

export function resolveDomainPack(packId = "generic", options?: { allowLegacyFallback?: boolean }) {
  const pack = packs.get(packId);
  if (pack) return pack;
  if (options?.allowLegacyFallback) return genericDomainPack;
  throw new Error(`고정된 Domain pack을 찾을 수 없습니다: ${packId}`);
}

export function listDomainPacks(): DomainPackDescriptor[] {
  return [...packs.values()].map((pack) => ({
    id: pack.id,
    name: pack.name,
    description: pack.description,
    kind: pack.kind,
    manifest: { ...pack.manifest, capabilities: [...pack.manifest.capabilities] },
    memorySchema: pack.memorySchema,
    reportSchema: pack.reportSchema,
    feedbackInputSchema: pack.feedbackInputSchema,
    sampleMemoryOperations: pack.sampleMemoryOperations?.map((operation) => structuredClone(operation)),
    dataRequirements: [...pack.dataRequirements],
    evidenceRequirements: pack.evidenceRequirements.map((item) => structuredClone(item)),
  }));
}
