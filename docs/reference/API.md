# Schedio API 계약

> 기준일: 2026-08-04

모든 개인 API는 workspace-auth identity로 사용자·workspace·자동화·실행 소유권을 검사한다. 모든 route 응답에는 공통 보안 header가 적용되고 오류는 공통 error envelope를 사용한다. 성공한 개인 `GET`/`HEAD` 응답과 모든 오류 응답에는 `Cache-Control: private, no-store, max-age=0`이 적용되며, 성공한 mutation 응답에는 이 cache 정책을 계약으로 약속하지 않는다. 쓰기 명령에는 same-origin 정책을 적용하고 요청 body는 기본 64KB 상한과 필드·schema별 제한을 적용한다. `POST /api/automations`는 서버가 생성한 복수 일정의 최종 compiler preview를 그대로 되돌려 받아 저장 전 exact parity를 확인하므로 2MB 상한을 적용하며, 내부 필드·schema·일정 개수 제한은 동일하게 유지한다.

## 현재 제품 API 목록

| 기능 | Method | 경로 |
|---|---|---|
| occurrence 대시보드 | GET | `/api/dashboard?from=&to=&selected=` (`from`·`to`: 필수, 최대 31일의 정규 ISO 시각 범위; `selected`: 선택적 자동화 ID) |
| 자동화 목록·생성 | GET, POST | `/api/automations` |
| 자동화 생성 미리보기 | POST | `/api/automations/preview` |
| 자동화 조회·수정·영구 삭제 | GET, PATCH, DELETE | `/api/automations/:id` |
| 자동화 보관 | POST | `/api/automations/:id/archive` |
| Prompt 미리보기 | GET | `/api/automations/:id/prompt-preview` |
| Prompt 이력·새 버전 | GET, POST | `/api/automations/:id/prompts`, `/api/automations/:id/prompt-versions` |
| Prompt 복원 | POST | `/api/automations/:id/prompts/restore` |
| Memory 현재 상태·이력 | GET | `/api/automations/:id/memory` |
| Memory 변경·복원 preview | POST | `/api/automations/:id/memory-mutations/preview`, `/api/automations/:id/memory/restore/preview` |
| Proposal approve·reject·rebase·supersede | POST | `/api/automations/:id/memory-mutations/:proposalId/{approve,reject,rebase,supersede}` |
| Domain 조회·변경 preview | GET, POST | `/api/automations/:id/domain` |
| Domain Pack·Evidence Adapter 목록 | GET | `/api/domain-packs`, `/api/evidence-adapters` |
| Run 목록·수동 실행 | GET, POST | `/api/automations/:id/runs` (`GET`: 선택적 `cursor`·`limit`) |
| Run 상세·artifact·고정 evidence | GET | `/api/runs/:id`, `/api/runs/:id/artifact`, `/api/runs/:id/evidence` |
| Run cancel·retry·replay·feedback preview | POST | `/api/runs/:id/{cancel,retry,replay}`, `/api/runs/:id/feedback/preview` |
| 전체 승인함 | GET | `/api/approvals` |
| 확인 필요 항목·행동 | GET, POST | `/api/attention-items`, `/api/attention-items/:id/actions` |
| Trigger 목록·생성·수정 | GET, POST, PATCH | `/api/automations/:id/triggers` |
| Schedule Trigger 변경 preview | POST | `/api/automations/:id/triggers/preview` |
| Signed webhook·내부 event 수신 | POST | `/api/hooks/:triggerId`, `/api/internal/events/:triggerId` |
| Delivery 목록·생성 | GET, POST | `/api/automations/:id/deliveries` |
| Evaluation 목록·생성·실행 | GET, POST | `/api/automations/:id/evaluations`, `/api/evaluation-suites/:id/run` |
| 비동기 export 생성 | POST | `/api/automations/:id/export` |
| export 상태·다운로드 | GET | `/api/exports/:id`, `/api/exports/:id/download` |
| 운영 지표·readiness | GET | `/api/operations/metrics`, `/api/health/ready` |

## PromptVersion 변경 CAS·이력 계약

