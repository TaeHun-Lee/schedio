import { and, desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { evaluationRuns, evaluationSuites, memoryMutationProposals } from "@/db/schema";
import { runNow } from "@/lib/server/executionService";
import { sanitizeCallerVariables } from "@/lib/server/inputAdapters";
import { ownedEvaluationSuite } from "@/lib/server/platformRepository";
import type { RequestActor } from "@/lib/server/auth";
import {
  aggregateEvaluationMetrics,
  evaluationCitationDrift,
  evaluationCostDrift,
  projectEvaluationUsage,
  type EvaluationFixtureMetric,
} from "@/lib/evaluationMetrics";
import type { JsonValue } from "@/types/domain";

export const HARNESS_EVALUATOR_VERSION = "schedio-evaluation-harness-v1";

function fixtureMetrics(value: unknown): EvaluationFixtureMetric[] {
  if (Array.isArray(value)) return value as EvaluationFixtureMetric[];
  if (value && typeof value === "object" && "fixtures" in value && Array.isArray(value.fixtures)) {
    return value.fixtures as EvaluationFixtureMetric[];
  }
  return [];
}

export async function runEvaluationSuite(actor: RequestActor, suiteId: string) {
  const target = await ownedEvaluationSuite(actor, suiteId);
  // Historical/direct-SQL suite payloads are revalidated before the first
  // evaluation_run, RunIntent, or execution_run write.
  const fixtures = target.suite.fixturesJson.map((fixture) => ({
    ...fixture,
    variables: sanitizeCallerVariables(fixture.variables),
  }));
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
    const results: EvaluationFixtureMetric[] = [];
    let regressionCount = 0;
    for (const fixture of fixtures) {
      const run = await runNow(
        actor,
        target.automation.id,
        fixture.variables,
        `evaluation:${evaluationRunId}:${fixture.id}`,
      );
      const validationSummary = run.artifact?.validationSummary;
      const schemaSuccess = validationSummary?.schemaValid ?? false;
      const citationState = validationSummary?.citationState ?? null;
      const citationCoverage = validationSummary?.citationCoverage ?? null;
      const claimCount = validationSummary?.claimCount ?? null;
      const citedClaimCount = validationSummary?.citedClaimCount ?? null;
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
      if (
        fixture.expected.minimumCitationCoverage !== undefined
        && (citationCoverage === null || citationCoverage < fixture.expected.minimumCitationCoverage)
      ) failures.push("citation_coverage");
      if (fixture.expected.maximumLatencyMs !== undefined && latencyMs > fixture.expected.maximumLatencyMs) failures.push("latency");
      regressionCount += failures.length ? 1 : 0;
      results.push({
        fixtureId: fixture.id,
        runId: run.id,
        passed: failures.length === 0,
        failures: failures.join(","),
        schemaSuccess,
        citationState,
        citationCoverage,
        claimCount,
        citedClaimCount,
        latencyMs,
        ...projectEvaluationUsage(run.usage),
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
    const currentMetrics = aggregateEvaluationMetrics(results);
    const baselineFixtures = fixtureMetrics(baseline?.resultsJson);
    const baselineMetrics = baselineFixtures.length
      ? aggregateEvaluationMetrics(baselineFixtures)
      : undefined;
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
        citationCoverage: evaluationCitationDrift(
          currentMetrics.citationCoverage,
          baselineMetrics.citationCoverage,
        ),
        latencyMs: currentMetrics.latencyMs - baselineMetrics.latencyMs,
        proposalValidityRate: currentMetrics.proposalValidityRate - baselineMetrics.proposalValidityRate,
        estimatedCostMicros: evaluationCostDrift(
          currentMetrics.estimatedCostMicros,
          baselineMetrics.estimatedCostMicros,
        ),
      } : null,
    };
    const completedAt = new Date().toISOString();
    await getDb().update(evaluationRuns).set({
      status: "completed",
      resultsJson: { fixtures: results, comparison } as unknown as JsonValue,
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
