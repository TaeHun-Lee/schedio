import { actorFromRequest } from "@/lib/server/auth";
import { routeHandler } from "@/lib/server/errors";
import { rebaseMemoryMutation } from "@/lib/server/memoryKernelRepository";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string; proposalId: string }> },
) {
  return routeHandler(request, async () => {
    const actor = actorFromRequest(request);
    const { id, proposalId } = await context.params;
    return Response.json(await rebaseMemoryMutation(actor, id, proposalId), { status: 201 });
  });
}
