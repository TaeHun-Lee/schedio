import { actorFromRequest } from "@/lib/server/auth";
import { routeHandler } from "@/lib/server/errors";
import { listApprovalInbox } from "@/lib/server/platformRepository";

export async function GET(request: Request) {
  return routeHandler(request, async () => Response.json({
    items: await listApprovalInbox(actorFromRequest(request)),
  }));
}
