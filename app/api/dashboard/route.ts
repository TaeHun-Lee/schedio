import { actorFromRequest } from "@/lib/server/auth";
import { createDashboardGetHandler } from "@/lib/server/dashboardRoute";
import { getDashboard } from "@/lib/server/schedioRepository";

const dashboardGet = createDashboardGetHandler({ actorFromRequest, getDashboard });

export async function GET(request: Request) {
  return dashboardGet(request);
}
