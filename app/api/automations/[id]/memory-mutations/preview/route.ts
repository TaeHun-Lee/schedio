import { actorFromRequest } from "@/lib/server/auth";
import { AppError, routeHandler } from "@/lib/server/errors";
import { previewMemoryMutation } from "@/lib/server/memoryKernelRepository";
import { readJson } from "@/lib/server/validation";
import type { PreviewMemoryMutationInput } from "@/types/automation";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return routeHandler(request, async () => {
    const actor = actorFromRequest(request);
    const { id } = await context.params;
    const input = await readJson<PreviewMemoryMutationInput>(request);
    if (
      !Number.isInteger(input.expectedRevision)
      || !Number.isInteger(input.expectedMemoryVersion)
      || !Number.isInteger(input.expectedSchemaVersion)
      || !Array.isArray(input.operations)
      || (input.source !== undefined && !["user", "result_suggestion"].includes(input.source))
    ) {
      throw new AppError("VALIDATION_ERROR", "메모리 변경 값이 올바르지 않습니다.", 400);
    }
    return Response.json(await previewMemoryMutation(actor, id, input), { status: 201 });
  });
}
