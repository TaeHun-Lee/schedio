import { actorFromRequest } from "@/lib/server/auth";
import { routeHandler } from "@/lib/server/errors";
import { getDashboard } from "@/lib/server/schedioRepository";

export async function GET(request: Request) {
  return routeHandler(request, async () => {
    const actor = actorFromRequest(request);
    const selectedId = new URL(request.url).searchParams.get("selected") ?? undefined;
    return Response.json(await getDashboard(actor, selectedId));
  });
}
