import { actorFromRequest } from "@/lib/server/auth";
import { AppError, routeHandler } from "@/lib/server/errors";
import { createPromptVersion } from "@/lib/server/schedioRepository";
import { readJson } from "@/lib/server/validation";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return routeHandler(request, async () => {
    const actor = actorFromRequest(request);
    const { id } = await context.params;
    const input = await readJson<{
      instruction?: string;
      outputInstruction?: string;
      changeReason?: string;
      expectedRevision?: number;
      expectedPromptVersion?: number;
    }>(request);
    if (
      typeof input.instruction !== "string"
      || typeof input.outputInstruction !== "string"
      || typeof input.changeReason !== "string"
      || !Number.isInteger(input.expectedRevision)
      || !Number.isInteger(input.expectedPromptVersion)
    ) {
      throw new AppError("VALIDATION_ERROR", "프롬프트 변경 값이 올바르지 않습니다.", 400);
    }
    return Response.json(await createPromptVersion(actor, id, {
      instruction: input.instruction,
      outputInstruction: input.outputInstruction,
      changeReason: input.changeReason,
      expectedRevision: input.expectedRevision as number,
      expectedPromptVersion: input.expectedPromptVersion as number,
    }), { status: 201 });
  });
}