`POST /api/automations/:id/prompt-versions`는 `instruction`, `outputInstruction`, `changeReason`, `expectedRevision`, `expectedPromptVersion`을 요구한다. 서버는 요청 actor의 owner/workspace, automation revision, active prompt version과 exact prior PromptVersion을 하나의 guarded append 조건으로 검사한다. 조건이 모두 맞을 때만 새 PromptVersion을 추가하고 active pointer·automation revision을 이동한 뒤 `prompt_change` 감사를 기록한다.

같은 owner/workspace의 precheck 이후 revision 또는 active prompt가 바뀐 stale/race 요청은 guarded batch가 prompt row, active pointer와 audit를 모두 0건 변경한 뒤 `VERSION_CONFLICT` 409로 끝난다. 따라서 무관한 automation 변경과 경합해도 orphan vNext를 남기지 않고, 현재 revision으로 같은 다음 버전을 다시 요청할 수 있다. 동시 동일 버전 unique 충돌도 409다. 다른 owner/workspace 요청은 batch에 도달하지 않고 소유권 검사에서 `AUTOMATION_NOT_FOUND` 404로 끝난다.

`GET /api/automations/:id/prompts`는 현재 버전과 prompt 변경·복원 경로가 누적한 version history를 반환한다. `POST /api/automations/:id/prompts/restore`는 과거 row의 내용을 수정하지 않고 그 내용을 새 버전으로 append한다. RunIntent가 이미 고정한 `promptVersionId`와 compiled bytes는 이후 active prompt 변경으로 바뀌지 않고, 변경 이후 생성되는 intent부터 새 active version을 사용한다.

이 append-as-new 보증은 정상 애플리케이션 prompt 변경·복원 경로에 한정된다. 현재 permanent automation lifecycle은 관련 `prompt_versions`를 hard-delete하며 local legacy ownership claim은 historical row의 `created_by_id`를 UPDATE할 수 있다. privileged direct DB UPDATE/DELETE를 차단하면서 이 두 예외의 의미를 조정할 DB immutability forward migration은 아직 구현되지 않았다.

## Trigger API의 현재 계약

과거 multi-schedule 작업 전에는 trigger 생성이 event/webhook에 한정됐지만 그 제한은 현재 계약이 아니다. 현재 `POST /api/automations/:id/triggers`는 `schedule`, `event`, `webhook`을 모두 받는다.

- `GET`은 trigger의 revision, enabled/missed policy와 schedule의 `activeVersion`을 반환한다.
- schedule 입력은 label, `daily | weekdays | weekly | monthly_last_day`, time, timezone, weekdays, holiday policy/dates, missed policy, context variables, 선택적 calendar ref를 사용한다. 한 automation의 schedule trigger는 최대 20개다.
- schedule 생성은 immutable `ScheduleTriggerDefinitionVersion` v1과 active pointer를 함께 만든다.
- schedule 수정은 같은 collection의 `PATCH` body에 `triggerId`와 `expectedRevision`을 요구하고 새 immutable version을 만든 뒤 CAS로 active pointer와 trigger별 `nextRunAt`을 전진시킨다. disable은 `nextRunAt`을 비운다.
- event는 제한된 `eventName`을 사용한다. webhook은 16~200자 secret의 SHA-256 digest만 저장하고 원문 secret을 저장하지 않는다.
- event/webhook은 수신 요청 안에서 모델을 실행하지 않고 idempotent RunIntent와 queued run을 만든다.
- scheduler의 권위 원천은 trigger/version 행이다. 자동화 최상위 schedule 필드는 compatibility-primary trigger를 위한 기존 client 투영이며 새 trigger가 이를 암묵적으로 덮어쓰지 않는다.

### Schedule Trigger 변경 preview

`POST /api/automations/:id/triggers/preview`는 workspace-auth owner 범위에서 schedule create/update 초안을 서버의 실제 validation·normalization·calendar 계산으로 읽기 전용 미리 본다. preview 행이나 승인 토큰을 저장하지 않는 private 계산이며 event/webhook은 이 경계에서 지원하지 않는다.

요청은 `{ operation: "create", draft: ScheduleTriggerCreateDraft }` 또는 `{ operation: "update", draft: { triggerId, expectedRevision, ...ScheduleTrigger fields } }`다. 응답은 `operation`, server `normalizedDraft`, `before`, `after`, `changeSummary[]`, `hasChanges`, `previewedAt`을 반환한다. create의 `before`는 `null`이고 after revision/version은 1이다. update는 현재 active version을 before로 읽고 변경이 있을 때 after revision/version을 하나 전진시킨다.

