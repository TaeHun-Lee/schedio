import { requireSchedulerInternalRequest } from "@/lib/server/auth";
import { AppError, routeHandler } from "@/lib/server/errors";
import {
  assertSelfHostSchedulerTickTime,
  schedulerTickErrorCode,
  SchedulerTickValidationError,
} from "@/lib/schedulerHeartbeat";
import { observedSchedulerTick } from "@/lib/server/executionService";

export async function POST(request: Request) {
  return routeHandler(request, async () => {
    requireSchedulerInternalRequest(request);
    const body = await request.json().catch(() => null) as { scheduledAt?: unknown } | null;
    const scheduledAt = typeof body?.scheduledAt === "string" ? body.scheduledAt : "";
    const driverId = request.headers.get("x-schedio-scheduler-driver")?.trim() ?? "";
    const attempt = {
      scheduledAt,
      runtime: "self_host_internal" as const,
      driverId,
    };
    try {
      assertSelfHostSchedulerTickTime(attempt, new Date().toISOString());
    } catch (error) {
      const code = error instanceof SchedulerTickValidationError
        ? error.code
        : "SCHEDULER_TICK_REQUEST_INVALID";
      throw new AppError(
        code,
        "Scheduler tick identity is invalid.",
        400,
      );
    }
    try {
      const result = await observedSchedulerTick(attempt);
      return Response.json(result);
    } catch (error) {
      throw new AppError(
        schedulerTickErrorCode(error),
        "Scheduler tick execution failed.",
        500,
        true,
      );
    }
  });
}
