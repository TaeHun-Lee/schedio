export const SCHEDULE_TRIGGER_LIMIT = 20;

export const scheduleTriggerCapacityPredicateSql = `(
  SELECT COUNT(*) FROM automation_triggers
  WHERE automation_id = ? AND trigger_type = 'schedule'
) < ${SCHEDULE_TRIGGER_LIMIT}`;