`normalizedDraft.previewGuard`에는 `schedule-trigger-preview/v1`, operation, previewedAt, projectedNextRunAt, enabled, canonicalDraftDigest와 update의 triggerId/expectedRevision이 포함된다. UI는 이 normalized draft만 별도의 `POST` 또는 `PATCH /api/automations/:id/triggers`로 명시 저장하고, 입력 수정·늦은 preview·stale/conflict 뒤에는 다시 미리 본다.

Guarded save는 저장 시각의 next-run projection, canonical draft digest, operation, enabled와 update identity/revision을 다시 비교한다. malformed 또는 불일치는 write 전에 `409 PREVIEW_STALE`, revision 경쟁은 `409 VERSION_CONFLICT`, update no-op은 `400 NO_CHANGES`로 종료한다. preview 자체는 잘못된 입력·지원하지 않는 trigger에 `400 VALIDATION_ERROR | UNSUPPORTED_TRIGGER_TYPE`, 소유권·대상 부재에 `404 AUTOMATION_NOT_FOUND | TRIGGER_NOT_FOUND`, active version 부재에 `409 TRIGGER_VERSION_MISSING`를 반환한다. create preview와 실제 create 모두 schedule 최대 20개를 검사하며, 실제 create는 조건부 trigger INSERT와 그 exact active-version에 결박된 version INSERT를 같은 batch에서 수행한다.

Preview guard는 서명되거나 위조 불가능한 capability가 아니고 서버에 영속되지 않는다. UI preview/save의 deterministic correlation·staleness 검증값이다. `previewGuard`는 현재 direct create/update 요청에서 선택적이므로 기존 guard 없는 client 호환을 유지하며, 이 API의 존재가 모든 직접 trigger 변경 API에 preview를 강제한다는 뜻은 아니다.

자동화 생성·미리보기 계약도 `scheduleTriggers` 배열을 최대 20개까지 받으며 각 occurrence preview를 반환한다. 현재 UI는 복수 schedule 생성과 schedule version 편집, event/webhook 생성을 연결한다.

## Prompt Compiler v3.1 생성 preview·실행 계약

`POST /api/automations/preview`의 trigger별 최종 preview는 `promptCompilerVersion=schedio-prompt-compiler-v3.1`, `compiledPrompt`, serializable `compilerInput`과 그 SHA-256 `compilerInputFingerprint`를 반환한다. 응답의 `compilerPreview`는 contract version, server `capturedAt`, normalized create-input fingerprint와 모든 trigger preview를 함께 묶는다. `POST /api/automations`는 이 preview를 다시 제출받아 server clock freshness, normalized create input, trigger schedule과 각 compiler input fingerprint·재컴파일 bytes의 exact parity를 write 전에 검사한다.

v3.1 compiled prompt는 안전·근거 → PromptVersion → Domain/Pack → Memory DATA → Evidence DATA → Trigger DATA → previous-run DATA → ResultEnvelope/report의 정확한 8 blocks다. 첫 block과 마지막 report/reminder는 서버 safety·provenance·citation·schema·risk 규칙의 대체를 금지한다. 사용자·output·domain instruction은 `USER>`·`OUTPUT>`·`DOMAIN>` quoted line이고 memory/evidence/trigger/previous-run은 bounded canonical single-line `DATA_JSON`이다. evidence payload에는 exact adapter id/version/implementationDigest가 포함된다. serializer는 accessor, unsafe graph/property, symbol, non-JSON, cycle, invalid Unicode와 구조·byte budget 위반을 fail closed하고 Unicode code-point key order로 결정적 bytes를 만든다.

preview base input의 아직 없는 evidence·previous-run은 `unavailable_until_execution`으로 명시된다. 실행 시에는 exact trigger definition/version, scheduledFor·label·context, PromptVersion, MemorySnapshot, EvidenceSnapshot과 previous ResultArtifact identity를 가진 resolved input fingerprint와 base→resolved derivation fingerprint를 만들고 compiled bytes·compiler version·관련 IDs를 RunIntent/ExecutionRun/ExecutionCheckpoint에 고정한다. runtime은 이 exact current-v3.1 contract와 compiled bytes를 consume 전에 다시 검증한다.

