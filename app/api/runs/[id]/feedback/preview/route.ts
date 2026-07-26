import { actorFromRequest } from "@/lib/server/auth";
import { AppError, routeHandler } from "@/lib/server/errors";
import { getRun } from "@/lib/server/executionService";
import { previewRunFeedback } from "@/lib/server/memoryKernelRepository";
import { readJson } from "@/lib/server/validation";
import type { FeedbackSubmission } from "@/types/automation";

const modes = new Set(["free_text", "status_note", "patch_record", "create_record", "structured"]);

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return routeHandler(request, async () => {
    const actor = actorFromRequest(request);
    const { id } = await context.params;
    const feedback = await readJson<FeedbackSubmission>(request);
    if (!feedback || typeof feedback !== "object" || !modes.has(feedback.mode)) {
      throw new AppError("VALIDATION_ERROR", "피드백 입력 형식이 올바르지 않습니다.", 400);
    }
    const run = await getRun(actor, id);
    return Response.json(await previewRunFeedback(actor, run, feedback), { status: 201 });
  });
}
