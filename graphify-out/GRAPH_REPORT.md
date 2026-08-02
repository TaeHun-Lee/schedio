# Graph Report - schedio  (2026-08-02)

## Corpus Check
- 298 files · ~322,374 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 3096 nodes · 8312 edges · 179 communities (156 shown, 23 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 173 edges (avg confidence: 0.56)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `f6be8c0e`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- promptCompiler.ts
- evidenceFabric.ts
- domainRegistry.ts
- schedulerHeartbeat.ts
- DomainPackDescriptor
- generate-epoch-0001.mjs
- memoryUiSchema.ts
- routeHandler
- planner.mjs
- calendarProviderRegistry.ts
- memoryKernelRepository.ts
- executionService.ts
- portfolioTracker.ts
- SchedioDashboard.tsx
- self-host-migrate.mjs
- publication-pipeline-lineage.test.ts
- platform.ts
- schema.ts
- memoryKernel.ts
- node-cloudflare-runtime.mjs
- portfolioTrackerV22.ts
- ResultWorkspace.tsx
- api-integration.test.mjs
- devDependencies
- platformRepository.ts
- itTrend.ts
- declarativePublicationPolicy.ts
- types/schedule.ts
- adapterObservability.ts
- portfolioTrackerV23.ts
- Schedio 주요 기능 블루프린트 구현 원장
- JsonValue
- resultSchema.ts
- 알려진 예외와 외부 게이트
- 11. 테스트와 acceptance matrix
- scripts
- evidenceQuality.ts
- migration-epoch-runner.test.mjs
- auth.ts
- portfolioMarketProviderV25.ts
- trustedEvidenceProviderRegistry.ts
- trustedPackAuthority.ts
- portfolioTrackerV24.ts
- modelPricing.ts
- inspectors.mjs
- executionReliability.ts
- evaluationMetrics.ts
- EvidenceAdapterRegistry
- publication-evaluator.test.ts
- MemoryRecord
- compilerOptions
- publicationEvaluator.ts
- migration-epoch-baseline.test.mjs
- reportProjection.ts
- portfolioTrackerV26.ts
- portfolio-provider.test.ts
- automation.ts
- platform-features.test.ts
- insertQueuedRun
- Schedio migration epoch baseline·cutover 상세 설계
- CreateScheduleDialog.tsx
- Schedio 운영·복구 런북
- Schedio API 계약
- automationErasureGuard.ts
- modelGateway.ts
- pre-snapshot-observation.test.ts
- evidence-current-authoring.test.ts
- runCursor.ts
- validation.ts
- portfolioTrackerV21.ts
- deliveryReliability.ts
- AttentionPanel.tsx
- model-cost-service.test.ts
- WeeklyExecutionCalendar.tsx
- declarative-publication-policy.integration.mjs
- evidence-provenance.test.ts
- Schedio 코어 제품 설계
- dependencies
- ARCHITECTURE_CONFORMANCE.md
- chatgpt-auth.ts
- 7. 목표 UI/UX 정보 구조
- lib/schedule.ts
- 12. 전체 작업 단위
- notifyBestEffort
- package.json
- 8.3 자동화 상세
- dashboard.spec.ts
- 2. 이번 설계가 고정하는 제품 계약
- Schedio 범용 도메인·메모리 런타임 아키텍처
- digest
- Schedio 주요 기능 기준 구현 분석 및 목표 설계
- scheduleTriggerCapacity.ts
- 4. 핵심 도메인 모델
- api-contract.test.mjs
- AppError
- 10. 구현 우선순위
- 44. BP-O05 webhook claim·in-app report discovery R2 fixed-reviewer ACCEPT
- playwright.it-trend.config.ts
- node-cloudflare-loader.mjs
- core-domain-boundary.test.mjs
- self-host-runtime.test.mjs
- eslint.config.mjs
- next.config.ts
- postcss.config.mjs
- 9. 데이터·API 변경 방향
- run-history-contract.test.mjs
- vite.config.ts
- 14. 코어 MVP 전체 완료 기준
- 5. 핵심 구조적 간극
- 6. 권장 목표 아키텍처
- schedioRepository.ts
- Memory Maintenance
- 2. 현재 상태 재감사
- 13. 테스트 전략
- 34. BP-S07 self-host scheduler driver·heartbeat worker self-audit
- 39. Adapter observability 로컬 하위 단위 R2 fixed-reviewer ACCEPT
- 48. BP-U04 automation detail·schedule preview R2 fixed-reviewer ACCEPT
- 16. 현재 구현과 출시 판정 (2026-07-29)
- 3. 핵심 사용자 흐름
- generate-epoch-0002.mjs
- Schedio Core MVP
- 11. 필수 검증 시나리오
- 4. 현재 구현에서 유지해야 할 강점
- resultIntegrity.ts
- 22. V05 generic Memory UI와 Portfolio 5→7 로컬 self-audit
- 23. V05-R2 독립 REJECT 보완 self-audit
- 24. V05-R3 독립 REJECT 보완 self-audit
- 25. V05-R4 D1/application JSON Schema parity self-audit
- 26. V05-R5 embedded NUL·empty JSON Pointer parity self-audit
- 28. V06 immutable report artifact·source integrity·history self-audit
- 29. V06-R1 renderer budget·raw purge·run-keyed disclosure self-audit
- 30. BP-S04 versioned CalendarProviderRegistry worker self-audit
- 31. BP-E09/E10 publication-quality + BP-E05 Portfolio-half worker self-audit
- 35. Portfolio 2.6 calendar·provider provenance B1/B2 remediation fixed-reviewer ACCEPT
- 38. 모델 비용 관측 로컬 하위 단위 R2 fixed-reviewer ACCEPT
- 41. BP-U08 failed-run exact evidence fixed-reviewer ACCEPT
- 42. BP-U07 historical page-2 exact artifact fixed-reviewer ACCEPT
- 43. BP-O03 pre-snapshot failure observation R1 fixed-reviewer ACCEPT
- 45. BP-U02 occurrence shell R1 fixed-reviewer ACCEPT
- 46. BP-C04/E10 historical publication-policy restore R1 fixed-reviewer ACCEPT
- 47. BP-E12 schema-driven domainData renderer R1 fixed-reviewer ACCEPT
- 50. BP-U01/U09 전역 IA·모바일 shell fixed-reviewer ACCEPT
- 51. BP-P02 trusted IT Trend Pack R1 fixed-reviewer local ACCEPT
- 52. BP-E07 server-owned source provenance fixed-reviewer ACCEPT
- 53. BP-U03 6단계 생성·Pack schedule template fixed-reviewer ACCEPT
- 54. BP-E06 Prompt Compiler v3.1 exact contract fixed-reviewer ACCEPT
- 55. BP-C01 PromptVersion application CAS R1 fixed-reviewer ACCEPT, 당시 canonical 부분
- 56. BP-P03 declarative Pack UI·report wiring R1 fixed-reviewer ACCEPT
- 57. BP-E02 exact Evidence requirement authoring fixed-reviewer ACCEPT
- 58. BP-C07 immutable artifact provenance R2 fixed-reviewer ACCEPT
- Schedio 문서 지도
- 11. API 경계
- 6. 결과 가공과 렌더링
- 33. BP-E09/E10 + BP-E05 Portfolio-half R1 worker self-audit
- 37. fresh D1 0025 expression-depth 알려진 예외
- 40. BP-U10 visibility-aware occurrence polling fixed-reviewer ACCEPT
- 49. BP-E08 citation denominator integrity fixed-reviewer ACCEPT
- 59. BP-E05 publication fail-closed R1 fixed-reviewer ACCEPT, canonical 외부 부분
- 9. 실행 아키텍처
- schedulePreviewGuard.ts
- eslint
- eslint-config-next
- backend/core.md
- conventions.md
- memories/core.md
- frontend/core.md
- suggested_commands.md
- task_completion.md
- tech_stack.md
- collectEvidence
- @axe-core/playwright
- tailwindcss
- @types/node

## God Nodes (most connected - your core abstractions)
1. `routeHandler()` - 116 edges
2. `actorFromRequest()` - 91 edges
3. `JsonValue` - 88 edges
4. `getDb()` - 86 edges
5. `Schedio 주요 기능 블루프린트 구현 원장` - 67 edges
6. `DomainPackDescriptor` - 44 edges
7. `insertQueuedRun()` - 42 edges
8. `AppError` - 40 edges
9. `EvidenceItem` - 35 edges
10. `JsonSchema` - 34 edges

## Surprising Connections (you probably didn't know these)
- `SchedioDashboard()` --indirect_call--> `occurrence()`  [INFERRED]
  components/SchedioDashboard.tsx → tests/mobile-ux.test.ts
- `snapshotDependencies()` --indirect_call--> `source()`  [INFERRED]
  lib/calendarProviderRegistry.ts → tests/prompt-preview-contract.test.mjs
- `verifyInitialTrustedPackRuntimeSourceAuthorities()` --indirect_call--> `registration()`  [INFERRED]
  lib/domainRegistry.ts → tests/evidence-current-authoring.test.ts
- `commitPackCapabilities()` --indirect_call--> `registration()`  [INFERRED]
  lib/domainRegistry.ts → tests/evidence-current-authoring.test.ts
- `packRequirement()` --calls--> `resolveDomainPack()`  [EXTRACTED]
  tests/it-trend-pack.test.ts → lib/domainRegistry.ts

## Import Cycles
- None detected.

## Communities (179 total, 23 thin omitted)

### Community 0 - "promptCompiler.ts"
Cohesion: 0.07
Nodes (53): allowLegacyCompilerLineageForArtifact(), assertExactCompilerLineageIdentity(), CompilerLineageIntegrityError, ScheduledTriggerCompilerLineage, assertCreateCompilerPreviewParity(), buildCreateCompilerPreview(), COMPILER_PREVIEW_MAX_AGE_MS, COMPILER_PREVIEW_MAX_FUTURE_SKEW_MS (+45 more)

### Community 1 - "evidenceFabric.ts"
Cohesion: 0.06
Nodes (54): serverMonotonicEvidenceClock, assertPlainDataRecord(), assertRegistrationStateGraph(), assertReviewedDigestVariants(), assertReviewedRegistrationIdentity(), assertReviewedStableMetadataIdentity(), assertSafePublicUrl(), assertStatelessSourceUnit() (+46 more)

### Community 2 - "domainRegistry.ts"
Cohesion: 0.05
Nodes (74): allowedPackKeys, assertEvaluatorIdentifier(), assertExactDataObject(), assertMemoryUiSchema(), assertPackBundleAuthority(), assertPackDeclarativeContracts(), assertPackManifest(), assertPackSampleMemory() (+66 more)

### Community 3 - "schedulerHeartbeat.ts"
Cohesion: 0.06
Nodes (52): schedulerTickObservations, assertSchedulerTickIdentity(), assertSchedulerTickObservationDraft(), assertSelfHostSchedulerTickTime(), assertTrustedCloudflareSchedulerTick(), canonicalInstant(), DEFAULT_SCHEDULER_FRESHNESS_SECONDS, EMPTY_COUNTS (+44 more)

### Community 4 - "DomainPackDescriptor"
Cohesion: 0.10
Nodes (12): CalendarProviderBootstrapHandle, CalendarProviderMutationHandle, CalendarProviderRegistryImplementation, exactKey(), LocalCalendarProviderRegistry, packKey(), snapshotDescriptor(), TrustedEvidenceProviderBootstrapHandle (+4 more)

### Community 5 - "generate-epoch-0001.mjs"
Cohesion: 0.09
Nodes (51): MANIFEST_CONTRACT_VERSION, orderedFileDigest(), RECEIPT_PROJECTION_CONTRACT_VERSION, sha256, extractRequiredPredicates(), extractSemanticNullablePaths(), RECEIPT_SCHEMA_SQL, rewriteSemanticTriggerSql() (+43 more)

### Community 6 - "memoryUiSchema.ts"
Cohesion: 0.09
Nodes (49): Field(), inputValue(), MemorySchemaRenderer(), parseCompactValue(), allowedActionKeys, allowedColumnKeys, allowedControls, allowedFieldKeys (+41 more)

### Community 7 - "routeHandler"
Cohesion: 0.08
Nodes (46): GET(), actions, AttentionAction, POST(), POST(), GET(), POST(), POST() (+38 more)

### Community 8 - "planner.mjs"
Cohesion: 0.09
Nodes (48): canonicalJson(), MANIFEST_PROJECTION_TOKEN, MANIFEST_SELF_TOKEN, manifestDigest(), manifestPayload(), orderedNamesDigest(), PLANNER_CONTRACT_VERSION, PROJECTION_CONTRACT_VERSION (+40 more)

### Community 9 - "calendarProviderRegistry.ts"
Cohesion: 0.09
Nodes (37): assertRegistrationShape(), assertTrustedCalendarProviderReviewedIdentity(), BindInitialCalendarSourceGraph, CalendarProviderRegistry, CalendarProviderRegistryErrorCode, calendarSourceGraphFromAuthority(), computeTrustedCalendarProviderIdentity(), COVERAGE_KEYS (+29 more)

### Community 10 - "memoryKernelRepository.ts"
Cohesion: 0.14
Nodes (44): getD1(), legacyMemoryEventToKernel(), legacyMemoryItemToRecord(), memoryRecordToLegacyItem(), normalizeSnapshotRecords(), createMutationPreview(), applyMemoryPreviewContract(), defaultMemoryUiSchema() (+36 more)

### Community 11 - "executionService.ts"
Cohesion: 0.08
Nodes (71): GET(), getDb(), isExactPublicationPolicyRef(), evidenceAdapterFailureIdentity, assertEvidenceQualityDecisionIntegrity(), isExactQualityPolicyRef(), evidenceItemsForArtifact(), attemptDelivery() (+63 more)

### Community 12 - "portfolioTracker.ts"
Cohesion: 0.15
Nodes (11): decimalScale, feedbackInputSchema, finiteNumber(), isObject(), memorySchema, memoryUiSchema, recordValue(), scaledDecimal() (+3 more)

### Community 13 - "SchedioDashboard.tsx"
Cohesion: 0.06
Nodes (65): ApprovalInbox(), Header(), HeaderProps, AdapterMetricsLoadState, addDays(), BackgroundRefreshState, calendarOccurrences(), DashboardLoadResult (+57 more)

### Community 14 - "self-host-migrate.mjs"
Cohesion: 0.11
Nodes (36): isPathInside(), activateCommand(), activeDatabasePath(), applyCommand(), args, backupCopy(), backupRecordPath, backupRoot (+28 more)

### Community 15 - "publication-pipeline-lineage.test.ts"
Cohesion: 0.13
Nodes (18): assertExactPublicationPipelineRef(), buildPublicationPipelineRef(), exactObjectKeys(), resolvePublicationPipelineRefForWrite(), authorityMigrationSql, createDatabase(), insertCheckpoint(), insertDomainDefinition() (+10 more)

### Community 16 - "platform.ts"
Cohesion: 0.12
Nodes (28): ApprovalRequestState, AutomationLab(), previewedRunLabel(), ScheduleChangePreview(), scheduleValuesFromForm(), scheduleWeekdayOptions, weekdaysFromForm(), ClientApiError (+20 more)

### Community 17 - "schema.ts"
Cohesion: 0.08
Nodes (41): POST(), GET(), GET(), attentionItems, automationErasureAuthorizations, automations, automationTriggers, dataLifecycleJobs (+33 more)

### Community 18 - "memoryKernel.ts"
Cohesion: 0.09
Nodes (38): feedbackInputSchema, memorySchema, portfolioTrackerPackV1, DEFAULT_EVIDENCE_QUALITY_POLICY, applyPatch(), asciiRangeCategory(), DeclarativeRuleIssue, decodePointerToken() (+30 more)

### Community 19 - "node-cloudflare-runtime.mjs"
Cohesion: 0.09
Nodes (15): artifactPaths(), artifactRoot, bodyBuffer(), ensureParent(), env, NodeD1Database, NodeD1PreparedStatement, NodeR2Bucket (+7 more)

### Community 20 - "portfolioTrackerV22.ts"
Cohesion: 0.36
Nodes (8): currentRequiredItems(), evaluatePortfolioPublication(), evidenceIds(), isConcreteAction(), objectValue(), PORTFOLIO_PUBLICATION_EVALUATOR_ARTIFACT, portfolioPublicationEvaluator, portfolioTrackerPackV22

### Community 21 - "ResultWorkspace.tsx"
Cohesion: 0.09
Nodes (31): ArtifactProvenancePanel(), boundedArtifactContext(), citationValidationPresentation(), DataInsufficientArtifactPanel(), EvidenceSnapshotPanel(), ExactDomainDataArtifact, ExactDomainDataPanel(), ExactDomainDataState (+23 more)

### Community 22 - "api-integration.test.mjs"
Cohesion: 0.09
Nodes (35): availablePort(), checkpointCloneColumns, cloneCheckpointSql(), cloneExecutionRunSql(), cloneRunIntentSql(), config, createAutomationFromExactPreview(), dashboardPath() (+27 more)

### Community 23 - "devDependencies"
Cohesion: 0.07
Nodes (29): @cloudflare/vite-plugin, @cloudflare/workers-types, drizzle-kit, devDependencies, @cloudflare/vite-plugin, @cloudflare/workers-types, drizzle-kit, @playwright/test (+21 more)

### Community 24 - "platformRepository.ts"
Cohesion: 0.11
Nodes (41): GET(), POST(), GET(), POST(), POST(), GET(), PATCH(), POST() (+33 more)

### Community 25 - "itTrend.ts"
Cohesion: 0.06
Nodes (57): assertFeedCatalog(), assertXml10LiteralChars(), assertXmlShape(), atomLink(), candidateFromEvidence(), canonicalizeItTrendUrl(), canonicalJson(), collectItTrendRss() (+49 more)

### Community 26 - "declarativePublicationPolicy.ts"
Cohesion: 0.12
Nodes (29): assertDeclarativePublicationPolicy(), canonicalJson(), compareCodePoints(), createDeclarativePublicationPolicyIdentity(), createTrustedPublicationPolicyRef(), DECLARATIVE_PUBLICATION_EVALUATOR_VERSION, decodePointer(), evaluateDeclarativePublicationPolicy() (+21 more)

### Community 27 - "types/schedule.ts"
Cohesion: 0.13
Nodes (20): groupOrder, ScheduleGroupProps, statusLabels, TodaySchedulePanel(), TodaySchedulePanelProps, WeeklyExecutionCalendarProps, ScheduleDefinition, Automation (+12 more)

### Community 28 - "adapterObservability.ts"
Cohesion: 0.15
Nodes (25): ADAPTER_OBSERVATION_VERSION, AdapterOperationalMetric, adaptStoredEvidenceCollectionCoverage(), countCodes(), CoverageBase, createCollectedAdapterObservation(), hasOnlyKeys(), isBoundedText() (+17 more)

### Community 29 - "portfolioTrackerV23.ts"
Cohesion: 0.20
Nodes (18): ActionCandidate, actionCandidates(), collectPortfolioMarketEvidence(), evaluatePortfolioPublicationV23(), evidenceIds(), hashMarketValue(), marketConfigSchema, marketFreshness() (+10 more)

### Community 30 - "Schedio 주요 기능 블루프린트 구현 원장"
Cohesion: 0.06
Nodes (32): 10. V02 판정과 다음 순서, 11. V02 독립 audit REJECT와 V02-R1 재검증, 12. V02-R1 독립 audit REJECT와 V02-R2 재검증, 13. V03 EvidenceAdapterRegistry 로컬 검증, 14. V03 독립 audit REJECT와 V03-R1 재검증, 15. V03-R1 독립 audit REJECT와 V03-R2 재검증, 16. V03-R2 독립 audit REJECT와 V03-R3 로컬 재검증, 17. V03-R3 독립 audit REJECT와 V03-R4 로컬 재검증 (+24 more)

### Community 31 - "JsonValue"
Cohesion: 0.09
Nodes (27): AccessibleActionSheet(), AccessibleActionSheetProps, focusableSelector, actionErrorMessage(), AutomationDetailFocus, AutomationDetailPanel(), AutomationDetailPanelProps, DetailTab (+19 more)

### Community 32 - "resultSchema.ts"
Cohesion: 0.13
Nodes (29): actionItemKeys, adaptStoredStructuredResult(), claimKeys, hasOnlyKeys(), hasReadableResultBody(), isEnum(), isHttpUrl(), isLegacySource() (+21 more)

### Community 33 - "알려진 예외와 외부 게이트"
Cohesion: 0.06
Nodes (31): Adapter observability R2 fixed-reviewer 승인 범위, BP-C01 PromptVersion application CAS R1 fixed-reviewer 승인 범위, BP-C04/E10 historical publication-policy restore R1 fixed-reviewer 승인 범위, BP-C07 immutable artifact provenance R2 fixed-reviewer 승인 범위, BP-E03 EvidenceItem provenance R1 fixed-reviewer 승인 범위, BP-E05 fail-closed publication R1 fixed-reviewer 승인 범위, BP-E06 Prompt Compiler v3.1 exact contract fixed-reviewer 승인 범위, BP-E07 server-owned source provenance fixed-reviewer 승인 범위 (+23 more)

### Community 34 - "11. 테스트와 acceptance matrix"
Cohesion: 0.29
Nodes (7): 11.1 Manifest·상태 분류, 11.2 Baseline·split equivalence, 11.3 Crash·resume 원자성, 11.4 Runner·packaging, 11.5 C01·C04/E09/E10, 11.6 운영 복구, 11. 테스트와 acceptance matrix

### Community 35 - "scripts"
Cohesion: 0.06
Nodes (31): scripts, build, db:activate:self-hosted, db:apply:local, db:apply:remote, db:apply:self-hosted, db:backup:self-hosted, db:generate (+23 more)

### Community 36 - "evidenceQuality.ts"
Cohesion: 0.12
Nodes (24): ACTION_KEYS, ACTIONS, canonicalJson(), canonicalJsonDocument(), createQualityPolicyRef(), evaluateEvidenceQuality(), EVIDENCE_QUALITY_EVALUATOR_VERSION, evidenceQualityDecisionsEqual() (+16 more)

### Community 37 - "migration-epoch-runner.test.mjs"
Cohesion: 0.10
Nodes (22): D1_EXPORT_BACKUP_CONTRACT, exactKeys(), resolveContainedFile(), verifyD1ExportBackupRecord(), allowedConfigs, args, availablePort(), backupFor() (+14 more)

### Community 38 - "auth.ts"
Cohesion: 0.11
Nodes (24): POST(), DELETE(), POST(), POST(), POST(), POST(), POST(), GET() (+16 more)

### Community 39 - "portfolioMarketProviderV25.ts"
Cohesion: 0.15
Nodes (22): acquirePortfolioMarketProvider(), acquireQuote(), assertBoundedJson(), cancelReader(), derivePortfolioSymbols(), instantValue(), isJsonContentType(), normalizedText() (+14 more)

### Community 40 - "trustedEvidenceProviderRegistry.ts"
Cohesion: 0.10
Nodes (31): assertProviderRegistrationShape(), assertTrustedEvidenceProviderReviewedIdentity(), canonicalJson(), cloneProviderJson(), computeReviewedProviderIdentity(), computeTrustedEvidenceProviderIdentityFromSnapshot(), createTrustedEvidenceProviderRegistryBundle(), deepFreezeProviderValue() (+23 more)

### Community 41 - "trustedPackAuthority.ts"
Cohesion: 0.22
Nodes (18): calendarIdentity(), computeCalendarIdentityFromSnapshot(), assertTrustedPublicationEvaluatorReviewedIdentity(), computePublicationEvaluatorIdentity(), publicationEvaluatorSourceGraphFromAuthority(), portableSha256(), PortableSourceUnit, assertExactSourceGraph() (+10 more)

### Community 42 - "portfolioTrackerV24.ts"
Cohesion: 0.12
Nodes (20): portfolioMarketEvidenceAdapter, portfolioPublicationEvaluatorV23, portfolioTrackerPackV23, collectPortfolioMarketEvidenceV24(), evaluatePortfolioPublicationV24(), marketConfigSchemaV24, PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V24, portfolioMarketEvidenceAdapterV24 (+12 more)

### Community 43 - "modelPricing.ts"
Cohesion: 0.12
Nodes (32): hasCanonicalPricingRef(), canonicalModelPricingJson(), CATALOG_CONTRACT, CATALOG_DIGEST, COST_POLICY_CONTRACT, createPinnedModelProfile(), ESTIMATOR_CONTRACT, evaluatePinnedModelCostLimit() (+24 more)

### Community 44 - "inspectors.mjs"
Cohesion: 0.10
Nodes (14): migrationExecutorWorker, D1BindingEpochAdapter, d1Rows(), hasTable(), inspectD1Binding(), inspectSqliteFile(), quoteIdentifier(), readSnapshot() (+6 more)

### Community 45 - "executionReliability.ts"
Cohesion: 0.46
Nodes (6): isLeaseExpired(), isTerminalRunStatus(), retryBackoffMs(), scheduledIdempotencyKey(), scheduleDispatchDecision(), scheduleTriggerDispatchError()

### Community 46 - "evaluationMetrics.ts"
Cohesion: 0.15
Nodes (25): aggregateEvaluationMetrics(), classifyCostObservation(), classifyEvaluationCitationObservation(), CostObservationInput, evaluationCitationDrift(), EvaluationCitationState, evaluationCostDrift(), EvaluationFixtureMetric (+17 more)

### Community 47 - "EvidenceAdapterRegistry"
Cohesion: 0.14
Nodes (11): hasExactInitialTrustedAdapterSourceGraph(), assertTrustedEvidenceAdapterReviewedIdentity(), canonicalJson(), cloneJson(), computeTrustedEvidenceAdapterIdentity(), deepFreeze(), effectiveInputAuthority(), EvidenceAdapterRegistry (+3 more)

### Community 48 - "publication-evaluator.test.ts"
Cohesion: 0.09
Nodes (26): PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V26, PORTFOLIO_MARKET_PROVIDER_REF_V26, resolveDomainPack(), assertEvidenceInputAuthorities(), assertCallerExecutionVariableKey(), buildExecutionVariables(), isReservedExecutionVariableKey(), RESERVED_SERVER_INPUT_PREFIX (+18 more)

### Community 49 - "MemoryRecord"
Cohesion: 0.19
Nodes (20): DomainPack, AdaptedFeedback, adaptGenericFeedback(), applyDeclarativeFeedbackMapping(), cleanTemplate(), FeedbackAdapterContext, FORBIDDEN_SEGMENTS, isObject() (+12 more)

### Community 50 - "compilerOptions"
Cohesion: 0.06
Nodes (31): @cloudflare/workers-types, dom, dom.iterable, esnext, **/*.mts, .next/dev/types/**/*.ts, next-env.d.ts, .next/types/**/*.ts (+23 more)

### Community 51 - "publicationEvaluator.ts"
Cohesion: 0.15
Nodes (20): PublicationEvaluatorBindingError, assertPinnedPublicationPipeline(), assertStoredPublicationDecision(), configuredEvaluator(), evaluatePublication(), exactPackKey(), exactPackRef(), GENERIC_PUBLICATION_EVALUATOR_ARTIFACT (+12 more)

### Community 52 - "migration-epoch-baseline.test.mjs"
Cohesion: 0.10
Nodes (13): adoptSql, apply(), baselineSql, database(), DELETE, derivation(), forwardSql, input() (+5 more)

### Community 53 - "reportProjection.ts"
Cohesion: 0.15
Nodes (23): ReportDataRenderer(), boundedText(), decodePointerToken(), forbiddenPointerTokens, isJsonObject(), isSchemaObject(), labelFor(), projectReportData() (+15 more)

### Community 54 - "portfolioTrackerV26.ts"
Cohesion: 0.11
Nodes (31): adjustXkrxOccurrence(), adjustXnysOccurrence(), closeRelativeEarlyTime(), minuteTime(), portfolioCalendarProvidersV26, timeMinutes(), utcWeekday(), XKRX_CALENDAR_PROVIDER_V26 (+23 more)

### Community 55 - "portfolio-provider.test.ts"
Cohesion: 0.05
Nodes (51): PORTFOLIO_PROVIDER_INPUT_KEY, PORTFOLIO_PROVIDER_NAMESPACE, PORTFOLIO_PROVIDER_PUBLISHER, portfolioMarketProviderInternals, portfolioMarketProviderV25, collectPortfolioMarketEvidenceV25(), configSchema, evaluatePortfolioPublicationV25() (+43 more)

### Community 56 - "automation.ts"
Cohesion: 0.06
Nodes (54): RFC-6901, SchedulePreviewGuardValues, DraftKernel, ActionItem, ApiErrorPayload, AttentionStatus, AttentionType, AutomationErasureConfirmationInput (+46 more)

### Community 57 - "platform-features.test.ts"
Cohesion: 0.11
Nodes (8): AUTOMATION_DETAIL_SECTIONS, DASHBOARD_ATTENTION_CAP, LatestRequestGate, contentHash(), dependencyLengthState(), dependencyNameState(), fixtureRegistration(), statefulDependency()

### Community 58 - "insertQueuedRun"
Cohesion: 0.15
Nodes (25): createTrustedQualityPolicyRef(), buildPromptCompilerDerivation(), fingerprintPromptCompilerDerivation(), fingerprintPromptCompilerInput(), assertPinnedCompilerInputContract(), currentPinnedContext(), enqueueExecution(), insertQueuedRun() (+17 more)

### Community 59 - "Schedio migration epoch baseline·cutover 상세 설계"
Cohesion: 0.10
Nodes (21): 10.1 공통 사전 조건, 10.2 D1 권고 절차, 10.3 self-host 권고 절차, 10. Backup, cutover와 rollback, 12. 구현 상태와 명시적 승인 gate, 13.1 로컬 구현 판정, 13.2 실제 cutover 완료 판정, 13. 완료 판정 (+13 more)

### Community 60 - "CreateScheduleDialog.tsx"
Cohesion: 0.13
Nodes (19): CalendarProviderSelect(), CreateScheduleDialog(), CreateScheduleDialogProps, defaultDeclarativePublicationPolicy, defaultScheduleTrigger, initialDraft, memoryStatuses, previewValueSummary() (+11 more)

### Community 61 - "Schedio 운영·복구 런북"
Cohesion: 0.11
Nodes (19): 1. 런타임 설정, 2. 배포 전 게이트, 3. D1 마이그레이션과 롤백, 4. 보존·내보내기·삭제, 5. 관측과 경보, 6. 장애 대응, 7.1 Primary Feature 실모델·live source 리허설, 7. 스테이징 출시 리허설 (+11 more)

### Community 62 - "Schedio API 계약"
Cohesion: 0.12
Nodes (17): Domain Pack 조회 계약, Evaluation 실행 결과 계약, Evidence Adapter 조회 계약, Memory·Domain·결과 계약, Prompt Compiler v3.1 생성 preview·실행 계약, PromptVersion 변경 CAS·이력 계약, Run Evidence 조회 계약, Run 이력 pagination·과거 artifact 조회 계약 (+9 more)

### Community 63 - "automationErasureGuard.ts"
Cohesion: 0.24
Nodes (13): automationConfirmationNameDigest(), AutomationErasureGuardIdentity, AutomationErasureGuardIssueInput, AutomationErasureGuardVerificationInput, automationErasurePreviewGuardMatches(), canonicalGuardPayload(), hmacKey(), hmacSha256() (+5 more)

### Community 64 - "modelGateway.ts"
Cohesion: 0.16
Nodes (17): ModelCostGateDecision, ModelCostObservation, observeOpenAIModelUsage(), simulatorModelUsage(), createReviewRequiredResult(), createStructuredResultJsonSchema(), parseStructuredResult(), assertModelExecutionCost() (+9 more)

### Community 65 - "pre-snapshot-observation.test.ts"
Cohesion: 0.19
Nodes (15): assertRegistration(), isEvidenceAdapterVersion(), isEvidenceIdentifier(), PRE_SNAPSHOT_FAILURE_CONTRACT_VERSION, PRE_SNAPSHOT_FAILURE_EVENT_TYPE, PreSnapshotFailureStage, projectPreSnapshotFailureMetadata(), SafeEvidenceFailureIdentity (+7 more)

### Community 66 - "evidence-current-authoring.test.ts"
Cohesion: 0.17
Nodes (17): listDomainPacks(), materializeEvidenceRequirementVersions(), requirementIssues(), validateCurrentEvidenceRequirements(), validateEvidenceRequirements(), assertEvidenceQualityPolicy(), createEvidenceQualityPolicyIdentity(), assertPublicationPolicy() (+9 more)

### Community 67 - "runCursor.ts"
Cohesion: 0.23
Nodes (13): decodeBase64Url(), DecodedRunCursor, decodeRunCursor(), encodeBase64Url(), encodeRunCursor(), isCanonicalIsoTimestamp(), isRunPastCursor(), parseRunPageLimit() (+5 more)

### Community 68 - "validation.ts"
Cohesion: 0.17
Nodes (18): DEFAULT_DECLARATIVE_PUBLICATION_POLICY, canonicalizeCalendarProviderReference(), validateDeclarativeRuleDefinitions(), assertJsonValue(), cleanOptionalText(), cleanText(), managementStates, memoryStatuses (+10 more)

### Community 69 - "portfolioTrackerV21.ts"
Cohesion: 0.13
Nodes (16): portfolioTrackerPack, canonicalInstant(), decimalScale, feedbackInputSchema, finiteNumber(), identityText(), normalizedText(), objectValue() (+8 more)

### Community 70 - "deliveryReliability.ts"
Cohesion: 0.40
Nodes (8): DeliveryAttemptFinalization, deliveryTransportFailure(), deliveryTransportResponse(), DeliveryTransportResult, executeClaimedWebhookAttempt(), isDeliveryPublicationEligible(), MAX_DELIVERY_ATTEMPTS, projectDeliveryAttemptFinalization()

### Community 71 - "AttentionPanel.tsx"
Cohesion: 0.50
Nodes (4): actionLabels, AttentionPanel(), AttentionPanelProps, AttentionItem

### Community 72 - "model-cost-service.test.ts"
Cohesion: 0.29
Nodes (6): RetryModelCostGatePath, legacyProfile, retryPaths, ModelCostEnvelope, ModelCostPolicyRef, ModelProfileRef

### Community 73 - "WeeklyExecutionCalendar.tsx"
Cohesion: 0.24
Nodes (12): addDays(), CalendarEvent(), CalendarGrid(), calendarHours, dayNames, eventTop(), formatDay(), formatPeriod() (+4 more)

### Community 74 - "declarative-publication-policy.integration.mjs"
Cohesion: 0.14
Nodes (7): defaultPolicy, migration, persistenceParityMigration, persistenceParityStatements, statements, textStorageMigration, textStorageStatements

### Community 75 - "evidence-provenance.test.ts"
Cohesion: 0.14
Nodes (10): candidateEvidenceRegistry(), BUILT_IN_EVIDENCE_ADAPTER_REGISTRATIONS, createEvidenceAdapterRegistry(), EvidenceAdapterRegistration, verifyBuiltInEvidenceAdapterSourceAuthority(), registration(), publicRequirement(), requirement() (+2 more)

### Community 76 - "Schedio 코어 제품 설계"
Cohesion: 0.17
Nodes (12): 10.1 D1, 10.2 R2, 10. 저장소 설계, 15. 전체 구현 순서와 릴리스 게이트, 17. 범용 도메인·메모리 런타임 확장 (2026-07-29), 1. 제품 정의, 2. 제품 원칙, 5.1 메모리 상태별 반영 규칙 (+4 more)

### Community 77 - "dependencies"
Cohesion: 0.18
Nodes (11): drizzle-orm, lucide-react, next, dependencies, drizzle-orm, lucide-react, next, react (+3 more)

### Community 78 - "ARCHITECTURE_CONFORMANCE.md"
Cohesion: 0.38
Nodes (3): Schedio 아키텍처 정합성, 정합성 유지 규칙, 현재 판정

### Community 79 - "chatgpt-auth.ts"
Cohesion: 0.39
Nodes (8): chatGPTSignInPath(), chatGPTSignOutPath(), ChatGPTUser, getChatGPTUser(), isReservedAuthPath(), requireChatGPTUser(), safeDecodeURIComponent(), safeRelativeReturnPath()

### Community 80 - "7. 목표 UI/UX 정보 구조"
Cohesion: 0.29
Nodes (7): 7.1 전역 내비게이션, 7.2 오늘 화면, 7.3 자동화 생성, 7.4 자동화 상세, 7.5 포트폴리오 메모리 화면, 7.6 모바일, 7. 목표 UI/UX 정보 구조

### Community 81 - "lib/schedule.ts"
Cohesion: 0.10
Nodes (28): CalendarProviderRegistryError, createCalendarProviderRegistry(), createCalendarProviderRegistryBundle(), calendarProviderRegistry, calculateNextRunAt(), dateFromOrdinal(), dateKey(), exactUtcCandidates() (+20 more)

### Community 82 - "12. 전체 작업 단위"
Cohesion: 0.22
Nodes (9): 12.1 작업 단위 A: 자동화 수명주기 완성, 12.2 작업 단위 B: 프롬프트·메모리 거버넌스 완성, 12.3 작업 단위 C: 실제 실행 입력과 모델 파이프라인, 12.4 작업 단위 D: 예약 실행과 작업 처리, 12.5 작업 단위 E: 실패 복구와 확인 필요 작업, 12.6 작업 단위 F: 전체 제품 UX 통합, 12.7 작업 단위 G: 운영 안정성과 출시 준비, 12.8 작업 단위 의존 관계 (+1 more)

### Community 83 - "notifyBestEffort"
Cohesion: 0.31
Nodes (5): configuredWebhookAdapter(), ExecutionNotification, NotificationAdapter, notifyBestEffort(), notification

### Community 84 - "package.json"
Cohesion: 0.22
Nodes (8): engines, node, name, overrides, postcss, sharp, private, type

### Community 85 - "8.3 자동화 상세"
Cohesion: 0.22
Nodes (9): 8.1 메인 대시보드, 8.2 자동화 생성, 8.3 자동화 상세, 8.4 모바일, 8. 화면 정보 구조, 결과, 메모리, 실행 이력 (+1 more)

### Community 86 - "dashboard.spec.ts"
Cohesion: 0.25
Nodes (3): repoRoot, wrangler, wranglerConfig

### Community 87 - "2. 이번 설계가 고정하는 제품 계약"
Cohesion: 0.67
Nodes (3): 2.1 필수 사용자 행동, 2.2 명시적 비목표, 2. 이번 설계가 고정하는 제품 계약

### Community 88 - "Schedio 범용 도메인·메모리 런타임 아키텍처"
Cohesion: 0.22
Nodes (9): 1. 설계 목표, 2. 불변 실행 흐름, 3. Multi-trigger lineage와 idempotency, 4. Evidence Adapter Registry와 품질 경계, 5. 범용 메모리와 승인 계약, 6. 결과·보고서 계약, 7. 저장과 도메인 중립 경계, 8. 구현과 target-only 범위 (+1 more)

### Community 89 - "digest"
Cohesion: 0.29
Nodes (6): digest(), contenderSource, insertAuthorization(), migration, runContender(), worker

### Community 90 - "Schedio 주요 기능 기준 구현 분석 및 목표 설계"
Cohesion: 0.22
Nodes (9): 12. 기존 문서와의 정합성 조치, 13. 권장 최종 형태, 1. 최종 판정, 3.1 이번 감사의 검증 상태, 3. 요구사항별 현재 구현 대조, 8.1 KODEX 미국S&P500 5개 → 7개, 8.2 IT 핫 뉴스 Top 5, 8. 대표 사용자 흐름 (+1 more)

### Community 92 - "4. 핵심 도메인 모델"
Cohesion: 0.25
Nodes (8): 4.1 Automation과 scheduler trigger 권위, 4.2 PromptVersion, 4.3 MemoryRecord, 4.4 MemoryMutationProposal, MemoryRecordEvent와 MemorySnapshot, 4.5 ExecutionRun, 4.6 ResultEnvelope, ResultArtifact와 읽기 경계, 4.7 UserUpdate, 4. 핵심 도메인 모델

### Community 95 - "AppError"
Cohesion: 0.19
Nodes (10): POST(), POST(), POST(), POST(), AppError, constantTimeEqual(), resolveExternalTrigger(), appendPromptVersion() (+2 more)

### Community 96 - "10. 구현 우선순위"
Cohesion: 0.25
Nodes (8): 10. 구현 우선순위, P0-1. 복수 schedule trigger를 기준 모델로 승격, P0-2. Evidence fail-closed와 source 무결성, P0-3. 포트폴리오 5→7 세로 흐름, P0-4. 도메인 리포트 표시, P1. occurrence 중심 UI, P1. 금융·IT Predefined Pack 완성, P2. 출시·운영 고도화

### Community 97 - "44. BP-O05 webhook claim·in-app report discovery R2 fixed-reviewer ACCEPT"
Cohesion: 0.29
Nodes (7): 44.1 전송 뒤 기록 공백과 기존 저장 구조 재사용, 44.2 exact local claim·send·finalize 계약, 44.3 복구 한계와 canonical nonclaim, 44.4 최초 REJECT 세 blocker와 R1 보완, 44.5 정식 R1 재감사 REJECT 세 blocker와 R2 보완, 44.6 R2 ACCEPT와 nonclaim, 44. BP-O05 webhook claim·in-app report discovery R2 fixed-reviewer ACCEPT

### Community 106 - "9. 데이터·API 변경 방향"
Cohesion: 0.67
Nodes (3): 9.1 저장소, 9.2 API, 9. 데이터·API 변경 방향

### Community 114 - "14. 코어 MVP 전체 완료 기준"
Cohesion: 0.29
Nodes (7): 14.1 사용자 기능, 14.2 버전·재현성, 14.3 예약 실행·안정성, 14.4 데이터·보안·운영, 14.5 품질 게이트, 14.6 Primary Feature 세로 흐름, 14. 코어 MVP 전체 완료 기준

### Community 115 - "5. 핵심 구조적 간극"
Cohesion: 0.29
Nodes (7): 5.1 예약의 기준 모델이 `Automation`에 남아 있다, 5.2 Portfolio Pack은 예시 계약이지 완성된 투자 분석 Pack이 아니다, 5.3 데이터 요구사항이 실제 데이터 계약이 아니다, 5.4 근거 검증 결과가 게시 가능 여부를 통제하지 않는다, 5.5 범용 데이터는 저장하지만 사람이 쓰기 어려운 UI다, 5.6 화면이 자동화와 실행 occurrence를 혼동한다, 5. 핵심 구조적 간극

### Community 116 - "6. 권장 목표 아키텍처"
Cohesion: 0.29
Nodes (7): 6.1 핵심 결정, 6.2 예약과 캘린더, 6.3 포트폴리오 메모리, 6.4 Evidence Adapter Registry, 6.5 프롬프트 컴파일, 6.6 결과와 품질 정책, 6. 권장 목표 아키텍처

### Community 117 - "schedioRepository.ts"
Cohesion: 0.08
Nodes (41): GET(), statuses, allowedStatuses, GET(), POST(), dashboardGet, GET(), dashboardEvidenceStates() (+33 more)

### Community 118 - "Memory Maintenance"
Cohesion: 0.33
Nodes (5): Add/update threshold, Discovery Model, Maintenance Actions, Memory Maintenance, Style

### Community 119 - "2. 현재 상태 재감사"
Cohesion: 0.33
Nodes (6): 2.1 legacy migration 계보, 2.2 현재 SQL hash 기준선, 2.3 sealed Drizzle snapshot 기준선, 2.4 manual trigger inventory, 2.5 현재 migration runner와 packaging 구현, 2. 현재 상태 재감사

### Community 120 - "13. 테스트 전략"
Cohesion: 0.33
Nodes (6): 13.1 단위 테스트, 13.2 저장소·통합 테스트, 13.3 계약 테스트, 13.4 E2E 핵심 시나리오, 13.5 비기능 테스트, 13. 테스트 전략

### Community 121 - "34. BP-S07 self-host scheduler driver·heartbeat worker self-audit"
Cohesion: 0.40
Nodes (5): 34.1 설계와 forward-only lineage, 34.2 local driver·운영 자산·focused 증거, 34.3 strict self-verdict와 외부 gate, 34.4 strict-auth·exact-response R1 worker remediation, 34. BP-S07 self-host scheduler driver·heartbeat worker self-audit

### Community 122 - "39. Adapter observability 로컬 하위 단위 R2 fixed-reviewer ACCEPT"
Cohesion: 0.40
Nodes (5): 39.1 서버 소유 관측 계약과 실행 의미, 39.2 snapshot-only operations와 Today UI, 39.3 REJECT B1~B5 → R1 identity REJECT → R2 ACCEPT, 39.4 canonical nonclaim, 39. Adapter observability 로컬 하위 단위 R2 fixed-reviewer ACCEPT

### Community 123 - "48. BP-U04 automation detail·schedule preview R2 fixed-reviewer ACCEPT"
Cohesion: 0.40
Nodes (5): 48.1 초기 audit blocker와 최초 구현, 48.2 R1 REJECT와 경계·capacity 보완, 48.3 R1 재검토 REJECT와 R2 read-only ownership, 48.4 R2 ACCEPT와 canonical nonclaim, 48. BP-U04 automation detail·schedule preview R2 fixed-reviewer ACCEPT

### Community 124 - "16. 현재 구현과 출시 판정 (2026-07-29)"
Cohesion: 0.40
Nodes (5): 16.1 구현된 제품 기준선, 16.2 전체 작업 단위 상태, 16.3 확인된 검증 결과, 16.4 남은 외부 출시 게이트, 16. 현재 구현과 출시 판정 (2026-07-29)

### Community 125 - "3. 핵심 사용자 흐름"
Cohesion: 0.40
Nodes (5): 3.1 자동화 생성, 3.2 예약 실행과 결과 확인, 3.3 사용자 업데이트와 다음 실행 반영, 3.4 재실행과 복구, 3. 핵심 사용자 흐름

### Community 126 - "generate-epoch-0002.mjs"
Cohesion: 0.24
Nodes (16): orderedLedgerDigest, receiptProjectionDigest(), sealReceipt(), apply(), createDatabase(), ensure(), extendBranch(), freshDatabase() (+8 more)

### Community 127 - "Schedio Core MVP"
Cohesion: 0.40
Nodes (5): Schedio Core MVP, 검증, 구현 범위, 로컬 실행, 주요 경로

### Community 128 - "11. 필수 검증 시나리오"
Cohesion: 0.40
Nodes (5): 11.1 단위, 11.2 통합, 11.3 E2E, 11.4 출시 게이트, 11. 필수 검증 시나리오

### Community 129 - "4. 현재 구현에서 유지해야 할 강점"
Cohesion: 0.40
Nodes (5): 4.1 범용 메모리 커널, 4.2 승인과 감사 계약, 4.3 실행 재현성, 4.4 결과 중심 UI, 4. 현재 구현에서 유지해야 할 강점

### Community 130 - "resultIntegrity.ts"
Cohesion: 0.08
Nodes (33): evaluateResult(), EVALUATOR_VERSION, adaptValidationSummary(), assertModelProvenanceMatches(), isCount(), isCoverage(), isRecord(), isStringArray() (+25 more)

### Community 131 - "22. V05 generic Memory UI와 Portfolio 5→7 로컬 self-audit"
Cohesion: 0.50
Nodes (4): 22.1 설계와 불변 조건, 22.2 변경 표면과 직접 증거, 22.3 판정과 잔여 gate, 22. V05 generic Memory UI와 Portfolio 5→7 로컬 self-audit

### Community 132 - "23. V05-R2 독립 REJECT 보완 self-audit"
Cohesion: 0.50
Nodes (4): 23.1 설계와 불변식, 23.2 R2 변경 표면과 직접 증거, 23.3 판정과 잔여 gate, 23. V05-R2 독립 REJECT 보완 self-audit

### Community 133 - "24. V05-R3 독립 REJECT 보완 self-audit"
Cohesion: 0.50
Nodes (4): 24.1 설계와 불변식, 24.2 R3 변경 표면과 직접 증거, 24.3 판정과 잔여 gate, 24. V05-R3 독립 REJECT 보완 self-audit

### Community 134 - "25. V05-R4 D1/application JSON Schema parity self-audit"
Cohesion: 0.50
Nodes (4): 25.1 설계와 불변식, 25.2 R4 변경 표면과 직접 증거, 25.3 판정과 잔여 gate, 25. V05-R4 D1/application JSON Schema parity self-audit

### Community 135 - "26. V05-R5 embedded NUL·empty JSON Pointer parity self-audit"
Cohesion: 0.50
Nodes (4): 26.1 설계와 불변식, 26.2 R5 변경 표면과 직접 증거, 26.3 판정과 잔여 gate, 26. V05-R5 embedded NUL·empty JSON Pointer parity self-audit

### Community 136 - "28. V06 immutable report artifact·source integrity·history self-audit"
Cohesion: 0.50
Nodes (4): 28.1 설계와 불변식, 28.2 구현 표면과 직접 증거, 28.3 판정과 잔여 gate, 28. V06 immutable report artifact·source integrity·history self-audit

### Community 137 - "29. V06-R1 renderer budget·raw purge·run-keyed disclosure self-audit"
Cohesion: 0.50
Nodes (4): 29.1 설계와 불변식, 29.2 직접 증거와 복구 후 상태, 29.3 판정과 잔여 gate, 29. V06-R1 renderer budget·raw purge·run-keyed disclosure self-audit

### Community 138 - "30. BP-S04 versioned CalendarProviderRegistry worker self-audit"
Cohesion: 0.50
Nodes (4): 30.1 설계와 경계, 30.2 구현 표면과 직접 증거, 30.3 self-verdict와 잔여 gate, 30. BP-S04 versioned CalendarProviderRegistry worker self-audit

### Community 139 - "31. BP-E09/E10 publication-quality + BP-E05 Portfolio-half worker self-audit"
Cohesion: 0.50
Nodes (4): 31.1 Design and immutable provenance, 31.2 Portfolio-only trusted policy and local evidence, 31.3 Strict self-verdict and nonclaims, 31. BP-E09/E10 publication-quality + BP-E05 Portfolio-half worker self-audit

### Community 140 - "35. Portfolio 2.6 calendar·provider provenance B1/B2 remediation fixed-reviewer ACCEPT"
Cohesion: 0.50
Nodes (4): 35.1 이전 REJECT와 이후 보완 경계, 35.2 직접 검증과 불변 identity, 35.3 canonical 판정과 nonclaim, 35. Portfolio 2.6 calendar·provider provenance B1/B2 remediation fixed-reviewer ACCEPT

### Community 141 - "38. 모델 비용 관측 로컬 하위 단위 R2 fixed-reviewer ACCEPT"
Cohesion: 0.50
Nodes (4): 38.1 가격 snapshot과 고정 identity, 38.2 REJECT → R1 REJECT → R2 ACCEPT 연대기, 38.3 canonical nonclaim, 38. 모델 비용 관측 로컬 하위 단위 R2 fixed-reviewer ACCEPT

### Community 142 - "41. BP-U08 failed-run exact evidence fixed-reviewer ACCEPT"
Cohesion: 0.50
Nodes (4): 41.1 성공 artifact source → artifact-independent run evidence, 41.2 제품 표시와 fixed-review, 41.3 canonical nonclaim, 41. BP-U08 failed-run exact evidence fixed-reviewer ACCEPT

### Community 143 - "42. BP-U07 historical page-2 exact artifact fixed-reviewer ACCEPT"
Cohesion: 0.50
Nodes (4): 42.1 첫 page·Reports → 전체 이력 keyset pagination, 42.2 marker-only page와 exact artifact open, 42.3 fixed-review와 canonical nonclaim, 42. BP-U07 historical page-2 exact artifact fixed-reviewer ACCEPT

### Community 144 - "43. BP-O03 pre-snapshot failure observation R1 fixed-reviewer ACCEPT"
Cohesion: 0.50
Nodes (4): 43.1 snapshot-only 공백과 기존 operation event 재사용, 43.2 exact path·safe metadata·원래 오류 보존, 43.3 최초 REJECT 두 blocker → R1 ACCEPT와 한계, 43. BP-O03 pre-snapshot failure observation R1 fixed-reviewer ACCEPT

### Community 145 - "45. BP-U02 occurrence shell R1 fixed-reviewer ACCEPT"
Cohesion: 0.50
Nodes (4): 45.1 최초 구현과 fixed-reviewer REJECT B1/B2, 45.2 R1 explicit no-run과 독립 range 경계, 45.3 R1 ACCEPT와 canonical nonclaim, 45. BP-U02 occurrence shell R1 fixed-reviewer ACCEPT

### Community 146 - "46. BP-C04/E10 historical publication-policy restore R1 fixed-reviewer ACCEPT"
Cohesion: 0.50
Nodes (4): 46.1 최초 구현 REJECT와 원인, 46.2 R1 exact historical 계약, 46.3 R1 ACCEPT와 canonical nonclaim, 46. BP-C04/E10 historical publication-policy restore R1 fixed-reviewer ACCEPT

### Community 147 - "47. BP-E12 schema-driven domainData renderer R1 fixed-reviewer ACCEPT"
Cohesion: 0.50
Nodes (4): 47.1 최초 구현 REJECT와 R1 no-throw 보완, 47.2 exact selected-run 표시 계약, 47.3 R1 ACCEPT와 canonical nonclaim, 47. BP-E12 schema-driven domainData renderer R1 fixed-reviewer ACCEPT

### Community 148 - "50. BP-U01/U09 전역 IA·모바일 shell fixed-reviewer ACCEPT"
Cohesion: 0.50
Nodes (4): 50.1 정확한 전역 IA와 고급 기능 경계, 50.2 모바일 current-first shell과 승인 경계, 50.3 검증과 canonical nonclaim, 50. BP-U01/U09 전역 IA·모바일 shell fixed-reviewer ACCEPT

### Community 149 - "51. BP-P02 trusted IT Trend Pack R1 fixed-reviewer local ACCEPT"
Cohesion: 0.50
Nodes (4): 51.1 최초 로컬 후보와 fixed-reviewer REJECT, 51.2 R1 권위 결속과 검증, 51.3 canonical 부분 판정과 외부 nonclaim, 51. BP-P02 trusted IT Trend Pack R1 fixed-reviewer local ACCEPT

### Community 150 - "52. BP-E07 server-owned source provenance fixed-reviewer ACCEPT"
Cohesion: 0.50
Nodes (4): 52.1 모델 입력과 서버 권위 투영, 52.2 실행 순서와 현재·과거 읽기, 52.3 fixed-review 증거와 nonclaim, 52. BP-E07 server-owned source provenance fixed-reviewer ACCEPT

### Community 151 - "53. BP-U03 6단계 생성·Pack schedule template fixed-reviewer ACCEPT"
Cohesion: 0.50
Nodes (4): 53.1 실제 6단계 생성 흐름과 최종 preview, 53.2 optional schedule template discovery 계약, 53.3 fixed-review 증거와 canonical nonclaim, 53. BP-U03 6단계 생성·Pack schedule template fixed-reviewer ACCEPT

### Community 152 - "54. BP-E06 Prompt Compiler v3.1 exact contract fixed-reviewer ACCEPT"
Cohesion: 0.50
Nodes (4): 54.1 정확한 8-block과 비가역 서버 경계, 54.2 결정적 직렬화와 preview→runtime derivation, 54.3 fixed-review 증거와 canonical nonclaim, 54. BP-E06 Prompt Compiler v3.1 exact contract fixed-reviewer ACCEPT

### Community 153 - "55. BP-C01 PromptVersion application CAS R1 fixed-reviewer ACCEPT, 당시 canonical 부분"
Cohesion: 0.50
Nodes (4): 55.1 최초 독립 감사와 남은 DB 경계, 55.2 R1 guarded CAS와 readable history, 55.3 fixed-review 증거와 canonical nonclaim, 55. BP-C01 PromptVersion application CAS R1 fixed-reviewer ACCEPT, 당시 canonical 부분

### Community 154 - "56. BP-P03 declarative Pack UI·report wiring R1 fixed-reviewer ACCEPT"
Cohesion: 0.50
Nodes (4): 56.1 최초 로컬 후보와 fixed-reviewer REJECT, 56.2 R1 semantic preflight와 원자적 registry 경계, 56.3 검증 증거와 canonical nonclaim, 56. BP-P03 declarative Pack UI·report wiring R1 fixed-reviewer ACCEPT

### Community 155 - "57. BP-E02 exact Evidence requirement authoring fixed-reviewer ACCEPT"
Cohesion: 0.50
Nodes (4): 57.1 current authoring의 exact version·config·trust 경계, 57.2 Predefined materialization과 안정적인 legacy 해석, 57.3 검증 증거와 canonical nonclaim, 57. BP-E02 exact Evidence requirement authoring fixed-reviewer ACCEPT

### Community 156 - "58. BP-C07 immutable artifact provenance R2 fixed-reviewer ACCEPT"
Cohesion: 0.50
Nodes (4): 58.1 최초 후보와 두 차례 REJECT, 58.2 R2 exact current/legacy 경계, 58.3 독립 증거와 nonclaim, 58. BP-C07 immutable artifact provenance R2 fixed-reviewer ACCEPT

### Community 157 - "Schedio 문서 지도"
Cohesion: 0.50
Nodes (4): Canonical 구현 판정과 migration epoch 승인 경계, LLM 작업 구조, Schedio 문서 지도, 문서 권위와 용도

### Community 158 - "11. API 경계"
Cohesion: 0.50
Nodes (4): 11.1 조회 API, 11.2 명령 API, 11.3 내부 실행 API, 11. API 경계

### Community 159 - "6. 결과 가공과 렌더링"
Cohesion: 0.50
Nodes (4): 6.1 결과 처리 파이프라인, 6.2 결과 정보 순서, 6.3 UI 블록, 6. 결과 가공과 렌더링

### Community 160 - "33. BP-E09/E10 + BP-E05 Portfolio-half R1 worker self-audit"
Cohesion: 0.67
Nodes (3): 33.1 Independent blockers and bounded design, 33.2 Registry ownership, verification, and nonclaims, 33. BP-E09/E10 + BP-E05 Portfolio-half R1 worker self-audit

### Community 161 - "37. fresh D1 0025 expression-depth 알려진 예외"
Cohesion: 0.67
Nodes (3): 37.1 직접 재현과 later-migration 한계, 37.2 권고 lineage와 승인 gate, 37. fresh D1 0025 expression-depth 알려진 예외

### Community 162 - "40. BP-U10 visibility-aware occurrence polling fixed-reviewer ACCEPT"
Cohesion: 0.67
Nodes (3): 40.1 구현 전 → 로컬 polling 계약, 40.2 제품 오류 경계와 fixed-review, 40. BP-U10 visibility-aware occurrence polling fixed-reviewer ACCEPT

### Community 163 - "49. BP-E08 citation denominator integrity fixed-reviewer ACCEPT"
Cohesion: 0.67
Nodes (3): 49.1 실제 blocker와 구현 계약, 49.2 검증과 canonical 판정, 49. BP-E08 citation denominator integrity fixed-reviewer ACCEPT

### Community 164 - "59. BP-E05 publication fail-closed R1 fixed-reviewer ACCEPT, canonical 외부 부분"
Cohesion: 0.67
Nodes (3): 59.1 fixed-reviewer REJECT와 R1, 59.2 독립 증거와 canonical 상태, 59. BP-E05 publication fail-closed R1 fixed-reviewer ACCEPT, canonical 외부 부분

### Community 166 - "9. 실행 아키텍처"
Cohesion: 0.67
Nodes (3): 9.1 실행 단계, 9.2 안정성 규칙, 9. 실행 아키텍처

### Community 167 - "schedulePreviewGuard.ts"
Cohesion: 0.29
Nodes (10): canonicalJson(), GuardOperationIdentity, issueSchedulePreviewGuard(), projectedNextRunAt(), SchedulePreviewGuardIssueInput, schedulePreviewGuardMatches(), SchedulePreviewGuardVerificationInput, sha256() (+2 more)

### Community 183 - "collectEvidence"
Cohesion: 0.13
Nodes (15): EvidenceObservationClock, measuredEvidenceDurationMs(), normalizeEvidenceErrorCode(), assertEvidenceRequirements(), canonicalEvidenceAdapterImplementation(), canonicalEvidenceAdapterImplementationFromRegistration(), collectEvidence(), implementationSource() (+7 more)

## Knowledge Gaps
- **878 isolated node(s):** `actions`, `AttentionAction`, `statuses`, `allowedStatuses`, `modes` (+873 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **23 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `sha256` connect `generate-epoch-0001.mjs` to `planner.mjs`, `calendarProviderRegistry.ts`, `inspectors.mjs`, `migration-epoch-baseline.test.mjs`, `generate-epoch-0002.mjs`?**
  _High betweenness centrality (0.111) - this node is a cross-community bridge._
- **Why does `formatCalendarProviderRef()` connect `calendarProviderRegistry.ts` to `lib/schedule.ts`, `generate-epoch-0001.mjs`?**
  _High betweenness centrality (0.058) - this node is a cross-community bridge._
- **Why does `assertRegistrationShape()` connect `calendarProviderRegistry.ts` to `DomainPackDescriptor`, `generate-epoch-0001.mjs`?**
  _High betweenness centrality (0.053) - this node is a cross-community bridge._
- **What connects `actions`, `AttentionAction`, `statuses` to the rest of the system?**
  _878 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `promptCompiler.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.07270865335381464 - nodes in this community are weakly interconnected._
- **Should `evidenceFabric.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.05844155844155844 - nodes in this community are weakly interconnected._
- **Should `domainRegistry.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.05094905094905095 - nodes in this community are weakly interconnected._