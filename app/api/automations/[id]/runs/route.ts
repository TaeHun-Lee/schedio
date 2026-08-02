import { actorFromRequest } from "@/lib/server/auth";
import { routeHandler } from "@/lib/server/errors";
import {
  listRuns,
  runNow,
} from "@/lib/server/executionService";
import { readJson } from "@/lib/server/validation";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return routeHandler(request, async () => {
    const actor = actorFromRequest(request);
    const { id } = await context.params;
    const searchParams = new URL(request.url).searchParams;
    return Response.json(await listRuns(actor, id, {
      cursorValues: searchParams.getAll("cursor"),
      limitValues: searchParams.getAll("limit"),
    }));
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return routeHandler(request, async () => {
    const actor = actorFromRequest(request);
    const { id } = await context.params;
    const input = await readJson<{
      variables?: Record<string, string>;
    }>(request);
    return Response.json(await runNow(actor, id, input.variables, request.headers.get("idempotency-key") ?? undefined), {
      status: 201,
    });
  });
}
