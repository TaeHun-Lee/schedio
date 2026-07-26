import { requireInternalRequest } from "@/lib/server/auth";
import { AppError, routeHandler } from "@/lib/server/errors";
import { runTriggered } from "@/lib/server/executionService";
import { resolveExternalTrigger } from "@/lib/server/platformRepository";
import { readJson } from "@/lib/server/validation";

export async function POST(request: Request, context: { params: Promise<{ triggerId: string }> }) {
  return routeHandler(request, async () => {
    requireInternalRequest(request);
    const { triggerId } = await context.params;
    const target = await resolveExternalTrigger(triggerId);
    if (target.trigger.triggerType !== "event") throw new AppError("TRIGGER_TYPE_MISMATCH", "Event trigger가 아닙니다.", 409);
    const body = await readJson<{ variables?: Record<string, string> }>(request);
    return Response.json(await runTriggered({
      actor: {
        ownerId: target.automation.ownerId,
        workspaceId: target.automation.workspaceId,
        displayName: target.automation.owner,
      },
      automationId: target.automation.id,
      trigger: "event",
      triggerDefinitionId: target.trigger.id,
      variables: body.variables,
      idempotencyKey: request.headers.get("idempotency-key") ?? crypto.randomUUID(),
      missedRunPolicy: target.trigger.missedRunPolicy,
    }), { status: 202 });
  });
}
