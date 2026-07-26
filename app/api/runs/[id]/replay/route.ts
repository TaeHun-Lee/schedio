import { actorFromRequest } from "@/lib/server/auth";
import { routeHandler } from "@/lib/server/errors";
import { replayRun } from "@/lib/server/executionService";
import { readJson } from "@/lib/server/validation";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return routeHandler(request, async () => {
    const { id } = await context.params;
    const input = await readJson<{
      mode: "same_evidence" | "refresh_evidence";
      name?: string;
      variableOverrides?: Record<string, string>;
    }>(request);
    return Response.json(await replayRun(actorFromRequest(request), id, input), { status: 201 });
  });
}
