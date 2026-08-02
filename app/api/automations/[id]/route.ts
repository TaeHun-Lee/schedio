import { actorFromRequest } from "@/lib/server/auth";
import { AppError, routeHandler } from "@/lib/server/errors";
import {
  getAutomationWorkspace,
  updateAutomation,
} from "@/lib/server/schedioRepository";
import { deleteAutomationPermanently } from "@/lib/server/dataLifecycle";
import { readJson, validateUpdateAutomation } from "@/lib/server/validation";
import type {
  AutomationErasureConfirmationInput,
  UpdateAutomationInput,
} from "@/types/automation";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return routeHandler(request, async () => {
    const actor = actorFromRequest(request);
    const { id } = await context.params;
    return Response.json(await getAutomationWorkspace(actor, id));
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return routeHandler(request, async () => {
    const actor = actorFromRequest(request);
    const { id } = await context.params;
    const input = validateUpdateAutomation(
      await readJson<UpdateAutomationInput>(request),
    );
    return Response.json(await updateAutomation(actor, id, input));
  });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return routeHandler(request, async () => {
    const actor = actorFromRequest(request);
    const { id } = await context.params;
    const input = await readJson<AutomationErasureConfirmationInput>(request);
    if (
      !Number.isInteger(input.expectedRevision)
      || typeof input.confirmationName !== "string"
      || !input.previewGuard
      || typeof input.previewGuard !== "object"
      || Array.isArray(input.previewGuard)
    ) {
      throw new AppError(
        "VALIDATION_ERROR",
        "현재 revision과 확인용 자동화 이름이 필요합니다.",
        400,
      );
    }
    await deleteAutomationPermanently(actor, id, input);
    return new Response(null, { status: 204 });
  });
}
