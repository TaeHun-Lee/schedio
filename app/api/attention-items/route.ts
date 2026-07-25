import { actorFromRequest } from "@/lib/server/auth";
import { AppError, routeHandler } from "@/lib/server/errors";
import { listAttentionItems } from "@/lib/server/schedioRepository";
import type { AttentionStatus } from "@/types/automation";

const statuses = new Set<AttentionStatus | "all">([
  "open",
  "processing",
  "resolved",
  "ignored",
  "all",
]);

export async function GET(request: Request) {
  return routeHandler(request, async () => {
    const actor = actorFromRequest(request);
    const status = new URL(request.url).searchParams.get("status") ?? "open";
    if (!statuses.has(status as AttentionStatus | "all")) {
      throw new AppError("VALIDATION_ERROR", "작업 상태가 올바르지 않습니다.", 400);
    }
    return Response.json({
      items: await listAttentionItems(actor, status as AttentionStatus | "all"),
    });
  });
}
