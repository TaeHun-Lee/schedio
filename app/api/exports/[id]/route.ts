import { actorFromRequest } from "@/lib/server/auth";
import { routeHandler } from "@/lib/server/errors";
import { getDataLifecycleJob } from "@/lib/server/dataLifecycle";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return routeHandler(request, async () => {
    const { id } = await context.params;
    return Response.json(await getDataLifecycleJob(actorFromRequest(request), id));
  });
}
