import { createManualRun } from "@/lib/server/workspaceRepository";

export async function POST(request: Request) {
  try {
    const input = await request.json() as { automationId?: string };
    if (!input.automationId) {
      return Response.json({ error: "automationId is required" }, { status: 400 });
    }
    return Response.json(await createManualRun(input.automationId), { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Run creation failed";
    return Response.json({ error: message }, { status: 500 });
  }
}
