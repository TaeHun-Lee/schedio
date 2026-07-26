import { actorFromRequest } from "@/lib/server/auth";
import { createAutomationExportJob, exportAutomationData } from "@/lib/server/dataLifecycle";
import { routeHandler } from "@/lib/server/errors";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return routeHandler(request, async () => {
    const actor = actorFromRequest(request);
    const { id } = await context.params;
    const data = await exportAutomationData(actor, id);
    const safeName = data.automation.name
      .replace(/[^A-Za-z0-9가-힣._-]+/g, "-")
      .slice(0, 80);
    return new Response(JSON.stringify(data, null, 2), {
      headers: {
        "content-type": "application/json; charset=utf-8",
        "content-disposition": `attachment; filename="schedio-${safeName}.json"`,
        "cache-control": "private, no-store",
      },
    });
  });
}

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
