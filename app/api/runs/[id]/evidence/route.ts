import { actorFromRequest } from "@/lib/server/auth";
import { routeHandler } from "@/lib/server/errors";
import { getRunEvidence } from "@/lib/server/executionService";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return routeHandler(request, async () => {
    const actor = actorFromRequest(request);
    const { id } = await context.params;
    return Response.json(await getRunEvidence(actor, id), {
      headers: { "cache-control": "private, no-store" },
    });
  });
}
