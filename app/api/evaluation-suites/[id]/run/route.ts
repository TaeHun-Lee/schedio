import { actorFromRequest } from "@/lib/server/auth";
import { routeHandler } from "@/lib/server/errors";
import { runEvaluationSuite } from "@/lib/server/evaluationService";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return routeHandler(request, async () => {
    const { id } = await context.params;
    return Response.json(await runEvaluationSuite(actorFromRequest(request), id), { status: 201 });
  });
}
