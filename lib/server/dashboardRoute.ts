import type { DashboardDateRange } from "../../types/automation.ts";
import {
  DashboardRangeError,
  resolveDashboardDateRange,
} from "../occurrenceShell.ts";
import { AppError, routeHandler } from "./errors.ts";

interface DashboardActor {
  ownerId: string;
  workspaceId: string;
  displayName: string;
}

export function createDashboardGetHandler(dependencies: {
  actorFromRequest: (request: Request) => DashboardActor;
  getDashboard: (
    actor: DashboardActor,
    selectedId: string | undefined,
    range: DashboardDateRange,
  ) => Promise<unknown>;
}) {
  return async function dashboardGet(request: Request) {
    return routeHandler(request, async () => {
      const params = new URL(request.url).searchParams;
      const from = params.get("from") ?? undefined;
      const to = params.get("to") ?? undefined;
      if (!from || !to) {
        throw new AppError(
          "DASHBOARD_RANGE_INVALID",
          "public dashboard 조회에는 from과 to가 모두 필요합니다.",
          400,
        );
      }
      let range: DashboardDateRange;
      try {
        range = resolveDashboardDateRange({ from, to });
      } catch (error) {
        if (error instanceof DashboardRangeError) {
          throw new AppError("DASHBOARD_RANGE_INVALID", error.message, 400);
        }
        throw error;
      }
      return Response.json(await dependencies.getDashboard(
        dependencies.actorFromRequest(request),
        params.get("selected") ?? undefined,
        range,
      ));
    });
  };
}
