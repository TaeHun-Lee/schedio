import { AppError, routeHandler } from "@/lib/server/errors";
import { runTriggered } from "@/lib/server/executionService";
import { resolveExternalTrigger } from "@/lib/server/platformRepository";
import { readJson } from "@/lib/server/validation";

export async function POST(request: Request, context: { params: Promise<{ triggerId: string }> }) {
  return routeHandler(request, async () => {
    const { triggerId } = await context.params;
    const target = await resolveExternalTrigger(triggerId, request.headers.get("x-schedio-webhook-secret") ?? undefined);
    if (target.trigger.triggerType !== "webhook") {
      throw new AppError("TRIGGER_TYPE_MISMATCH", "Webhook trigger가 아닙니다.", 409);
    }
    const body = await readJson<{ variables?: Record<string, string> }>(request);
    const run = await runTriggered({
      actor: {
        ownerId: target.automation.ownerId,
        workspaceId: target.automation.workspaceId,
        displayName: target.automation.owner,
      },
      automationId: target.automation.id,
      trigger: "webhook",
      triggerDefinitionId: target.trigger.id,
      variables: body.variables,
      idempotencyKey: request.headers.get("idempotency-key") ?? crypto.randomUUID(),
      missedRunPolicy: target.trigger.missedRunPolicy,
    });
    return Response.json(run, { status: 202 });
  });
}