legacy compiler v2/v3 run의 stored compiled bytes compatibility와 replay에서 별도 variable override JSON을 덧붙이는 경로는 계속 읽을 수 있는 과거 실행 계약이다. 이는 current v3.1의 exact 8-block·resolved-input derivation 보증으로 승격되거나 재해석되지 않는다.

## Evaluation 실행 결과 계약

`POST /api/evaluation-suites/:id/run`은 실행된 suite의 `id`, `status`, `regressionCount`, fixture별 `results[]`와 `comparison`을 반환한다. 완료 시 evaluation run의 `results` JSON에는 `{ fixtures: results, comparison }`이 저장되어 `GET /api/automations/:id/evaluations`의 `runs[].results`에서 다시 읽힌다. 새 fixture 결과는 citation 분모를 재구성할 수 있도록 다음 필드를 함께 노출한다.

- `citationState`: usable summary의 `measured | not_applicable | legacy_numeric`; usable summary가 없으면 `null`
- `citationCoverage`: `[0,1]`의 측정값 또는 적용 불가·부재의 `null`
- `claimCount`, `citedClaimCount`: usable summary의 nonnegative integer counts 또는 부재의 `null`

`comparison.currentMetrics`와 선택적 `baselineMetrics`의 `citationCoverage`는 state·coverage·count 불변식을 만족한 `measured` fixture만 평균한다. 함께 반환하는 `citationMeasuredObservationCount`, `citationNotApplicableObservationCount`, `citationLegacyObservationCount`, `citationInvalidObservationCount`가 제외된 관측을 명시한다. measured 관측이 없으면 aggregate `citationCoverage`는 `null`이며, current 또는 baseline 어느 쪽이든 measured 분모가 없으면 `comparison.drift.citationCoverage`도 `null`이다. state가 없는 과거 row의 bounded numeric은 legacy 관측으로만 분류하고 현재 평균에 포함하지 않으며 malformed observation은 invalid로 센다. fixture가 `minimumCitationCoverage`를 선언했다면 coverage `null`은 해당 기대 조건을 통과하지 않는다.

이 응답 계약은 claim 0건을 게시 단계에서 거절한다는 뜻이 아니며 stale evidence를 일괄 거절하지 않는다. DB schema나 migration을 추가하지 않고 기존 evaluation results JSON을 사용한다.

## Evidence Adapter 조회 계약

`GET /api/evidence-adapters`는 `{ evidenceAdapters: EvidenceAdapterDescriptor[] }`를 반환하며, 배열의 각 객체는 설치된 exact `id` + `version` 한 쌍을 나타낸다. 같은 `id`의 여러 version은 그룹 객체가 아니라 별도 descriptor로 반복되고, exact `id@version`은 중복되지 않는다. 각 descriptor는 해당 `id`의 `defaultVersion`, implementation digest와 선언형 config/output/trust 계약을 포함한다. 배열은 `id` 오름차순, 같은 `id` 안에서는 default version 우선, 그 뒤 version 오름차순으로 결정적으로 정렬되며 각 `id`에는 `version === defaultVersion`인 descriptor가 정확히 하나 있다. 따라서 id만 찾는 작성 UI는 첫 descriptor를 현재 기본 버전으로 사용할 수 있고, 실제 저장 입력은 선택한 exact `id` + `version`을 고정해야 한다. built-in adapter의 새 ref에는 runtime loader의 `Function#toString` 표현이 아니라 reviewed authority의 loader-independent published canonical digest를 반환한다. native/tsx에서 검토된 historical whole-digest alias가 RunIntent/checkpoint에 이미 고정돼 있으면 source authority와 exact id/version을 검증한 뒤 그 alias를 EvidenceItem과 coverage에 그대로 보존한다. alias를 canonical 값으로 다시 쓰지 않으며 위조·미검토 digest/source/authority와 제3 loader source variant는 fail closed한다.

