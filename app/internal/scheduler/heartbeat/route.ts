import { requireSchedulerInternalRequest } from "@/lib/server/auth";
import { AppError, routeHandler } from "@/lib/server/errors";
import { getSchedulerHeartbeat } from "@/lib/server/schedulerTickRepository";

export async function GET(request: Request) {
  return routeHandler(request, async () => {
    requireSchedulerInternalRequest(request);
    try {
      const heartbeat = await getSchedulerHeartbeat();
      return Response.json(heartbeat, {
        status: heartbeat.state === "fresh" ? 200 : 503,
      });
    } catch {
      throw new AppError(
        "SCHEDULER_HEARTBEAT_FAILED",
        "Scheduler heartbeat is unavailable.",
        500,
        true,
      );
    }
  });
}
