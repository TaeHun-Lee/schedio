import { routeHandler } from "@/lib/server/errors";
import { requireInternalRequest } from "@/lib/server/auth";
import { dispatchDueAutomations } from "@/lib/server/executionService";

export async function POST(request: Request) {
  return routeHandler(request, async () => {
    requireInternalRequest(request);
    return Response.json({
      results: await dispatchDueAutomations(),
    });
  });
}
