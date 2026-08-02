import { listEvidenceAdapterDescriptors } from "@/lib/evidenceFabric";
import { actorFromRequest } from "@/lib/server/auth";
import { routeHandler } from "@/lib/server/errors";

export async function GET(request: Request) {
  return routeHandler(request, async () => {
    actorFromRequest(request);
    return Response.json({
      evidenceAdapters: await listEvidenceAdapterDescriptors(),
    });
  });
}
