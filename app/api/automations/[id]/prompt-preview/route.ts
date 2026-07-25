import { actorFromRequest } from "@/lib/server/auth";
import { routeHandler } from "@/lib/server/errors";
import { getAutomationWorkspace } from "@/lib/server/schedioRepository";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return routeHandler(request, async () => {
    const actor = actorFromRequest(request);
    const { id } = await context.params;
    const workspace = await getAutomationWorkspace(actor, id);
    return Response.json({
      automationId: id,
      promptVersion: workspace.automation.promptVersion,
      memoryVersion: workspace.automation.memoryVersion,
      nextRunAt: workspace.automation.nextRunAt,
      compiledPrompt: workspace.compiledPrompt,
    });
  });
}
