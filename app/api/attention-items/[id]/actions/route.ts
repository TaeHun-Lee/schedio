import { actorFromRequest } from "@/lib/server/auth";
import { AppError, routeHandler } from "@/lib/server/errors";
import { actOnAttentionItem } from "@/lib/server/executionService";
import { readJson } from "@/lib/server/validation";

const actions = new Set(["retry", "review", "ignore", "reconnect"] as const);
type AttentionAction = "retry" | "review" | "ignore" | "reconnect";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return routeHandler(request, async () => {
    const actor = actorFromRequest(request);
    const { id } = await context.params;
    const input = await readJson<{ action?: AttentionAction }>(request);
    if (!input.action || !actions.has(input.action)) {
      throw new AppError("VALIDATION_ERROR", "복구 행동이 올바르지 않습니다.", 400);
    }
    return Response.json(await actOnAttentionItem(actor, id, input.action));
  });
}
