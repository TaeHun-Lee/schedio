import { requireInternalRequest } from "@/lib/server/auth";
import { processDataLifecycleJobs } from "@/lib/server/dataLifecycle";
import { routeHandler } from "@/lib/server/errors";

export async function POST(request: Request) {
  return routeHandler(request, async () => {
    requireInternalRequest(request);
    return Response.json(await processDataLifecycleJobs());
  });
}
