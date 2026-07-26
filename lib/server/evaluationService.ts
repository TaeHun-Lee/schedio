import { and, desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { evaluationRuns, evaluationSuites, memoryMutationProposals } from "@/db/schema";
import { runNow } from "@/lib/server/executionService";
import { ownedEvaluationSuite } from "@/lib/server/platformRepository";
import type { RequestActor } from "@/lib/server/auth";

export const HARNESS_EVALUATOR_VERSION = "schedio-evaluation-harness-v1";

type FixtureMetric = Record<string, string | number | boolean | null>;

function fixtureMetrics(value: unknown): FixtureMetric[] {
  if (Array.isArray(value)) return value as FixtureMetric[];
  if (value && typeof value === "object" && "fixtures" in value && Array.isArray(value.fixtures)) {
    return value.fixtures as FixtureMetric[];
  }
  return [];
}

function aggregate(results: FixtureMetric[]) {
  const count = Math.max(results.length, 1);
  const numericAverage = (key: string) => results.reduce(
    (total, item) => total + (typeof item[key] === "number" ? item[key] : 0),
    0,
  ) / count;
  return {
    schemaSuccessRate: results.filter((item) => item.schemaSuccess === true).length / count,
    citationCoverage: numericAverage("citationCoverage"),
    latencyMs: numericAverage("latencyMs"),
    proposalValidityRate: results.filter((item) => item.proposalValidity === true).length / count,
    estimatedCostMicros: numericAverage("estimatedCostMicros"),
  };
}

export async function runEvaluationSuite(actor: RequestActor, suiteId: string) {
  const target = await ownedEvaluationSuite(actor, suiteId);
  const evaluationRunId = `evaluation-run-${crypto.randomUUID()}`;
  const startedAt = new Date().toISOString();
  await getDb().insert(evaluationRuns).values({
    id: evaluationRunId,
    suiteId,
    status: "running",
    evaluatorVersion: HARNESS_EVALUATOR_VERSION,
    model: target.automation.model,
    promptVersion: target.automation.promptVersion,
    resultsJson: [],
    regressionCount: 0,
    startedAt,
  });
  try {
    const baselineRows = await getDb().select({ run: evaluationRuns })
      .from(evaluationRuns)
      .innerJoin(evaluationSuites, eq(evaluationRuns.suiteId, evaluationSuites.id))
      .where(and(
        eq(evaluationSuites.automationId, target.automation.id),
        eq(evaluationSuites.name, target.suite.name),
        eq(evaluationRuns.status, "completed"),
      ))
      .orderBy(desc(evaluationRuns.startedAt))
      .limit(1);
    const baseline = baselineRows[0]?.run;
    const results: FixtureMetric[] = [];
    let regressionCount = 0;
    for (const fixture of target.suite.fixturesJson) {
      const run = await runNow(
        actor,
        target.automation.id,
        fixture.variables,
        `evaluation:${evaluationRunId}:${fixture.id}`,
      );
      const schemaSuccess = run.artifact?.validationSummary?.schemaValid ?? false;
      const citationCoverage = run.artifact?.validationSummary?.citationCoverage ?? 0;
      const latencyMs = run.durationMs ?? 0;
      const persistedProposals = await getDb().select().from(memoryMutationProposals).where(and(
        eq(memoryMutationProposals.runId, run.id),
        eq(memoryMutationProposals.source, "result_suggestion"),
      ));
      const suggestions = run.artifact?.structuredResult.nextRunSuggestions ?? [];
      const proposalValidity = persistedProposals.length === suggestions.length
        && persistedProposals.every((proposal) => (
          proposal.operationsJson.length > 0
            && proposal.resultItemId
            && ["pending", "conflicted"].includes(proposal.status)
        ));
      const failures: string[] = [];
      if (fixture.expected.schemaMustPass && !schemaSuccess) failures.push("schema");
      if (fixture.expected.minimumCitationCoverage !== undefined && citationCoverage < fixture.expected.minimumCitationCoverage) failures.push("citation_coverage");
      if (fixture.expected.maximumLatencyMs !== undefined && latencyMs > fixture.expected.maximumLatencyMs) failures.push("latency");
      regressionCount += failures.length ? 1 : 0;
      results.push({
        fixtureId: fixture.id,
        runId: run.id,
        passed: failures.length === 0,
        failures: failures.join(","),
        schemaSuccess,
        citationCoverage,
        latencyMs,
        inputTokens: run.usage?.inputTokens ?? 0,
        outputTokens: run.usage?.outputTokens ?? 0,
        estimatedCostMicros: run.usage?.estimatedCostMicros ?? 0,
        proposalValidity,
        persistedProposalCount: persistedProposals.length,
        promptVersion: run.promptVersion,
        domainDefinitionVersion: run.domainDefinitionVersion,
        memorySchemaVersion: run.memorySchemaVersion,
        packId: run.packRef?.id ?? null,
        packVersion: run.packRef?.version ?? null,
        packImplementationDigest: run.packRef?.implementationDigest ?? null,
        resultValidatorVersion: run.artifact?.validationSummary?.validatorVersion ?? null,
      });
    }
    const currentMetrics = aggregate(results);
    const baselineFixtures = fixtureMetrics(baseline?.resultsJson);
    const baselineMetrics = baselineFixtures.length ? aggregate(baselineFixtures) : undefined;
    const currentConfiguration = results[0] ?? {};
    const baselineConfiguration = baselineFixtures[0] ?? {};
    const comparison = {
      baselineEvaluationRunId: baseline?.id ?? null,
      configurationChanged: baseline ? {
        model: baseline.model !== target.automation.model,
        promptVersion: baseline.promptVersion !== target.automation.promptVersion,
        domainDefinitionVersion: baselineConfiguration.domainDefinitionVersion !== currentConfiguration.domainDefinitionVersion,
        pack: baselineConfiguration.packImplementationDigest !== currentConfiguration.packImplementationDigest,
        validator: baselineConfiguration.resultValidatorVersion !== currentConfiguration.resultValidatorVersion,
      } : null,
      currentMetrics,
      baselineMetrics: baselineMetrics ?? null,
      drift: baselineMetrics ? {
        schemaSuccessRate: currentMetrics.schemaSuccessRate - baselineMetrics.schemaSuccessRate,
        citationCoverage: currentMetrics.citationCoverage - baselineMetrics.citationCoverage,
        latencyMs: currentMetrics.latencyMs - baselineMetrics.latencyMs,
        proposalValidityRate: currentMetrics.proposalValidityRate - baselineMetrics.proposalValidityRate,
        estimatedCostMicros: currentMetrics.estimatedCostMicros - baselineMetrics.estimatedCostMicros,
      } : null,
    };
    const completedAt = new Date().toISOString();
    await getDb().update(evaluationRuns).set({
      status: "completed",
      resultsJson: { fixtures: results, comparison },
      regressionCount,
      completedAt,
    }).where(eq(evaluationRuns.id, evaluationRunId));
    return { id: evaluationRunId, status: "completed" as const, regressionCount, results, comparison };
  } catch (error) {
    await getDb().update(evaluationRuns).set({ status: "failed", completedAt: new Date().toISOString() })
      .where(eq(evaluationRuns.id, evaluationRunId));
    throw error;
  }
}
