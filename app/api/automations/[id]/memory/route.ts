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
      records: workspace.memoryRecords,
      items: workspace.memoryItems,
      snapshots: workspace.memorySnapshots,
      events: workspace.memoryEvents,
      proposals: workspace.memoryMutationProposals,
      schema: workspace.memorySchema,
      schemaVersions: workspace.memorySchemas,
      domainDefinition: workspace.domainDefinition,
      currentVersion: workspace.automation.memoryVersion,
      currentSchemaVersion: workspace.automation.memorySchemaVersion,
      revision: workspace.automation.revision,
    });
  });
}
