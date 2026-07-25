import { desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { automations, promptVersions } from "@/db/schema";
import type { Automation, PromptVersion } from "@/types/automation";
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
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const db = getDb();

    const automationRows = await db
      .select()
      .from(automations)
      .where(eq(automations.id, id))
      .limit(1);

    const automationRow = automationRows[0];
    if (!automationRow) {
      return NextResponse.json({ error: "Automation not found" }, { status: 404 });
    }

    const automation = mapAutomation(automationRow);
    const promptRows = await db
      .select()
      .from(promptVersions)
      .where(eq(promptVersions.automationId, id))
      .orderBy(desc(promptVersions.version));
    const promptVersionsList = promptRows.map(mapPromptVersion);
    const currentVersion = promptVersionsList.find(
      (pv) => pv.version === automation.promptVersion,
    );

    return NextResponse.json({
      versions: promptVersionsList,
      currentVersion,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to fetch prompt versions";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
