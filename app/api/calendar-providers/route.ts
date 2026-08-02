import { listCalendarProviderDescriptors } from "@/lib/domainRegistry";
import { actorFromRequest } from "@/lib/server/auth";
import { routeHandler } from "@/lib/server/errors";

export async function GET(request: Request) {
  return routeHandler(request, async () => {
    actorFromRequest(request);
    return Response.json({ calendarProviders: listCalendarProviderDescriptors() });
  });
}
