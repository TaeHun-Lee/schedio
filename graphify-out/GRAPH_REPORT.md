# Graph Report - schedio  (2026-08-04)

## Corpus Check
- 302 files · ~298,651 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 2923 nodes · 8138 edges · 154 communities (130 shown, 24 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 173 edges (avg confidence: 0.56)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `7cc1e28d`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- promptCompiler.ts
- evidenceFabric.ts
- domainRegistry.ts
- schedulerHeartbeat.ts
- trustedEvidenceProviderRegistry.ts
- generate-epoch-0001.mjs
- memoryUiSchema.ts
- routeHandler
- planner.mjs
- calendarProviderRegistry.ts
- memoryKernelRepository.ts
- domain.ts
- validation.ts
- SchedioDashboard.tsx
- self-host-migrate.mjs
- publication-pipeline-lineage.test.ts
- platform.ts
- schema.ts
- memoryKernel.ts
- node-cloudflare-runtime.mjs
- getDb
- ResultWorkspace.tsx
- api-integration.test.mjs
- devDependencies
- platformRepository.ts
- itTrend.ts
- declarativePublicationPolicy.ts
- portfolioTrackerV26.ts
- adapterObservability.ts
- portfolioTrackerV23.ts
- immutableBuiltInDefinition.ts
- AutomationDetailPanel.tsx
- resultSchema.ts
- platform-features.test.ts
- portfolio-provider.test.ts
- scripts
- evidenceQuality.ts
- migration-epoch-runner.test.mjs
- publication-evaluator.test.ts
- portfolioMarketProviderV25.ts
- auth.ts
- evidence-provenance.test.ts
- it-trend-pack.test.ts
- modelPricing.ts
- inspectors.mjs
- executionReliability.ts
- evaluationMetrics.ts
- EvidenceAdapterRegistry
- inputAdapters.ts
- JsonSchema
- compilerOptions
- publicationEvaluator.ts
- migration-epoch-baseline.test.mjs
- reportProjection.ts
- trustedPackAuthority.ts
- portfolioTrackerV25.ts
- automation.ts
- portfolioTrackerV24.ts
- executionService.ts
- Schedio migration epoch baseline·cutover 상세 설계
- CreateScheduleDialog.tsx
- portfolioTrackerV22.ts
- Schedio API 계약
- automationErasureGuard.ts
- modelGateway.ts
- pre-snapshot-observation.test.ts
- validateSchemaDefinition
- runCursor.ts
- dashboardRoute.ts
- portfolioTrackerV21.ts
- deliveryService.ts
- portfolioTracker.ts
- model-cost-service.test.ts
- lib/schedule.ts
- declarative-publication-policy.integration.mjs
- Q: commit 하고 배포해줘
- Schedio 운영·복구 런북
- dependencies
- INDEX.md
- chatgpt-auth.ts
- Schedio 코어 제품 설계
- schedule.test.ts
- react-server-dom-webpack
- notifyBestEffort
- package.json
- Schedio 주요 기능 블루프린트 구현 원장
- dashboard.spec.ts
- Schedio 범용 도메인·메모리 런타임 아키텍처
- 12. 전체 작업 단위
- digest
- 8.3 자동화 상세
- @vitejs/plugin-rsc
- Schedio 주요 기능 기준 구현 분석 및 목표 설계
- api-contract.test.mjs
- runEvidence.ts
- promptSerialization.ts
- 4. 핵심 도메인 모델
- playwright.it-trend.config.ts
- node-cloudflare-loader.mjs
- core-domain-boundary.test.mjs
- self-host-runtime.test.mjs
- eslint.config.mjs
- next.config.ts
- postcss.config.mjs
- 10. 구현 우선순위
- run-history-contract.test.mjs
- vite.config.ts
- deliveries/route.ts
- JsonValue
- 11. 테스트와 acceptance matrix
- 14. 코어 MVP 전체 완료 기준
- schedioRepository.ts
- Memory Maintenance
- runs/route.ts
- 5. 핵심 구조적 간극
- 6. 권장 목표 아키텍처
- 7. 목표 UI/UX 정보 구조
- 2. 현재 상태 재감사
- 13. 테스트 전략
- 6. 장애 대응
- generate-epoch-0002.mjs
- Schedio Core MVP
- scheduleTriggerCapacity.ts
- Q: 이 프로젝트의 주요 기능을 설명해
- resultIntegrity.ts
- Schedio 아키텍처 정합성
- 16. 현재 구현과 출시 판정 (2026-07-29)
- 3. 핵심 사용자 흐름
- 11. 필수 검증 시나리오
- 4. 현재 구현에서 유지해야 할 강점
- 11. API 경계
- 6. 결과 가공과 렌더링
- 9. 실행 아키텍처
- 2. 이번 설계가 고정하는 제품 계약
- 9. 데이터·API 변경 방향
- Q: 내가 주식 포트폴리오 현재 상태를 Schedio에게 알려주고 정해진 시간마다 투자 전략 분석 리포트를 제공 받다가 어떤 주식을 사고 팔면 새로 업데이트 된 포트폴리오를 정해진 시간마다 실행되는 투자 전략 분석 리포트에 반영할 수가 있는 건가?
- Q: Today 화면의 UIUX 심미성을 개선하고 World Hello 계정 영역을 제거
- @axe-core/playwright
- @tailwindcss/postcss
- eslint-config-next
- backend/core.md
- conventions.md
- memories/core.md
- frontend/core.md
- suggested_commands.md
- task_completion.md
- tech_stack.md
- collectEvidence

## God Nodes (most connected - your core abstractions)
1. `routeHandler()` - 116 edges
2. `actorFromRequest()` - 91 edges
3. `JsonValue` - 88 edges
4. `getDb()` - 86 edges
5. `DomainPackDescriptor` - 44 edges
6. `insertQueuedRun()` - 42 edges
7. `AppError` - 40 edges
8. `EvidenceItem` - 35 edges
9. `JsonSchema` - 34 edges
10. `getD1()` - 33 edges

## Surprising Connections (you probably didn't know these)
- `SchedioDashboard()` --indirect_call--> `occurrence()`  [INFERRED]
  components/SchedioDashboard.tsx → tests/mobile-ux.test.ts
- `snapshotDependencies()` --indirect_call--> `source()`  [INFERRED]
  lib/calendarProviderRegistry.ts → tests/prompt-preview-contract.test.mjs
- `packRequirement()` --calls--> `resolveDomainPack()`  [EXTRACTED]
  tests/it-trend-pack.test.ts → lib/domainRegistry.ts
- `registryContractPack()` --calls--> `resolveDomainPack()`  [EXTRACTED]
  tests/memory-kernel.test.ts → lib/domainRegistry.ts
- `assertRegistrationStateGraph()` --indirect_call--> `source()`  [INFERRED]
  lib/evidenceFabric.ts → tests/prompt-preview-contract.test.mjs

## Import Cycles
- None detected.

## Communities (154 total, 24 thin omitted)

### Community 0 - "promptCompiler.ts"
Cohesion: 0.07
Nodes (62): allowLegacyCompilerLineageForArtifact(), assertExactCompilerLineageIdentity(), CompilerLineageIntegrityError, ScheduledTriggerCompilerLineage, assertCreateCompilerPreviewParity(), buildCreateCompilerPreview(), COMPILER_PREVIEW_MAX_AGE_MS, COMPILER_PREVIEW_MAX_FUTURE_SKEW_MS (+54 more)

### Community 1 - "evidenceFabric.ts"
Cohesion: 0.06
Nodes (56): serverMonotonicEvidenceClock, assertPlainDataRecord(), assertRegistrationStateGraph(), assertReviewedDigestVariants(), assertReviewedRegistrationIdentity(), assertReviewedStableMetadataIdentity(), assertSafePublicUrl(), assertStatelessSourceUnit() (+48 more)

### Community 2 - "domainRegistry.ts"
Cohesion: 0.05
Nodes (73): allowedPackKeys, assertEvaluatorIdentifier(), assertMemoryUiSchema(), assertPackBundleAuthority(), assertPackDeclarativeContracts(), assertPackManifest(), assertPackSampleMemory(), assertPackSchema() (+65 more)

### Community 3 - "schedulerHeartbeat.ts"
Cohesion: 0.07
Nodes (48): schedulerTickObservations, assertSchedulerTickIdentity(), assertSchedulerTickObservationDraft(), assertSelfHostSchedulerTickTime(), assertTrustedCloudflareSchedulerTick(), canonicalInstant(), DEFAULT_SCHEDULER_FRESHNESS_SECONDS, EMPTY_COUNTS (+40 more)

### Community 4 - "trustedEvidenceProviderRegistry.ts"
Cohesion: 0.07
Nodes (31): CalendarProviderBootstrapHandle, CalendarProviderMutationHandle, LocalCalendarProviderRegistry, assertProviderRegistrationShape(), assertTrustedEvidenceProviderReviewedIdentity(), cloneProviderJson(), deepFreezeProviderValue(), defaultTrustedProviderTransport() (+23 more)

### Community 5 - "generate-epoch-0001.mjs"
Cohesion: 0.09
Nodes (51): MANIFEST_CONTRACT_VERSION, orderedFileDigest(), RECEIPT_PROJECTION_CONTRACT_VERSION, sha256, extractRequiredPredicates(), extractSemanticNullablePaths(), RECEIPT_SCHEMA_SQL, rewriteSemanticTriggerSql() (+43 more)

### Community 6 - "memoryUiSchema.ts"
Cohesion: 0.09
Nodes (50): Field(), inputValue(), MemorySchemaRenderer(), parseCompactValue(), allowedActionKeys, allowedColumnKeys, allowedControls, allowedFieldKeys (+42 more)

### Community 7 - "routeHandler"
Cohesion: 0.08
Nodes (38): GET(), GET(), POST(), POST(), POST(), POST(), POST(), POST() (+30 more)

### Community 8 - "planner.mjs"
Cohesion: 0.09
Nodes (48): canonicalJson(), MANIFEST_PROJECTION_TOKEN, MANIFEST_SELF_TOKEN, manifestDigest(), manifestPayload(), orderedNamesDigest(), PLANNER_CONTRACT_VERSION, PROJECTION_CONTRACT_VERSION (+40 more)

### Community 9 - "calendarProviderRegistry.ts"
Cohesion: 0.07
Nodes (43): assertRegistrationShape(), assertTrustedCalendarProviderReviewedIdentity(), BindInitialCalendarSourceGraph, calendarIdentity(), CalendarProviderRegistry, CalendarProviderRegistryErrorCode, CalendarProviderRegistryImplementation, calendarSourceGraphFromAuthority() (+35 more)

### Community 10 - "memoryKernelRepository.ts"
Cohesion: 0.12
Nodes (47): resolveDomainPack(), createEvidenceQualityPolicyIdentity(), legacyMemoryEventToKernel(), legacyMemoryItemToRecord(), memoryRecordToLegacyItem(), normalizeSnapshotRecords(), createMutationPreview(), applyMemoryPreviewContract() (+39 more)

### Community 11 - "domain.ts"
Cohesion: 0.11
Nodes (17): RFC-6901, DeclarativePublicationSectionRequirement, DomainDefinitionKind, DomainPackManifest, EvidenceAdapterObservation, EvidenceQualityViolationCode, EvidenceSnapshot, ExecutionCheckpoint (+9 more)

### Community 12 - "validation.ts"
Cohesion: 0.09
Nodes (29): actions, AttentionAction, POST(), DELETE(), GET(), PATCH(), POST(), POST() (+21 more)

### Community 13 - "SchedioDashboard.tsx"
Cohesion: 0.06
Nodes (59): Header(), HeaderProps, AdapterMetricsLoadState, addDays(), BackgroundRefreshState, calendarOccurrences(), DashboardLoadResult, loadErrorState() (+51 more)

### Community 14 - "self-host-migrate.mjs"
Cohesion: 0.11
Nodes (36): isPathInside(), activateCommand(), activeDatabasePath(), applyCommand(), args, backupCopy(), backupRecordPath, backupRoot (+28 more)

### Community 15 - "publication-pipeline-lineage.test.ts"
Cohesion: 0.13
Nodes (15): authorityMigrationSql, createDatabase(), insertCheckpoint(), insertDomainDefinition(), insertEvidence(), insertIntent(), insertRun(), json() (+7 more)

### Community 16 - "platform.ts"
Cohesion: 0.08
Nodes (40): AutomationLab(), previewedRunLabel(), ScheduleChangePreview(), scheduleValuesFromForm(), scheduleWeekdayOptions, weekdaysFromForm(), AdapterOperationalMetrics, ClientApiError (+32 more)

### Community 17 - "schema.ts"
Cohesion: 0.08
Nodes (42): attentionItems, automationErasureAuthorizations, automations, automationTriggers, dataLifecycleJobs, deliveryAttempts, deliveryTargets, domainDefinitionVersions (+34 more)

### Community 18 - "memoryKernel.ts"
Cohesion: 0.10
Nodes (35): feedbackInputSchema, memorySchema, portfolioTrackerPackV1, applyPatch(), asciiRangeCategory(), DeclarativeRuleIssue, decodePointerToken(), deepClone() (+27 more)

### Community 19 - "node-cloudflare-runtime.mjs"
Cohesion: 0.09
Nodes (15): artifactPaths(), artifactRoot, bodyBuffer(), ensureParent(), env, NodeD1Database, NodeD1PreparedStatement, NodeR2Bucket (+7 more)

### Community 20 - "getDb"
Cohesion: 0.16
Nodes (35): getD1(), getDb(), actOnAttentionItem(), assertReadablePublicationLineage(), cancelRun(), consumeQueuedRuns(), dispatchDueAutomations(), enforceRunLimits() (+27 more)

### Community 21 - "ResultWorkspace.tsx"
Cohesion: 0.08
Nodes (32): ArtifactProvenancePanel(), boundedArtifactContext(), citationValidationPresentation(), DataInsufficientArtifactPanel(), EvidenceSnapshotPanel(), ExactDomainDataArtifact, ExactDomainDataPanel(), ExactDomainDataState (+24 more)

### Community 22 - "api-integration.test.mjs"
Cohesion: 0.08
Nodes (36): availablePort(), checkpointCloneColumns, cloneCheckpointSql(), cloneExecutionRunSql(), cloneRunIntentSql(), config, createAutomationFromExactPreview(), dashboardPath() (+28 more)

### Community 23 - "devDependencies"
Cohesion: 0.07
Nodes (29): @cloudflare/vite-plugin, @cloudflare/workers-types, drizzle-kit, eslint, devDependencies, @cloudflare/vite-plugin, @cloudflare/workers-types, drizzle-kit (+21 more)

### Community 24 - "platformRepository.ts"
Cohesion: 0.12
Nodes (37): GET(), POST(), POST(), GET(), PATCH(), POST(), POST(), assertOwnedAutomationReadOnly() (+29 more)

### Community 25 - "itTrend.ts"
Cohesion: 0.09
Nodes (35): assertFeedCatalog(), candidateFromEvidence(), canonicalJson(), collectItTrendRss(), configSchema, evaluateItTrendPublication(), evidenceFreshness(), evidenceRequirement (+27 more)

### Community 26 - "declarativePublicationPolicy.ts"
Cohesion: 0.12
Nodes (30): assertDeclarativePublicationPolicy(), canonicalJson(), compareCodePoints(), createDeclarativePublicationPolicyIdentity(), createTrustedPublicationPolicyRef(), DECLARATIVE_PUBLICATION_EVALUATOR_VERSION, decodePointer(), DEFAULT_DECLARATIVE_PUBLICATION_POLICY (+22 more)

### Community 27 - "portfolioTrackerV26.ts"
Cohesion: 0.19
Nodes (20): portfolioCalendarProvidersV26, collectPortfolioMarketEvidenceV26(), evaluatePortfolioPublicationV26(), hasExactAdapterRefV26(), hasExactProviderRefV26(), isObjectV26(), PACK_REF, PORTFOLIO_MARKET_PROVIDER_REF_V26 (+12 more)

### Community 28 - "adapterObservability.ts"
Cohesion: 0.15
Nodes (25): ADAPTER_OBSERVATION_VERSION, AdapterOperationalMetric, adaptStoredEvidenceCollectionCoverage(), countCodes(), CoverageBase, createCollectedAdapterObservation(), hasOnlyKeys(), isBoundedText() (+17 more)

### Community 29 - "portfolioTrackerV23.ts"
Cohesion: 0.20
Nodes (18): ActionCandidate, actionCandidates(), collectPortfolioMarketEvidence(), evaluatePortfolioPublicationV23(), evidenceIds(), hashMarketValue(), marketConfigSchema, marketFreshness() (+10 more)

### Community 30 - "immutableBuiltInDefinition.ts"
Cohesion: 0.15
Nodes (16): adapterSources, PORTFOLIO_V25_ADAPTER_IMPLEMENTATION_DIGEST, PORTFOLIO_V25_EVALUATOR_IMPLEMENTATION_DIGEST, PORTFOLIO_V25_PACK_IMPLEMENTATION_DIGEST, PORTFOLIO_V25_PROVIDER_CONFIG_DIGEST, PORTFOLIO_V25_PROVIDER_IMPLEMENTATION_DIGEST, portfolioTrackerV25Authority, providerSources (+8 more)

### Community 31 - "AutomationDetailPanel.tsx"
Cohesion: 0.09
Nodes (28): AccessibleActionSheet(), AccessibleActionSheetProps, focusableSelector, ApprovalInbox(), ApprovalRequestState, actionErrorMessage(), AutomationDetailFocus, AutomationDetailPanel() (+20 more)

### Community 32 - "resultSchema.ts"
Cohesion: 0.13
Nodes (29): actionItemKeys, adaptStoredStructuredResult(), claimKeys, hasOnlyKeys(), hasReadableResultBody(), isEnum(), isHttpUrl(), isLegacySource() (+21 more)

### Community 33 - "platform-features.test.ts"
Cohesion: 0.09
Nodes (16): AUTOMATION_DETAIL_SECTIONS, DASHBOARD_ATTENTION_CAP, dashboardEvidenceStates(), dashboardOccurrenceStatus(), expectedOccurrenceIdentity(), LatestRequestGate, projectDashboardPendingApprovals(), dashboardOccurrenceProjection() (+8 more)

### Community 34 - "portfolio-provider.test.ts"
Cohesion: 0.13
Nodes (12): portfolioMarketProviderV25, PORTFOLIO_MARKET_PROVIDER_REF_V25, portfolioTrackerPackV25, trustedEvidenceProviderRegistry, TrustedProviderHttpResponse, acquire(), EvaluationInputV26, evidenceFor() (+4 more)

### Community 35 - "scripts"
Cohesion: 0.06
Nodes (31): scripts, build, db:activate:self-hosted, db:apply:local, db:apply:remote, db:apply:self-hosted, db:backup:self-hosted, db:generate (+23 more)

### Community 36 - "evidenceQuality.ts"
Cohesion: 0.13
Nodes (23): ACTION_KEYS, ACTIONS, assertEvidenceQualityDecisionIntegrity(), canonicalJson(), canonicalJsonDocument(), createQualityPolicyRef(), DEFAULT_EVIDENCE_QUALITY_POLICY, evaluateEvidenceQuality() (+15 more)

### Community 37 - "migration-epoch-runner.test.mjs"
Cohesion: 0.10
Nodes (22): D1_EXPORT_BACKUP_CONTRACT, exactKeys(), resolveContainedFile(), verifyD1ExportBackupRecord(), allowedConfigs, args, availablePort(), backupFor() (+14 more)

### Community 38 - "publication-evaluator.test.ts"
Cohesion: 0.14
Nodes (10): PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V26, PublicationEvaluatorBindingError, GENERIC_PUBLICATION_EVALUATOR_REF, PublicationEvaluatorError, actionableResult(), baseResult, marketEvidence, policyRef (+2 more)

### Community 39 - "portfolioMarketProviderV25.ts"
Cohesion: 0.13
Nodes (25): acquirePortfolioMarketProvider(), acquireQuote(), assertBoundedJson(), cancelReader(), derivePortfolioSymbols(), instantValue(), isJsonContentType(), normalizedText() (+17 more)

### Community 40 - "auth.ts"
Cohesion: 0.13
Nodes (16): POST(), POST(), POST(), POST(), POST(), POST(), POST(), GET() (+8 more)

### Community 41 - "evidence-provenance.test.ts"
Cohesion: 0.25
Nodes (3): BUILT_IN_EVIDENCE_ADAPTER_REGISTRATIONS, publicRequirement(), requirement()

### Community 42 - "it-trend-pack.test.ts"
Cohesion: 0.15
Nodes (11): IT_TREND_FEED_CATALOG, IT_TREND_PACK_ID, IT_TREND_RANKING_VERSION, IT_TREND_REQUIREMENT_ID, ItTrendCandidate, itTrendReportSchema, collectFixture(), mockResponse() (+3 more)

### Community 43 - "modelPricing.ts"
Cohesion: 0.11
Nodes (35): hasCanonicalPricingRef(), canonicalModelPricingJson(), CATALOG_CONTRACT, CATALOG_DIGEST, COST_POLICY_CONTRACT, createPinnedModelProfile(), ESTIMATOR_CONTRACT, evaluatePinnedModelCostLimit() (+27 more)

### Community 44 - "inspectors.mjs"
Cohesion: 0.10
Nodes (14): migrationExecutorWorker, D1BindingEpochAdapter, d1Rows(), hasTable(), inspectD1Binding(), inspectSqliteFile(), quoteIdentifier(), readSnapshot() (+6 more)

### Community 45 - "executionReliability.ts"
Cohesion: 0.39
Nodes (7): isLeaseExpired(), isTerminalRunStatus(), retryBackoffMs(), scheduledIdempotencyKey(), scheduleDispatchDecision(), scheduleTriggerDispatchError(), RunStatus

### Community 46 - "evaluationMetrics.ts"
Cohesion: 0.16
Nodes (24): aggregateEvaluationMetrics(), classifyCostObservation(), classifyEvaluationCitationObservation(), CostObservationInput, evaluationCitationDrift(), EvaluationCitationState, evaluationCostDrift(), EvaluationFixtureMetric (+16 more)

### Community 47 - "EvidenceAdapterRegistry"
Cohesion: 0.18
Nodes (7): cloneJson(), createEvidenceAdapterRegistry(), deepFreeze(), effectiveInputAuthority(), EvidenceAdapterRegistry, immutableRegistration(), EvidenceAdapterDescriptor

### Community 48 - "inputAdapters.ts"
Cohesion: 0.14
Nodes (22): GET(), assertCallerExecutionVariableKey(), buildExecutionVariables(), isReservedExecutionVariableKey(), RESERVED_SERVER_INPUT_PREFIX, reservedNames, SERVER_OWNED_EXECUTION_VARIABLES, stringifyExecutionContextVariables() (+14 more)

### Community 49 - "JsonSchema"
Cohesion: 0.11
Nodes (27): DomainPack, EvidenceAdapterRegistration, AdaptedFeedback, adaptGenericFeedback(), applyDeclarativeFeedbackMapping(), cleanTemplate(), FeedbackAdapterContext, FORBIDDEN_SEGMENTS (+19 more)

### Community 50 - "compilerOptions"
Cohesion: 0.06
Nodes (31): @cloudflare/workers-types, dom, dom.iterable, esnext, **/*.mts, .next/dev/types/**/*.ts, next-env.d.ts, .next/types/**/*.ts (+23 more)

### Community 51 - "publicationEvaluator.ts"
Cohesion: 0.16
Nodes (20): exactPackKey(), exactPackRef(), GENERIC_PUBLICATION_EVALUATOR_ARTIFACT, normalizeViolation(), outcomeRank, PackPublicationEvaluation, PackPublicationEvaluationInput, sameEvaluatorRef() (+12 more)

### Community 52 - "migration-epoch-baseline.test.mjs"
Cohesion: 0.10
Nodes (13): adoptSql, apply(), baselineSql, database(), DELETE, derivation(), forwardSql, input() (+5 more)

### Community 53 - "reportProjection.ts"
Cohesion: 0.15
Nodes (23): ReportDataRenderer(), boundedText(), decodePointerToken(), forbiddenPointerTokens, isJsonObject(), isSchemaObject(), labelFor(), projectReportData() (+15 more)

### Community 54 - "trustedPackAuthority.ts"
Cohesion: 0.13
Nodes (30): assertExactDataObject(), assertTrustedPublicationEvaluatorReviewedIdentity(), boundedText(), computePublicationEvaluatorIdentity(), normalizeScheduleTemplateTrigger(), publicationEvaluatorSourceGraphFromAuthority(), validateDomainPackScheduleTemplates(), assertTrustedEvidenceAdapterReviewedIdentity() (+22 more)

### Community 55 - "portfolioTrackerV25.ts"
Cohesion: 0.16
Nodes (18): PORTFOLIO_PROVIDER_NAMESPACE, collectPortfolioMarketEvidenceV25(), configSchema, evaluatePortfolioPublicationV25(), isObject(), itemFreshness(), missingItem(), outputSchema (+10 more)

### Community 56 - "automation.ts"
Cohesion: 0.07
Nodes (40): actionLabels, AttentionPanel(), AttentionPanelProps, EVALUATOR_VERSION, automationFixture, memoryFixtures, promptFixture, structuredResultFixture (+32 more)

### Community 57 - "portfolioTrackerV24.ts"
Cohesion: 0.16
Nodes (14): portfolioMarketEvidenceAdapter, portfolioPublicationEvaluatorV23, portfolioTrackerPackV23, collectPortfolioMarketEvidenceV24(), evaluatePortfolioPublicationV24(), marketConfigSchemaV24, PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V24, portfolioMarketEvidenceAdapterV24 (+6 more)

### Community 58 - "executionService.ts"
Cohesion: 0.09
Nodes (43): isExactPublicationPolicyRef(), assertEvidenceInputAuthorities(), evidenceAdapterFailureIdentity, isExactQualityPolicyRef(), assertPinnedPublicationPipeline(), assertStoredPublicationDecision(), configuredEvaluator(), evaluatePublication() (+35 more)

### Community 59 - "Schedio migration epoch baseline·cutover 상세 설계"
Cohesion: 0.10
Nodes (21): 10.1 공통 사전 조건, 10.2 D1 권고 절차, 10.3 self-host 권고 절차, 10. Backup, cutover와 rollback, 12. 구현 상태와 명시적 승인 gate, 13.1 로컬 구현 판정, 13.2 실제 cutover 완료 판정, 13. 완료 판정 (+13 more)

### Community 60 - "CreateScheduleDialog.tsx"
Cohesion: 0.14
Nodes (17): CalendarProviderSelect(), CreateScheduleDialog(), CreateScheduleDialogProps, defaultDeclarativePublicationPolicy, defaultScheduleTrigger, initialDraft, memoryStatuses, previewValueSummary() (+9 more)

### Community 61 - "portfolioTrackerV22.ts"
Cohesion: 0.36
Nodes (8): currentRequiredItems(), evaluatePortfolioPublication(), evidenceIds(), isConcreteAction(), objectValue(), PORTFOLIO_PUBLICATION_EVALUATOR_ARTIFACT, portfolioPublicationEvaluator, portfolioTrackerPackV22

### Community 62 - "Schedio API 계약"
Cohesion: 0.12
Nodes (17): Domain Pack 조회 계약, Evaluation 실행 결과 계약, Evidence Adapter 조회 계약, Memory·Domain·결과 계약, Prompt Compiler v3.1 생성 preview·실행 계약, PromptVersion 변경 CAS·이력 계약, Run Evidence 조회 계약, Run 이력 pagination·과거 artifact 조회 계약 (+9 more)

### Community 63 - "automationErasureGuard.ts"
Cohesion: 0.24
Nodes (13): automationConfirmationNameDigest(), AutomationErasureGuardIdentity, AutomationErasureGuardIssueInput, AutomationErasureGuardVerificationInput, automationErasurePreviewGuardMatches(), canonicalGuardPayload(), hmacKey(), hmacSha256() (+5 more)

### Community 64 - "modelGateway.ts"
Cohesion: 0.18
Nodes (16): generateMockStructuredResult(), simulatorSchemaValue(), summarizeValue(), ModelCostObservation, simulatorModelUsage(), createReviewRequiredResult(), createStructuredResultJsonSchema(), parseStructuredResult() (+8 more)

### Community 65 - "pre-snapshot-observation.test.ts"
Cohesion: 0.16
Nodes (18): assertRegistration(), isEvidenceAdapterVersion(), isEvidenceIdentifier(), PRE_SNAPSHOT_FAILURE_CONTRACT_VERSION, PRE_SNAPSHOT_FAILURE_EVENT_TYPE, PreSnapshotFailureMetadata, PreSnapshotFailureStage, projectPreSnapshotFailureMetadata() (+10 more)

### Community 66 - "validateSchemaDefinition"
Cohesion: 0.24
Nodes (16): listDomainPacks(), materializeEvidenceRequirementVersions(), requirementIssues(), validateCurrentEvidenceRequirements(), validateEvidenceRequirements(), assertEvidenceQualityPolicy(), validateDeclarativeRuleDefinitions(), validateSchemaDefinition() (+8 more)

### Community 67 - "runCursor.ts"
Cohesion: 0.23
Nodes (13): decodeBase64Url(), DecodedRunCursor, decodeRunCursor(), encodeBase64Url(), encodeRunCursor(), isCanonicalIsoTimestamp(), isRunPastCursor(), parseRunPageLimit() (+5 more)

### Community 68 - "dashboardRoute.ts"
Cohesion: 0.47
Nodes (4): dashboardGet, GET(), createDashboardGetHandler(), DashboardActor

### Community 69 - "portfolioTrackerV21.ts"
Cohesion: 0.13
Nodes (16): portfolioTrackerPack, canonicalInstant(), decimalScale, feedbackInputSchema, finiteNumber(), identityText(), normalizedText(), objectValue() (+8 more)

### Community 70 - "deliveryService.ts"
Cohesion: 0.29
Nodes (12): DeliveryAttemptFinalization, deliveryTransportFailure(), deliveryTransportResponse(), DeliveryTransportResult, executeClaimedWebhookAttempt(), isDeliveryPublicationEligible(), MAX_DELIVERY_ATTEMPTS, projectDeliveryAttemptFinalization() (+4 more)

### Community 71 - "portfolioTracker.ts"
Cohesion: 0.15
Nodes (11): decimalScale, feedbackInputSchema, finiteNumber(), isObject(), memorySchema, memoryUiSchema, recordValue(), scaledDecimal() (+3 more)

### Community 72 - "model-cost-service.test.ts"
Cohesion: 0.29
Nodes (5): ModelCostGateDecision, RetryModelCostGatePath, ModelGatewayError, legacyProfile, retryPaths

### Community 73 - "lib/schedule.ts"
Cohesion: 0.06
Nodes (57): groupOrder, ScheduleGroupProps, statusLabels, TodaySchedulePanel(), TodaySchedulePanelProps, addDays(), CalendarEvent(), CalendarGrid() (+49 more)

### Community 74 - "declarative-publication-policy.integration.mjs"
Cohesion: 0.14
Nodes (7): defaultPolicy, migration, persistenceParityMigration, persistenceParityStatements, statements, textStorageMigration, textStorageStatements

### Community 75 - "Q: commit 하고 배포해줘"
Cohesion: 0.40
Nodes (4): Answer, Outcome, Q: commit 하고 배포해줘, Source Nodes

### Community 76 - "Schedio 운영·복구 런북"
Cohesion: 0.15
Nodes (13): 1. 런타임 설정, 2. 배포 전 게이트, 3. D1 마이그레이션과 롤백, 4. 보존·내보내기·삭제, 5. 관측과 경보, 7.1 Primary Feature 실모델·live source 리허설, 7. 스테이징 출시 리허설, 8. self-host scheduler timer와 heartbeat (+5 more)

### Community 77 - "dependencies"
Cohesion: 0.18
Nodes (11): drizzle-orm, lucide-react, next, dependencies, drizzle-orm, lucide-react, next, react (+3 more)

### Community 79 - "chatgpt-auth.ts"
Cohesion: 0.39
Nodes (8): chatGPTSignInPath(), chatGPTSignOutPath(), ChatGPTUser, getChatGPTUser(), isReservedAuthPath(), requireChatGPTUser(), safeDecodeURIComponent(), safeRelativeReturnPath()

### Community 80 - "Schedio 코어 제품 설계"
Cohesion: 0.17
Nodes (12): 10.1 D1, 10.2 R2, 10. 저장소 설계, 15. 전체 구현 순서와 릴리스 게이트, 17. 범용 도메인·메모리 런타임 확장 (2026-07-29), 1. 제품 정의, 2. 제품 원칙, 5.1 메모리 상태별 반영 규칙 (+4 more)

### Community 81 - "schedule.test.ts"
Cohesion: 0.12
Nodes (17): CalendarProviderRegistryError, createCalendarProviderRegistry(), createCalendarProviderRegistryBundle(), adjustXkrxOccurrence(), adjustXnysOccurrence(), closeRelativeEarlyTime(), minuteTime(), timeMinutes() (+9 more)

### Community 83 - "notifyBestEffort"
Cohesion: 0.31
Nodes (5): configuredWebhookAdapter(), ExecutionNotification, NotificationAdapter, notifyBestEffort(), notification

### Community 84 - "package.json"
Cohesion: 0.20
Nodes (9): engines, node, name, overrides, postcss, sharp, private, type (+1 more)

### Community 85 - "Schedio 주요 기능 블루프린트 구현 원장"
Cohesion: 0.20
Nodes (10): 1. 판정 규칙, 2. 제품 계약과 범용 커널, 3. 복수 schedule trigger와 실행 lineage, 4. Portfolio 메모리 세로 흐름, 5. Evidence, 프롬프트, 결과 품질, 6. 목표 UI/UX와 Predefined Pack, 7. 운영, migration, 문서 정합성, 8. 원문 커버리지 인덱스 (+2 more)

### Community 86 - "dashboard.spec.ts"
Cohesion: 0.25
Nodes (3): repoRoot, wrangler, wranglerConfig

### Community 87 - "Schedio 범용 도메인·메모리 런타임 아키텍처"
Cohesion: 0.22
Nodes (9): 1. 설계 목표, 2. 불변 실행 흐름, 3. Multi-trigger lineage와 idempotency, 4. Evidence Adapter Registry와 품질 경계, 5. 범용 메모리와 승인 계약, 6. 결과·보고서 계약, 7. 저장과 도메인 중립 경계, 8. 구현과 target-only 범위 (+1 more)

### Community 88 - "12. 전체 작업 단위"
Cohesion: 0.22
Nodes (9): 12.1 작업 단위 A: 자동화 수명주기 완성, 12.2 작업 단위 B: 프롬프트·메모리 거버넌스 완성, 12.3 작업 단위 C: 실제 실행 입력과 모델 파이프라인, 12.4 작업 단위 D: 예약 실행과 작업 처리, 12.5 작업 단위 E: 실패 복구와 확인 필요 작업, 12.6 작업 단위 F: 전체 제품 UX 통합, 12.7 작업 단위 G: 운영 안정성과 출시 준비, 12.8 작업 단위 의존 관계 (+1 more)

### Community 89 - "digest"
Cohesion: 0.29
Nodes (6): digest(), contenderSource, insertAuthorization(), migration, runContender(), worker

### Community 90 - "8.3 자동화 상세"
Cohesion: 0.22
Nodes (9): 8.1 메인 대시보드, 8.2 자동화 생성, 8.3 자동화 상세, 8.4 모바일, 8. 화면 정보 구조, 결과, 메모리, 실행 이력 (+1 more)

### Community 92 - "Schedio 주요 기능 기준 구현 분석 및 목표 설계"
Cohesion: 0.22
Nodes (9): 12. 기존 문서와의 정합성 조치, 13. 권장 최종 형태, 1. 최종 판정, 3.1 이번 감사의 검증 상태, 3. 요구사항별 현재 구현 대조, 8.1 KODEX 미국S&P500 5개 → 7개, 8.2 IT 핫 뉴스 Top 5, 8. 대표 사용자 흐름 (+1 more)

### Community 95 - "runEvidence.ts"
Cohesion: 0.23
Nodes (12): assertPinnedRunEvidenceLineage(), assertPinnedRunIntentEvidenceLineage(), expectedAdapterRef(), projectRunEvidenceRequirements(), requirementOutcome(), RunEvidenceIntegrityError, sameJson(), stateForViolation() (+4 more)

### Community 96 - "promptSerialization.ts"
Cohesion: 0.23
Nodes (14): addBytes(), assertCompiledPromptBudget(), assertValidUnicode(), Budget, compareUnicodeCodePoints(), dataProperty(), encoder, fail() (+6 more)

### Community 97 - "4. 핵심 도메인 모델"
Cohesion: 0.25
Nodes (8): 4.1 Automation과 scheduler trigger 권위, 4.2 PromptVersion, 4.3 MemoryRecord, 4.4 MemoryMutationProposal, MemoryRecordEvent와 MemorySnapshot, 4.5 ExecutionRun, 4.6 ResultEnvelope, ResultArtifact와 읽기 경계, 4.7 UserUpdate, 4. 핵심 도메인 모델

### Community 106 - "10. 구현 우선순위"
Cohesion: 0.25
Nodes (8): 10. 구현 우선순위, P0-1. 복수 schedule trigger를 기준 모델로 승격, P0-2. Evidence fail-closed와 source 무결성, P0-3. 포트폴리오 5→7 세로 흐름, P0-4. 도메인 리포트 표시, P1. occurrence 중심 UI, P1. 금융·IT Predefined Pack 완성, P2. 출시·운영 고도화

### Community 113 - "deliveries/route.ts"
Cohesion: 0.43
Nodes (6): GET(), POST(), createDeliveryTarget(), listDeliveries(), mapDeliveryAttempt(), mapDeliveryTarget()

### Community 114 - "JsonValue"
Cohesion: 0.22
Nodes (13): assertXml10LiteralChars(), assertXmlShape(), atomLink(), canonicalizeItTrendUrl(), decodeXmlEntities(), decodeXmlText(), isXml10Char(), normalizeSpace() (+5 more)

### Community 115 - "11. 테스트와 acceptance matrix"
Cohesion: 0.29
Nodes (7): 11.1 Manifest·상태 분류, 11.2 Baseline·split equivalence, 11.3 Crash·resume 원자성, 11.4 Runner·packaging, 11.5 C01·C04/E09/E10, 11.6 운영 복구, 11. 테스트와 acceptance matrix

### Community 116 - "14. 코어 MVP 전체 완료 기준"
Cohesion: 0.29
Nodes (7): 14.1 사용자 기능, 14.2 버전·재현성, 14.3 예약 실행·안정성, 14.4 데이터·보안·운영, 14.5 품질 게이트, 14.6 Primary Feature 세로 흐름, 14. 코어 MVP 전체 완료 기준

### Community 117 - "schedioRepository.ts"
Cohesion: 0.09
Nodes (36): GET(), statuses, GET(), POST(), POST(), allowedStatuses, GET(), projectBoundedDashboardItems() (+28 more)

### Community 118 - "Memory Maintenance"
Cohesion: 0.33
Nodes (5): Add/update threshold, Discovery Model, Maintenance Actions, Memory Maintenance, Style

### Community 119 - "runs/route.ts"
Cohesion: 0.50
Nodes (4): GET(), POST(), listRuns(), mapRun()

### Community 120 - "5. 핵심 구조적 간극"
Cohesion: 0.29
Nodes (7): 5.1 예약의 기준 모델이 `Automation`에 남아 있다, 5.2 Portfolio Pack은 예시 계약이지 완성된 투자 분석 Pack이 아니다, 5.3 데이터 요구사항이 실제 데이터 계약이 아니다, 5.4 근거 검증 결과가 게시 가능 여부를 통제하지 않는다, 5.5 범용 데이터는 저장하지만 사람이 쓰기 어려운 UI다, 5.6 화면이 자동화와 실행 occurrence를 혼동한다, 5. 핵심 구조적 간극

### Community 121 - "6. 권장 목표 아키텍처"
Cohesion: 0.29
Nodes (7): 6.1 핵심 결정, 6.2 예약과 캘린더, 6.3 포트폴리오 메모리, 6.4 Evidence Adapter Registry, 6.5 프롬프트 컴파일, 6.6 결과와 품질 정책, 6. 권장 목표 아키텍처

### Community 122 - "7. 목표 UI/UX 정보 구조"
Cohesion: 0.29
Nodes (7): 7.1 전역 내비게이션, 7.2 오늘 화면, 7.3 자동화 생성, 7.4 자동화 상세, 7.5 포트폴리오 메모리 화면, 7.6 모바일, 7. 목표 UI/UX 정보 구조

### Community 123 - "2. 현재 상태 재감사"
Cohesion: 0.33
Nodes (6): 2.1 legacy migration 계보, 2.2 현재 SQL hash 기준선, 2.3 sealed Drizzle snapshot 기준선, 2.4 manual trigger inventory, 2.5 현재 migration runner와 packaging 구현, 2. 현재 상태 재감사

### Community 124 - "13. 테스트 전략"
Cohesion: 0.33
Nodes (6): 13.1 단위 테스트, 13.2 저장소·통합 테스트, 13.3 계약 테스트, 13.4 E2E 핵심 시나리오, 13.5 비기능 테스트, 13. 테스트 전략

### Community 125 - "6. 장애 대응"
Cohesion: 0.33
Nodes (6): 6. 장애 대응, D1 장애 또는 잘못된 배포, proposal 적체·충돌, worker 중단·큐 적체, 구조화 실패, 모델 자격 증명·호출 장애

### Community 126 - "generate-epoch-0002.mjs"
Cohesion: 0.24
Nodes (16): orderedLedgerDigest, receiptProjectionDigest(), sealReceipt(), apply(), createDatabase(), ensure(), extendBranch(), freshDatabase() (+8 more)

### Community 127 - "Schedio Core MVP"
Cohesion: 0.40
Nodes (5): Schedio Core MVP, 검증, 구현 범위, 로컬 실행, 주요 경로

### Community 129 - "Q: 이 프로젝트의 주요 기능을 설명해"
Cohesion: 0.40
Nodes (4): Answer, Outcome, Q: 이 프로젝트의 주요 기능을 설명해, Source Nodes

### Community 130 - "resultIntegrity.ts"
Cohesion: 0.22
Nodes (14): adaptValidationSummary(), assertModelProvenanceMatches(), isCount(), isCoverage(), isRecord(), isStringArray(), MODEL_SOURCE_KEYS, normalizedSummaryBase() (+6 more)

### Community 131 - "Schedio 아키텍처 정합성"
Cohesion: 0.40
Nodes (5): Schedio 아키텍처 정합성, 아직 완료로 간주하지 않는 범위, 알려진 예외와 외부 게이트, 정합성 유지 규칙, 현재 판정

### Community 132 - "16. 현재 구현과 출시 판정 (2026-07-29)"
Cohesion: 0.40
Nodes (5): 16.1 구현된 제품 기준선, 16.2 전체 작업 단위 상태, 16.3 확인된 검증 결과, 16.4 남은 외부 출시 게이트, 16. 현재 구현과 출시 판정 (2026-07-29)

### Community 133 - "3. 핵심 사용자 흐름"
Cohesion: 0.40
Nodes (5): 3.1 자동화 생성, 3.2 예약 실행과 결과 확인, 3.3 사용자 업데이트와 다음 실행 반영, 3.4 재실행과 복구, 3. 핵심 사용자 흐름

### Community 134 - "11. 필수 검증 시나리오"
Cohesion: 0.40
Nodes (5): 11.1 단위, 11.2 통합, 11.3 E2E, 11.4 출시 게이트, 11. 필수 검증 시나리오

### Community 135 - "4. 현재 구현에서 유지해야 할 강점"
Cohesion: 0.40
Nodes (5): 4.1 범용 메모리 커널, 4.2 승인과 감사 계약, 4.3 실행 재현성, 4.4 결과 중심 UI, 4. 현재 구현에서 유지해야 할 강점

### Community 136 - "11. API 경계"
Cohesion: 0.50
Nodes (4): 11.1 조회 API, 11.2 명령 API, 11.3 내부 실행 API, 11. API 경계

### Community 137 - "6. 결과 가공과 렌더링"
Cohesion: 0.50
Nodes (4): 6.1 결과 처리 파이프라인, 6.2 결과 정보 순서, 6.3 UI 블록, 6. 결과 가공과 렌더링

### Community 138 - "9. 실행 아키텍처"
Cohesion: 0.67
Nodes (3): 9.1 실행 단계, 9.2 안정성 규칙, 9. 실행 아키텍처

### Community 139 - "2. 이번 설계가 고정하는 제품 계약"
Cohesion: 0.67
Nodes (3): 2.1 필수 사용자 행동, 2.2 명시적 비목표, 2. 이번 설계가 고정하는 제품 계약

### Community 140 - "9. 데이터·API 변경 방향"
Cohesion: 0.67
Nodes (3): 9.1 저장소, 9.2 API, 9. 데이터·API 변경 방향

### Community 141 - "Q: 내가 주식 포트폴리오 현재 상태를 Schedio에게 알려주고 정해진 시간마다 투자 전략 분석 리포트를 제공 받다가 어떤 주식을 사고 팔면 새로 업데이트 된 포트폴리오를 정해진 시간마다 실행되는 투자 전략 분석 리포트에 반영할 수가 있는 건가?"
Cohesion: 0.40
Nodes (4): Answer, Outcome, Q: 내가 주식 포트폴리오 현재 상태를 Schedio에게 알려주고 정해진 시간마다 투자 전략 분석 리포트를 제공 받다가 어떤 주식을 사고 팔면 새로 업데이트 된 포트폴리오를 정해진 시간마다 실행되는 투자 전략 분석 리포트에 반영할 수가 있는 건가?, Source Nodes

### Community 142 - "Q: Today 화면의 UIUX 심미성을 개선하고 World Hello 계정 영역을 제거"
Cohesion: 0.40
Nodes (4): Answer, Outcome, Q: Today 화면의 UIUX 심미성을 개선하고 World Hello 계정 영역을 제거, Source Nodes

### Community 183 - "collectEvidence"
Cohesion: 0.13
Nodes (15): EvidenceObservationClock, measuredEvidenceDurationMs(), normalizeEvidenceErrorCode(), assertEvidenceRequirements(), canonicalEvidenceAdapterImplementation(), canonicalEvidenceAdapterImplementationFromRegistration(), collectEvidence(), implementationSource() (+7 more)

## Knowledge Gaps
- **731 isolated node(s):** `actions`, `AttentionAction`, `statuses`, `allowedStatuses`, `modes` (+726 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **24 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Work-memory lessons

**Preferred sources** — corroborated by past sessions; start here.
- `promptCompiler.ts` (2× useful, score=1.996181725)
- `executionService.ts` (2× useful, score=1.996181725)
- `memoryKernelRepository.ts` (2× useful, score=1.996181725)

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `sha256` connect `generate-epoch-0001.mjs` to `planner.mjs`, `calendarProviderRegistry.ts`, `inspectors.mjs`, `migration-epoch-baseline.test.mjs`, `generate-epoch-0002.mjs`?**
  _High betweenness centrality (0.130) - this node is a cross-community bridge._
- **Why does `formatCalendarProviderRef()` connect `calendarProviderRegistry.ts` to `schedule.test.ts`, `generate-epoch-0001.mjs`?**
  _High betweenness centrality (0.068) - this node is a cross-community bridge._
- **Why does `assertRegistrationShape()` connect `calendarProviderRegistry.ts` to `generate-epoch-0001.mjs`?**
  _High betweenness centrality (0.061) - this node is a cross-community bridge._
- **What connects `actions`, `AttentionAction`, `statuses` to the rest of the system?**
  _731 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `promptCompiler.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.06881287726358148 - nodes in this community are weakly interconnected._
- **Should `evidenceFabric.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.05669199298655757 - nodes in this community are weakly interconnected._
- **Should `domainRegistry.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.051929824561403506 - nodes in this community are weakly interconnected._