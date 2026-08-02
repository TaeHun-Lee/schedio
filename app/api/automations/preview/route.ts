import { actorFromRequest } from "@/lib/server/auth";
import { routeHandler } from "@/lib/server/errors";
import { previewAutomation } from "@/lib/server/schedioRepository";
import {
  readJson,
  validateAutomationPreview,
} from "@/lib/server/validation";

export async function POST(request: Request) {
  return routeHandler(request, async () => {
    const actor = actorFromRequest(request);
    const input = validateAutomationPreview(await readJson(request));
    return Response.json(await previewAutomation(actor, input));
  });
}
