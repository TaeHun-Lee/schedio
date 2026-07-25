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
      current: workspace.promptVersion,
      versions: workspace.promptVersions,
      compiledPrompt: workspace.compiledPrompt,
      revision: workspace.automation.revision,
    });
  });
}
