import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { scheduleTriggerCapacityPredicateSql } from "../lib/scheduleTriggerCapacity.ts";

function count(database: DatabaseSync, sql: string) {
  const row = database.prepare(sql).get() as { count: number | bigint } | undefined;
  assert.ok(row);
  return Number(row.count);
}

function createHarness() {
  const database = new DatabaseSync(":memory:");
  database.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE automation_triggers (
      id TEXT PRIMARY KEY,
      automation_id TEXT NOT NULL,
      trigger_type TEXT NOT NULL
    );
    CREATE TABLE schedule_trigger_definition_versions (
      id TEXT PRIMARY KEY,
      trigger_id TEXT NOT NULL REFERENCES automation_triggers(id)
    );
  `);
  const seedTrigger = database.prepare(
    "INSERT INTO automation_triggers (id, automation_id, trigger_type) VALUES (?, ?, ?)",
  );
  const seedVersion = database.prepare(
    "INSERT INTO schedule_trigger_definition_versions (id, trigger_id) VALUES (?, ?)",
  );
  for (let index = 0; index < 19; index += 1) {
    seedTrigger.run(`seed-${index}`, "automation-a", "schedule");
    seedVersion.run(`seed-version-${index}`, `seed-${index}`);
  }
  for (let index = 0; index < 25; index += 1) {
    seedTrigger.run(`event-${index}`, "automation-a", "event");
  }

  function createSchedule(id: string, automationId: string) {
    database.exec("BEGIN IMMEDIATE");
    try {
      const triggerResult = database.prepare(`
        INSERT INTO automation_triggers (id, automation_id, trigger_type)
        SELECT ?, ?, 'schedule'
        WHERE ${scheduleTriggerCapacityPredicateSql}
      `).run(id, automationId, automationId);
      const versionResult = database.prepare(`
        INSERT INTO schedule_trigger_definition_versions (id, trigger_id)
        SELECT ?, trigger.id
        FROM automation_triggers AS trigger
        WHERE trigger.id = ? AND trigger.automation_id = ? AND trigger.trigger_type = 'schedule'
      `).run(`version-${id}`, id, automationId);
      database.exec("COMMIT");
      return {
        triggerChanges: Number(triggerResult.changes),
        versionChanges: Number(versionResult.changes),
      };
    } catch (error) {
      database.exec("ROLLBACK");
      throw error;
    }
  }

  return { database, createSchedule };
}

test("serialized concurrent schedule creates at 19 allow at most one success and leave exactly 20", async () => {
  const { database, createSchedule } = createHarness();
  const results = await Promise.all([
    Promise.resolve().then(() => createSchedule("candidate-a", "automation-a")),
    Promise.resolve().then(() => createSchedule("candidate-b", "automation-a")),
  ]);
  assert.deepEqual(results.map((result) => result.triggerChanges).sort(), [0, 1]);
  assert.deepEqual(results.map((result) => result.versionChanges).sort(), [0, 1]);
  assert.equal(count(database,
    "SELECT COUNT(*) AS count FROM automation_triggers WHERE automation_id = 'automation-a' AND trigger_type = 'schedule'",
  ), 20);
  assert.equal(count(database, `
    SELECT COUNT(*) AS count
    FROM schedule_trigger_definition_versions AS version
    LEFT JOIN automation_triggers AS trigger ON trigger.id = version.trigger_id
    WHERE trigger.id IS NULL
  `), 0);
});

test("capacity rejection performs zero writes while other automations and event rows are unrelated", () => {
  const { database, createSchedule } = createHarness();
  assert.deepEqual(createSchedule("twentieth", "automation-a"), { triggerChanges: 1, versionChanges: 1 });
  const triggersBefore = count(database, "SELECT COUNT(*) AS count FROM automation_triggers");
  const versionsBefore = count(database, "SELECT COUNT(*) AS count FROM schedule_trigger_definition_versions");
  assert.deepEqual(createSchedule("over-limit", "automation-a"), { triggerChanges: 0, versionChanges: 0 });
  assert.equal(count(database, "SELECT COUNT(*) AS count FROM automation_triggers"), triggersBefore);
  assert.equal(count(database, "SELECT COUNT(*) AS count FROM schedule_trigger_definition_versions"), versionsBefore);
  assert.deepEqual(createSchedule("other-automation", "automation-b"), { triggerChanges: 1, versionChanges: 1 });
});
