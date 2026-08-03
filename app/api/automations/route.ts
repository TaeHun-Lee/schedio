import { actorFromRequest } from "@/lib/server/auth";
import { AppError, routeHandler } from "@/lib/server/errors";
import {
  createAutomation,
  listAutomations,
} from "@/lib/server/schedioRepository";
import {
  readJson,
  validateCreateAutomation,
} from "@/lib/server/validation";
import type { AutomationStatus } from "@/types/automation";

const MAX_AUTOMATION_CREATE_JSON_BYTES = 2 * 1024 * 1024;
const allowedStatuses = new Set<AutomationStatus>([
  "active",
  "paused",
  "archived",
]);

export async function GET(request: Request) {
  return routeHandler(request, async () => {
    const actor = actorFromRequest(request);
    const statusValue = new URL(request.url).searchParams.get("status");
    if (statusValue && !allowedStatuses.has(statusValue as AutomationStatus)) {
      throw new AppError("VALIDATION_ERROR", "상태 필터가 올바르지 않습니다.", 400);
    }
    return Response.json({
      automations: await listAutomations(
        actor,
        statusValue as AutomationStatus | undefined,
      ),
    });
  });
}

export async function POST(request: Request) {
  return routeHandler(request, async () => {
    const actor = actorFromRequest(request);
    const input = validateCreateAutomation(await readJson(
      request,
      MAX_AUTOMATION_CREATE_JSON_BYTES,
    ));
    return Response.json(
      await createAutomation(actor, input),
      { status: 201 },
    );
  });
}
