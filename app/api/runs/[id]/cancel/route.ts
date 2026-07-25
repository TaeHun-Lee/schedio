import { actorFromRequest } from "@/lib/server/auth";
import { routeHandler } from "@/lib/server/errors";
import { cancelRun } from "@/lib/server/executionService";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return routeHandler(request, async () => {
    const actor = actorFromRequest(request);
    const { id } = await context.params;
    return Response.json(await cancelRun(actor, id));
  });
}
