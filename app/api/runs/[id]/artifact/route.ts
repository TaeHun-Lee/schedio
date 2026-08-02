import { actorFromRequest } from "@/lib/server/auth";
import { routeHandler } from "@/lib/server/errors";
import { getRunArtifact } from "@/lib/server/executionService";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return routeHandler(request, async () => {
    const actor = actorFromRequest(request);
    const { id } = await context.params;
    const includeRaw = new URL(request.url).searchParams.get("includeRaw") === "1";
    return Response.json(await getRunArtifact(actor, id, { includeRaw }), {
      headers: { "cache-control": "private, no-store" },
    });
  });
}
