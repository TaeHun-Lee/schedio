import { actorFromRequest } from "@/lib/server/auth";
import { AppError, routeHandler } from "@/lib/server/errors";
import { applyMemoryChange } from "@/lib/server/schedioRepository";
import { readJson } from "@/lib/server/validation";
import type { MemoryStatus } from "@/types/automation";

const statuses = new Set<MemoryStatus>([
  "tracking",
  "important",
  "in_progress",
  "blocked",
  "resolved",
  "ignored",
]);

/** @deprecated Compatibility adapter. Product UI must use proposal preview + approve. */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return routeHandler(request, async () => {
    const actor = actorFromRequest(request);
    const { id } = await context.params;
    const input = await readJson<{
      expectedRevision?: number;
      expectedMemoryVersion?: number;
      memoryItemId?: string;
      subject?: string;
      nextStatus?: MemoryStatus;
      nextNote?: string;
      nextPriority?: number;
      runId?: string;
      resultItemId?: string;
      source?: "user" | "result_suggestion";
    }>(request);
    if (
      !Number.isInteger(input.expectedRevision)
      || !Number.isInteger(input.expectedMemoryVersion)
      || !input.nextStatus
      || !statuses.has(input.nextStatus)
    ) {
      throw new AppError("VALIDATION_ERROR", "메모리 변경 값이 올바르지 않습니다.", 400);
    }
    return Response.json(await applyMemoryChange(actor, id, {
      expectedRevision: input.expectedRevision as number,
      expectedMemoryVersion: input.expectedMemoryVersion as number,
      memoryItemId: input.memoryItemId,
      subject: input.subject,
      nextStatus: input.nextStatus,
      nextNote: input.nextNote,
      nextPriority: input.nextPriority,
      runId: input.runId,
      resultItemId: input.resultItemId,
      source: input.source,
    }));
  });
}
