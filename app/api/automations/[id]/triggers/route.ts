import { actorFromRequest } from "@/lib/server/auth";
import { routeHandler } from "@/lib/server/errors";
import { createTrigger, listTriggers, updateTrigger } from "@/lib/server/platformRepository";
import { readJson } from "@/lib/server/validation";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return routeHandler(request, async () => {
    const { id } = await context.params;
    return Response.json({ items: await listTriggers(actorFromRequest(request), id) });
  });
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return routeHandler(request, async () => {
    const { id } = await context.params;
    const input = await readJson<Parameters<typeof createTrigger>[2]>(request);
    return Response.json(await createTrigger(actorFromRequest(request), id, input), { status: 201 });
  });
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  return routeHandler(request, async () => {
    const { id } = await context.params;
    const input = await readJson<Parameters<typeof updateTrigger>[2]>(request);
    return Response.json(await updateTrigger(actorFromRequest(request), id, input));
  });
}
