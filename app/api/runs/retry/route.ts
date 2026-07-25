import { createManualRun } from "@/lib/server/workspaceRepository";
import { getDb } from "@/db";
import { executionRuns } from "@/db/schema";
import { eq } from "drizzle-orm";

export async function POST(request: Request) {
  try {
    const input = await request.json() as { runId?: string };
    if (!input.runId) {
      return Response.json({ error: "runId is required" }, { status: 400 });
    }

    // runId 로 실행 기록을 조회하여 automationId 추출
    const db = getDb();
    const run = await db.query.executionRuns.findFirst({
      where: eq(executionRuns.id, input.runId),
    });

    if (!run) {
      return Response.json({ error: "Run not found" }, { status: 404 });
    }

    // 동일한 automationId 로 새 실행 생성 (재시도)
    const automationId = run.automationId;
    if (!automationId) {
      return Response.json({ error: "Automation ID not found" }, { status: 400 });
    }
    return Response.json(await createManualRun(automationId), { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Run retry failed";
    return Response.json({ error: message }, { status: 500 });
  }
}