import { getWorkspace } from "@/lib/server/workspaceRepository";

export async function GET() {
  try {
    return Response.json(await getWorkspace());
  } catch (error) {
    const message = error instanceof Error ? error.message : "Workspace request failed";
    return Response.json({ error: message }, { status: 500 });
  }
}

