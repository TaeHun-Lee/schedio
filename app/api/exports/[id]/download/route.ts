import { actorFromRequest } from "@/lib/server/auth";
import { routeHandler } from "@/lib/server/errors";
import { downloadAutomationExport } from "@/lib/server/dataLifecycle";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return routeHandler(request, async () => {
    const { id } = await context.params;
    const body = await downloadAutomationExport(actorFromRequest(request), id);
    return new Response(body, {
      headers: {
        "content-type": "application/json; charset=utf-8",
        "content-disposition": `attachment; filename="schedio-export-${id}.json"`,
      },
    });
  });
}
