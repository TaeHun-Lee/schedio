import { persistMemoryUpdate } from "@/lib/server/workspaceRepository";
import type { MemoryStatus } from "@/types/automation";

const allowedStatuses = new Set<MemoryStatus>([
  "tracking",
  "important",
  "in_progress",
  "blocked",
  "resolved",
  "ignored",
]);

export async function POST(request: Request) {
  try {
    const input = await request.json() as {
      automationId?: string;
      runId?: string;
      resultItemId?: string;
      memoryItemId?: string;
      nextStatus?: MemoryStatus;
      nextNote?: string;
    };

    if (
      !input.automationId ||
      !input.runId ||
      !input.resultItemId ||
      !input.memoryItemId ||
      !input.nextStatus ||
      !allowedStatuses.has(input.nextStatus)
    ) {
      return Response.json({ error: "Invalid memory update" }, { status: 400 });
    }

    return Response.json(await persistMemoryUpdate({
      automationId: input.automationId,
      runId: input.runId,
      resultItemId: input.resultItemId,
      memoryItemId: input.memoryItemId,
      nextStatus: input.nextStatus,
      nextNote: input.nextNote,
    }));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Memory update failed";
    return Response.json({ error: message }, { status: 500 });
  }
}

