import type {
  LegacyMemoryEvent,
  MemoryItem,
} from "@/types/automation";
import type {
  MemoryEvent,
  MemoryRecord,
} from "@/types/domain";

export function legacyMemoryItemToRecord(
  item: MemoryItem,
  schemaVersion = 1,
): MemoryRecord {
  return {
    id: item.id,
    automationId: item.automationId,
    namespace: "general",
    recordType: "note",
    key: item.subject,
    label: item.subject,
    value: item.note ?? item.subject,
    managementState: item.status,
    managementNote: item.note,
    priority: item.priority,
    tags: [],
    schemaVersion,
    provenance: {
      source: item.updatedBy === "system" ? "system" : "user",
      actorId: item.updatedById,
      sourceRunId: item.sourceRunId,
    },
    updatedBy: item.updatedBy,
    updatedById: item.updatedById,
    updatedAt: item.updatedAt,
  };
}

export function memoryRecordToLegacyItem(record: MemoryRecord): MemoryItem {
  const note = record.managementNote
    ?? (typeof record.value === "string" ? record.value : undefined);
  return {
    id: record.id,
    automationId: record.automationId,
    subject: record.label,
    status: record.managementState,
    note,
    priority: record.priority,
    sourceRunId: record.provenance.sourceRunId,
    updatedBy: record.updatedBy,
    updatedById: record.updatedById,
    updatedAt: record.updatedAt,
  };
}

export function normalizeSnapshotRecords(
  records: unknown,
  legacyItems: MemoryItem[],
  schemaVersion: number,
) {
  if (Array.isArray(records) && records.length) {
    const first = records[0] as Partial<MemoryRecord>;
    if (first && typeof first === "object" && "recordType" in first) {
      return records as MemoryRecord[];
    }
  }
  return legacyItems.map((item) => legacyMemoryItemToRecord(item, schemaVersion));
}

export function legacyMemoryEventToKernel(
  event: LegacyMemoryEvent,
  schemaVersion = 1,
): MemoryEvent {
  const toRecord = (item?: Partial<MemoryItem>) => {
    if (!item?.id || !item.automationId || !item.subject || !item.status) return undefined;
    return legacyMemoryItemToRecord({
      id: item.id,
      automationId: item.automationId,
      subject: item.subject,
      status: item.status,
      note: item.note,
      priority: item.priority ?? 50,
      sourceRunId: item.sourceRunId,
      updatedBy: item.updatedBy ?? "user",
      updatedById: item.updatedById ?? event.actorId,
      updatedAt: item.updatedAt ?? event.createdAt,
    }, schemaVersion);
  };
  return {
    id: event.id,
    automationId: event.automationId,
    memoryRecordId: event.memoryItemId,
    eventType: event.eventType === "status_change" || event.eventType === "note" || event.eventType === "priority"
      ? "patch"
      : event.eventType,
    before: toRecord(event.before),
    after: toRecord(event.after),
    schemaVersion,
    source: event.source,
    actorId: event.actorId,
    createdAt: event.createdAt,
  };
}