current `POST /api/automations/preview`, `POST /api/automations`와 `POST /api/automations/:id/domain`의 edit·clone·restore-as-new 입력이 `evidenceRequirements`를 제공하면 각 requirement에 nonblank registered `adapterVersion`이 있어야 한다. 서버는 exact id/version descriptor의 config schema와 trust 계약을 persistence 전에 검증한다. 누락·blank·unknown version이나 config/trust 불일치에 대해 automation preview/create는 `VALIDATION_ERROR` 400, DomainDefinition 변경 표면은 `EVIDENCE_REQUIREMENT_INVALID` 400으로 persistence 전에 fail closed한다. 인증 adapter descriptor와 생성 UI helper도 선택한 exact version을 JSON에 넣는다.

Predefined Pack의 current descriptor와 그 Pack으로 만드는 새 Definition은 Pack 선언에 version이 빠져 있어도 서버가 current authoring default v2의 exact ref로 materialize한다. 이는 immutable Pack bytes나 Pack digest를 바꾸지 않는다. version 없이 이미 저장된 active definition의 read, 새 run과 replay는 별도의 immutable first legacy default v1을 계속 사용한다. 이 과거 행을 restore-as-new 등 current mutation으로 다시 쓰려면 version을 명시해야 하며 누락을 조용히 보정하거나 다시 저장하지 않는다.

실행은 adapter 목록의 current-by-id 값을 나중에 재해석하지 않고 RunIntent, EvidenceSnapshot과 ExecutionCheckpoint에 고정된 exact id/version/implementationDigest를 사용한다. 같은 id/version 구현 교체는 등록 단계에서 거절한다. 설치되지 않았거나 version/digest/contract가 맞지 않는 non-legacy ref는 실행 전에 실패한다. User-defined Domain은 등록 adapter를 선언형 config로만 선택할 수 있고 임의 서버 코드를 등록할 수 없다.

## Domain Pack 조회 계약

`GET /api/domain-packs`의 각 descriptor에는 선택적 `scheduleTemplates`가 있을 수 있다. 이 필드는 생성 화면의 suggestion discovery 전용이며 기존 필드와 endpoint를 바꾸지 않는 하위 호환 확장이다. 필드가 있으면 1~12개 template이고 각 항목은 `id`, `version`, `label`, 선택적 `description`, 1~20개의 범용 `scheduleTriggers`, registry가 canonical payload로 계산한 `templateDigest`를 반환한다. trigger는 일반 생성 API와 같은 label, schedule kind, weekdays, time, IANA timezone, holiday/missed-run policy, context variables와 선택적 calendar ref/change reason JSON이다.

`templateDigest`는 같은 id/version의 suggestion payload drift를 발견하기 위한 discovery identity다. trusted Pack의 `manifest.implementationDigest`, 실행 capability 또는 저장 승인 토큰이 아니다. client가 template을 적용하면 trigger JSON의 detached copy만 일반 `scheduleTriggers` draft가 되며 template ID/version/digest는 create 요청이나 runtime lineage에 사용하지 않는다. 이후 preview/create는 기존 server normalization, trigger별 compiler preview와 input-fingerprint parity만 권위로 사용한다.

## Run 이력 pagination·과거 artifact 조회 계약

`GET /api/automations/:id/runs?cursor=&limit=`는 소유권을 먼저 확인한 뒤 `createdAt DESC, id DESC`의 keyset page를 반환한다. 기본 `limit`은 20이고 canonical decimal `1`~`50`만 허용한다. 빈 값, 중복 `cursor`/`limit`, 비정규 cursor에는 각각 `400 RUN_CURSOR_INVALID` 또는 `400 RUN_LIMIT_INVALID`를 반환한다. 응답의 `nextCursor`는 서버가 발급한 opaque v1 cursor이며 client는 저장·전달만 하고 해석하지 않는다.

v1 cursor는 `run1.` prefix 뒤에 canonical base64url payload로 `(createdAt, id)` composite boundary를 고정한다. 따라서 같은 `createdAt`의 run을 빠뜨리지 않고 page 사이에 더 최신 run이 추가돼도 그 run을 뒤 페이지에 섞지 않으며, cursor를 만든 run 또는 그 artifact가 나중에 없어져도 boundary는 유효하다. 서버는 호환을 위해 정확한 `YYYY-MM-DDTHH:mm:ss.sssZ` ISO 문자열도 legacy cursor로 읽지만 이는 timestamp-only `< createdAt` 경계라 같은 시각의 나머지 run을 건너뛸 수 있다. 서버가 새로 발급하는 cursor는 항상 composite v1이고 legacy ISO는 기존 client 읽기 호환에만 사용한다.

