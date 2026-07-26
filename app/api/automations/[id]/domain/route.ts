import { actorFromRequest } from "@/lib/server/auth";
import { AppError, routeHandler } from "@/lib/server/errors";
import { previewDomainChange } from "@/lib/server/memoryKernelRepository";
import { getAutomationWorkspace } from "@/lib/server/schedioRepository";
import { readJson } from "@/lib/server/validation";
import type { PreviewDomainChangeInput } from "@/types/automation";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return routeHandler(request, async () => {
    const actor = actorFromRequest(request);
    const { id } = await context.params;
    const workspace = await getAutomationWorkspace(actor, id);
    return Response.json({
      definition: workspace.domainDefinition,
      versions: workspace.domainDefinitions,
      memorySchema: workspace.memorySchema,
      memorySchemaVersions: workspace.memorySchemas,
      availablePacks: workspace.domainPacks,
      revision: workspace.automation.revision,
    });
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return routeHandler(request, async () => {
    const actor = actorFromRequest(request);
    const { id } = await context.params;
    const input = await readJson<PreviewDomainChangeInput>(request);
    if (
      !Number.isInteger(input.expectedRevision)
      || !Number.isInteger(input.expectedMemoryVersion)
      || !Number.isInteger(input.expectedSchemaVersion)
      || !Array.isArray(input.migrationOperations ?? [])
    ) {
      throw new AppError("VALIDATION_ERROR", "도메인 변경 값이 올바르지 않습니다.", 400);
    }
    return Response.json(await previewDomainChange(actor, id, input), { status: 201 });
  });
}
