import { actorFromRequest } from "@/lib/server/auth";
import { routeHandler } from "@/lib/server/errors";
import { createEvaluationSuite, listEvaluationHarness } from "@/lib/server/platformRepository";
import { readJson } from "@/lib/server/validation";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return routeHandler(request, async () => {
    const { id } = await context.params;
    return Response.json(await listEvaluationHarness(actorFromRequest(request), id));
  });
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return routeHandler(request, async () => {
    const { id } = await context.params;
    const input = await readJson<Parameters<typeof createEvaluationSuite>[2]>(request);
    return Response.json(await createEvaluationSuite(actorFromRequest(request), id, input), { status: 201 });
  });
}