목록 page는 각 run과 선택적 `artifactId` marker만 반환하며 artifact 본문·structured result·raw output을 포함하지 않는다. 사용자가 첫 페이지 또는 추가 page의 성공 행을 선택하면 client는 exact run ID로 `GET /api/runs/:id/artifact`를 호출하고, 선택한 run의 artifact만 표시한다. 404나 일시 오류를 다른 최신 결과로 대체하지 않는다. raw output은 이 조회에도 기본 포함되지 않으며 사용자가 고급 disclosure를 명시적으로 열 때만 `?includeRaw=1`로 별도 요청한다.

current artifact 조회는 checkpoint·run·scheduled trigger version의 compiler version, base/resolved/derivation fingerprint·identity와 compiled bytes를 exact 재검증한다. current lineage의 missing·partial·mismatch는 `409 ARTIFACT_PROVENANCE_INTEGRITY_FAILED`이며 v2/v3 checkpoint라는 이유로 all-absent 계보를 허용하지 않는다. all-absent compatibility는 `legacy_unverified` artifact에만 허용되고 current `verified` 응답은 compiler lineage를 unavailable로 표시할 수 없다. success와 data-insufficient 응답은 같은 trigger/Prompt/Memory/Evidence/compiler/publication provenance를 제공한다.

## Run Evidence 조회 계약

`GET /api/runs/:id/evidence`는 workspace-auth identity로 요청한 run의 소유권을 먼저 검사하고, 해당 run에 고정된 `ExecutionCheckpoint`, 선택적 `RunIntent`, `EvidenceSnapshot`, `DomainDefinitionVersion`, exact Domain Pack과 quality-policy 계보를 재검증한 `schedio-run-evidence-v1` payload를 반환한다. `RunIntent`가 없는 lineage는 retry/replay run에서 `run.runIntentId`와 `checkpoint.runIntentId`가 모두 `null`일 때만 유효하다. 성공 응답은 `Cache-Control: private, no-store`이며, payload는 snapshot 시각, requirement별 missing·failed·stale·unknown·adapter-mismatch 상태와 outcome, exact adapter ref, query/source, publisher·publishedAt·capturedAt·content hash·trust tier·freshness·fetch status와 명시적 failure error code를 포함한다.

current v2 evidence의 `publisher`·`publishedAt` null은 누락된 필드가 아니다. `runtime_variable`에서는 publication metadata가 적용되지 않음을, `public_http`에서는 원 발행 metadata를 확보하지 못했음을 뜻하고 sourceType과 UI가 둘을 구분한다. 서버는 runtime 또는 URL hostname을 publisher로 합성하지 않는다. Pack provider/RSS가 제공하는 publisher·publishedAt은 검토된 adapter/provider 경계의 값을 exact 보존하지만, 이 API가 그 문자열의 실제 세계 진위를 독립적으로 증명하는 것은 아니다.

이 조회는 `ResultArtifact`의 존재나 조회 성공에 의존하지 않는다. 따라서 evidence-quality 단계에서 artifact 없이 실패한 run도 자기 EvidenceSnapshot을 조회할 수 있고, 다른 성공 run이나 최신 artifact의 근거로 대체하지 않는다. 선언된 evidence 계보가 전혀 없는 run은 `404 RUN_EVIDENCE_NOT_FOUND`, 계보가 불완전하거나 run/checkpoint/intent/snapshot/domain/policy 사이 exact 일치 검증에 실패하면 `409 RUN_EVIDENCE_LINEAGE_INTEGRITY_FAILED`로 fail closed한다. 이 계약은 현재 로컬 simulator와 source-contract 검증 범위이며 live provider·실제 모델 또는 원격 출시 증거를 의미하지 않는다.

## 내부 런타임 API

| 기능 | Method | 경로 |
|---|---|---|
| 관찰된 scheduler tick | POST | `/internal/scheduler/tick` |
| scheduler heartbeat 조회 | GET | `/internal/scheduler/heartbeat` |
| 예약 dispatch | POST | `/internal/scheduler/dispatch` |
| 실행 consume·reconcile | POST | `/internal/executions/consume`, `/internal/executions/reconcile` |
| export·R2 삭제 작업 처리 | POST | `/internal/data-lifecycle/process` |
| 보존 정책 실행 | POST | `/internal/retention` |

