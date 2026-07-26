import { listDomainPacks } from "@/lib/domainRegistry";
import { routeHandler } from "@/lib/server/errors";

export async function GET(request: Request) {
  return routeHandler(request, async () => Response.json({
    domainPacks: listDomainPacks(),
  }));
}
