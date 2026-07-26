import { and, desc, eq, inArray } from "drizzle-orm";
import { getD1, getDb } from "@/db";
import {
  automations,
  automationTriggers,
  deliveryAttempts,
  deliveryTargets,
  evaluationRuns,
  evaluationSuites,
  memoryMutationProposals,
} from "@/db/schema";
import type { RequestActor } from "@/lib/server/auth";
import type { JsonValue } from "@/types/domain";
import { assertSafePublicUrl } from "@/lib/evidenceFabric";
import { AppError } from "@/lib/server/errors";
import { mapMemoryMutationProposal } from "@/lib/server/memoryKernelRepository";
import { assertOwnedAutomation } from "@/lib/server/schedioRepository";
import type {
  ApprovalInboxItem,
  DeliveryAttempt,
  DeliveryTarget,
  TriggerDefinition,
  EvaluationFixture,
  EvaluationRun,
  EvaluationSuite,
} from "@/types/platform";

function platformId(prefix: string) {
  return `${prefix}-${crypto.randomUUID()}`;
}

function mapEvaluationSuite(row: typeof evaluationSuites.$inferSelect): EvaluationSuite {
  return {
    id: row.id,
    automationId: row.automationId,
    name: row.name,
    version: row.version,
    fixtures: row.fixturesJson,
    createdById: row.createdById,
    createdAt: row.createdAt,
  };
}

function mapEvaluationRun(row: typeof evaluationRuns.$inferSelect): EvaluationRun {
  return {
    id: row.id,
    suiteId: row.suiteId,
    status: row.status,
    evaluatorVersion: row.evaluatorVersion,
    model: row.model,
    promptVersion: row.promptVersion,
    results: row.resultsJson,
    regressionCount: row.regressionCount,
    startedAt: row.startedAt,
    completedAt: row.completedAt ?? undefined,
  };
}

export async function listEvaluationHarness(actor: RequestActor, automationId: string) {
  await assertOwnedAutomation(actor, automationId);
  const suites = await getDb().select().from(evaluationSuites)
    .where(eq(evaluationSuites.automationId, automationId))
    .orderBy(desc(evaluationSuites.createdAt));
  const suiteIds = suites.map((suite) => suite.id);
  const runs = suiteIds.length
    ? await getDb().select().from(evaluationRuns)
        .where(inArray(evaluationRuns.suiteId, suiteIds))
        .orderBy(desc(evaluationRuns.startedAt)).limit(100)
    : [];
  return { suites: suites.map(mapEvaluationSuite), runs: runs.map(mapEvaluationRun) };
}

export async function createEvaluationSuite(actor: RequestActor, automationId: string, input: {
  name: string;
  fixtures: EvaluationFixture[];
}) {
  await assertOwnedAutomation(actor, automationId);
  const name = input.name?.trim();
  if (!name || name.length > 120) throw new AppError("VALIDATION_ERROR", "평가 suite 이름은 1~120자여야 합니다.", 400);
  if (!Array.isArray(input.fixtures) || !input.fixtures.length || input.fixtures.length > 20) {
    throw new AppError("VALIDATION_ERROR", "평가 fixture는 1~20개여야 합니다.", 400);
  }
  for (const fixture of input.fixtures) {
    if (!/^[A-Za-z0-9._-]{1,80}$/.test(fixture.id) || !fixture.name?.trim()) {
      throw new AppError("VALIDATION_ERROR", "평가 fixture가 올바르지 않습니다.", 400);
    }
  }
  const previous = await getDb().select().from(evaluationSuites).where(and(
    eq(evaluationSuites.automationId, automationId),
    eq(evaluationSuites.name, name),
  )).orderBy(desc(evaluationSuites.version)).limit(1);
  const id = platformId("evaluation-suite");
  await getDb().insert(evaluationSuites).values({
    id,
    automationId,
    name,
    version: (previous[0]?.version ?? 0) + 1,
    fixturesJson: input.fixtures,
    createdById: actor.ownerId,
    createdAt: new Date().toISOString(),
  });
  const rows = await getDb().select().from(evaluationSuites).where(eq(evaluationSuites.id, id)).limit(1);
  return mapEvaluationSuite(rows[0]);
}

export async function ownedEvaluationSuite(actor: RequestActor, suiteId: string) {
  const rows = await getDb().select({ suite: evaluationSuites, automation: automations })
    .from(evaluationSuites)
    .innerJoin(automations, eq(evaluationSuites.automationId, automations.id))
    .where(and(
      eq(evaluationSuites.id, suiteId),
      eq(automations.ownerId, actor.ownerId),
      eq(automations.workspaceId, actor.workspaceId),
    )).limit(1);
  if (!rows[0]) throw new AppError("EVALUATION_SUITE_NOT_FOUND", "평가 suite를 찾을 수 없습니다.", 404);
  return rows[0];
}

