import { actorFromRequest } from "@/lib/server/auth";
import { createAutomationExportJob } from "@/lib/server/dataLifecycle";
import { routeHandler } from "@/lib/server/errors";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return routeHandler(request, async () => {
    const actor = actorFromRequest(request);
    const { id } = await context.params;
    const job = await createAutomationExportJob(actor, id, request.headers.get("idempotency-key") ?? undefined);
    return Response.json(job, { status: 202 });
  });
}
