import { routeHandler } from "@/lib/server/errors";
import { readiness } from "@/lib/server/executionService";

export async function GET(request: Request) {
  return routeHandler(request, async () => {
    const result = await readiness();
    return Response.json(result, { status: result.ready ? 200 : 503 });
  });
}