async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function constantTimeEqual(left: string, right: unknown) {
  const normalizedRight = typeof right === "string" ? right : "";
  const length = Math.max(left.length, normalizedRight.length);
  let mismatch = left.length ^ normalizedRight.length;
  for (let index = 0; index < length; index += 1) {
    mismatch |= (left.charCodeAt(index) || 0) ^ (normalizedRight.charCodeAt(index) || 0);
  }
  return mismatch === 0;
}

export async function listApprovalInbox(
  actor: RequestActor,
  statuses: Array<"pending" | "applying" | "conflicted" | "expired"> = ["pending", "conflicted", "expired"],
): Promise<ApprovalInboxItem[]> {
  const now = new Date().toISOString();
  await getD1().prepare(
    `UPDATE memory_mutation_proposals
     SET status = 'expired', resolved_at = ?, conflict_reason = '승인 유효 기간이 만료되었습니다.'
     WHERE status = 'pending' AND expires_at <= ?
       AND automation_id IN (
         SELECT id FROM automations WHERE owner_id = ? AND workspace_id = ?
       )`,
  ).bind(now, now, actor.ownerId, actor.workspaceId).run();
  const rows = await getDb()
    .select({ proposal: memoryMutationProposals, automation: automations })
    .from(memoryMutationProposals)
    .innerJoin(automations, eq(memoryMutationProposals.automationId, automations.id))
    .where(and(
      eq(automations.ownerId, actor.ownerId),
      eq(automations.workspaceId, actor.workspaceId),
      inArray(memoryMutationProposals.status, statuses),
    ))
    .orderBy(desc(memoryMutationProposals.createdAt))
    .limit(100);
  return rows.map((row) => ({
    automationId: row.automation.id,
    automationName: row.automation.name,
    proposal: mapMemoryMutationProposal(row.proposal),
  }));
}