내부 API는 `SCHEDIO_INTERNAL_SECRET` 경계를 사용한다. 특히 scheduler tick과 heartbeat는 localhost에서도 secret 미설정 우회를 허용하지 않으며, 설정된 secret과 `x-schedio-internal-key`가 정확히 일치해야 한다. tick은 Cloudflare scheduled handler와 동일한 observed `schedulerTick(scheduledAt)` 경로를 실행하고 heartbeat는 fresh일 때 HTTP 200, missing/stale/failed일 때 HTTP 503을 반환한다. self-host driver는 성공 응답의 `scheduledAt`, `runtime`, `driverId`, bounded counts가 자신이 보낸 tick과 정확히 일치할 때만 성공으로 처리한다. dispatch는 due trigger별 `triggerVersionId + scheduledFor` idempotent intent/queued run을 만들고 consume이 pinned checkpoint로 실행한다. 이 API의 존재는 외부 wall-clock/Pi timer·heartbeat가 운영 배치됐다는 증거가 아니다.

## Memory·Domain·결과 계약

모든 memory 쓰기는 `preview -> persisted pending MemoryMutationProposal -> explicit approve`로 분리된다. approve만 `MemoryRecordEvent + UserUpdate + link rows + MemorySnapshot`을 append하고 automation Memory version을 전진시킨다. reject/cancel은 memory를 바꾸지 않는다.

Generic, User-defined, Predefined는 같은 runtime과 저장 경계를 사용하며 core API/D1에는 업무 도메인 조건문이나 전용 테이블이 없다. current result source는 `evidenceId`를 요구하고 서버가 pinned EvidenceSnapshot에서 provenance를 투영한다. `GET /api/runs/:id`와 artifact 조회는 요청한 owned run을 그대로 사용하며 failed/data-insufficient run을 다른 성공 artifact로 대체하지 않는다. historical envelope는 legacy/unverified로만 읽고 다시 쓰지 않는다.

모델 결과의 proposal과 delivery side effect는 persisted run `status=succeeded`와 exact stored `publicationDecision.outcome=pass`가 모두 일치할 때만 허용된다. missing/unknown decision, decision 없는 legacy summary, `review_required`, `blocked`와 `data_insufficient`는 fail closed한다. IT Trend의 일부 feed가 실패하면 성공 Top 5와 bounded failed-feed item을 함께 보존하고 normal success가 아니라 partial observation과 data-insufficient publication으로 수렴한다.

`GET /api/dashboard`는 필수 `from`·`to`를 최대 31일의 정규 ISO 시각 범위로 검증하고 선택적 `selected` 자동화 ID를 받는다. 응답에는 정규화된 범위, occurrence 목록, pending approval 목록·개수와 선택된 자동화 상세가 포함된다.

## Today·Reports occurrence client 계약

Today와 Reports는 같은 dashboard endpoint를 사용하되 각각 독립된 range를 보존한다. 범위를 전환하면 client는 새 active range와 일치하는 payload가 적용될 때까지 이전 range의 occurrence를 표시하지 않으며 loading 또는 실패 때도 되살리지 않는다. Reports는 사용자가 선택한 range를 복원하고 Today는 viewer local day가 바뀌면 오늘 범위를 다시 계산한다. visibility polling과 recovery refresh는 현재 active range를 사용한다.

dashboard payload는 최신 request인지, 요청 당시 active range와 같은지, 응답의 정규 `range`가 그 요청과 같은지를 차례로 확인한 뒤에만 O05 artifact discovery와 occurrence state에 적용한다. stale 또는 cross-range payload는 unread 발견·표시 상태를 바꾸지 않는다.

run이 아직 없는 non-expected pre-run/no-run occurrence를 선택하면 client는 실행 선택을 explicit `none`으로 고정한다. 이 경우 automation의 unrelated latest run으로 fallback하지 않고 result·evidence·raw를 요청하거나 표시하지 않는다. 아직 실행 전인 expected occurrence와 proposal/memory 진입의 기존 default 선택은 유지한다. 이 BP-U02 계약은 client 선택·표시 의미를 명확히 한 것으로 endpoint, request/response schema, DB table 또는 migration을 바꾸지 않는다.

