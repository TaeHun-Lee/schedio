import { requireInternalRequest } from "@/lib/server/auth";
import { routeHandler } from "@/lib/server/errors";
import { consumeQueuedRuns } from "@/lib/server/executionService";

export async function POST(request: Request) {
  return routeHandler(request, async () => {
    requireInternalRequest(request);
    return Response.json({ results: await consumeQueuedRuns() });
  });
}