function mapTrigger(row: typeof automationTriggers.$inferSelect): TriggerDefinition {
  return {
    id: row.id,
    automationId: row.automationId,
    triggerType: row.triggerType,
    name: row.name,
    enabled: row.enabled,
    missedRunPolicy: row.missedRunPolicy,
    config: row.configJson as TriggerDefinition["config"],
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function listTriggers(actor: RequestActor, automationId: string) {
  await assertOwnedAutomation(actor, automationId);
  const rows = await getDb().select().from(automationTriggers)
    .where(eq(automationTriggers.automationId, automationId))
    .orderBy(desc(automationTriggers.createdAt));
  return rows.map(mapTrigger);
}

export async function createTrigger(actor: RequestActor, automationId: string, input: {
  triggerType: "schedule" | "event" | "webhook";
  name: string;
  missedRunPolicy?: "skip" | "run_once" | "catch_up";
  eventName?: string;
  webhookSecret?: string;
}) {
  await assertOwnedAutomation(actor, automationId);
  const name = input.name?.trim();
  if (!name || name.length > 120) throw new AppError("VALIDATION_ERROR", "Trigger 이름은 1~120자여야 합니다.", 400);
  if (!(input.triggerType === "event" || input.triggerType === "webhook")) {
    throw new AppError("VALIDATION_ERROR", "기본 schedule trigger는 자동화 설정에서 관리합니다.", 400);
  }
  if (input.triggerType === "event" && !/^[A-Za-z0-9._-]{1,120}$/.test(input.eventName ?? "")) {
    throw new AppError("VALIDATION_ERROR", "이벤트 이름이 올바르지 않습니다.", 400);
  }
  if (input.triggerType === "webhook" && (!input.webhookSecret || input.webhookSecret.length < 16 || input.webhookSecret.length > 200)) {
    throw new AppError("VALIDATION_ERROR", "Webhook secret은 16~200자여야 합니다.", 400);
  }
  const now = new Date().toISOString();
  const id = platformId("trigger");
  const config: Record<string, JsonValue> = input.triggerType === "event"
    ? { eventName: input.eventName as string }
    : { webhookSecretDigest: await sha256(input.webhookSecret as string) };
  await getDb().insert(automationTriggers).values({
    id,
    automationId,
    triggerType: input.triggerType,
    name,
    enabled: true,
    missedRunPolicy: input.missedRunPolicy ?? "run_once",
    configJson: config,
    createdAt: now,
    updatedAt: now,
  });
  const rows = await getDb().select().from(automationTriggers).where(eq(automationTriggers.id, id)).limit(1);
  return mapTrigger(rows[0]);
}

export async function updateTrigger(actor: RequestActor, automationId: string, input: {
  triggerId: string;
  missedRunPolicy?: "skip" | "run_once" | "catch_up";
  enabled?: boolean;
}) {
  await assertOwnedAutomation(actor, automationId);
  const rows = await getDb().select().from(automationTriggers).where(and(
    eq(automationTriggers.id, input.triggerId),
    eq(automationTriggers.automationId, automationId),
  )).limit(1);
  const current = rows[0];
  if (!current) throw new AppError("TRIGGER_NOT_FOUND", "Trigger를 찾을 수 없습니다.", 404);
  if (input.missedRunPolicy !== undefined && !(["skip", "run_once", "catch_up"] as string[]).includes(input.missedRunPolicy)) {
    throw new AppError("VALIDATION_ERROR", "Missed-run policy가 올바르지 않습니다.", 400);
  }
  if (current.triggerType === "schedule" && input.enabled === false) {
    throw new AppError("VALIDATION_ERROR", "기본 일정은 자동화 일시 중지로 비활성화하세요.", 400);
  }
  await getDb().update(automationTriggers).set({
    missedRunPolicy: input.missedRunPolicy ?? current.missedRunPolicy,
    enabled: input.enabled ?? current.enabled,
    updatedAt: new Date().toISOString(),
  }).where(and(
    eq(automationTriggers.id, input.triggerId),
    eq(automationTriggers.automationId, automationId),
  ));
  const updated = await getDb().select().from(automationTriggers)
    .where(eq(automationTriggers.id, input.triggerId)).limit(1);
  return mapTrigger(updated[0]);
}

function mapDeliveryTarget(row: typeof deliveryTargets.$inferSelect): DeliveryTarget {
  return {
    id: row.id,
    automationId: row.automationId,
    channel: row.channel,
    name: row.name,
    enabled: row.enabled,
    config: row.configJson,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapDeliveryAttempt(row: typeof deliveryAttempts.$inferSelect): DeliveryAttempt {
  return {
    id: row.id,
    targetId: row.targetId,
    runId: row.runId,
    status: row.status,
    attempt: row.attempt,
    idempotencyKey: row.idempotencyKey,
    responseCode: row.responseCode ?? undefined,
    errorCode: row.errorCode ?? undefined,
    nextAttemptAt: row.nextAttemptAt ?? undefined,
    createdAt: row.createdAt,
    completedAt: row.completedAt ?? undefined,
  };
}

export async function listDeliveries(actor: RequestActor, automationId: string) {
  await assertOwnedAutomation(actor, automationId);
  const targets = await getDb().select().from(deliveryTargets)
    .where(eq(deliveryTargets.automationId, automationId)).orderBy(desc(deliveryTargets.createdAt));
  const targetIds = targets.map((target) => target.id);
  const attempts = targetIds.length
    ? await getDb().select().from(deliveryAttempts)
        .where(inArray(deliveryAttempts.targetId, targetIds))
        .orderBy(desc(deliveryAttempts.createdAt)).limit(100)
    : [];
  return { targets: targets.map(mapDeliveryTarget), attempts: attempts.map(mapDeliveryAttempt) };
}

export async function createDeliveryTarget(actor: RequestActor, automationId: string, input: {
  channel: DeliveryTarget["channel"];
  name: string;
  url?: string;
  destination?: string;
}) {
  await assertOwnedAutomation(actor, automationId);
  const name = input.name?.trim();
  if (!name || name.length > 120) throw new AppError("VALIDATION_ERROR", "Delivery 이름은 1~120자여야 합니다.", 400);
  if (!(["in_app", "webhook", "email", "slack", "notion"] as string[]).includes(input.channel)) {
    throw new AppError("VALIDATION_ERROR", "Delivery channel이 올바르지 않습니다.", 400);
  }
  const config: DeliveryTarget["config"] = {};
  if (input.channel === "webhook") config.url = assertSafePublicUrl(input.url ?? "").toString();
  if (["email", "slack", "notion"].includes(input.channel)) config.destination = input.destination?.trim();
  const now = new Date().toISOString();
  const id = platformId("delivery-target");
  await getDb().insert(deliveryTargets).values({
    id,
    automationId,
    channel: input.channel,
    name,
    enabled: true,
    configJson: config,
    createdAt: now,
    updatedAt: now,
  });
  const rows = await getDb().select().from(deliveryTargets).where(eq(deliveryTargets.id, id)).limit(1);
  return mapDeliveryTarget(rows[0]);
}

export async function resolveExternalTrigger(triggerId: string, secret?: string) {
  const rows = await getDb().select({ trigger: automationTriggers, automation: automations })
    .from(automationTriggers)
    .innerJoin(automations, eq(automationTriggers.automationId, automations.id))
    .where(and(eq(automationTriggers.id, triggerId), eq(automationTriggers.enabled, true)))
    .limit(1);
  const target = rows[0];
  if (!target) throw new AppError("TRIGGER_NOT_FOUND", "Trigger를 찾을 수 없습니다.", 404);
  if (target.trigger.triggerType === "webhook") {
    const digest = await sha256(secret ?? "");
    if (!constantTimeEqual(digest, target.trigger.configJson.webhookSecretDigest)) {
      throw new AppError("TRIGGER_SIGNATURE_INVALID", "Webhook 서명이 올바르지 않습니다.", 401);
    }
  }
  return target;
}
