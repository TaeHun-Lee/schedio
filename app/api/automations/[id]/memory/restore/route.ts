import { restoreMemoryVersion } from "@/lib/server/workspaceRepository";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const input = await request.json() as { version?: number };
    if (!Number.isInteger(input.version) || (input.version ?? 0) < 1) {
      return Response.json({ error: "A valid memory version is required" }, { status: 400 });
    }

    return Response.json(await restoreMemoryVersion({
      automationId: id,
      version: input.version as number,
    }));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Memory restore failed";
    return Response.json({ error: message }, { status: 500 });
  }
}
