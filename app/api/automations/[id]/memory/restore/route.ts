import { actorFromRequest } from "@/lib/server/auth";
import { AppError, routeHandler } from "@/lib/server/errors";
import { restoreMemoryVersion } from "@/lib/server/schedioRepository";
import { readJson } from "@/lib/server/validation";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return routeHandler(request, async () => {
    const actor = actorFromRequest(request);
    const { id } = await context.params;
    const input = await readJson<{
      version?: number;
      expectedRevision?: number;
      expectedMemoryVersion?: number;
    }>(request);
    if (
      !Number.isInteger(input.version)
      || !Number.isInteger(input.expectedRevision)
      || !Number.isInteger(input.expectedMemoryVersion)
    ) {
      throw new AppError("VALIDATION_ERROR", "메모리 복원 값이 올바르지 않습니다.", 400);
    }
    return Response.json(await restoreMemoryVersion(actor, id, {
      version: input.version as number,
      expectedRevision: input.expectedRevision as number,
      expectedMemoryVersion: input.expectedMemoryVersion as number,
    }));
  });
}
