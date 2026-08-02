export const DEFAULT_SCHEDULER_OBSERVATION_RETENTION_DAYS = 30;
export const MIN_SCHEDULER_OBSERVATION_RETENTION_DAYS = 7;
export const MAX_SCHEDULER_OBSERVATION_RETENTION_DAYS = 365;

export function schedulerObservationRetentionDays(value: string | undefined) {
  if (!value?.trim()) return DEFAULT_SCHEDULER_OBSERVATION_RETENTION_DAYS;
  const parsed = Number(value);
  if (!Number.isInteger(parsed)) return DEFAULT_SCHEDULER_OBSERVATION_RETENTION_DAYS;
  return Math.min(
    MAX_SCHEDULER_OBSERVATION_RETENTION_DAYS,
    Math.max(MIN_SCHEDULER_OBSERVATION_RETENTION_DAYS, parsed),
  );
}

export async function purgeSchedulerTickObservations(input: {
  d1: D1Database;
  now: Date;
  retentionDaysValue?: string;
}) {
  const retentionDays = schedulerObservationRetentionDays(input.retentionDaysValue);
  const cutoff = new Date(input.now.getTime() - retentionDays * 86_400_000).toISOString();
  const result = await input.d1.prepare(
    "DELETE FROM scheduler_tick_observations WHERE completed_at < ?",
  ).bind(cutoff).run();
  return {
    purgedSchedulerTickObservations: result.meta.changes,
    schedulerObservationRetentionDays: retentionDays,
    schedulerObservationCutoff: cutoff,
  };
}
