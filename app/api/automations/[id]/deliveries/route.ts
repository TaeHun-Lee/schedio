import { actorFromRequest } from "@/lib/server/auth";
import { routeHandler } from "@/lib/server/errors";
import { createDeliveryTarget, listDeliveries } from "@/lib/server/platformRepository";
import { readJson } from "@/lib/server/validation";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return routeHandler(request, async () => {
    const { id } = await context.params;
    return Response.json(await listDeliveries(actorFromRequest(request), id));
  });
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return routeHandler(request, async () => {
    const { id } = await context.params;
    const input = await readJson<Parameters<typeof createDeliveryTarget>[2]>(request);
    return Response.json(await createDeliveryTarget(actorFromRequest(request), id, input), { status: 201 });
  });
}
