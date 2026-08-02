import { actorFromRequest } from "@/lib/server/auth";
import { routeHandler } from "@/lib/server/errors";
import { previewScheduleTriggerMutation } from "@/lib/server/platformRepository";
import { readJson } from "@/lib/server/validation";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return routeHandler(request, async () => {
    const { id } = await context.params;
    const input = await readJson<Parameters<typeof previewScheduleTriggerMutation>[2]>(request);
    return Response.json(await previewScheduleTriggerMutation(actorFromRequest(request), id, input));
  });
}
