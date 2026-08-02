import { actorFromRequest } from "@/lib/server/auth";
import { previewAutomationPermanentDeletion } from "@/lib/server/dataLifecycle";
import { AppError, routeHandler } from "@/lib/server/errors";
import { readJson } from "@/lib/server/validation";
import type { AutomationErasurePreviewInput } from "@/types/automation";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return routeHandler(request, async () => {
    const actor = actorFromRequest(request);
    const { id } = await context.params;
    const input = await readJson<AutomationErasurePreviewInput>(request);
    if (
      !Number.isInteger(input.expectedRevision)
      || input.expectedRevision < 1
      || typeof input.confirmationName !== "string"
    ) {
      throw new AppError(
        "VALIDATION_ERROR",
        "현재 revision과 확인용 자동화 이름이 필요합니다.",
        400,
      );
    }
    return Response.json(await previewAutomationPermanentDeletion(actor, id, input));
  });
}
