import { actorFromRequest } from "@/lib/server/auth";
import { AppError, routeHandler } from "@/lib/server/errors";
import { archiveAutomation } from "@/lib/server/schedioRepository";
import { readJson } from "@/lib/server/validation";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return routeHandler(request, async () => {
    const actor = actorFromRequest(request);
    const { id } = await context.params;
    const body = await readJson<{ expectedRevision?: number }>(request);
    if (!Number.isInteger(body.expectedRevision)) {
      throw new AppError(
        "VALIDATION_ERROR",
        "현재 revision 값이 필요합니다.",
        400,
      );
    }
    await archiveAutomation(actor, id, body.expectedRevision as number);
    return new Response(null, { status: 204 });
  });
}
