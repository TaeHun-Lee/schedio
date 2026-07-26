import { actorFromRequest } from "@/lib/server/auth";
import { AppError, routeHandler } from "@/lib/server/errors";
import { getRun } from "@/lib/server/executionService";
import { applyMemoryChange } from "@/lib/server/schedioRepository";
import { readJson } from "@/lib/server/validation";
import type { MemoryStatus } from "@/types/automation";

/** @deprecated Compatibility adapter. Product UI must use run feedback preview + approve. */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return routeHandler(request, async () => {
    const actor = actorFromRequest(request);
    const { id } = await context.params;
    const run = await getRun(actor, id);
    const input = await readJson<{
      expectedRevision?: number;
      expectedMemoryVersion?: number;
      memoryItemId?: string;
      subject?: string;
      nextStatus?: MemoryStatus;
      nextNote?: string;
      nextPriority?: number;
      resultItemId?: string;
      suggestionId?: string;
    }>(request);
    if (
      !input.nextStatus
      || !Number.isInteger(input.expectedRevision)
      || !Number.isInteger(input.expectedMemoryVersion)
    ) {
      throw new AppError("VALIDATION_ERROR", "사용자 업데이트 값이 올바르지 않습니다.", 400);
    }
    return Response.json(await applyMemoryChange(actor, run.automationId, {
      expectedRevision: input.expectedRevision as number,
      expectedMemoryVersion: input.expectedMemoryVersion as number,
      memoryItemId: input.memoryItemId,
      subject: input.subject,
      nextStatus: input.nextStatus,
      nextNote: input.nextNote,
      nextPriority: input.nextPriority,
      runId: id,
      resultItemId: input.resultItemId ?? input.suggestionId,
      source: input.suggestionId ? "result_suggestion" : "user",
    }));
  });
}
