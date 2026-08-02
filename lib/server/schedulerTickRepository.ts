import { desc } from "drizzle-orm";
import { getDb } from "@/db";
import { schedulerTickObservations } from "@/db/schema";
import {
  schedulerFreshnessSeconds,
  schedulerHeartbeatObservation,
  assertSchedulerTickObservationDraft,
  type SchedulerTickObservationDraft,
} from "@/lib/schedulerHeartbeat";
import { getRuntimeEnv } from "@/lib/server/runtimeEnv";
import type {
  SchedulerHeartbeatObservation,
  SchedulerTickObservation,
} from "@/types/platform";

function mapSchedulerTickObservation(
  row: typeof schedulerTickObservations.$inferSelect,
): SchedulerTickObservation {
  return {
    id: row.id,
    scheduledAt: row.scheduledAt,
    startedAt: row.startedAt,
    completedAt: row.completedAt,
    runtime: row.runtime,
    driverId: row.driverId,
    outcome: row.outcome,
    dispatched: row.dispatched,
    reconciled: row.reconciled,
    retriedDeliveries: row.retriedDeliveries,
    consumed: row.consumed,
    errorCode: row.errorCode ?? undefined,
  };
}

export async function appendSchedulerTickObservation(
  draft: SchedulerTickObservationDraft,
): Promise<SchedulerTickObservation> {
  assertSchedulerTickObservationDraft(draft);
  const observation: SchedulerTickObservation = {
    id: `scheduler-tick-${crypto.randomUUID()}`,
    ...draft,
  };
  await getDb().insert(schedulerTickObservations).values({
    ...observation,
    errorCode: observation.errorCode ?? null,
  });
  return observation;
}

export async function getSchedulerHeartbeat(
  now = new Date().toISOString(),
): Promise<SchedulerHeartbeatObservation> {
  const rows = await getDb().select().from(schedulerTickObservations)
    .orderBy(desc(schedulerTickObservations.completedAt), desc(schedulerTickObservations.id))
    .limit(1);
  return schedulerHeartbeatObservation({
    latest: rows[0] ? mapSchedulerTickObservation(rows[0]) : undefined,
    now,
    freshnessThresholdSeconds: schedulerFreshnessSeconds(
      getRuntimeEnv().SCHEDIO_SCHEDULER_FRESHNESS_SECONDS,
    ),
  });
}