## 앱 내 새 report 발견·exact open 계약

이 기능은 새 endpoint나 서버 unread 저장소를 만들지 않고 기존 dashboard, exact run, artifact API를 결합한다. Client는 성공한 `GET /api/dashboard` 응답의 정규 `range.from/range.to`를 discovery scope로 사용하고 scope별 seen `artifactId` 집합을 session에 보존한다. 최초 진입과 이미 방문한 scope 재진입을 포함해 active scope가 바뀌는 모든 payload는 현재 visible available ID를 해당 집합에 조용히 seed하고 알림을 반환하지 않는다. 따라서 다른 scope에 있는 동안 새로 visible이 된 ID도 복귀 switch payload에서는 새 report로 알리지 않으며, 그 scope의 이전 seen ID는 지우지 않는다. 같은 scope의 후속 payload에서 처음 본 available artifact만 새 report로 알린다. 전역 상한은 정확히 10,000개이고 ID를 퇴출하지 않는다. 한 번 포화되면 이후 discovery 전체가 fail quiet하며 이미 보존한 scope별 ID는 그대로 남는다. seen/unread map은 session-local이라 새로고침·새 탭·다른 기기 사이에 지속되거나 동기화되지 않는다.

새 report를 열 때 client는 dashboard occurrence의 `automationId`, `identity`, `runId`, `artifactId` 네 필드를 고정한다. 선택 automation으로 dashboard를 다시 읽은 뒤 네 필드가 모두 같은 available occurrence가 있어야 이동한다. 해당 run이 선택 automation workspace의 첫 run page에 없으면 `GET /api/runs/:id`로 owned exact run을 읽고, 응답 ID가 다르거나 stale이면 적용하지 않는다. detail 실패는 같은 run 재시도를 제공하며 다른 최신 run으로 대체하지 않는다.

Artifact는 기본 `GET /api/runs/:id/artifact`로 조회해 raw를 포함하지 않는다. 응답의 `automationId`, `runId`, `artifactId`가 pending 네 identity의 해당 값과 모두 맞고 최신 request인 경우에만 표시하며, 그 성공 callback 뒤에만 해당 unread ID를 제거한다. 404·일시 오류·identity 불일치는 unread를 유지하고 exact artifact 재시도를 제공한다. 원본은 사용자가 고급 disclosure를 연 경우에만 `?includeRaw=1`로 별도 조회한다. 같은 건수의 연속 새 report batch도 monotonic announcement sequence가 서로 다른 `aria-live="polite"` text를 만든다.

이 계약과 webhook pre-send claim은 BP-O05의 로컬 API/UI/TEST 범위다. live webhook, remote exactly-once, orphan pending 복구, session persistence, 실제 scheduled browser E2E, Pi·remote staging·물리 기기 및 migration 0025 해소를 의미하지 않는다.

## 구현 범위와 target-only API

현재 구현된 API는 위 표와 trigger 계약이다. 다음 항목은 blueprint의 target 또는 외부 운영 경계이며 현재 제품 API 완료로 표시하지 않는다.

- trigger 삭제 API
- 외부 wall-clock/Pi scheduler·heartbeat 제어 API
- live market/news/calendar provider 관리 API와 실제 외부 주문/업무 실행
- 애플리케이션 실제 모델·원격 staging 출시 증거

`tests/api-contract.test.mjs`와 저장소 통합 시나리오는 route/method, ownership, version/approval/pinned lineage를 고정한다. D1/R2 simulator와 fixture 실행은 로컬 계약 증거이며 live provider, 실제 모델 또는 원격 출시 증거가 아니다.

## 감사와 데이터 수명주기

- Proposal 승인 batch는 operations, feedback, run/result/evidence lineage를 감사 데이터에 보존한다.
- `user_update_memory_record_events`는 하나의 UserUpdate가 만든 복수 MemoryRecordEvent를 연결한다.
- export는 proposal, evidence lineage, record events와 연결 행을 포함한다.
- 영구 삭제는 자식 행을 먼저 처리하고 R2 실패는 재시도 가능한 tombstone job으로 남긴다.
