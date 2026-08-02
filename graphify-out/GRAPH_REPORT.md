# Graph Report - schedio  (2026-08-03)

## Corpus Check
- 298 files · ~298,077 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 2903 nodes · 8122 edges · 152 communities (127 shown, 25 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 173 edges (avg confidence: 0.56)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `795b284e`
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
- getDb
- AppError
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
- assertOwnedAutomation
- AutomationDetailPanel.tsx
- resultSchema.ts
- platform-features.test.ts
- trustedEvidenceProviderRuntime.ts
- scripts
- evidenceQuality.ts
- migration-epoch-runner.test.mjs
- auth.ts
- portfolioMarketProviderV25.ts
- trustedEvidenceProviderRegistry.ts
- publication-evaluator.test.ts
- insertQueuedRun
- modelPricing.ts
- inspectors.mjs
- executionReliability.ts
- evaluationMetrics.ts
- EvidenceAdapterRegistry
- inputAdapters.ts
- feedbackContract.ts
- compilerOptions
- domain.ts
- migration-epoch-baseline.test.mjs
- reportProjection.ts
- trustedPackAuthority.ts
- portfolio-provider.test.ts
- automation.ts
- occurrenceShell.ts
- executionService.ts
- Schedio migration epoch baseline·cutover 상세 설계
- CreateScheduleDialog.tsx
- lib/schedule.ts
- Schedio API 계약
- automationErasureGuard.ts
- modelGateway.ts
- pre-snapshot-observation.test.ts
- evidence-current-authoring.test.ts
- runCursor.ts
- validation.ts
- portfolioTrackerV21.ts
- deliveryReliability.ts
- portfolioTracker.ts
- model-cost-service.test.ts
- WeeklyExecutionCalendar.tsx
- declarative-publication-policy.integration.mjs
- schedulePreviewGuard.ts
- Schedio 운영·복구 런북
- dependencies
- INDEX.md
- chatgpt-auth.ts
- Schedio 코어 제품 설계
- portfolioTrackerV26.ts
- export/route.ts
- notifyBestEffort
- package.json
- Schedio 주요 기능 블루프린트 구현 원장
- dashboard.spec.ts
- Schedio 범용 도메인·메모리 런타임 아키텍처
- 12. 전체 작업 단위
- digest
- 8.3 자동화 상세
- calendar-providers/route.ts
- Schedio 주요 기능 기준 구현 분석 및 목표 설계
- api-contract.test.mjs
- runEvidence.ts
- ScheduleKind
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
- react-server-dom-webpack
- prompt-version-cas.test.ts
- 11. 테스트와 acceptance matrix
- 14. 코어 MVP 전체 완료 기준
- schedioRepository.ts
- Memory Maintenance
- @vitejs/plugin-rsc
- 5. 핵심 구조적 간극
- 6. 권장 목표 아키텍처
- 7. 목표 UI/UX 정보 구조
- 2. 현재 상태 재감사
- 13. 테스트 전략
- 6. 장애 대응
- generate-epoch-0002.mjs
- Schedio Core MVP
- scheduleTriggerCapacity.ts
- AttentionPanel.tsx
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
- @tailwindcss/postcss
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
- `candidateEvidenceRegistry()` --indirect_call--> `registration()`  [INFERRED]
  lib/domainRegistry.ts → tests/evidence-current-authoring.test.ts
- `commitPackCapabilities()` --indirect_call--> `registration()`  [INFERRED]
  lib/domainRegistry.ts → tests/evidence-current-authoring.test.ts
- `packRequirement()` --calls--> `resolveDomainPack()`  [EXTRACTED]
  tests/it-trend-pack.test.ts → lib/domainRegistry.ts

## Import Cycles
- None detected.

## Communities (152 total, 25 thin omitted)

### Community 0 - "promptCompiler.ts"
Cohesion: 0.07
Nodes (57): allowLegacyCompilerLineageForArtifact(), assertExactCompilerLineageIdentity(), CompilerLineageIntegrityError, ScheduledTriggerCompilerLineage, assertCreateCompilerPreviewParity(), buildCreateCompilerPreview(), COMPILER_PREVIEW_MAX_AGE_MS, COMPILER_PREVIEW_MAX_FUTURE_SKEW_MS (+49 more)

### Community 1 - "evidenceFabric.ts"
Cohesion: 0.06
Nodes (53): serverMonotonicEvidenceClock, assertPlainDataRecord(), assertRegistrationStateGraph(), assertReviewedDigestVariants(), assertReviewedStableMetadataIdentity(), assertSafePublicUrl(), assertStatelessSourceUnit(), assertStrictJsonValue() (+45 more)

### Community 2 - "domainRegistry.ts"
Cohesion: 0.05
Nodes (74): allowedPackKeys, assertEvaluatorIdentifier(), assertExactDataObject(), assertMemoryUiSchema(), assertPackBundleAuthority(), assertPackDeclarativeContracts(), assertPackManifest(), assertPackSampleMemory() (+66 more)

### Community 3 - "schedulerHeartbeat.ts"
Cohesion: 0.06
Nodes (52): schedulerTickObservations, assertSchedulerTickIdentity(), assertSchedulerTickObservationDraft(), assertSelfHostSchedulerTickTime(), assertTrustedCloudflareSchedulerTick(), canonicalInstant(), DEFAULT_SCHEDULER_FRESHNESS_SECONDS, EMPTY_COUNTS (+44 more)

### Community 4 - "DomainPackDescriptor"
Cohesion: 0.11
Nodes (12): CalendarProviderBootstrapHandle, CalendarProviderMutationHandle, CalendarProviderRegistryImplementation, exactKey(), LocalCalendarProviderRegistry, packKey(), snapshotDescriptor(), TrustedEvidenceProviderBootstrapHandle (+4 more)

### Community 5 - "generate-epoch-0001.mjs"
Cohesion: 0.09
Nodes (51): MANIFEST_CONTRACT_VERSION, orderedFileDigest(), RECEIPT_PROJECTION_CONTRACT_VERSION, sha256, extractRequiredPredicates(), extractSemanticNullablePaths(), RECEIPT_SCHEMA_SQL, rewriteSemanticTriggerSql() (+43 more)

### Community 6 - "memoryUiSchema.ts"
Cohesion: 0.09
Nodes (49): Field(), inputValue(), MemorySchemaRenderer(), parseCompactValue(), allowedActionKeys, allowedColumnKeys, allowedControls, allowedFieldKeys (+41 more)

### Community 7 - "routeHandler"
Cohesion: 0.10
Nodes (34): GET(), GET(), POST(), POST(), POST(), POST(), POST(), POST() (+26 more)

### Community 8 - "planner.mjs"
Cohesion: 0.09
Nodes (48): canonicalJson(), MANIFEST_PROJECTION_TOKEN, MANIFEST_SELF_TOKEN, manifestDigest(), manifestPayload(), orderedNamesDigest(), PLANNER_CONTRACT_VERSION, PROJECTION_CONTRACT_VERSION (+40 more)

### Community 9 - "calendarProviderRegistry.ts"
Cohesion: 0.08
Nodes (39): assertRegistrationShape(), assertTrustedCalendarProviderReviewedIdentity(), BindInitialCalendarSourceGraph, CalendarProviderRegistry, CalendarProviderRegistryError, CalendarProviderRegistryErrorCode, calendarSourceGraphFromAuthority(), computeTrustedCalendarProviderIdentity() (+31 more)

### Community 10 - "memoryKernelRepository.ts"
Cohesion: 0.12
Nodes (47): legacyMemoryEventToKernel(), legacyMemoryItemToRecord(), memoryRecordToLegacyItem(), normalizeSnapshotRecords(), createMutationPreview(), applyMemoryPreviewContract(), approveDomainProposal(), approveMemoryMutation() (+39 more)

### Community 11 - "getDb"
Cohesion: 0.13
Nodes (42): getD1(), getDb(), reuseEvidenceCollectionCoverage(), deleteAutomationPermanently(), enqueueR2Deletion(), readOwnedAutomationForErasure(), attemptDelivery(), deliverRunResults() (+34 more)

### Community 12 - "AppError"
Cohesion: 0.13
Nodes (15): actions, AttentionAction, POST(), POST(), POST(), POST(), POST(), modes (+7 more)

### Community 13 - "SchedioDashboard.tsx"
Cohesion: 0.10
Nodes (31): Header(), HeaderProps, AdapterMetricsLoadState, addDays(), BackgroundRefreshState, calendarOccurrences(), DashboardLoadResult, loadErrorState() (+23 more)

### Community 14 - "self-host-migrate.mjs"
Cohesion: 0.11
Nodes (36): isPathInside(), activateCommand(), activeDatabasePath(), applyCommand(), args, backupCopy(), backupRecordPath, backupRoot (+28 more)

### Community 15 - "publication-pipeline-lineage.test.ts"
Cohesion: 0.11
Nodes (21): exactPackRef(), publicationPipelineIdentity(), assertExactPublicationPipelineRef(), buildPublicationPipelineRef(), exactObjectKeys(), resolvePublicationPipelineRefForWrite(), authorityMigrationSql, createDatabase() (+13 more)

### Community 16 - "platform.ts"
Cohesion: 0.09
Nodes (34): ApprovalInbox(), ApprovalRequestState, AutomationLab(), previewedRunLabel(), ScheduleChangePreview(), scheduleValuesFromForm(), scheduleWeekdayOptions, weekdaysFromForm() (+26 more)

### Community 17 - "schema.ts"
Cohesion: 0.10
Nodes (36): attentionItems, automationErasureAuthorizations, automations, automationTriggers, dataLifecycleJobs, deliveryAttempts, deliveryTargets, domainDefinitionVersions (+28 more)

### Community 18 - "memoryKernel.ts"
Cohesion: 0.10
Nodes (37): feedbackInputSchema, memorySchema, portfolioTrackerPackV1, adaptGenericFeedback(), applyPatch(), asciiRangeCategory(), decodePointerToken(), deepClone() (+29 more)

### Community 19 - "node-cloudflare-runtime.mjs"
Cohesion: 0.09
Nodes (15): artifactPaths(), artifactRoot, bodyBuffer(), ensureParent(), env, NodeD1Database, NodeD1PreparedStatement, NodeR2Bucket (+7 more)

### Community 20 - "portfolioTrackerV22.ts"
Cohesion: 0.31
Nodes (9): portfolioTrackerPackV21, currentRequiredItems(), evaluatePortfolioPublication(), evidenceIds(), isConcreteAction(), objectValue(), PORTFOLIO_PUBLICATION_EVALUATOR_ARTIFACT, portfolioPublicationEvaluator (+1 more)

### Community 21 - "ResultWorkspace.tsx"
Cohesion: 0.10
Nodes (28): ArtifactProvenancePanel(), boundedArtifactContext(), citationValidationPresentation(), DataInsufficientArtifactPanel(), EvidenceSnapshotPanel(), ExactDomainDataArtifact, ExactDomainDataPanel(), ExactDomainDataState (+20 more)

### Community 22 - "api-integration.test.mjs"
Cohesion: 0.08
Nodes (37): createDashboardGetHandler(), availablePort(), checkpointCloneColumns, cloneCheckpointSql(), cloneExecutionRunSql(), cloneRunIntentSql(), config, createAutomationFromExactPreview() (+29 more)

### Community 23 - "devDependencies"
Cohesion: 0.07
Nodes (29): @axe-core/playwright, @cloudflare/vite-plugin, @cloudflare/workers-types, drizzle-kit, devDependencies, @axe-core/playwright, @cloudflare/vite-plugin, @cloudflare/workers-types (+21 more)

### Community 24 - "platformRepository.ts"
Cohesion: 0.19
Nodes (24): assertOwnedAutomationReadOnly(), compilerLineageError(), compilerSeedForScheduleCreate(), compilerSeedForScheduleUpdate(), constantTimeEqual(), createTrigger(), latestCurrentCompilerVersionForTrigger(), mapDeliveryAttempt() (+16 more)

### Community 25 - "itTrend.ts"
Cohesion: 0.06
Nodes (57): assertFeedCatalog(), assertXml10LiteralChars(), assertXmlShape(), atomLink(), candidateFromEvidence(), canonicalizeItTrendUrl(), canonicalJson(), collectItTrendRss() (+49 more)

### Community 26 - "declarativePublicationPolicy.ts"
Cohesion: 0.11
Nodes (28): canonicalJson(), compareCodePoints(), createDeclarativePublicationPolicyIdentity(), createTrustedPublicationPolicyRef(), DECLARATIVE_PUBLICATION_EVALUATOR_VERSION, decodePointer(), DEFAULT_DECLARATIVE_PUBLICATION_POLICY, evaluateDeclarativePublicationPolicy() (+20 more)

### Community 27 - "types/schedule.ts"
Cohesion: 0.17
Nodes (12): groupOrder, ScheduleGroupProps, statusLabels, TodaySchedulePanel(), TodaySchedulePanelProps, WeeklyExecutionCalendarProps, AttentionAction, AttentionItemData (+4 more)

### Community 28 - "adapterObservability.ts"
Cohesion: 0.21
Nodes (22): AdapterOperationalMetric, AdapterOperationalMetrics, adaptStoredEvidenceCollectionCoverage(), countCodes(), CoverageBase, createCollectedAdapterObservation(), hasOnlyKeys(), isBoundedText() (+14 more)

### Community 29 - "portfolioTrackerV23.ts"
Cohesion: 0.10
Nodes (33): ActionCandidate, actionCandidates(), collectPortfolioMarketEvidence(), evaluatePortfolioPublicationV23(), evidenceIds(), hashMarketValue(), marketConfigSchema, marketFreshness() (+25 more)

### Community 30 - "assertOwnedAutomation"
Cohesion: 0.12
Nodes (20): GET(), POST(), GET(), POST(), POST(), POST(), GET(), POST() (+12 more)

### Community 31 - "AutomationDetailPanel.tsx"
Cohesion: 0.11
Nodes (20): AccessibleActionSheet(), AccessibleActionSheetProps, focusableSelector, AutomationDetailFocus, AutomationDetailPanelProps, DetailTab, inferJsonSchema(), memoryStatuses (+12 more)

### Community 32 - "resultSchema.ts"
Cohesion: 0.13
Nodes (29): actionItemKeys, adaptStoredStructuredResult(), claimKeys, hasOnlyKeys(), hasReadableResultBody(), isEnum(), isHttpUrl(), isLegacySource() (+21 more)

### Community 33 - "platform-features.test.ts"
Cohesion: 0.10
Nodes (12): actionErrorMessage(), AutomationDetailPanel(), DASHBOARD_ATTENTION_CAP, LatestRequestGate, PRODUCT_NAVIGATION, resolveExactRunSelection(), runScopedStateForSelection(), contentHash() (+4 more)

### Community 34 - "trustedEvidenceProviderRuntime.ts"
Cohesion: 0.39
Nodes (8): trustedEvidenceProviderRegistry, defaultTrustedProviderTransport(), TrustedProviderHttpTransport, acquirePackProviderInputs(), assertExactRefs(), assertPackEvidenceProviderRefs(), packKey(), sameProviderRef()

### Community 35 - "scripts"
Cohesion: 0.06
Nodes (31): scripts, build, db:activate:self-hosted, db:apply:local, db:apply:remote, db:apply:self-hosted, db:backup:self-hosted, db:generate (+23 more)

### Community 36 - "evidenceQuality.ts"
Cohesion: 0.14
Nodes (23): ACTION_KEYS, ACTIONS, assertEvidenceQualityPolicy(), canonicalJson(), canonicalJsonDocument(), createEvidenceQualityPolicyIdentity(), createQualityPolicyRef(), DEFAULT_EVIDENCE_QUALITY_POLICY (+15 more)

### Community 37 - "migration-epoch-runner.test.mjs"
Cohesion: 0.10
Nodes (22): D1_EXPORT_BACKUP_CONTRACT, exactKeys(), resolveContainedFile(), verifyD1ExportBackupRecord(), allowedConfigs, args, availablePort(), backupFor() (+14 more)

### Community 38 - "auth.ts"
Cohesion: 0.15
Nodes (17): POST(), POST(), POST(), POST(), POST(), POST(), GET(), POST() (+9 more)

### Community 39 - "portfolioMarketProviderV25.ts"
Cohesion: 0.15
Nodes (22): acquirePortfolioMarketProvider(), acquireQuote(), assertBoundedJson(), cancelReader(), derivePortfolioSymbols(), instantValue(), isJsonContentType(), normalizedText() (+14 more)

### Community 40 - "trustedEvidenceProviderRegistry.ts"
Cohesion: 0.11
Nodes (26): assertProviderRegistrationShape(), assertTrustedEvidenceProviderReviewedIdentity(), canonicalJson(), cloneProviderJson(), computeReviewedProviderIdentity(), computeTrustedEvidenceProviderIdentity(), computeTrustedEvidenceProviderIdentityFromSnapshot(), deepFreezeProviderValue() (+18 more)

### Community 41 - "publication-evaluator.test.ts"
Cohesion: 0.09
Nodes (14): ADAPTER_OBSERVATION_VERSION, PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V26, PublicationEvaluatorBindingError, BUILT_IN_EVIDENCE_ADAPTER_REGISTRATIONS, GENERIC_PUBLICATION_EVALUATOR_REF, PublicationEvaluatorError, adapterRef, LegacyCoverageInput (+6 more)

### Community 42 - "insertQueuedRun"
Cohesion: 0.17
Nodes (21): createTrustedQualityPolicyRef(), buildPromptCompilerDerivation(), fingerprintPromptCompilerDerivation(), assertPinnedCompilerInputContract(), currentPinnedContext(), insertQueuedRun(), preparePinnedExecutionUnobserved(), replayRun() (+13 more)

### Community 43 - "modelPricing.ts"
Cohesion: 0.12
Nodes (28): hasCanonicalPricingRef(), canonicalModelPricingJson(), CATALOG_CONTRACT, CATALOG_DIGEST, COST_POLICY_CONTRACT, ESTIMATOR_CONTRACT, frozen(), GPT_4_1_MINI_STANDARD_PRICING_REF (+20 more)

### Community 44 - "inspectors.mjs"
Cohesion: 0.10
Nodes (14): migrationExecutorWorker, D1BindingEpochAdapter, d1Rows(), hasTable(), inspectD1Binding(), inspectSqliteFile(), quoteIdentifier(), readSnapshot() (+6 more)

### Community 45 - "executionReliability.ts"
Cohesion: 0.39
Nodes (7): isLeaseExpired(), isTerminalRunStatus(), retryBackoffMs(), scheduledIdempotencyKey(), scheduleDispatchDecision(), scheduleTriggerDispatchError(), RunStatus

### Community 46 - "evaluationMetrics.ts"
Cohesion: 0.17
Nodes (20): aggregateEvaluationMetrics(), classifyCostObservation(), classifyEvaluationCitationObservation(), CostObservationInput, evaluationCitationDrift(), EvaluationCitationState, evaluationCostDrift(), EvaluationFixtureMetric (+12 more)

### Community 47 - "EvidenceAdapterRegistry"
Cohesion: 0.20
Nodes (5): cloneJson(), deepFreeze(), EvidenceAdapterRegistry, immutableRegistration(), EvidenceAdapterDescriptor

### Community 48 - "inputAdapters.ts"
Cohesion: 0.19
Nodes (15): assertCallerExecutionVariableKey(), buildExecutionVariables(), isReservedExecutionVariableKey(), RESERVED_SERVER_INPUT_PREFIX, reservedNames, SERVER_OWNED_EXECUTION_VARIABLES, stringifyExecutionContextVariables(), credentialMap() (+7 more)

### Community 49 - "feedbackContract.ts"
Cohesion: 0.36
Nodes (10): applyDeclarativeFeedbackMapping(), cleanTemplate(), FORBIDDEN_SEGMENTS, isObject(), jsonSize(), readPath(), renderString(), renderTemplate() (+2 more)

### Community 50 - "compilerOptions"
Cohesion: 0.06
Nodes (31): @cloudflare/workers-types, dom, dom.iterable, esnext, **/*.mts, .next/dev/types/**/*.ts, next-env.d.ts, .next/types/**/*.ts (+23 more)

### Community 51 - "domain.ts"
Cohesion: 0.08
Nodes (37): RFC-6901, configuredEvaluator(), evaluatePublication(), exactPackKey(), GENERIC_PUBLICATION_EVALUATOR_ARTIFACT, normalizeViolation(), outcomeRank, PackPublicationEvaluation (+29 more)

### Community 52 - "migration-epoch-baseline.test.mjs"
Cohesion: 0.10
Nodes (13): adoptSql, apply(), baselineSql, database(), DELETE, derivation(), forwardSql, input() (+5 more)

### Community 53 - "reportProjection.ts"
Cohesion: 0.15
Nodes (23): ReportDataRenderer(), boundedText(), decodePointerToken(), forbiddenPointerTokens, isJsonObject(), isSchemaObject(), labelFor(), projectReportData() (+15 more)

### Community 54 - "trustedPackAuthority.ts"
Cohesion: 0.14
Nodes (28): calendarIdentity(), computeCalendarIdentityFromSnapshot(), assertTrustedPublicationEvaluatorReviewedIdentity(), computePublicationEvaluatorIdentity(), hasExactInitialTrustedAdapterSourceGraph(), publicationEvaluatorSourceGraphFromAuthority(), verifyInitialTrustedPackRuntimeSourceAuthorities(), assertRegistration() (+20 more)

### Community 55 - "portfolio-provider.test.ts"
Cohesion: 0.06
Nodes (39): PORTFOLIO_PROVIDER_INPUT_KEY, PORTFOLIO_PROVIDER_NAMESPACE, PORTFOLIO_PROVIDER_PUBLISHER, portfolioMarketProviderInternals, portfolioMarketProviderV25, collectPortfolioMarketEvidenceV25(), configSchema, evaluatePortfolioPublicationV25() (+31 more)

### Community 56 - "automation.ts"
Cohesion: 0.07
Nodes (54): CreateScheduleDialogProps, DomainPack, EvidenceAdapterRegistration, AdaptedFeedback, FeedbackAdapterContext, DeclarativeRuleIssue, ReducedMemory, ReduceMemoryInput (+46 more)

### Community 57 - "occurrenceShell.ts"
Cohesion: 0.09
Nodes (30): evidenceLabels, OccurrenceCard(), occurrenceTime(), ReportHistoryPanel(), statusLabels, TodayOccurrencePanel(), AutomationDetailSection, calendarDayInTimeZone() (+22 more)

### Community 58 - "executionService.ts"
Cohesion: 0.08
Nodes (44): GET(), isExactPublicationPolicyRef(), evidenceAdapterFailureIdentity, assertEvidenceQualityDecisionIntegrity(), isExactQualityPolicyRef(), createPinnedModelProfile(), evaluatePinnedModelCostLimit(), modelCostEnvelope() (+36 more)

### Community 59 - "Schedio migration epoch baseline·cutover 상세 설계"
Cohesion: 0.10
Nodes (21): 10.1 공통 사전 조건, 10.2 D1 권고 절차, 10.3 self-host 권고 절차, 10. Backup, cutover와 rollback, 12. 구현 상태와 명시적 승인 gate, 13.1 로컬 구현 판정, 13.2 실제 cutover 완료 판정, 13. 완료 판정 (+13 more)

### Community 60 - "CreateScheduleDialog.tsx"
Cohesion: 0.14
Nodes (16): CalendarProviderSelect(), CreateScheduleDialog(), defaultDeclarativePublicationPolicy, defaultScheduleTrigger, initialDraft, memoryStatuses, previewValueSummary(), QuickMemoryEntry (+8 more)

### Community 61 - "lib/schedule.ts"
Cohesion: 0.19
Nodes (20): calendarProviderRegistry, calculateNextRunAt(), dateFromOrdinal(), dateKey(), exactUtcCandidates(), formatter(), formatterCache, isLastDayOfMonth() (+12 more)

### Community 62 - "Schedio API 계약"
Cohesion: 0.12
Nodes (17): Domain Pack 조회 계약, Evaluation 실행 결과 계약, Evidence Adapter 조회 계약, Memory·Domain·결과 계약, Prompt Compiler v3.1 생성 preview·실행 계약, PromptVersion 변경 CAS·이력 계약, Run Evidence 조회 계약, Run 이력 pagination·과거 artifact 조회 계약 (+9 more)

### Community 63 - "automationErasureGuard.ts"
Cohesion: 0.20
Nodes (15): automationConfirmationNameDigest(), AutomationErasureGuardIdentity, AutomationErasureGuardIssueInput, AutomationErasureGuardVerificationInput, automationErasurePreviewGuardMatches(), canonicalGuardPayload(), hmacKey(), hmacSha256() (+7 more)

### Community 64 - "modelGateway.ts"
Cohesion: 0.18
Nodes (14): ModelCostGateDecision, ModelCostObservation, simulatorModelUsage(), createReviewRequiredResult(), createStructuredResultJsonSchema(), parseStructuredResult(), executeModel(), extractOutput() (+6 more)

### Community 65 - "pre-snapshot-observation.test.ts"
Cohesion: 0.17
Nodes (17): isEvidenceAdapterVersion(), isEvidenceIdentifier(), PRE_SNAPSHOT_FAILURE_CONTRACT_VERSION, PRE_SNAPSHOT_FAILURE_EVENT_TYPE, PreSnapshotFailureMetadata, PreSnapshotFailureStage, projectPreSnapshotFailureMetadata(), SafeEvidenceFailureIdentity (+9 more)

### Community 66 - "evidence-current-authoring.test.ts"
Cohesion: 0.15
Nodes (18): GET(), detachedValidatedJson(), listDomainPacks(), materializeEvidenceRequirementVersions(), requirementIssues(), validateCurrentEvidenceRequirements(), validateEvidenceRequirements(), validateDeclarativeRuleDefinitions() (+10 more)

### Community 67 - "runCursor.ts"
Cohesion: 0.23
Nodes (13): decodeBase64Url(), DecodedRunCursor, decodeRunCursor(), encodeBase64Url(), encodeRunCursor(), isCanonicalIsoTimestamp(), isRunPastCursor(), parseRunPageLimit() (+5 more)

### Community 68 - "validation.ts"
Cohesion: 0.19
Nodes (17): assertDeclarativePublicationPolicy(), snapshotDeclarativePublicationPolicy(), canonicalizeCalendarProviderReference(), assertJsonValue(), cleanOptionalText(), cleanText(), managementStates, memoryStatuses (+9 more)

### Community 69 - "portfolioTrackerV21.ts"
Cohesion: 0.14
Nodes (15): portfolioTrackerPack, canonicalInstant(), decimalScale, feedbackInputSchema, finiteNumber(), identityText(), normalizedText(), objectValue() (+7 more)

### Community 70 - "deliveryReliability.ts"
Cohesion: 0.40
Nodes (8): DeliveryAttemptFinalization, deliveryTransportFailure(), deliveryTransportResponse(), DeliveryTransportResult, executeClaimedWebhookAttempt(), isDeliveryPublicationEligible(), MAX_DELIVERY_ATTEMPTS, projectDeliveryAttemptFinalization()

### Community 71 - "portfolioTracker.ts"
Cohesion: 0.15
Nodes (11): decimalScale, feedbackInputSchema, finiteNumber(), isObject(), memorySchema, memoryUiSchema, recordValue(), scaledDecimal() (+3 more)

### Community 72 - "model-cost-service.test.ts"
Cohesion: 0.29
Nodes (6): RetryModelCostGatePath, legacyProfile, retryPaths, ModelCostEnvelope, ModelCostPolicyRef, ModelProfileRef

### Community 73 - "WeeklyExecutionCalendar.tsx"
Cohesion: 0.24
Nodes (12): addDays(), CalendarEvent(), CalendarGrid(), calendarHours, dayNames, eventTop(), formatDay(), formatPeriod() (+4 more)

### Community 74 - "declarative-publication-policy.integration.mjs"
Cohesion: 0.14
Nodes (7): defaultPolicy, migration, persistenceParityMigration, persistenceParityStatements, statements, textStorageMigration, textStorageStatements

### Community 75 - "schedulePreviewGuard.ts"
Cohesion: 0.23
Nodes (12): canonicalJson(), GuardOperationIdentity, issueSchedulePreviewGuard(), projectedNextRunAt(), SchedulePreviewGuardIssueInput, schedulePreviewGuardMatches(), SchedulePreviewGuardValues, SchedulePreviewGuardVerificationInput (+4 more)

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

### Community 81 - "portfolioTrackerV26.ts"
Cohesion: 0.07
Nodes (44): createCalendarProviderRegistry(), createCalendarProviderRegistryBundle(), adjustXkrxOccurrence(), adjustXnysOccurrence(), closeRelativeEarlyTime(), minuteTime(), portfolioCalendarProvidersV26, timeMinutes() (+36 more)

### Community 82 - "export/route.ts"
Cohesion: 0.27
Nodes (7): POST(), GET(), GET(), createAutomationExportJob(), downloadAutomationExport(), getDataLifecycleJob(), mapLifecycleJob()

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
Cohesion: 0.14
Nodes (17): ResultIntegrityError, assertPinnedRunEvidenceLineage(), assertPinnedRunIntentEvidenceLineage(), expectedAdapterRef(), projectRunEvidenceRequirements(), requirementOutcome(), RunEvidenceIntegrityError, sameJson() (+9 more)

### Community 96 - "ScheduleKind"
Cohesion: 0.39
Nodes (9): ScheduleDefinition, Automation, UpdateAutomationInput, ScheduleTriggerDefinitionVersion, ScheduleTriggerPreviewState, TriggerDefinition, HolidayPolicy, MissedRunPolicy (+1 more)

### Community 97 - "4. 핵심 도메인 모델"
Cohesion: 0.25
Nodes (8): 4.1 Automation과 scheduler trigger 권위, 4.2 PromptVersion, 4.3 MemoryRecord, 4.4 MemoryMutationProposal, MemoryRecordEvent와 MemorySnapshot, 4.5 ExecutionRun, 4.6 ResultEnvelope, ResultArtifact와 읽기 경계, 4.7 UserUpdate, 4. 핵심 도메인 모델

### Community 106 - "10. 구현 우선순위"
Cohesion: 0.25
Nodes (8): 10. 구현 우선순위, P0-1. 복수 schedule trigger를 기준 모델로 승격, P0-2. Evidence fail-closed와 source 무결성, P0-3. 포트폴리오 5→7 세로 흐름, P0-4. 도메인 리포트 표시, P1. occurrence 중심 UI, P1. 금융·IT Predefined Pack 완성, P2. 출시·운영 고도화

### Community 114 - "prompt-version-cas.test.ts"
Cohesion: 0.36
Nodes (4): ACTIVATE_INSERTED_PROMPT_VERSION_SQL, INSERT_PROMPT_CHANGE_AUDIT_IF_ACTIVATED_SQL, INSERT_PROMPT_VERSION_IF_CURRENT_SQL, AppendAttempt

### Community 115 - "11. 테스트와 acceptance matrix"
Cohesion: 0.29
Nodes (7): 11.1 Manifest·상태 분류, 11.2 Baseline·split equivalence, 11.3 Crash·resume 원자성, 11.4 Runner·packaging, 11.5 C01·C04/E09/E10, 11.6 운영 복구, 11. 테스트와 acceptance matrix

### Community 116 - "14. 코어 MVP 전체 완료 기준"
Cohesion: 0.29
Nodes (7): 14.1 사용자 기능, 14.2 버전·재현성, 14.3 예약 실행·안정성, 14.4 데이터·보안·운영, 14.5 품질 게이트, 14.6 Primary Feature 세로 흐름, 14. 코어 MVP 전체 완료 기준

### Community 117 - "schedioRepository.ts"
Cohesion: 0.08
Nodes (41): GET(), statuses, GET(), GET(), GET(), allowedStatuses, GET(), POST() (+33 more)

### Community 118 - "Memory Maintenance"
Cohesion: 0.33
Nodes (5): Add/update threshold, Discovery Model, Maintenance Actions, Memory Maintenance, Style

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

### Community 129 - "AttentionPanel.tsx"
Cohesion: 0.50
Nodes (4): actionLabels, AttentionPanel(), AttentionPanelProps, AttentionItem

### Community 130 - "resultIntegrity.ts"
Cohesion: 0.15
Nodes (15): adaptValidationSummary(), assertModelProvenanceMatches(), isCount(), isCoverage(), isRecord(), isStringArray(), MODEL_SOURCE_KEYS, normalizedSummaryBase() (+7 more)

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

### Community 183 - "collectEvidence"
Cohesion: 0.13
Nodes (17): EvidenceObservationClock, measuredEvidenceDurationMs(), normalizeEvidenceErrorCode(), assertEvidenceInputAuthorities(), assertEvidenceRequirements(), canonicalEvidenceAdapterImplementation(), canonicalEvidenceAdapterImplementationFromRegistration(), collectEvidence() (+9 more)

## Knowledge Gaps
- **719 isolated node(s):** `actions`, `AttentionAction`, `statuses`, `allowedStatuses`, `modes` (+714 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **25 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `sha256` connect `generate-epoch-0001.mjs` to `planner.mjs`, `calendarProviderRegistry.ts`, `inspectors.mjs`, `migration-epoch-baseline.test.mjs`, `generate-epoch-0002.mjs`?**
  _High betweenness centrality (0.131) - this node is a cross-community bridge._
- **Why does `formatCalendarProviderRef()` connect `calendarProviderRegistry.ts` to `portfolioTrackerV26.ts`, `generate-epoch-0001.mjs`?**
  _High betweenness centrality (0.069) - this node is a cross-community bridge._
- **Why does `assertRegistrationShape()` connect `calendarProviderRegistry.ts` to `DomainPackDescriptor`, `generate-epoch-0001.mjs`?**
  _High betweenness centrality (0.062) - this node is a cross-community bridge._
- **What connects `actions`, `AttentionAction`, `statuses` to the rest of the system?**
  _719 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `promptCompiler.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.06965174129353234 - nodes in this community are weakly interconnected._
- **Should `evidenceFabric.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.05723905723905724 - nodes in this community are weakly interconnected._
- **Should `domainRegistry.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.05194805194805195 - nodes in this community are weakly interconnected._