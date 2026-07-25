import { desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import {
  automations,
  promptVersions,
} from "@/db/schema";
import { restorePromptVersion } from "@/lib/server/workspaceRepository";
import type {
  Automation,
  PromptVersion,
} from "@/types/automation";
import { NextRequest, NextResponse } from "next/server";

function mapPromptVersion(row: typeof promptVersions.$inferSelect): PromptVersion {
  return {
    id: row.id,
    automationId: row.automationId,
    version: row.version,
    instruction: row.instruction,
    outputInstruction: row.outputInstruction,
    changeReason: row.changeReason ?? undefined,
    previousVersionId: row.previousVersionId ?? undefined,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
  };
}

function mapAutomation(row: typeof automations.$inferSelect): Automation {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    scheduleLabel: row.scheduleLabel,
    time: row.time,
    timezone: row.timezone,
    owner: row.owner,
    model: row.model,
    status: row.status,
    promptVersion: row.promptVersion,
    memoryVersion: row.memoryVersion,
    nextRunAt: row.nextRunAt,
  };
}

export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } },
) {
  try {
    const db = getDb();

    const promptRows = await db
      .select()
      .from(promptVersions)
      .where(eq(promptVersions.automationId, params.id))
      .orderBy(desc(promptVersions.version));

    const automationRows = await db
      .select()
      .from(automations)
      .where(eq(automations.id, params.id))
      .limit(1);

    const automationRow = automationRows[0];
    if (!automationRow) {
      return NextResponse.json({ error: "Automation not found" }, { status: 404 });
    }

    const automation = mapAutomation(automationRow);
    const promptVersionsList = promptRows.map(mapPromptVersion);
    const currentVersion = promptVersionsList.find(
      (pv) => pv.version === automation.promptVersion,
    );

    return NextResponse.json({
      versions: promptVersionsList,
      currentVersion,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "프롬프트 버전을 불러오는데 실패했습니다";
    console.error("Prompt version fetch error:", error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: { id: string } },
) {
  try {
    const body = (await request.json()) as { version: number };

    if (typeof body.version !== "number" || body.version < 1) {
      return NextResponse.json(
        { error: "유효한 버전 번호가 필요합니다" },
        { status: 400 },
      );
    }

    const result = await restorePromptVersion({
      automationId: params.id,
      version: body.version,
    });

    return NextResponse.json({
      automation: result.automation,
      promptVersion: result.promptVersion,
      promptVersions: result.promptVersions,
      memoryItems: result.memoryItems,
      memorySnapshots: result.memorySnapshots,
      runs: result.runs,
      memoryEvents: result.memoryEvents,
      userUpdates: result.userUpdates,
      compiledPrompt: result.compiledPrompt,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "프롬프트 버전 복원에 실패했습니다";
    console.error("Prompt version restore error:", error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
