import { actorFromRequest } from "@/lib/server/auth";
import { routeHandler } from "@/lib/server/errors";
import { getOperationalMetrics } from "@/lib/server/executionService";

export async function GET(request: Request) {
  return routeHandler(request, async () => {
    return Response.json(await getOperationalMetrics(actorFromRequest(request)));
  });
}
