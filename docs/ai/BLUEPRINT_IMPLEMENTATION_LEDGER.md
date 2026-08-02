# Schedio 주요 기능 블루프린트 구현 원장

> 기준 시각: 2026-08-02 (Asia/Seoul)
> 검증 단위: Portfolio 2.6 B1/B2 remediation, 표준 unit gate 263/263, 모델 비용·Adapter observability, pre-snapshot failure observation R1, BP-O05 R2, BP-U10, BP-U08, BP-U07, BP-C07 R2 compiler provenance, BP-E05 R1 fail-closed publication, BP-D01~D05 문서 fixed-reviewer ACCEPT와 migration epoch 로컬 구현·test 계약
> 권위 원본: `SCHEDIO_PRIMARY_FEATURE_BLUEPRINT.md` 2장, 6~13장
> 구현 판정 범위: 현재 로컬 타입, D1 schema·migration, API·service, 제품 UI, test, 운영 문서와 외부 gate

## 1. 판정 규칙

이 원장은 블루프린트의 같은 요구가 여러 장에서 반복되면 하나의 canonical ID로 합친다. `출처`에는 그 요구를 반복하거나 완료 기준으로 구체화한 모든 위치를 적고, 8절의 장별 커버리지 인덱스로 원문 항목이 빠짐없이 canonical ID에 연결됐는지 역검사한다.

권위 증거 표면은 다음 약어를 사용한다.

- `T`: TypeScript 타입·선언형 계약
- `DB`: D1 schema·forward-only migration·영속 lineage
- `API`: route·repository·runtime service
- `UI`: 실제 제품 client·React 사용자 흐름
- `TEST`: 현재 실행 가능한 단위·통합·E2E 검증
- `EXT`: 실제 모델, 원격 staging, Pi scheduler, provider 장애 주입 등 로컬 저장소 밖의 gate

`의존성` 열은 같은 원장의 `BP-` 접두사를 생략한다(예: `S01`은 `BP-S01`).

상태는 `충족`, `부분`, `미구현`, `비목표 유지`, `문서 대기`, `외부 미검증`만 사용한다. 파일이나 문구의 존재만으로 완료로 보지 않고 현재 코드 또는 실행된 test의 직접 증거가 없으면 완료하지 않는다. simulator 결과는 `TEST`일 뿐 `EXT` 증거가 아니다.

§§2~7의 55개 행이 각 canonical ID의 **현재 상태를 한 번씩만** 정의한다. §9 이후의 독립 검수 기록에서 보이는 이전 상태·REJECT·당시 판정은 연대기이며 현재 matrix를 중복 정의하거나 덮어쓰지 않는다.

- V01-R1 ACCEPT: `task_bf1edfa59156`. BP-S01/S02/S03/S06의 explicit compatibility-primary, 불변 schedule version, trigger별 due state, six-schedule/two-IANA-zone API·UI·DB 계약을 기준선으로 채택한다.

## 2. 제품 계약과 범용 커널

| ID | 출처 | 중복 제거된 요구사항 | 의존성 | 권위 표면 | 상태 | 현재 직접 증거 | 남은 재작업 사유 |
|---|---|---|---|---|---|---|---|
| BP-C01 | §2.1-1, §6.5, §7.3-2 | 사용자가 자동화 프롬프트를 작성·수정하고 모든 변경을 불변 `PromptVersion`으로 보존한다. | — | T/DB/API/UI/TEST | 충족 | 기존 application CAS·restore-as-new·UI history에 더해 epoch forward `1100_prompt_version_governance.sql`이 direct UPDATE를 거절하고 exact owner/workspace/revision/name-digest의 approved erasure authorization에서만 DELETE를 허용한다. authorization은 append-only이고 `approved → consumed` 한 번만 가능하며 `lib/server/dataLifecycle.ts`는 preview guard, authorization·operation event·history delete·consume·automation delete를 한 D1 batch에 묶는다. runtime legacy claim은 PromptVersion creator를 더 이상 UPDATE하지 않는다. `tests/prompt-version-governance.test.mjs`, `tests/automation-erasure-guard.test.ts`, `tests/prompt-version-cas.test.ts`가 direct tamper, stale/cross-owner, rollback, concurrency, append/restore와 pinned history를 고정하며 REVIEW-1100-C01이 이 로컬 closure를 ACCEPT했다. | canonical C01의 로컬 T/DB/API/UI/TEST 계약은 충족이다. 실제 DB별 epoch inspect/plan/apply와 binding cutover는 이 상태의 구성요소가 아니며 별도 운영 승인 gate다. 이전 application-only `부분` 판정의 연대기는 §55, DB closure는 §64다. |
| BP-C02 | §2.1-9, §6.1, §8.2-7, §8.2 마지막 문단, §13 본문 | `Automation`은 목적·프롬프트·도메인 계약·공유 메모리의 경계이고 Generic, User-defined, Predefined가 같은 scheduler/memory/evidence/prompt/result/approval runtime을 사용한다. | C01 | T/DB/API/TEST | 충족 | T `types/domain.ts:65`, `types/domain.ts:165`; API `lib/domainRegistry.ts`, `lib/server/executionService.ts`; TEST `tests/memory-kernel.test.ts:43,69,89`, `tests/api-integration.test.mjs:716` | 새 Portfolio/IT 기능도 이 경계를 유지해야 함. |
| BP-C03 | §2.2-3, §6.1(181,209), §6.4(264), §7.5(375), §8.2 마지막 문단, §9.1 마지막 bullet, §9.2(449), §13 | 코어 코드·타입·DB·schedule API/UI가 금융·시장·뉴스 의미를 해석하거나 전용 테이블·enum·조건문을 두지 않는다. | C02 | T/DB/API/UI/TEST | 충족 | 범용 UI 계약과 renderer는 `types/domain.ts`, `lib/memoryUiSchema.ts`, `components/MemorySchemaRenderer.tsx`; trusted 업무 구현은 `lib/domainPacks/portfolioTracker.ts`와 immutable historical `lib/domainPacks/portfolioTrackerV1.ts`에만 격리했다. 실행 가능한 allowlist scan `tests/core-domain-boundary.test.mjs`를 `npm run test:unit`에 연결했고 core renderer·server·schema·shared types의 금지 업무 키워드와 조건분기를 0건으로 검증했다. V05-R5 독립 감사도 실행형 boundary 1/1과 별도 업무 단어 scan 0건을 재현했다. | V05-R5 독립 ACCEPT로 승격했다. 이후 core 표면을 추가할 때 allowlist와 금지어를 함께 갱신해야 하며 trusted Pack 등록 경계를 core 업무 분기로 오인하지 않는다. |
| BP-C04 | §2.2-4, §6.4(264), §6.6 마지막 bullet | User-defined Domain은 등록된 adapter와 선언형 schema·validation·quality rule만 선택하며 임의 서버 코드나 표현식을 실행하지 않는다. | C02, E01 | T/API/TEST | 충족 | `DeclarativeValidationRule`·`DeclarativeFeedbackMapping`과 code-free allowlist template에 더해 JSON-only `DeclarativePublicationPolicy`를 generic evaluator가 실행한다. historical restore R1은 custom policy와 저장 digest/evaluator를 exact 재구성하고 설치된 exact Pack pipeline을 preview 전에 검증한다. epoch-0001 `1101`은 policy/pipeline/Pack/validator와 parent parity를 결박하고, epoch-0002 `1200_domain_publication_evaluator_authority.sql`은 installed Pack에서 서버가 만든 exact nullable evaluator authority를 immutable DomainDefinition과 current RunIntent에 독립 결박한다. historical authority NULL은 backfill 없이 `legacy_unverified`다. | REVIEW-1101-EVALUATOR-R1이 fresh·legacy·prior-current→1200 수렴과 current promotion 거절을 ACCEPT해 로컬 canonical 상태는 `충족`이다. 임의 DB 적용·binding 전환 승인이 아니라 저장소 구현 판정이며 상세 근거는 §46·§64·§66이다. |
| BP-C05 | §2.1-5~6, §2.2-5, §6.1 diagram, §6.3(248), §8.1(400-404), §9.2 memory API, §11.2-3~5 | 앱의 모든 메모리 변경은 서버가 before/after·prompt impact를 가진 영속 proposal로 미리 보고 사용자의 명시적 승인 후에만 새 snapshot을 만들며, append-only `MemoryRecordEvent`·`UserUpdate`·연결 행의 추가 전용 감사 이력을 편의를 위해 제거하지 않는다. | C02 | T/DB/API/UI/TEST | 충족 | T `MemoryMutationProposal`·human diff in `types/domain.ts`; DB `memory_record_events`와 `user_update_memory_record_events` in `db/schema.ts`; API `lib/server/memoryKernelRepository.ts`는 buy 2의 두 operation을 단일 pending proposal로 저장하고 승인 batch에서 MemorySnapshot v2·record events·user update links를 함께 INSERT한다. TEST `tests/api-integration.test.mjs`는 cancel·reject 시 memory 불변, approve 시 v2 quantity 7과 append-only links/events를 직접 조회한다. | 기존 독립 승인된 generic 계약과 V05 Portfolio 복수-operation 확대분을 V05-R5 독립 감사에서 함께 재승인했다. event/link UPDATE·DELETE 금지 회귀를 계속 유지한다. |
| BP-C06 | §2.1-4, §2.1-7, §6.1 diagram, §6.2(226), §8.1(397-410), §10 P0-1 완료 기준, §11.2-2,6~7 | 같은 자동화의 trigger는 승인된 같은 Prompt·Memory를 쓰고, RunIntent 생성 시 고정한 버전은 이후 승인과 무관하게 불변이며 승인 후 생성한 실행부터 새 버전을 사용한다. | C05, S01, S05 | T/DB/API/TEST | 충족 | 기존 pinned intent/checkpoint DB 계약에 더해 `lib/domainRegistry.ts`가 Pack의 id·version·contractVersion·implementationDigest 전체를 exact resolve하며 `lib/server/executionService.ts`, `lib/server/inputAdapters.ts`, `lib/promptCompiler.ts`, `lib/server/memoryKernelRepository.ts`가 non-legacy historical ref를 전달한다. `tests/api-integration.test.mjs`는 승인 전 queued v1 intents를 승인 뒤 consume해 v1·quantity 5로 실행하고 다음 occurrence를 v2·quantity 7로 실행하며 prompt, checkpoint, replay bytes를 검증한다. | BP-C06 기존 수직 단위와 V05 exact Pack 확대분을 V05-R5 독립 감사에서 재승인했다. 로컬 simulator는 실모델·원격 staging gate를 대체하지 않는다. |
| BP-C07 | §2.1-8, §6.6, §7.4 report/evidence bullets, §10 P0-4 | 결과를 데이터 기준 시각, 신뢰 근거, trigger label, Prompt·Memory·Evidence 버전과 함께 불변 `ResultArtifact`로 보관·조회한다. | C06, E03, E07, U07 | T/DB/API/UI/TEST | 충족 | exact artifact read는 selected run의 checkpoint·trigger definition/version·scheduledFor/context, Prompt/Memory/Evidence, compiler base/resolved/derivation fingerprint와 publication pipeline/policy/decision을 재검증해 투영한다 `lib/compilerLineage.ts`, `lib/server/executionService.ts`, `types/automation.ts`. `components/ResultWorkspace.tsx`는 success와 data-insufficient 모두 같은 bounded provenance panel을 표시한다. fixed reviewer R2는 API/history 21/21, compiler/UI 23/23, result 17/17과 compiler-lineage integration 1/1, type/lint/diff를 ACCEPT했다. | current artifact의 partial/all-absent·checkpoint/run/trigger/compiler 불일치는 409로 닫히고 all-absent 호환은 `legacy_unverified`에만 허용된다. direct privileged INSERT/DELETE, 실제 DB별 epoch cutover와 외부 gate는 별도 nonclaim이다. |
| BP-C08 | §2.2-1~2, §6.3(248) | 증권 계좌·주문 시스템 자동 연동 및 모델 제안의 자동 매매 주문 전환을 하지 않는다. | C03 | API/UI/TEST | 비목표 유지 | 저장소 route·client·schema에 broker/order execution 경로가 없고 Portfolio Pack은 memory proposal만 생성 `lib/domainPacks/portfolioTracker.ts:119-146` | 이후 금융 Pack에도 주문 side effect를 추가하지 않도록 유지. |

## 3. 복수 schedule trigger와 실행 lineage

| ID | 출처 | 중복 제거된 요구사항 | 의존성 | 권위 표면 | 상태 | 현재 직접 증거 | 남은 재작업 사유 |
|---|---|---|---|---|---|---|---|
| BP-S01 | §2.1-2, §6.1, §7.3-3, §8.2-2, §9.1-1, §9.2 trigger/create bullets, §10 P0-1, §11.2-1, §11.3-1, §13-1 | 한 자동화에 하나 이상의 schedule trigger를 생성·조회·수정하고 `automation_triggers`가 trigger identity, enabled, active version, trigger별 `nextRunAt`, optimistic `revision`을 관리하는 기준 모델로 승격한다. | C02 | T/DB/API/UI/TEST | 충족 | V01-R1 ACCEPT `task_bf1edfa59156`; T/DB identity·activeVersionId·trigger nextRunAt·revision `types/platform.ts`, `db/schema.ts`; API/UI create/list/append-edit `lib/server/platformRepository.ts`, `components/CreateScheduleDialog.tsx`, `components/AutomationLab.tsx`; TEST six schedules/two IANA zones, stale revision, mobile/keyboard E2E. | V01 계약을 canonical source로 유지하며 Pi timer/heartbeat는 BP-S07의 별도 범위다. |
| BP-S02 | §6.2 bullet 1·8, §9.1-2, §10 P0-1 | `ScheduleTriggerDefinitionVersion`에 불변 version ID, previous version, creator, createdAt, changeReason를 보존하고 활성 version을 trigger identity가 가리킨다. | S01, O01 | T/DB/API/TEST | 충족 | V01-R1 0008 `schedule_trigger_definition_versions`, immutable update trigger, active pointer integrity; PATCH append/CAS `lib/server/platformRepository.ts`; v1/v2 and direct invalid-pointer tests. | 후속 migration은 0008을 수정하지 않고 forward-only로 유지한다. |
| BP-S03 | §2.1-3, §6.1 examples, §6.2 bullets 2~7, §7.3-6 | 각 trigger는 표시 이름, 반복 규칙·요일, 실행 시간, IANA timezone, 휴일·missed-run 정책, 선언형 `contextVariables`, 선택적 `calendarRef`를 가진다. | S01, S02 | T/DB/API/UI/TEST | 충족 | V01-R1 type/DB/API/UI 계약 `types/schedule.ts`, `types/platform.ts`, 0008, trigger routes; TEST timezone/DST, six contextVariables, generic detail authoring preservation, mobile/keyboard regression. | 선택 `calendarRef`의 exact provider 계산은 2026-07-30 BP-S04 fixed-reviewer ACCEPT로 로컬 승인됐고, live calendar/network는 BP-O02/O03의 별도 외부 gate다. |
| BP-S04 | §6.2(224), §7.3(346), §10 P1 금융 Pack, §11.1-1 | versioned calendar provider registry를 두고 Pack/provider가 휴장·조기 폐장을 계산하며 코어는 provider 결과만 사용한다. provider 부재 시 generic weekday·사용자 휴일 규칙으로 fallback한다. | S03, C03 | T/API/UI/TEST | 충족 | exact `CalendarProviderRef`와 Pack-owned registry `types/schedule.ts`, `lib/calendarProviderRegistry.ts`; Portfolio 2.6 XKRX/XNYS session providers `lib/domainPacks/portfolioCalendarV26.ts`; generic occurrence compiler와 fallback `lib/schedule.ts`; 선언형 선택 UI/API `components/CalendarProviderSelect.tsx`, `app/api/calendar-providers/route.ts`; fixed reviewer `/root/runtime_audit`가 authority 2/2, schedule·rollback 11/11, source mutation/no-env-bypass 21/21 거절과 core boundary 1/1을 2026-07-30 독립 승인했다. | 로컬 registry·Pack/provider·휴장/조기폐장·fallback 계약은 독립 승인됐다. 실제 거래소 live calendar 수집, 원격 staging과 외부 provider 장애 gate는 BP-O02/O03의 별도 외부 미검증 범위다. |
| BP-S05 | §6.2(226), §9.1-3~4, §10 P0-1, §11.1-2, §11.2-8 | dispatcher는 trigger due index를 조회하고 `triggerVersionId + scheduledFor`를 idempotency key로 사용하며 RunIntent·Checkpoint에 정확한 trigger/version/variables와 quality/evidence ref를 고정한다. | S01~S03, E09 | T/DB/API/TEST | 충족 | T deterministic key/missed/eligibility `lib/executionReliability.ts`; DB 0010은 새 schedule intent의 active version exact-match와 scheduled run/checkpoint exact non-null lineage를 강제; API due query는 enabled schedule만 선택하고 0011 nullable projection 위에서 primary disable/re-enable을 canonical·legacy nextRunAt과 단일 audit로 원자 처리 `lib/server/executionService.ts`, `lib/server/platformRepository.ts`; TEST 55 synthetic disabled fixtures + API-disabled trigger 1개 = 총 56개, enabled occurrence 1 intent/run, stale CAS 무변경, cross/NULL pointer direct D1 거절; 독립 ACCEPT `msg_76374d4d41fa`. | BP-S05 수직 단위는 독립 승인됐다. EvidenceAdapterRegistry는 BP-E01, calendar provider 로컬 계약은 BP-S04에서 각각 승인됐고 Pi wall-clock timer/heartbeat와 live provider는 BP-S07/BP-O03/O04의 별도 외부 범위다. |
| BP-S06 | §9.1-5, §10 P0-1 backfill | 기존 `automations.schedule_*`, `time`, `next_run_at`을 초기 schedule trigger로 backfill하고 호환 projection으로만 유지하며 즉시 DROP하지 않는다. | S01, S02, O01 | DB/API/TEST | 충족 | V01-R1 0008은 legacy schedule마다 immutable v1과 explicit primary를 backfill하고 legacy columns를 유지; create/PATCH/dispatcher는 primary만 같은 D1 batch에서 projection 동기화; direct D1 tests cover identical timestamps/random IDs and nextRunAt projection. | legacy columns의 제거는 별도 호환 종료 migration 전까지 금지한다. |
| BP-S07 | §10 P0-1 마지막 bullet, §12 OPERATIONS | self-host/Pi scheduler timer·driver와 tick heartbeat를 저장소의 배포 자산·관측·검증에 포함한다. | S05 | T/API/TEST | 충족 | strict-secret tick·heartbeat endpoint `app/internal/scheduler/{tick,heartbeat}/route.ts`, Cloudflare/self-host 공통 `observedSchedulerTick`→`schedulerTick(scheduledAt)` runtime `worker/index.ts`, `lib/server/executionService.ts`, exact scheduledAt/runtime/driver/count 응답 결속과 overlap/idempotency `scripts/self-host-scheduler-tick.mjs`, `deploy/systemd/schedio-scheduler.{service,timer}`, `lib/executionReliability.ts`, append-only bounded heartbeat observation·원 실행 오류 보존 `lib/schedulerHeartbeat.ts`, `lib/server/schedulerTickRepository.ts`; fixed reviewer R1 ACCEPT 16+5/type/lint/diff. | 저장소 내부 timer·driver·API·heartbeat local vertical slice만 승인했다. 실제 Pi 설치·활성화, 장시간 heartbeat, 실제 예정 occurrence와 remote D1/R2 증거는 BP-O04 외부 미검증으로 유지한다. |

## 4. Portfolio 메모리 세로 흐름

| ID | 출처 | 중복 제거된 요구사항 | 의존성 | 권위 표면 | 상태 | 현재 직접 증거 | 남은 재작업 사유 |
|---|---|---|---|---|---|---|---|
| BP-M01 | §6.3(230-238), §10 P0-3-1 | Portfolio Pack이 범용 `MemoryRecord` 안에 `position(symbol, market, quantity, averageCost, currency, accountLabel?)`과 `transaction(symbol, side, quantity, price, fees, executedAt)` schema를 제공한다. | C02, C03 | T/API/TEST | 충족 | trusted `lib/domainPacks/portfolioTracker.ts` v2는 position과 transaction의 완전한 JSON Schema, finite·positive·nonnegative bound, optional accountLabel을 선언한다. `tests/memory-kernel.test.ts`는 두 record type, currency·market·fees, fractional values, nonfinite 거절을 검증하고 historical `lib/domainPacks/portfolioTrackerV1.ts`는 기존 digest 아래 불변으로 분리했다. | V05-R5 독립 감사에서 exact historical Pack, schema 경계와 전체 회귀를 재검증해 승격했다. |
| BP-M02 | §6.3(240-246), §8.1, §10 P0-3-2·4, §11.1-3, §11.2-3·5~7 | `buy 2`가 한 proposal에서 transaction 생성, position 5→7 patch, averageCost 재계산을 결정적으로 수행하며 sell 음수 수량을 거부한다. | M01, C05 | T/API/TEST | 충족 | `lib/domainPacks/portfolioTracker.ts` v2는 6-decimal scaled BigInt와 half-up rounding으로 fees를 한 번 포함한 weighted average를 계산하고 정규화된 exact identity 중복을 거절하며 transaction create와 position patch를 한 결과로 반환한다. `tests/memory-kernel.test.ts`는 5+2=7, fractional fee, sell·exact-sell, oversell·negative·nonfinite·duplicate 거절을, `tests/api-integration.test.mjs`는 단일 pending proposal의 두 operation과 승인 원자성을 검증한다. | V05-R5 독립 감사에서 결정성·D1·승인 원자성과 전체 회귀를 재검증해 승격했다. 자동 brokerage/order execution은 계속 비목표다. |
| BP-M03 | §6.3(248), §7.5, §10 P0-3-3, §11.3-2 | 앱에서 현재 position을 사람이 읽는 form/table로 보고 quantity를 5→7로 직접 수정하거나 매수·매도 입력을 할 수 있다. | M01, U05 | T/API/UI/TEST | 충족 | Pack의 JSON-only `memoryUiSchema`를 core `components/MemorySchemaRenderer.tsx`가 id·record type·field-name 분기 없이 현재 position table, direct quantity edit, buy/sell action form으로 해석한다. raw JSON은 advanced disclosure에만 있고 `tests/e2e/dashboard.spec.ts`가 desktop/mobile human table, direct edit cancel, buy cancel·approve, named keyboard-focusable table region과 no-overflow·axe를 검증한다. | V05-R5 독립 감사에서 desktop/mobile 2/2와 full E2E 13/13을 재현해 승격했다. narrow layout과 접근성 회귀를 full E2E에서 계속 유지한다. |
| BP-M04 | §6.3(248), §7.5(368-372), §8.1(400-410), §10 P0-3-4, §11.2-4~7, §11.3-3 | Portfolio 변경 미리보기가 before/after, 평균단가 영향, 다음 미고정 실행의 prompt 영향과 적용 시작 run을 표시하고 승인 후 Memory v2·다음 실행에 반영하며 과거 run은 불변이다. | C05, C06, M02, M03 | DB/API/UI/TEST | 충족 | `lib/memoryUiSchema.ts`와 proposal UI는 human before→after, averageCost·prompt impact, target Memory vNext와 이미 pinned intent는 vN이라는 generic application boundary를 표시한다. `tests/api-integration.test.mjs`는 completed manual feedback source, 승인 전 queued v1 intents, cancel/reject 무변경, v2 승인, old consume v1·5, next occurrence v2·7, replay 불변을 검증하고 E2E는 동일 preview·cancel·approve·lineage를 검증한다. | V05-R5 독립 감사에서 clean integration과 desktop/mobile lineage를 재현해 승격했다. 알 수 없는 실제 run ID를 UI가 꾸며내지 않는 계약을 유지한다. |

## 5. Evidence, 프롬프트, 결과 품질

| ID | 출처 | 중복 제거된 요구사항 | 의존성 | 권위 표면 | 상태 | 현재 직접 증거 | 남은 재작업 사유 |
|---|---|---|---|---|---|---|---|
| BP-E01 | §6.4(252-262), §10 P0-2-1, §13-2 | 고정 `runtime_variables \| public_http` 분기를 versioned `EvidenceAdapterRegistry`로 교체하고 descriptor에 id, version, implementationDigest, configSchema, outputSchema, trustPolicy를 둔다. | C02 | T/API/TEST | 충족 | T `EvidenceAdapterDescriptor`/exact `EvidenceAdapterRef`와 generic `defaultVersion` `types/domain.ts`; API trusted `(id, version)` registration·명시적 defaultVersion·list/resolve/collect와 config/output/invariant/ref fail-closed `lib/evidenceFabric.ts`, authenticated list `app/api/evidence-adapters/route.ts`; registration container·schema·trust·policy는 strict JSON plain data로 제한한다. handler/validator/dependency function은 표준 prototype, canonical primitive `name`/`length`, when-present paired canonical-null `arguments`/`caller`, 독립 canonical constructor-only `prototype`만 허용하며 ordinary와 재귀 pre-frozen descriptor 상태를 구분해 검증한다. `length=-0`은 canonical JSON의 `+0` 충돌을 막기 위해 등록 전에 거절하고, 허용된 string `name`과 `+0`/양의 정수 `length` identity는 digest input에 포함한다. custom/symbol/accessor/internal-slot state도 등록 전에 거절한다. 승인된 graph와 resolve/registrations/descriptor 반환은 frozen 또는 detached이며 source ref/digest/output을 외부 mutation에서 격리한다. TEST `tests/platform-features.test.ts`의 `-0` handler/validator/dependency/pre-frozen 음성, `+0` exact-ref 안정성, 표준-key Map/Set/Date/typed-view, 비정상 arguments/caller, metadata Map/Set/WeakMap/WeakSet/getter, original/handler/dependency/resolved/listed/descriptor 공격, ordinary/async/arrow/pre-frozen 양성, 제3 adapter, v2/v10 default, duplicate/unknown/schema/trust/source digest; `tests/evidence-registry-default-switch.integration.mjs`의 production service+D1 exact v2/v10 lineage와 same-evidence bytes, API integration 및 desktop/mobile keyboard E2E가 통과했다. | V03-R4 독립 ACCEPT `msg_4e1ca0c543f4`, `C:\Users\dlryt\AppData\Local\Temp\schedio-v03r4-audit-task_8712f6b62620.md`; BP-E01 registry 수직 단위는 승인됐다. lexical closure state는 trusted-code 경계이고 User-defined는 서버 함수를 등록할 수 없으며, BP-E04/E07/E09 publish·projection·quality gate와 외부 live provider 검증은 별도다. |
| BP-E02 | §6.4(264-270), §8.2-3, §10 P1 | User-defined는 등록 adapter를 선언형 설정으로만 선택하고 Predefined Pack은 신뢰 adapter와 기본 requirement를 묶되 core는 도메인 의미를 해석하지 않는다. | E01, C03, C04 | T/API/TEST | 충족 | current create/preview와 DomainDefinition edit·clone·restore-as-new는 제공된 requirement마다 명시적 registered `adapterVersion`을 요구하고 exact id/version의 config·trust 계약을 persistence 전에 같은 registry로 검증한다 `lib/server/validation.ts`, `lib/server/memoryKernelRepository.ts`, `lib/evidenceFabric.ts`. 인증 descriptor와 UI helper도 exact version을 authoring JSON에 넣는다. Predefined descriptor와 새 Definition은 immutable Pack 원본의 version omission을 current v2 exact ref로 materialize하되 Pack bytes/digest는 바꾸지 않는다 `lib/domainRegistry.ts`. Registry의 current authoring default와 immutable first legacy default가 분리되어 이미 저장된 version 없는 active definition의 read/new run/replay는 v1을 유지한다. reviewed historical native/tsx digest alias는 exact id/version/source authority 검증 후 원래 ref 그대로 보존하고 forged digest는 거절한다. 같은 id/version 재등록은 거절되고 RunIntent/Snapshot/Checkpoint는 exact implementation digest를 고정한다. | fixed reviewer가 focused `6+4+4+1`과 diff를 확인해 로컬 T/API/TEST를 ACCEPT했다. legacy restore-as-new의 version 누락은 자동 보정하지 않고 fail closed한다. User-defined 서버 코드 실행, core 업무 도메인 분기, DB·migration 변경은 없으며 integration, live provider/model, E2E, build, fresh D1, staging/Pi는 실행·승인하지 않았다. |
| BP-E03 | §6.4(272), §7.4 evidence bullet, §10 P0-2-4 | 각 EvidenceItem이 adapter ref, query/source, publisher, publishedAt, capturedAt, content hash, trust tier, freshness를 보존하고 redirect·size·timeout·private-network 보안 경계를 유지한다. | E01 | T/API/UI/TEST | 충족 | 기존 v1 registration·handler·schema·실행 의미를 수정하지 않고 loader-independent reviewed authority를 추가했다 `lib/evidenceFabric.ts`. 새 ref는 tsx/native에서 같은 canonical digest를 발급하고, 검토된 과거 loader whole-digest alias는 source authority와 exact tuple을 검증한 뒤 RunIntent가 요구한 ref 그대로 item·coverage에 보존한다. 위조·미검토 source/authority/digest는 fail closed한다. current `runtime_variables@...-v2`와 `public_http@...-v2`는 `publisher`·`publishedAt` key를 `string \| null`로 명시하고 synthetic `user/runtime`·hostname publisher fallback을 제거한다. runtime null은 publication N/A, HTTP null은 unavailable이며 `sourceType`과 UI가 둘을 구분한다 `types/domain.ts`, `lib/resultIntegrity.ts`, `components/ResultWorkspace.tsx`. Pack provider/RSS는 검토된 실제 publisher·publishedAt을 exact 보존한다. successful item은 exact adapter ref·query/sourceRef·capturedAt·contentHash·trustTier·freshness·fetchStatus를 가지며 current failed/missing은 bounded stable `errorCode` 없이 통과하지 못한다. HTTP v2는 credential·port·literal private 주소·manual redirect·timeout 경계를 유지하고 content-length 유무와 무관하게 256 KiB bounded stream을 초과하는 즉시 body를 cancel한다. 기존 immutable EvidenceSnapshot JSON, RunIntent/Checkpoint equality와 same-evidence exact bytes를 재사용해 DB/migration은 없다. TEST `tests/evidence-provenance.test.ts`, `tests/platform-features.test.ts`, `tests/result-integrity.test.ts`. | R1 fixed reviewer는 native provenance 6/6, tsx provenance 6/6, narrow platform+result 39/39, typecheck, targeted lint와 diff check를 확인해 로컬 T/API/UI/TEST를 ACCEPT했다. DNS resolution/rebinding, 검토되지 않은 제3 loader serialization, live provider/model, integration·E2E·build·fresh D1·staging·Pi와 publisher 문자열의 실제 세계 진위는 nonclaim이다. 제3 loader는 승인되지 않은 source variant로 fail closed한다. BP-E02와 다른 canonical 상태는 승격하지 않는다. |
| BP-E04 | §6.4(274), §10 P0-2-2~3, §11.1-4, §11.2-9, §11.3-5 | named required evidence 누락·stale·adapter mismatch를 quality policy에 따라 모델 호출 전에 실패시키거나 “데이터 부족” 전용 결과로만 수렴시킨다. | E01~E03, E09 | T/DB/API/UI/TEST | 충족 | T `EvidenceQualityPolicy`/exact ref/immutable decision `types/domain.ts`, generic validation·digest·missing/failed/stale/unknown/mismatch evaluator와 fail precedence `lib/evidenceQuality.ts`; DB 0012의 policy/ref/decision lineage 위에 forward-only 0013이 DomainDefinition별 trusted policy digest/evaluator를 저장하고 새 RunIntent ref·decision의 exact 일치를 강제하며, safe default만 backfill하고 unsupported custom legacy row는 untrusted로 남긴다; API `lib/server/executionService.ts`는 pinned historical policy·requirements·adapter refs·evidence로 complete decision을 파생 행 생성 전에 재계산해 저장 decision과 exact 비교하고, 불일치를 안정된 오류와 단일 audit로 격리한다. fail·data_insufficient는 모델 호출 전에 종료하며 pass만 기존 model/validator 경로로 진행하고 same-evidence source ref·decision·evidence bytes를 유지한다. UI `components/ResultWorkspace.tsx`는 selected fail/data_insufficient run에서 과거 정상 artifact fallback을 차단한다. TEST focused/full unit, 세 방향 decision 위변조·exact clone·replay·refresh·upgrade/untrusted/forged identity clean integration, desktop/mobile fail/data-insufficient axe E2E를 검증한다. | V04-R2 독립 ACCEPT `msg_1b987fa3a1bd`, `C:\Users\dlryt\AppData\Local\Temp\schedio-v04r2-independent-audit.md`; BP-E04 required-evidence pre-model gate 수직 단위는 승인됐다. BP-E07 source projection, BP-E09 citation/risk publish 조건과 live-model/remote staging/Pi/provider-fault는 별도 미완료·외부 미검증이다. |
| BP-E05 | §6.4(274), §10 P0-2 완료 기준, §11.2-9 | 금융 Pack은 시장 근거 없는 구체적 매수·매도 제안, IT 흐름은 출처 없는 뉴스 결과를 정상 성공으로 게시하지 않는다. | E04, P01, P02 | T/API/TEST/EXT | 부분 | generic schema/citation/선언형 risk 평가 뒤 exact Portfolio 2.6과 IT Trend evaluator가 실행된다. IT collector는 Top 5가 채워져도 실패 feed item을 보존해 observation `partial`, quality/publication `data_insufficient`로 만든다. execution·delivery는 persisted run `succeeded`와 exact `publicationDecision.outcome=pass`가 모두 있어야 proposal/delivery side effect를 허용한다. fixed reviewer R1 focused 47/47, boundary, type/lint/diff ACCEPT. | 저장소의 Portfolio·IT fail-closed 로컬 T/API/TEST는 승인됐다. 실제 live provider/model의 missing·rate-limit·stale·partial 음성 staging과 Pi/remote evidence는 실행되지 않았으므로 `EXT`를 포함한 canonical 상태는 `부분`이다. |
| BP-E06 | §6.5 전체, §8.2-7, §11.2-6 | compile 순서를 안전·근거 지침 → 사용자 PromptVersion → Domain/Pack fragment → approved MemorySnapshot → EvidenceSnapshot → trigger label/contextVariables → 이전 실행 요약 → ResultEnvelope/domain report로 고정하고 evidence text를 명령이 아닌 data로 격리한다. | C01, C06, E03 | T/API/TEST | 충족 | `schedio-prompt-compiler-v3.1`은 정확한 8개 block을 고정하고 첫 block과 마지막 reminder에서 서버 소유 safety·provenance·citation·schema·risk 규칙의 대체를 금지한다. 사용자·domain instruction은 `USER>`·`OUTPUT>`·`DOMAIN>`으로 quote하고 memory/evidence/trigger/previous-run은 bounded canonical `DATA_JSON`으로만 직렬화한다. Evidence DATA는 exact adapter id/version/implementationDigest와 source/provenance 상태를 포함한다. serializer는 accessor 실행 없이 unsafe prototype/property/symbol, non-JSON, cycle, 잘못된 Unicode와 depth/node/item/key/string/byte budget을 fail closed하며 Unicode code-point key order로 결정적 bytes를 만든다. create preview의 base contract/fingerprint는 runtime의 exact Prompt·Memory·Evidence·trigger IDs/context/scheduledFor/previous artifact로 resolved contract/fingerprint와 derivation을 만들고 compiled bytes와 lineage를 RunIntent/Run/Checkpoint에 고정한다. focused compiler 14/14 + preview 계약 5/5와 diff check를 fixed reviewer가 확인했다. | 로컬 T/API/TEST 완료 기준만 충족한다. legacy v2/v3 run의 stored compiled bytes compatibility와 replay override 경로는 current v3.1 exact-contract 보증이 아니다. integration·build·E2E·fresh D1·live provider/model·staging·Pi는 실행·승인하지 않았다. 상세 연대기는 §54다. |
| BP-E07 | §6.6 bullets 1, §10 P0-2-4, §10 P0-4-2, §11.1-5, §11.2-10 | `SourceItem.evidenceId`를 필수로 하고 URL·publisher·publishedAt은 서버가 고정 EvidenceSnapshot에서 투영·교차 검증한다. | E03 | T/API/UI/TEST | 충족 | model source 입력은 `id/evidenceId/title`만 권위로 받고 `lib/resultIntegrity.ts`가 exact pinned EvidenceSnapshot에서 URL·publisher·publishedAt·capturedAt·freshness·trust·sourceRef·contentHash를 서버 전용 투영한다. duplicate source/evidence ID, unknown·unavailable evidence, claim-source 누락, 임의 provenance field/값은 fail closed한다. `lib/server/executionService.ts`는 projection→trusted publication evaluation→artifact persist 순서를 유지하고 `lib/resultSchema.ts`, `components/ResultWorkspace.tsx`는 current verified source와 historical `legacy_unverified`를 구분한다. fixed reviewer focused 17/17 + duplicate source ID·duplicate selected evidenceId 직접 probe 2개 ACCEPT; ordering과 current/legacy read는 static source inspection. | stale 허용·threshold는 BP-E09, 실제 publisher 진위는 BP-E03/provider 권위다. privileged direct DB INSERT/tamper, live provider/model, integration/browser, fresh D1, staging/Pi는 이번 로컬 승인 범위가 아니다. |
| BP-E08 | §6.6 bullet 2, §11.1-6 | claim 0건은 citation 100%가 아니라 “검증할 claim 없음”으로 표현한다. | E09 | T/API/UI/TEST | 충족 | `ReportValidationSummary`는 `measured \| not_applicable \| legacy_numeric`과 nullable coverage·claim counts를 사용하고, `evaluateResult`는 claim 0건을 `not_applicable`·`null`·0/0으로 만든다. Evaluation fixture JSON은 state/coverage/count를 보존하며 aggregate는 유효한 `measured`만 분모에 포함하고 measured/N/A/legacy/invalid 건수와 nullable coverage·drift를 반환한다. current summary는 coverage·count 불변식을 검증하고 bounded historical numeric만 visibly legacy로 읽는다. result schema/integrity는 duplicate claim ID를 거절하고 stale 목록은 cited/selected evidence로 제한한다. UI는 “검증할 claim 없음”과 claim 수가 보존되지 않은 과거 수치를 구분한다. | fixed reviewer가 focused pure 23/23, component 7/7, filtered platform/publication 2/2, typecheck, targeted lint와 diff check를 확인해 로컬 T/API/UI/TEST 범위를 ACCEPT했다. DB/migration은 없으며 minimum-claim 게시 규칙, stale 일괄 차단, BP-E07 policy-coupled freshness, integration/full test/fresh D1/live gate는 별도 nonclaim이다. |
| BP-E09 | §6.6 bullets 3~4, §9.1-4, §10 P0-2-5, §11.1-6 | DomainDefinition/Pack이 versioned quality policy를 제공하고 schema, required evidence, minimum citation, allowed stale, required risk block을 게시 조건으로 평가하며 exact ref를 checkpoint에 고정한다. | E03, E04 | T/DB/API/TEST | 충족 | DomainDefinition/Pack의 `EvidenceQualityPolicy` ref와 decision은 EvidenceSnapshot·RunIntent·ExecutionRun·Checkpoint에 고정되고 generic evaluator는 schema/evidence/citation/stale/risk 조건을 E07 source projection·E05 pass-only side effect와 결합한다. epoch-0001 `1101`은 exact declarative policy와 structured pipeline ref를 current RunIntent의 DomainDefinition/Pack/validator에 결박하고 Run·EvidenceSnapshot·Checkpoint까지 동일 parent lineage를 DB INSERT에서 강제한다. epoch-0002 `1200`은 그 pipeline의 nullable Pack evaluator를 서버 소유 DomainDefinition authority와 다시 비교한다. | REVIEW-1101-EVALUATOR-R1이 fresh/legacy와 epoch-0001-current predecessor 경로의 동일 1200 current state를 승인해 로컬 T/DB/API/TEST는 `충족`이다. live provider/model 품질은 E05/E11/P01/P02와 O02/O03의 EXT gate로 계속 분리한다. |
| BP-E10 | §6.6 bullets 5~6, §10 P1 | Predefined Pack evaluator를 generic evaluator 뒤에 실행하고 정확한 version/digest를 고정하며 User-defined는 선언형 validation/quality rule만 사용한다. | E09, C04 | T/DB/API/TEST | 충족 | `lib/publicationEvaluator.ts`는 generic·선언형 policy 평가 뒤 exact trusted Pack evaluator를 실행하고 더 엄격한 결과만 합성한다. application은 policy ref, exact Pack ref와 generic/Pack evaluator ref/version/digest를 가진 canonical `PublicationPipelineRef`를 만든다. epoch-0001 `1101`의 lineage guard에 더해 epoch-0002 `1200`은 evaluator가 없는 Pack의 exact `null`까지 installed Pack registry 기반 immutable authority로 고정하고 missing/forged/null↔concrete 변조를 거절한다. | REVIEW-1101-EVALUATOR-R1이 predecessor-aware fresh/legacy/prior-current 수렴과 historical NULL의 `legacy_unverified` 보존을 ACCEPT해 로컬 T/DB/API/TEST는 `충족`이다. live Pack/provider/model EXT와 실제 DB cutover 승인은 별도다. |
| BP-E11 | §6.6(304-313), §8.2-4~6, §10 P0-4, §10 P1, §11.2-10 | Portfolio `domainData`는 기준 시각/session, memory/position 기준, 시장 변화·종목 영향·시나리오·risk·행동 전제/무효화 조건을, IT Trend는 Top 5별 출처·publishedAt·novelty·importance·이전 실행 변화를 구조화한다. | P01, P02, E07, E09 | T/API/TEST/EXT | 부분 | generic composition `types/automation.ts`, `lib/resultSchema.ts`; Portfolio 2.6은 reviewed 2.5 report contract를 exact base Pack으로 상속 `lib/domainPacks/portfolioTrackerV26Authority.ts`; IT 구조화 계약과 이전 artifact 비교는 `lib/domainPacks/itTrend.ts`; generic 표현은 `components/ReportDataRenderer.tsx`; unit coverage는 `tests/result-schema.test.ts`, `tests/report-projection.test.ts`, `tests/it-trend-pack.test.ts`에 있다. | 저장소의 구조화 계약은 존재하지만 실제 Model Gateway가 생성한 금융·IT report의 schema·citation·freshness 품질은 BP-O02 외부 미검증이므로 `부분`을 유지한다. |
| BP-E12 | §6.6(315), §7.4·§10 P0-4 | `domainData`를 숨기지 않고 schema-driven renderer 또는 trusted Pack renderer로 표시하며 과거 envelope는 compatibility renderer로 계속 읽는다. | E11, U07 | T/API/UI/TEST | 충족 | T/API `RunArtifactPayload.reportSchema`와 `getRunArtifact`가 exact selected run의 no-raw artifact에서 `domainData`·pinned report schema를 함께 반환한다. UI `ExactDomainDataPanel`·`ReportDataRenderer`는 ready인 같은 run payload만 schema-driven으로 표시하고 cross-run/current-envelope/non-ready에는 fallback하지 않는다. true legacy는 bounded generic unverified, malformed schema/ref graph는 warning을 가진 no-throw `invalid_fallback`이며 valid local refs, XSS escaping, global bounds, mobile·keyboard 계약을 보존한다. TEST `tests/report-projection.test.ts`, `tests/occurrence-components.test.tsx`, `tests/mobile-ux.test.ts`. | R1 fixed-reviewer가 최초 `title: 42` throw blocker를 닫고 26-case matrix + focused 53/53 + core/API 10/10과 typecheck·targeted lint·diff check를 승인했다. integration/E2E/build/fresh D1/live/Pi/remote/physical gate는 별도 nonclaim이다. |

## 6. 목표 UI/UX와 Predefined Pack

| ID | 출처 | 중복 제거된 요구사항 | 의존성 | 권위 표면 | 상태 | 현재 직접 증거 | 남은 재작업 사유 |
|---|---|---|---|---|---|---|---|
| BP-U01 | §7.1 | 전역 내비게이션을 `오늘 \| 리포트 \| 자동화 \| 승인·주의 작업`으로 구성하고 replay/webhook/delivery/evaluation은 자동화의 고급 영역으로 이동한다. | — | UI/TEST | 충족 | `PRODUCT_NAVIGATION`은 정확한 한국어 네 label과 stable `today/reports/automations/approvals` ID를 고정하고 `SchedioDashboard`가 `aria-current` 및 ArrowLeft/Right·Home·End keyboard 이동으로 렌더한다. replay/webhook/delivery/evaluation은 자동화 상세의 일곱 번째 `고급` 탭에서만 제공한다. fixed reviewer는 U01/U09 focused mobile contract 16/16, targeted lint와 diff check를 확인해 로컬 UI/TEST 범위를 ACCEPT했다. | 실제 browser에서의 route interaction·rendered placement·axe/overflow와 integration·staging·Pi·physical device는 이번 로컬 판정의 nonclaim이다. 상세 연대기는 §50이다. |
| BP-U02 | §7.2, §9.2 dashboard, §10 P1 occurrence UI | 오늘 화면은 running occurrence, 다음 timeline, 오늘 완료 report, pending approval, failed/missing/stale를 보여주고 목록 단위를 `RunIntent`/expected occurrence로 하며 한 자동화의 최근 완료와 다음 예정을 동시에 표시한다. | S01, S05, E04 | T/API/UI/TEST | 충족 | `GET /api/dashboard`의 bounded date-range occurrence payload와 `lib/occurrenceShell.ts`, `components/TodayOccurrencePanel.tsx`, `components/SchedioDashboard.tsx`가 running·next·completed·failed/missing/stale와 pending approval을 occurrence identity로 분리하고 같은 자동화의 완료·다음 occurrence를 함께 유지한다. non-expected pre-run/no-run 선택은 explicit `none`으로 고정돼 unrelated latest run/artifact/evidence/raw를 fetch·표시하지 않으며 expected occurrence와 proposal/memory 진입의 기존 default는 유지한다. Today와 Reports는 독립 range를 보존하고 전환·loading·failure 동안 이전 range occurrence를 숨긴다. polling은 active range, Today는 local-day 전환, Reports는 사용자가 고른 range 복원을 사용하며 request sequence·active request range·payload range를 O05 discovery observe보다 먼저 대조해 stale/cross-range payload를 차단한다. fixed reviewer는 R1 영향 검증 53/53 + component 2/2 + contract 14/14, typecheck, targeted lint와 diff check를 확인해 ACCEPT했다. | 로컬 T/API/UI/TEST 완료 기준만 충족한다. E2E·integration·build·fresh D1, 실제 scheduler/Pi, remote staging은 이번 승인 범위가 아니며 새 API·table·migration도 없다. 상세 연대기는 §45다. |
| BP-U03 | §7.3, §9.2 create preview, §11.3-1 | 생성 흐름이 목적/domain, 사용자 prompt/report, 복수 일정, 초기 memory, data/evidence requirements, trigger별 next run·compiled prompt·memory 최종 preview를 제공하고 Pack template은 generic trigger JSON으로 저장한다. | S01~S04, E02 | T/API/UI/TEST | 충족 | `CreateScheduleDialog`는 실제 DOM·legend·rail을 목적·domain template → 사용자 prompt·report → 복수 일정 → 초기 memory → data/evidence 확인 → 최종 preview의 정확한 6단계로 제공한다. optional `DomainPack.scheduleTemplates`는 registry가 bounded id/version·generic trigger JSON을 검증하고 canonical digest를 계산해 frozen registry snapshot과 detached descriptor로 투영한다. Portfolio/IT Pack이 core branch 없이 template을 선언하며 UI는 `structuredClone`한 generic `scheduleTriggers`만 draft에 적용하고 일반 편집에서 template 선택과 preview를 무효화한다. 기존 server-normalized preview/create parity는 trigger별 next run·compiled prompt, data/evidence 계약과 초기 MemorySnapshot을 최종 확인하고 승인된 compiler preview와 normalized schedule만 저장한다. focused 3/3 + 기존 preview 5/5, worker typecheck·targeted lint·diff check를 fixed reviewer가 확인했다. | local T/API/UI/TEST 완료 기준만 충족한다. template digest는 discovery-only drift 식별자이며 runtime 권한·Pack implementation digest가 아니다. browser E2E·integration·build·full test·fresh D1·live provider/model/scheduler·staging·Pi는 실행·승인하지 않았다. 상세 연대기는 §53이다. |
| BP-U04 | §7.4 | 자동화 상세를 `개요·최신 결과 \| 일정 \| 프롬프트 \| 메모리 \| 리포트·실행 이력 \| 근거 \| 고급`으로 구성하고 일정별 timeline·활성화·preview, memory human-first/pending/audit, report/evidence 세부를 제공한다. | S01, U05, U07, U08 | T/API/UI/TEST | 충족 | `AUTOMATION_DETAIL_SECTIONS`가 overview를 결과에 합친 정확한 7개 탭 순서를 고정한다. 일정 탭은 next-run timeline과 owner-scoped read-only `POST /api/automations/:id/triggers/preview`의 normalized draft를 명시적으로 저장하며 edit/late response를 무효화한다. Guard는 current-time projection·draft digest·operation·trigger/revision/enabled를 묶고 stale/malformed를 write 전 fail closed하며, 생성 INSERT가 최대 20개 조건과 version binding을 원자적으로 강제한다. 메모리는 current human view → quick action → pending proposal → audit → raw → Domain Studio 순서다. | R2 fixed-reviewer가 92/92 + component 6 + compiler 14와 typecheck·targeted lint·diff check를 승인했다. DB table/migration/core 업무 도메인 분기는 없으며 full integration/browser E2E/build/fresh D1/real Cloudflare/live gate는 별도 nonclaim이다. |
| BP-U05 | §7.4 memory bullet, §7.5(375), §13-3 | core React가 도메인 field를 조건문으로 해석하지 않고 JSON Schema + 선언형 UI schema/projector로 사람이 읽는 table/form을 제공하며 raw JSON은 고급에서만 노출한다. | C03, M01 | T/API/UI/TEST | 충족 | bounded JSON-only 계약·validator·fallback·projector는 `types/domain.ts`와 `lib/memoryUiSchema.ts`; versioned persistence와 predefined→user-defined copy는 `lib/server/memoryKernelRepository.ts`; generic renderer는 `components/MemorySchemaRenderer.tsx`다. `tests/memory-ui-schema.test.ts`, core domain scan, integration과 desktop/mobile E2E가 fail-closed·schemaless fallback·human-first UI를 검증한다. | V05-R5 독립 감사에서 validator·fallback·core isolation·desktop/mobile 흐름을 재현해 승격했다. User-defined schema는 data만 허용하며 임의 server/client code execution을 계속 거절해야 한다. |
| BP-U06 | §7.5, §10 P0-3, §11.3-2~3 | Portfolio memory 화면이 position table, 직접 수정/거래 입력, 5→7 diff, averageCost·prompt impact, cancel/approve를 제공한다. | M02~M04, U05 | UI/TEST | 충족 | `components/MemorySchemaRenderer.tsx`, `components/AutomationDetailPanel.tsx`, `components/ResultWorkspace.tsx`가 선언형 table·edit·action과 human preview를 제공한다. `tests/e2e/dashboard.spec.ts` V05 desktop/mobile은 quantity 5 표시, direct edit cancel, buy 2 cancel 후 재시도·approve, 5→7·averageCost·prompt/application boundary, v2 lineage, keyboard-focusable named table region, axe와 viewport overflow 0을 검증한다. | V05-R5 독립 감사에서 focused desktop/mobile 2/2와 full E2E 13 passed를 재현해 승격했다. 실 brokerage 연동은 의도적으로 없고 원격 staging 접근성은 외부 미검증이다. |
| BP-U07 | §7.4 report history, §9.2 run detail/artifact, §10 P0-4-3~4, §11.3-4 | 성공 이력을 선택해 정확한 과거 `ResultArtifact`를 열고 당시 data time, trigger label, Prompt·Memory·Evidence version을 표시한다. | C07, E12 | API/UI/TEST | 충족 | workspace 첫 20개와 Reports 화면에 더해 `GET /api/automations/:id/runs`가 opaque v1 `(createdAt,id)` cursor, limit 1~50, legacy ISO 호환과 owned page를 제공한다. page는 artifact 본문/raw 없이 `artifactId` marker만 싣고, 이력 UI는 page-2 행을 ID로 병합·선택한 뒤 `GET /api/runs/:id/artifact`로 exact artifact를 열어 당시 data time, trigger label/version, Prompt·Memory·Evidence와 Domain/Pack/report-schema provenance를 표시한다. stale page/artifact 응답, 반복 cursor, 404/error와 latest-result fallback을 차단하고 raw는 explicit disclosure 뒤 별도 조회한다. fixed reviewer는 40/40, adversarial cursor/history matrix, typecheck, targeted lint, core boundary와 diff check를 확인해 로컬 단위를 ACCEPT했다. | 실제 브라우저 E2E·integration·fresh D1은 이번 판정에서 실행하지 않았다. live provider/model·원격 staging/Pi와 실제 DB별 epoch cutover gate는 남아 있다. BP-U02와 BP-O05는 이 승인 시점에는 `부분`이었고 이후 각각 §45 R1, §44 R2에서 별도 로컬 승인됐으며, 그 후속 승인이 BP-U07의 외부 gate를 바꾸지 않는다. |
| BP-U08 | §7.4 evidence bullet, §10 P0-4-2, §11.3-5 | Evidence 화면/source block이 EvidenceSnapshot 기반 source, captured/published time, freshness, missing requirements를 구분해 표시한다. | E03, E04, E07 | API/UI/TEST | 충족 | 성공 artifact는 기존 서버 투영 source와 `EvidenceSnapshotPanel`을 사용한다. artifact 없는 failed run까지 `GET /api/runs/:id/evidence`가 owned exact Run/Checkpoint/선택적 RunIntent/EvidenceSnapshot/DomainDefinition/Pack/quality-policy 계보를 artifact와 독립적으로 검증한다. RunIntent 없음은 retry/replay run의 `run.runIntentId`와 `checkpoint.runIntentId`가 모두 `null`일 때만 유효하다. `RunEvidencePanel`은 source·publisher·published/captured time·freshness·fetch status 및 requirement별 missing·failed·stale·unknown·adapter-mismatch를 표시한다. 계보 없음은 404, 불완전·불일치는 409로 fail closed하고 다른 실행의 근거로 대체하지 않으며 private no-store다. fixed reviewer는 focused 9/9 + 12/12 + 2/2, typecheck와 targeted lint를 확인해 이 로컬 단위를 ACCEPT했다. | 로컬 simulator/source-contract 범위에서 canonical 표시 요구를 충족한다. 실제 integration/E2E, fresh D1, live provider/model·원격 환경과 실제 DB별 epoch cutover gate는 이 BP-U08 판정에서 실행·승인하지 않았다. BP-U02/U07/O05는 이 승인 시점에는 `부분`이었고 이후 각각 §45 R1, §42, §44 R2에서 별도 로컬 승인됐으며, 그 후속 승인이 BP-U08의 외부 gate를 바꾸지 않는다. |
| BP-U09 | §7.6, §10 P1 occurrence UI, §11.3-6 | 모바일 하단 nav, current/latest 우선, 고정 quick memory update, bottom-sheet diff/approve, 항상 보이는 approval count·missing evidence 상태를 제공하고 keyboard·axe WCAG를 검증한다. | U01, U02, U06, U08 | UI/TEST | 충족 | 760px 이하에서 네 영역 nav를 safe-area fixed bottom bar로 전환하고 approval/attention·new-report badge를 항상 유지한다. Today는 running/current, next, latest completed, failed/data-insufficient/missing/stale signal을 분리하며 persistent quick memory action과 server proposal/approval diff를 공통 accessible bottom sheet로 연다. focus trap·Escape·return focus·background inert, safe-area, 44px target, bounded wrapping/overflow 계약과 한국어 nav selector가 code/static tests에 고정됐다. fixed reviewer는 focused 16/16, targeted lint와 diff check를 확인해 로컬 코드+정적 UI/TEST 범위를 ACCEPT했다. | 실제 browser E2E·axe·rendered fixed placement·horizontal overflow·physical device와 integration·staging·Pi·live 환경은 실행·승인하지 않았다. 상세 연대기는 §50이다. |
| BP-U10 | §10 P1 occurrence UI bullet 3 | visibility-aware polling 또는 event stream으로 scheduled run 상태를 갱신한다. | U02, S05 | UI/TEST | 충족 | `lib/occurrenceShell.ts`의 visibility refresh controller와 `components/SchedioDashboard.tsx`의 occurrence reload가 visible 15초 polling, 실패 30/60/120초 bounded backoff, applied reset·superseded neutral, visibility/online recovery coalescing, hidden pause, singleflight, stop/stale 차단을 제공한다. 성공한 dashboard는 background non-auth 실패에서 보존하고 auth는 fail closed하며 adapter metrics 요청은 dashboard 적용과 격리된다. fixed reviewer가 관련 31/31, typecheck, targeted lint를 통과시켜 ACCEPT했다. | BP-U10 로컬 controller·dashboard 연결만 승인됐다. 실제 scheduled occurrence가 UI에서 전이하는 E2E, live scheduler/Pi와 외부 gate는 실행하지 않았다. BP-U02와 BP-O05는 이 승인 시점에는 `부분`이었고 이후 각각 §45 R1, §44 R2에서 별도 로컬 승인됐으며, 그 후속 승인이 BP-U10의 외부 gate를 바꾸지 않는다. |
| BP-P01 | §6.3, §10 P1 금융 Pack, §13-4 | Portfolio/Market Pack을 trusted data adapter, calendar provider, report schema/renderer, risk/evidence evaluator와 결정적 calculator까지 완성한다. | M01~M04, S04, E01~E12 | T/API/UI/TEST/EXT | 부분 | exact Portfolio 2.6 bundle `lib/domainPacks/portfolioTrackerV26.ts`, independently reviewed authority, trusted market provider/adapter, XKRX/XNYS calendar, Portfolio report/memory UI, publication evaluator와 5→7 승인 흐름이 같은 범용 runtime에 연결된다. 기존 B1/B2 검수에 더해 REVIEW-PORTFOLIO-REPLAY는 epoch-current fixture에서 preview→execution→event/webhook/schedule→same-evidence/refresh replay까지 exact provider/adapter/Pack lineage와 replay label을 ACCEPT했다. | Portfolio 2.6의 로컬 저장소 구현과 replay integration은 승인됐다. `EXT`인 live provider/network, 실제 Model Gateway 금융 실행, 원격 staging·provider 장애 주입은 BP-O02/O03이 해소될 때까지 외부 미검증이므로 canonical 상태는 `부분`을 유지한다. |
| BP-P02 | §6.6 IT report, §8.2, §10 P1 IT Pack, §11.2-10, §13-4 | IT Trend Pack이 search/RSS adapter, dedupe, Top 5 ranking, freshness evaluator, 이전 실행 비교 report를 같은 runtime으로 제공한다. | E01~E12 | T/API/UI/TEST/EXT | 부분 | trusted `it-trend@1.0.0` Pack과 고정 HTTPS feed catalog·RSS adapter·canonical URL/dedupe·결정적 Top 5·freshness·이전 exact Pack artifact 비교, Evidence/candidate/domainData/source exact 결속, 성공 Top 5+failed-feed 동시 보존·partial/data-insufficient fail-closed와 generic Report Schema/UI projection이 있다. REVIEW-PACK-EPOCH는 Portfolio/IT 두 integration harness가 동일 epoch-current helper를 사용하고 표준 `test:integration:packs`에 2/2로 연결됨을 ACCEPT했다. | 로컬 fixture·Pack integration과 강제 feed-failure 계약은 승인됐다. 2/2는 로컬 테스트 증거일 뿐 실제 live RSS·애플리케이션 Model Gateway·원격 staging/Pi 및 live rate-limit/stale/partial 주입을 대신하지 않으므로 `부분`을 유지한다. |
| BP-P03 | §10 P1 마지막 bullet | 두 Predefined Pack의 입력 form과 report 표현은 선언형 계약 또는 trusted registration으로만 연결한다. | P01, P02, U05, E12 | T/API/UI/TEST | 충족 | `DomainPackDescriptor`의 memory/report/feedback schema, prompt/data/evidence·quality/publication 계약, memory UI와 sample operation을 `lib/domainRegistry.ts`가 같은 immutable exact registration·detached descriptor로 제공하고, 생성 입력·`MemorySchemaRenderer`·`ReportDataRenderer`가 Pack ID나 업무 의미 분기 없이 이 계약을 해석한다. R1 semantic preflight는 공유 schema·memory UI·generic memory reducer·Evidence registry·quality/publication validator로 모든 선언 표면을 map mutation 전에 검증하고 실패 시 latest/exact Pack과 adapter/evaluator를 그대로 둔다. fixed reviewer는 worker focused 63+6, typecheck, targeted lint, diff check와 reviewer 25+1 및 diff를 확인해 ACCEPT했다. | 로컬 descriptor/registry/input/report 수직 단위만 승인했다. broad integration·browser E2E·build, live provider/model, remote staging·Pi는 실행하지 않았고 DB·migration·core 업무 도메인 분기·사용자 서버 코드 실행은 추가하지 않았다. 상세 연대기는 §56이다. |

## 7. 운영, migration, 문서 정합성

| ID | 출처 | 중복 제거된 요구사항 | 의존성 | 권위 표면 | 상태 | 현재 직접 증거 | 남은 재작업 사유 |
|---|---|---|---|---|---|---|---|
| BP-O01 | §9 서문, §9.1-5, §12 | 모든 DB 변경은 새 forward-only migration으로 추가하고 기존 이력이나 적용 migration을 수정하지 않는다. | — | DB/TEST | 충족 | migrations `drizzle/0000`~`0007`; 운영 정책 `docs/OPERATIONS.md:34-60`; 기존 schedule backfill `0005:15-22` | B00은 문서만 추가해 migration 없음. 이후 S02/E09 schema는 새 migration으로만 구현. |
| BP-O02 | §10 P2-1, §11.4-1~2 | simulator가 아닌 실제 모델 staging에서 대표 금융·IT 자동화의 schema, citation, freshness, latency, token/cost를 기록한다. | P01, P02, E09 | EXT | 외부 미검증 | 2026-07-30 공식 OpenAI 가격 snapshot에 고정한 로컬 비용 관측은 R2 ACCEPT다. 2026-07-30T09:10:11Z Tailscale Pi readiness 직접 조회는 HTTP 200, `ready=true`, D1/R2 true와 queue 0을 확인했지만 model check가 명시적으로 `simulator`였다. | application Model Gateway를 통한 실제 금융·IT staging run·schema/citation/freshness/latency/token/cost evidence가 없으므로 외부 미검증을 유지한다. |
| BP-O03 | §10 P2-2~3, §11.4-4 | provider 장애, rate limit, stale, 부분 누락, 모델 실패를 주입하고 성공으로 위장하지 않으며 adapter별 관측·비용 한도를 검증한다. | E04, E05, P01, P02 | API/TEST/EXT | 외부 미검증 | exact-adapter snapshot 관측과 pre-snapshot append가 각각 승인됐고 REVIEW-O03-COST-R2는 exact pricing·server policy·request envelope의 `model_profile_json` 고정과 pre-provider hard limit을 ACCEPT했다. manual retry, replay, automatic retry의 source Run·Checkpoint NULL/legacy는 current profile로 합성하지 않고 path별 `legacy_unverified`인 secret-free `model_cost_gate_blocked` observation 뒤 evidence/provider/model/artifact/proposal/delivery 0으로 닫는다. current under-budget retry/replay는 pinned pricing/policy와 concrete envelope 계약을 유지한다. | 승인된 것은 로컬 hard cost limit·pre-snapshot/adapter 관측 하위 계약이다. operation DB 장애의 best-effort append, live provider/model fault·rate-limit·stale·partial·success-masking, actual charged cost, remote 실제-model/staging/Pi gate가 남아 BP-O03 전체는 `외부 미검증`을 유지한다. |
| BP-O04 | §11.4-3 | Pi tick heartbeat와 실제 예정 시각 실행의 외부 증거를 남긴다. | S07 | EXT | 외부 미검증 | strict tick·heartbeat endpoint, shared runtime, driver/systemd timer와 observation/retention은 BP-S07 ACCEPT다. 2026-07-30T09:10:11Z `dogbook7` Pi readiness는 HTTP 200, ready·D1·R2 true, internal auth configured와 queue 0을 반환해 서비스 생존을 확인했다. Tailscale peer도 online이었다. | readiness 한 번은 timer/heartbeat 증거가 아니다. SSH는 현재 publickey/password 인증이 없어 거절됐고 internal secret도 없어 timer active/enabled, 장시간 heartbeat log와 실제 예정 occurrence ID를 확인하지 못했으므로 외부 미검증이다. |
| BP-O05 | §10 P2-4 | 앱 내 새 report 표시와 선택적 webhook 알림을 개선한다. | U02, U07 | API/UI/TEST | 충족 | visibility-aware dashboard의 session seen map은 모든 scope 전환·재진입 payload를 현재 visible ID로 조용히 seed하며 기존 scope별 seen ID를 보존하고, 같은 scope의 이후 새 available `artifactId`만 배지·고유 `aria-live` 문구로 알린다. 열기는 automation/occurrence/run/artifact 4-ID를 fresh dashboard와 exact run/artifact 응답까지 검증하고 성공 뒤에만 unread를 지운다. 첫 page 밖 run은 exact detail·artifact 재시도를 제공하며 목록/기본 artifact 조회는 raw를 싣지 않는다. webhook은 같은 target/run/attempt를 pre-send claim한 승자만 전송하고 exact row를 CAS finalize한다. fixed reviewer는 R2 관련 66/66, typecheck, targeted lint와 diff check를 ACCEPT했고 migration은 없다. | 로컬 API/UI/TEST 완료 기준만 충족한다. live webhook, remote exactly-once, orphan pending 복구, session 간 unread 지속, 실제 scheduled browser E2E, Pi·remote staging·물리 기기 등 외부 증거와 실제 DB별 epoch cutover 완료는 주장하지 않는다. 이 BP-O05 판정 자체는 BP-U02를 승격하지 않았고, BP-U02는 이후 §45 R1에서 별도 승인됐다. |
| BP-O06 | §11.4 전체 | 로컬 simulator/build/test 결과를 실제 모델 또는 원격 출시 통과로 간주하지 않고 외부 gate를 별도로 유지한다. | O02~O04 | EXT | 외부 미검증 | `docs/OPERATIONS.md:20,143`, `docs/ARCHITECTURE_CONFORMANCE.md`가 simulator와 staging을 분리 | O02~O04가 실행될 때까지 release 완료 판정 금지. |
| BP-D01 | §12-1 | `docs/ARCHITECTURE_CONFORMANCE.md`의 “주 기능 부합”을 단일 일정·simulator 폐쇄 루프 범위로 한정하고 input adapter, multi-schedule, 최신 근거 예외를 기록한다. | S01, E01, E04 | 문서/TEST | 충족 | `docs/ARCHITECTURE_CONFORMANCE.md`는 부합 범위를 로컬 multi-schedule·exact Adapter/Pack·선언형 UI로 한정하고 live provider/model/staging/Pi와 simulator 비승격을 명시한다. | fixed reviewer 문서 감사 ACCEPT. 현재 구현이 single-schedule 기준선을 넘어섰으므로 권위 문서는 실제 multi-schedule 범위를 정확히 기록한다. |
| BP-D02 | §12-2 | `docs/UNIVERSAL_RUNTIME_ARCHITECTURE.md`에 multi-trigger lineage와 Evidence Adapter Registry 계약을 반영한다. | S02, S05, E01 | 문서 | 충족 | `docs/UNIVERSAL_RUNTIME_ARCHITECTURE.md`가 trigger/version/occurrence idempotency와 versioned exact Evidence Adapter digest/config/trust·fail-closed 품질 경계를 정의한다. | fixed reviewer 문서 감사 ACCEPT. |
| BP-D03 | §12-3 | `docs/API.md`에서 trigger API의 현재 event/webhook-only 제한과 목표 schedule 지원을 구분한다. | S01 | 문서/API/TEST | 충족 | `docs/API.md`는 과거 event/webhook-only 제한과 현재 schedule/event/webhook, 불변 schedule version, 최대 20개, preview·guarded save 계약을 구분한다. | fixed reviewer 문서 감사 ACCEPT. |
| BP-D04 | §12-4 | `docs/SCHEDIO_CORE_DESIGN.md`의 예약 실행 완료 표기를 단일 기본 일정 범위로 좁히고 새 완료 기준을 추가한다. | S01, S05 | 문서 | 충족 | `docs/SCHEDIO_CORE_DESIGN.md`는 로컬 multi-schedule version/due/idempotency/queue 완료와 외부 wall-clock/Pi 미완료를 분리한다. | fixed reviewer 문서 감사 ACCEPT. |
| BP-D05 | §12-5 | `docs/OPERATIONS.md`에 self-host scheduler asset, heartbeat와 실제 모델 금융·IT rehearsal을 추가한다. | S07, O02~O04 | 문서/EXT | 충족 | `docs/OPERATIONS.md` §7.1은 실제 앱 Model Gateway·live source Portfolio 여섯 일정·5→7 승인 경계와 IT Top 5·음성 장애·증거 묶음을, §8은 timer/heartbeat 설치·판정 절차를 정의한다. | fixed reviewer 문서 감사 ACCEPT. 실제 리허설 실행 여부는 BP-O02~O04/O06과 BP-P01/P02의 별도 외부 상태를 변경하지 않는다. |

## 8. 원문 커버리지 인덱스

아래 인덱스는 원문의 반복 요구를 새 ID로 복제하지 않고 위 canonical ID로 역매핑한다. `미매핑` 항목은 0건이다.

| 원문 범위 | canonical ID 매핑 |
|---|---|
| §2.1-1~9 | C01, S01, S03, C06, C05, C06, C07, C02 |
| §2.2-1~5 | C08, C03, C04, C05 |
| §6.1 Automation/RunIntent/checkpoint diagram과 선언형 market variables | C02, C03, C06, S01, S03, S05, C07 |
| §6.2 trigger version bullets, calendar registry, dispatcher | S02, S03, S04, S05 |
| §6.3 position/transaction, buy reducer, direct edit, preview/approve | M01, M02, M03, M04, C08 |
| §6.4 registry descriptor, 선택/Pack, EvidenceItem, fail-closed | E01, E02, E03, E04, E05 |
| §6.5 PromptVersion, 8단계 compile, evidence data boundary | C01, E06 |
| §6.6 SourceItem, zero-claim, quality policy/evaluator, Portfolio/IT domainData, renderer | E07, E08, E09, E10, E11, E12 |
| §7.1 global nav/Lab | U01 |
| §7.2 오늘 화면 5개 항목과 occurrence 단위 | U02 |
| §7.3 생성 6단계와 Pack schedule template | U03, S01, S03, S04 |
| §7.4 상세 tabs와 schedule/memory/report/evidence 내용 | U04, U05, U07, U08 |
| §7.5 Portfolio 화면과 core 무분기/schema UI | U05, U06, M03, M04, C03 |
| §7.6 모바일 5개 bullet | U09 |
| §8.1 5→7 sequence와 승인 전 RunIntent v1 | M02, M04, C05, C06, S05, U06 |
| §8.2 IT Top 5 단계 1~7과 공통 runtime | C01, S01, E02, P02, E07, E09, E11, C02 |
| §9 서문·9.1 storage bullets | O01; S01(identity/enabled/active version/nextRunAt/revision); S02; S05; S06; E09; C03 |
| §9.2 trigger/create/dashboard/run/artifact/memory API와 업무 값 무해석 | S01, S02, U03, U02, U07, C05, C03 |
| §10 P0-1 | S01, S02, S05, S06, S07, C06 |
| §10 P0-2 | E01, E04, E05, E07, E09 |
| §10 P0-3 | M01, M02, M03, M04, C06 |
| §10 P0-4 | E12, E07, U07, C07 |
| §10 P1 금융·IT Pack | P01, P02, P03, S04, E11 |
| §10 P1 occurrence UI | U02, U04, U09, U10 |
| §10 P2 | O02, O03, O05 |
| §11.1 단위 bullet 1~6 | S04, S05, M02, E04, E07, E08, E09 |
| §11.2 통합 1~10 | S01, C06, M02, M04, C05, E06, S05, E04, E05, P02, E07, E11 |
| §11.3 E2E 6 bullets | U03, U06, M04, U07, U08, U09 |
| §11.4 출시 gate 4 bullets | O02, O03, O04, O06 |
| §12 문서 5 bullets와 “현재 완료” 범위 정정 | D01, D02, D03, D04, D05 |
| §13 최종 정의와 네 축 | C02, C03, S01, E01, E04, U05, E12, P01, P02 |

## 9. V02 로컬 검증

초기 B00 turn의 대화형 출력에는 project-local Wrangler port 3225 process와 `dist/server/.wrangler` EPERM 뒤 재시도 성공이 관측됐다. 그러나 그 첫 실패의 raw log artifact는 저장되지 않아 원장만으로 원인·출력을 독립 입증할 수 없고, B00-R1의 clean `npm run build`에서는 EPERM이 재현되지 않았으므로 이를 현재 재현 가능한 실패가 아닌 역사 관측으로만 보존한다.

| 명령 | 판정 | 종료/결과 | 해석 |
|---|---|---|---|
| `git status` | 성공 | accepted V01-R1 변경 위에 V02 변경이 존재; 기존 미추적 blueprint와 ledger 유지 | blueprint SHA-256은 시작/종료 모두 `1796CE17...97BFC3`으로 불변이며 ledger만 지정 증거를 갱신함. |
| `npm run typecheck` | 성공 | exit 0 | `tsc --noEmit` 통과. |
| `npm run lint` | 성공 | exit 0 | ESLint 통과. |
| `npm run test:unit` | 성공 | exit 0; 6/6 + 35/35, fail 0, skip 0 | deterministic trigger-version occurrence key, skip/run_once/catch_up, disabled/stale pointer와 기존 kernel/DST 회귀 통과. |
| `npm run test:integration` | 성공 | exit 0; 1/1, 약 136.5초 | local D1/R2 + simulator에서 concurrent six-occurrence, exact pinning, v1→v2 불변, direct invalid pointer, backup/restore 통과. 실제 모델/원격 staging 증거가 아님. |
| 초기 B00 `npm run build` 첫 시도 | 역사 관측(현재 비재현) | 당시 대화형 출력에 exit 1, Vite `[3/5]`, `EPERM` deleting `dist/server/.wrangler`, port 3225 Wrangler가 보고됨 | raw log artifact가 없어 잠금 주체·출력을 독립 입증할 수 없으며 현재 기준선 실패로 집계하지 않음. |
| V02 clean `npm run build` | 성공 | exit 0; 5/5 environments, route manifest 생성 | 현재 source와 0009 schema를 포함한 build 성공. |
| `npm run test:e2e` | 성공 | exit 0; 7 passed, 7 project-scope skipped (14 total) | desktop six-schedule/two-zone run provenance, mobile direct create/reload/edit, keyboard direct create/reload/edit, axe와 primary D1 projection 통과. simulator 증거임. |
| `npm run test:security` | 성공 | exit 0; `found 0 vulnerabilities` | production dependency audit 통과. |
| `npx drizzle-kit check` | 성공 | exit 0; `Everything's fine` | 0009 snapshot/journal 정합. |
| `npm run db:generate` | 성공 | exit 0; `No schema changes, nothing to migrate` | 다음 generate no-op 확인. |
| ledger ID·표·경로 scan | 성공 | 55 rows, 55 unique IDs; coverage 31 rows, 모든 ID mapped; canonical 8개 데이터 열(Markdown unescaped delimiter split 10 tokens)·baseline 4열·coverage 2열 구조 정상; 고유 실제 경로 36개, 누락 0, 모호성 0 | inline-code token을 slash 포함 repo path와 repo-root bare path로 exact-match하는 동일 규칙으로 재계산했다. 따라서 `vite.config.ts`와 BP-C05의 `lib/server/memoryKernelRepository.ts`를 모두 포함하며, 2장·6~13장 coverage와 직접 증거 path의 기계 검사를 통과했다. |
| `git diff --check` | 성공 | exit 0, 진단 0건 | tracked diff whitespace 오류 없음. |
| `git diff --no-index --check -- NUL docs/ai/BLUEPRINT_IMPLEMENTATION_LEDGER.md` | 검증 완료 | 예상 diff exit 1; whitespace 진단 0건, LF→CRLF 안내만 출력 | untracked ledger 자체도 별도 trailing-whitespace scan 0건. |
| 실제 모델 금융·IT staging | 외부 미검증 | 실행하지 않음 | simulator 결과를 live evidence로 승격하지 않음(BP-O02). |
| Pi 실제 예정 시각/heartbeat | 외부 미검증 | 실행하지 않음 | local/Cloudflare handler 존재만으로 실기기 gate를 닫지 않음(BP-O04). |
| provider 장애·부분 누락 staging | 외부 미검증 | 실행하지 않음 | local model error paths를 remote adapter fault evidence로 간주하지 않음(BP-O03). |

## 10. V02 판정과 다음 순서

- 요구사항 추적: 2장과 6~13장의 모든 명시 요구·완료 기준은 위 55개 canonical 단위와 커버리지 인덱스에 연결됐고 미매핑 0건이다.
- B00-R1 ID 판정: §9.1의 `revision`은 trigger identity/active-version 상태인 BP-S01의 원자 속성이므로 S01과 coverage를 보강했고, 중복되는 56번째 ID를 만들지 않아 canonical 수는 55개를 유지한다.
- 현재 목표 완료 판정: V01-R1의 BP-S01/S02/S03/S06, V02의 BP-S05/C06, V03의 BP-E01과 V04-R2의 BP-E04 수직 단위는 accepted 상태다. BP-E09는 required-evidence policy-ref 의존 부분만 진전한 부분 상태다. BP-E01 독립 ACCEPT 근거는 `msg_4e1ca0c543f4`와 `schedio-v03r4-audit-task_8712f6b62620.md`, BP-E04 독립 ACCEPT 근거는 `msg_1b987fa3a1bd`와 `schedio-v04r2-independent-audit.md`이고 나머지 blueprint 항목은 별도 작업이다.
- 기존 강점: 범용 memory kernel, server preview → explicit approval, append-only snapshot/event/proposal history, Prompt·Memory·Domain·Evidence pinning의 기반, domain-free core는 유지 대상이다.
- 구현 의존 순서: 완료된 S01/S02/S03/S05/S06, E01, E04를 유지하고 `S04/S07`, `E02/E03→E07/E09→E05/E08/E10`, `M01→M02→M03/M04`, 후속 `U/P/O/D` 행을 각 별도 검증 단위로 닫는다.
- 현재 release blocker: BP-E07과 BP-E09의 citation/risk 등 잔여 범위, schema-driven memory/feedback UI와 Portfolio 5→7 세로 흐름, 도메인 리포트/Pack, 실제 모델·원격 staging·Pi 예정 시각/heartbeat·provider 장애 gate가 미완료·외부 미검증이며 simulator 통합/E2E가 이를 대체하지 않는다.

## 11. V02 독립 audit REJECT와 V02-R1 재검증

- 독립 audit `task_c56cbb969932`는 disabled due row의 limit starvation/repeated rejection, inactive historical trigger version으로 새 RunIntent를 넣을 수 있는 DB gap, scheduled run/checkpoint NULL lineage 우회, `sha256(adapterId:version)` 상수 digest의 네 항목으로 V02를 REJECT했다.
- V02-R1은 새 forward-only `0010_schedule_dispatch_lineage_hardening.sql`만 추가했고 0000~0009를 수정하지 않았다. 새 schedule intent INSERT는 identity의 현재 `active_version_id`와 exact-match해야 하며, scheduled run/checkpoint는 intent/run/evidence의 required refs를 exact non-null로 검증한다. 이미 생성된 v1 intent/run/checkpoint는 active v2 전환 뒤에도 불변 조회·실행된다.
- due query는 enabled schedule만 canonical index에서 선택한다. 정상 API disable은 version append, trigger revision CAS, `next_run_at=NULL`, 단일 `schedule_trigger_disabled` audit를 같은 D1 batch에 넣고, direct D1의 55 synthetic disabled fixtures와 API-disabled trigger 1개, 총 56개가 존재해도 enabled occurrence 1개가 굶지 않으며 disabled intent/run/rejection audit이 0임을 검증했다.
- V02-R1은 두 built-in adapter의 수동 canonical artifact digest를 추가했으나, 후속 독립 audit은 실제 handler/helper source 변경이 digest에 기계적으로 반영되지 않는다고 REJECT했다. 따라서 이 artifact만으로 executed behavior identity가 결박됐다는 주장은 V02-R2 이전 증거로 사용하지 않는다.

| 명령/증거 | V02-R1 결과 |
|---|---|
| 0000~0009 SHA-256 | 시작/종료 동일; 0010만 추가 |
| empty temp D1 0000→0010 | 11/11 migration 성공, `PRAGMA foreign_key_check` 0건 |
| `npx drizzle-kit check` / `npm run db:generate` | exit 0 `Everything's fine`; no schema changes/no new migration |
| `npm run typecheck` / `npm run lint` / `npm run test:unit` | exit 0; unit 6/6 + 36/36 |
| `npm run test:integration` | clean retry exit 0, 1/1, 203.7초; direct NULL/cross/active-v1 D1 rejection, restore order run→evidence→checkpoint, disabled starvation, old v1 execution 통과 |
| `npm run build` | exit 0, 5/5 environments |
| `npm run test:e2e` | exit 0, 7 passed/7 project-scope skipped; desktop/mobile/keyboard multi-schedule와 primary projection 유지 |
| `npm run test:security` | exit 0, production dependency 취약점 0 |
| 독립 재승인/외부 gate | 독립 재승인 미실행; live-model/remote staging/Pi/provider fault evidence는 계속 외부 미검증 |

## 12. V02-R1 독립 audit REJECT와 V02-R2 재검증

- 독립 audit 메시지 `msg_885693347830`은 (A) evidence digest가 실행 handler/helper source에 기계적으로 결박되지 않음, (B) compatibility-primary disable 뒤 `automations.next_run_at`이 stale, (C) old-v1 test가 active v2 전환 전에 이미 run/checkpoint를 materialize, (D) disabled fixture·Prompt-v2·digest 원장 문구 부정확을 REJECT했다.
- V02-R2 evidence identity는 두 고정 built-in implementation unit의 실제 handler source, 관련 local helper source, 실행에 사용하는 timeout/redirect/size·publisher·ID/hash/failure 정책 값을 Web Crypto SHA-256으로 canonical hash한다. resolver와 production collector가 동일 unit의 handler를 사용하며 focused test가 handler source 교체 → digest 변경 → 교체 handler 실제 dispatch를 함께 증명한다. 이는 전체 `EvidenceAdapterRegistry`가 아니므로 BP-E01은 `부분`이고 V03 범위는 열려 있다.
- forward-only `0011_curious_wrecking_crew.sql`은 FK parent table rebuild나 `writable_schema` 없이 기존 NOT NULL `next_run_at`을 내부 `legacy_next_run_at`으로 rename해 보존하고 새 nullable `next_run_at`을 add/backfill하며 due index를 새 projection으로 재생성한다. create/legacy schedule update/primary trigger update/dispatcher는 내부 guard를 유지하고, primary disable은 canonical trigger와 사용자 노출 automation projection을 같은 D1 batch에서 NULL로 만들며 단일 audit만 추가한다; re-enable은 양쪽 next를 결정적으로 복원하고 stale revision은 version/audit/projection을 바꾸지 않는다.
- v1 active 시 direct valid RunIntent만 만들고 run/evidence/checkpoint 0을 확인한 뒤 supported API로 active v2를 append했다. 그 후 consumer가 저장된 v1 refs만으로 기존 intent를 v1-pinned run/EvidenceSnapshot/checkpoint로 materialize하고, 다음 occurrence는 v2를 pin한다. materializer는 같은 intent/idempotency의 기존 run을 먼저 복구하고 error path에서도 재확인하므로 run INSERT 뒤 intent UPDATE 전 중단이나 두 consumer 중첩이 정상 run을 failed intent로 덮지 않으며 chain count는 1/1/1이다.
- 첫 full E2E는 기존 Prompt v2 표시와 mobile cross-project state에서 실패했지만, mobile direct test 단독 clean run 1/1 및 변경 없는 full clean retry 7 passed/7 project-scope skipped로 비재현됐다. 그러므로 Prompt-v2 첫 실패를 현재 release blocker로 남기지 않되, 최초 출력은 환경성 first-run 기록으로 분리한다.

| 명령/증거 | V02-R2 결과 |
|---|---|
| 0000~0010 / blueprint SHA-256 | 시작 기준과 동일; 기존 migration·blueprint 수정 없음, 0011과 matching snapshot/journal만 추가 |
| fresh 0000→0011 / upgrade 0000→0010→0011 | 모두 적용 성공; `foreign_key_check` 각 0, upgrade v1 primary backfill `1:1:1`, child automation FK ref 1 유지, 기존 next 값 양쪽 보존 후 새 projection NULL 직접 갱신 성공 |
| `npx drizzle-kit check` / `npm run db:generate` | exit 0 `Everything's fine`; `No schema changes, nothing to migrate`, schema/journal/0011 snapshot·SQL hash 불변 |
| `npm run typecheck` / `npm run lint` / `npm run test:unit` | exit 0; unit 6/6 + 36/36, evidence source mutation/determinism 포함 |
| `npm run test:integration` | 최신 build 뒤 clean exit 0, 1/1, 243.8초; primary disable/re-enable direct D1, stale CAS, intent-only v1→active v2→v1 materialize, overlapping recovery chain 1/1/1 포함 |
| `npm run build` | exit 0, 5/5 environments |
| `npm run test:e2e` | first run Prompt-v2/mobile state 2건 실패; mobile 단독 clean 1/1, full clean retry exit 0, 7 passed/7 project-scope skipped |
| `npm run test:security` | exit 0, production dependency 취약점 0 |
| R2 core/migration domain-term scan / `git diff --check` | domain-term match 0; whitespace 진단 0 |
| V02-R3 독립 ACCEPT/외부 gate | `msg_76374d4d41fa`가 BP-C06/BP-S05 dispatcher 수직 단위를 독립 승인; 전체 EvidenceAdapterRegistry(V03), live-model/remote staging/Pi/provider fault evidence는 계속 미검증 |

## 13. V03 EvidenceAdapterRegistry 로컬 검증

- 신뢰 코드만 `(id, version)` descriptor와 handler를 등록하며 User-defined Domain은 목록 API/UI에서 선언형 config만 선택한다. unknown ID/version/config/output/trust/ref mismatch는 수집·모델 호출 전에 fail closed하고, version 미지정 legacy built-in requirement는 trusted registration이 선언한 explicit defaultVersion으로만 해석한다.
- built-in `runtime_variables`, `public_http`와 test-only 제3 adapter는 동일 registry 계약을 사용한다. implementation digest는 실제 dispatch handler, 관련 local helper·정책, config/output schema와 trust policy를 canonical hash하며 수집 item, EvidenceSnapshot, RunIntent, ExecutionCheckpoint가 exact id/version/digest tuple을 보존한다.
- 기존 immutable JSON 저장 열이 descriptor ref와 item provenance를 수용하므로 V03 DB migration은 만들지 않았다. BP-E01은 독립 재승인 전이며 BP-E04/E07/E09와 live-model/remote staging/Pi/provider-fault는 완료 증거가 아니다.

| 명령/증거 | V03 결과 |
|---|---|
| blueprint / 0000~0011 SHA-256 | 시작 기준과 동일; 기존 migration·blueprint 수정 없음 |
| `npx drizzle-kit check` / `npm run db:generate` | exit 0 `Everything's fine`; `No schema changes, nothing to migrate` |
| `npm run typecheck` / `npm run lint` | exit 0 |
| `npm run test:unit` | exit 0; 6/6 + 38/38, 제3 adapter와 registration/list/default/fail-closed/source-bound digest/exact provenance 포함 |
| `npm run test:integration` | clean exit 0, 1/1, 265.7초; user-defined preview/create, pre-model rejection, RunIntent/EvidenceSnapshot/Checkpoint exact tuple와 same-evidence replay 직접 D1 검증 |
| `npm run build` | exit 0, 5/5 environments; authenticated `/api/evidence-adapters` route 포함 |
| `npm run test:e2e` | 수정 전 산출물을 사용한 첫 run은 신규 axe assertion 2건 실패; 재빌드 후 focused desktop/mobile 2/2 및 full clean retry 9 passed/7 project-scope skipped |
| `npm run test:security` | exit 0, production dependency 취약점 0 |
| core domain-term / adapter-ID branch scan / `git diff --check` | 각 match 0; whitespace 진단 0 |

## 14. V03 독립 audit REJECT와 V03-R1 재검증

- 독립 audit `msg_36a0fabb3acd`는 exported built-in `policy.adapter.publisher` mutation이 handler 출력만 바꾸고 digest를 유지하는 mutable alias와, version 생략 시 lexicographic sort가 v10 대신 v2를 고르는 두 항목으로 V03를 REJECT했다. V03-R1 시작 직접 재현도 각각 `sameDigest=true`, publisher `user/runtime→mutated/runtime`과 `resolved=v2`를 확인했다.
- registration metadata는 strict JSON-compatible plain record/array로 제한하고 accessor·internal-slot·custom prototype을 거절하며, handler/validator/dependency function은 custom own/symbol/accessor/prototype state가 없는 stateless source unit만 허용한다. 승인된 original graph와 detached internal clone 및 resolve/registrations/descriptor 반환은 frozen 또는 detached라 외부 mutation이 handler output, digest, ref를 바꾸지 못한다. lexical closure state는 trusted-code boundary이며 User-defined Domain에는 서버 함수 등록 경로가 없다.
- 모든 registration은 정확한 `defaultVersion`을 선언하고 첫 version은 자기 자신만 default로 선언할 수 있다. non-default 추가는 기존 default를 반복 선언해야 하며 missing/nonexistent/conflicting default는 안정된 AppError로 거절되고, 신뢰 코드의 `setDefaultVersion`만 존재하는 version으로 의도적 전환한다. 전환 전 exact v2 ref/item과 이후 exact-v2 수집은 byte-identical하고 unversioned current 수집만 v10으로 이동하며 기존 integration same-evidence replay pinning은 유지된다.
- 새 DB 구조가 없으므로 migration은 추가하지 않았다. BP-E01은 독립 재승인 대기이고 BP-E04/E07/E09, live-model/remote staging/Pi/provider-fault는 계속 미완료·외부 미검증이다.

| 명령/증거 | V03-R1 결과 |
|---|---|
| blueprint / 0000~0011 SHA-256 | accepted baseline과 동일; 기존 migration·blueprint 수정 없음 |
| `npx drizzle-kit check` / `npm run db:generate` | exit 0 `Everything's fine`; `No schema changes, nothing to migrate` |
| 직접 blocker 재현 / 수정 후 재현 | 수정 전 digest 고정+publisher mutation 및 v2 오선택 재현; 수정 후 mutation `TypeError`, publisher/digest 불변, explicit v2→v10 전환만 성공 |
| `npm run typecheck` / `npm run lint` / `npm run test:unit` | exit 0; unit 6/6 + 40/40, deep mutation과 v2/v10/default 음성·양성 포함 |
| `npm run test:integration` | 변경 전 build 사용 첫 run은 defaultVersion undefined로 조기 실패; 재빌드 후 clean exit 0, 1/1, 252.3초; 기존 exact lineage/same-evidence 포함 |
| `npm run build` | exit 0, 5/5 environments |
| focused / full `npm run test:e2e` | focused desktop/mobile 2/2; 첫 full은 기존 Prompt v2 timing 1건, 둘째는 mobile timing 뒤 Wrangler loopback proxy 종료 연쇄 2건 실패; 새 Wrangler의 변경 없는 clean run exit 0, 9 passed/7 project-scope skipped |
| `npm run test:security` | exit 0, production dependency 취약점 0 |
| core domain-term / adapter-ID branch scan / `git diff --check` | 각 match 0; whitespace 진단 0 |

## 15. V03-R1 독립 audit REJECT와 V03-R2 재검증

- 독립 재감사 `msg_7a7a8f86694e`와 `schedio-v03r1-audit-task_fc3e856c7956.md`는 `deepFreeze`가 Map/Set/WeakMap/WeakSet/Date/typed view의 internal-slot mutation과 accessor/function own-property state를 막지 못하는 source graph gap, 그리고 explicit default 전환을 실제 RunIntent/EvidenceSnapshot/ExecutionCheckpoint persistence로 증명하지 않은 gap 때문에 V03-R1을 REJECT했다. V03-R2 시작 직접 재현은 handler own `Map`의 publisher를 `before→after`로 바꾸면서 digest/ref가 그대로인 것을 확인했다.
- registry는 registration container와 config/output schema, trust policy, policy를 strict JSON-compatible plain record/array로 제한하고 accessor, symbol property, non-plain/internal-slot object, sparse/custom array, cycle을 안정된 `EVIDENCE_ADAPTER_SOURCE_STATE_INVALID`로 거절한다. R2의 handler/validateConfig/dependency source 검사는 표준 function prototype과 허용 own key 이름 및 prototype shape를 확인하고 custom own/symbol/accessor/prototype state를 거절했지만, 허용 표준 key의 descriptor/value까지 검증하지 않아 `name` 아래 mutable internal-slot state를 수용하는 gap이 남았다. accepted original/internal/returned graph의 freeze/detach 방어만으로는 이 gap을 닫지 못했다.
- 함수의 숨은 lexical closure state는 기계적으로 검사할 수 없는 trusted-code boundary로 명시하고 User-defined Domain에는 handler/default mutation endpoint나 서버 코드 등록 경로를 추가하지 않았다. 새 in-process integration harness는 별도 임시 D1에 현재 0000→0011 baseline을 포함해 저장소에 존재하는 모든 forward migration을 적용하고 실제 `createAutomation`, `runNow`, `replayRun`을 호출해 unversioned v2 exact tuple을 RunIntent·EvidenceSnapshot·Checkpoint에 고정한다. v10 non-default 등록은 v2를 유지하고 trusted `setDefaultVersion` 전환 뒤 새 run과 `refresh_evidence`만 v10을 고정하며, 전환 전 source와 `same_evidence` replay의 v2 ref/evidence JSON bytes는 변하지 않는다.
- DB schema 변화가 없어 migration은 추가하지 않았다. BP-E01은 독립 재승인 대기, BP-E02/E03은 부분 상태를 유지하며 BP-E04/E07/E09와 live-model/remote staging/Pi/provider-fault는 계속 미완료·외부 미검증이다.

| 명령/증거 | V03-R2 결과 |
|---|---|
| 직접 blocker 재현 / 수정 후 재현 | 수정 전 `publisherBefore=before`, `publisherAfter=after`, `digestStable=true`, `refStable=true`; 수정 후 같은 Map-own-state 등록은 `EVIDENCE_ADAPTER_SOURCE_STATE_INVALID` 400으로 수집 전에 거절 |
| focused unit / persistence integration | `tests/platform-features.test.ts` 9/9; standalone actual-service harness는 현재 0000→0011 baseline 포함 여부를 확인하고 존재하는 모든 forward migration을 적용한 뒤 source v2, non-default v10 등록 후 v2 유지, explicit switch 뒤 new/refresh v10, same-evidence bytes 보존 및 FK check 0을 검증 |
| `npm run typecheck` / `npm run lint` / `npm run test:unit` | 모두 exit 0; unit 6/6 + 41/41 |
| `npm run build` / clean `npm run test:integration` | build exit 0, 5/5 environments; forward-compatible assertion 반영 후 clean integration 재실행 exit 0, 1/1, 253.2초이며 production service+D1 default-switch harness 포함 |
| full `npm run test:e2e` | 첫 run은 Prompt v2/keyboard timeout 뒤 Wrangler loopback proxy 종료로 2 passed/7 failed/7 skipped; 제품 변경 없는 clean retry exit 0, 9 passed/7 project-scope skipped로 비재현 |
| `npm run test:security` | exit 0, production dependency 취약점 0 |
| `npx drizzle-kit check` / `npm run db:generate` | exit 0 `Everything's fine`; 27 tables, `No schema changes, nothing to migrate`; schema/drizzle 파일 hash 전후 동일 |
| blueprint / 0000~0011 SHA-256 | accepted baseline과 전부 동일; 새 migration 없음; fresh harness `foreign_key_check=0` |
| domain-term / adapter-ID dispatch branch / `git diff --check` | V03-R2 added production lines의 업무 domain term 0; adapter-ID dispatch 조건분기 0(등록 ref exact-key Map lookup만 존재); whitespace 진단 0 |

## 16. V03-R2 독립 audit REJECT와 V03-R3 로컬 재검증

- 독립 재감사 `msg_ec9649374105`와 `C:\Users\dlryt\AppData\Local\Temp\schedio-v03r2-audit-task_a736073f5c3b.md`는 허용 표준 own key인 `name`의 값에 `Map`을 넣으면 handler output이 `before→after`로 바뀌는데 registration이 이를 수용하고 digest/ref는 그대로인 단일 source-state blocker로 V03-R2를 REJECT했다. R3 직접 재현도 mutation 전후 publisher가 `before→after`로 바뀌는 위협을 유지하면서 등록 결과만 `accepted=false`, `EVIDENCE_ADAPTER_SOURCE_STATE_INVALID`로 바뀌었음을 확인했다.
- `assertStatelessSourceUnit`은 handler, validateConfig, 모든 dependency source에 동일하게 표준 intrinsic의 descriptor와 값을 검사한다. `name`은 string data, `length`는 유한 비음수 정수 data이며 ordinary 함수의 configurable 상태와 registry가 재귀 동결한 pre-frozen 상태만 허용한다. `arguments`/`caller`는 존재 여부가 서로 같고 when present canonical null descriptor여야 하며, `prototype` 존재 여부는 독립적으로 판단해 constructor-only canonical shape와 ordinary/pre-frozen flags를 검증한다. R3는 primitive `name`/`length`를 digest input에 넣었지만 `-0`을 허용해 canonical JSON에서 `+0`과 충돌하는 gap이 후속 독립 audit까지 남았다.
- focused regression은 handler/validator/dependency의 `name`/`length`에 Map/Set/Date/typed view를 숨기는 공격, noncanonical arguments/caller descriptor, original/resolved/listed/descriptor graph mutation을 거절·무효화하고 ordinary normal/async/arrow/pre-frozen function과 built-in registration을 양성 검증한다. 숨은 lexical closure state는 기존처럼 trusted-code boundary이고 User-defined server code·registration/default mutation endpoint는 없다.
- DB schema 변화가 없어 migration은 추가하지 않았다. BP-E01은 `독립 재승인 대기`, BP-E02/E03은 부분 상태이며 BP-E04/E07은 미구현, BP-E09는 부분이고 live-model/remote staging/Pi/provider-fault는 계속 미완료·외부 미검증이다. R3는 UI/runtime endpoint를 변경하지 않아 full E2E를 재실행하지 않았고, R2의 제품 변경 없는 clean retry 9 passed/7 project-scope skipped 증거만 유지한다.

| 명령/증거 | V03-R3 결과 |
|---|---|
| 직접 blocker 재현 / 수정 후 등록 | 위협 함수 자체는 publisher `before→after`; registry는 `accepted=false`, `EVIDENCE_ADAPTER_SOURCE_STATE_INVALID`로 수집 전에 안정적으로 거절 |
| focused `tests/platform-features.test.ts` | exit 0; 11/11, 표준-key internal-slot 음성·ordinary/pre-frozen 양성·name/length digest identity 포함 |
| `npm run typecheck` / `npm run lint` / `npm run test:unit` | 모두 exit 0; unit 6/6 + 43/43 |
| `npm run build` / clean `npm run test:integration` | build exit 0, 5/5 environments; clean integration exit 0, 1/1, 약 258.8초로 actual D1 v2/v10 lineage와 same-evidence replay 보존 |
| `npm run test:security` | exit 0; production dependency 취약점 0 |
| `npx drizzle-kit check` / `npm run db:generate` | exit 0 `Everything's fine`; 27 tables, `No schema changes, nothing to migrate`; schema/drizzle hash 전후 변화 0, 새 파일 0 |
| blueprint / 0000~0011 SHA-256 | accepted baseline과 전부 동일; 새 migration 없음 |
| full `npm run test:e2e` | R3는 UI/runtime endpoint 변경이 없어 미재실행; R2 clean retry 9 passed/7 project-scope skipped를 이전 증거로만 유지 |
| domain-term / adapter-ID dispatch branch / `git diff --check` | R3 production added lines의 업무 domain term 0; adapter-ID dispatch 조건분기 0; whitespace 진단 0 |

## 17. V03-R3 독립 audit REJECT와 V03-R4 로컬 재검증

- 독립 재감사 `msg_bba1f30fddbb`와 `C:\Users\dlryt\AppData\Local\Temp\schedio-v03r3-audit-task_41b8a02f67a5.md`는 동일 source의 handler `length=-0`과 `length=+0`이 모두 등록되고 canonical artifact·digest/ref는 같은데 `Object.is`로 구분한 output은 달라지는 단일 numeric identity collision으로 V03-R3를 REJECT했다. 수정 전 감사자 원본 재현은 `negativeAccepted=true`, `positiveAccepted=true`, `canonicalSame=true`, `digestSame=true`, publisher `negative-zero/positive-zero`를 그대로 확인했다.
- `assertStatelessSourceUnit`의 shared `length` 검사에 `Object.is(value, -0)` fail-closed 조건을 추가해 handler, validateConfig, 모든 dependency source와 ordinary/pre-frozen 상태에 동일하게 적용했다. `+0`과 양의 정수는 계속 canonical 값으로 허용되고 digest identity에 포함되며, 기존 name-Map, arguments/caller, prototype, returned graph와 positive name/length digest 계약은 변경하지 않았다.
- 수정 후 감사자 원본 스크립트는 negative handler registry 생성 시 stable `EVIDENCE_ADAPTER_SOURCE_STATE_INVALID`로 exit 1하며, focused test는 동일-source `-0/+0` handler의 직접 행동 차이를 먼저 증명한 뒤 `-0` registry 미생성, validator/dependency/pre-frozen `-0` 거절, 두 독립 `+0` registry의 exact ref와 output 안정성을 검증한다. 실제 D1 default-switch harness는 v2 old lineage와 same-evidence bytes를 유지하고 신규/refresh만 v10에 고정하는 기존 persistence 계약을 그대로 통과했다.
- DB/API/UI 변경이 없어 migration, full integration, UI E2E는 실행·추가하지 않았다. BP-E01은 `독립 재승인 대기`, BP-E02/E03은 부분, BP-E04/E07은 미구현, BP-E09는 부분이며 live-model/remote staging/Pi/provider-fault는 계속 미완료·외부 미검증이다.

| 명령/증거 | V03-R4 결과 |
|---|---|
| 감사자 원본 reproduction | 수정 전 exit 0으로 `-0/+0` same canonical/digest와 다른 output 재현; 수정 후 exit 1, `EVIDENCE_ADAPTER_SOURCE_STATE_INVALID`에서 registry 생성 전 거절 |
| `node --import tsx --test tests/platform-features.test.ts` | exit 0; 12/12, handler/validator/dependency/pre-frozen `-0` 음성과 cross-registry `+0` ref 안정성 포함 |
| `npm run typecheck` / `npm run lint` / `npm run test:unit` | 모두 exit 0; unit 6/6 + 44/44 |
| `npm run build` | exit 0; 5/5 environments |
| `node --import tsx tests/evidence-registry-default-switch.integration.mjs` | exit 0; baselineThrough 0011, 12 migrations, latest 0011, source v2, default switch/new v10, same-evidence bytes 보존 |
| `npm run test:security` / `npx drizzle-kit check` | exit 0; production 취약점 0; `Everything's fine` |
| blueprint / 0000~0011 SHA-256 | accepted baseline과 mismatch 0; 12 migrations, latest `0011_curious_wrecking_crew.sql`; 새 migration 없음 |
| full integration / UI E2E | validator-only 변경으로 미실행; runtime endpoint·UI 변경 없음 |
| domain-term / adapter-ID dispatch branch / `git diff --check` | production 업무 domain term 0; adapter-ID 조건분기 0; tracked whitespace 진단 0, untracked ledger trailing whitespace 0 |

## 18. V03-R4 독립 ACCEPT

- 독립 재감사 `msg_4e1ca0c543f4`와 `C:\Users\dlryt\AppData\Local\Temp\schedio-v03r4-audit-task_8712f6b62620.md`는 handler·validator·dependency와 ordinary/pre-frozen 함수의 `length=-0` fail-closed, `+0` exact ref 안정성, 기존 source graph 방어와 actual-D1 v2→v10 lineage 보존을 확인해 V03-R4/BP-E01 EvidenceAdapterRegistry 수직 단위를 ACCEPT했다.
- 이 승인은 BP-E01에만 한정한다. BP-E02/E03은 부분, BP-E04/E07은 미구현, BP-E09는 부분이며 live-model/remote staging/Pi/provider-fault gate는 계속 미완료·외부 미검증이다.

## 19. V04 독립 audit REJECT와 V04-R1 로컬 보완

- 독립 감사 `msg_fd4ae4320b92`와 `C:\Users\dlryt\AppData\Local\Temp\schedio-v04-audit-task_837ec0383fe6.md`는 0012 D1 trigger가 policy digest/evaluator를 trusted storage에 결박하지 않아 self-consistent forged scheduled RunIntent를 허용한 점, selected fail run이 과거 정상 artifact를 fallback한 점, full integration이 V04 assertion 전 `ECONNRESET`으로 두 번 중단된 점을 근거로 V04를 REJECT했다.
- forward-only `0013_steep_dagger.sql`은 immutable DomainDefinition version에 trusted policy digest/evaluator를 저장하고 known safe default만 결정적으로 backfill한다. unsupported pre-0013 custom policy는 null/untrusted로 보존·복원할 수 있지만 새 scheduled materializer는 `EVIDENCE_QUALITY_POLICY_IDENTITY_UNTRUSTED`로 종료한다. supported create/preview→approval은 검증된 policy와 exact identity를 한 D1 batch에 쓰고, RunIntent insert는 stored contract/version/digest/evaluator 및 decision policyRef의 exact 일치를 강제한다. digest, evaluator, 둘 모두와 copied decision을 위조한 direct D1 insert는 모두 거절되고 valid exact lineage와 기존 immutable history는 유지된다.
- `ResultWorkspace`는 selected decision이 fail/data_insufficient이면 이전 run artifact를 찾지 않는다. desktop/mobile focused 2/2 및 full E2E 11 passed/7 project-scope skipped가 이전 success 다음 fail에서 banner, violation, pinned policy를 보이고 정상 document/layout 및 stale headline을 숨기며 overflow 0/axe 0을 확인했다.
- integration audit reset을 실제 `read ECONNRESET`로 재현한 뒤, Wrangler dev 재시작마다 OS-assigned port를 사용하고 dev/D1/export를 config-local 전용 persist 경로에 맞추며 모든 HTTP 요청을 non-pooled `Connection: close`로 격리했다. state-changing request retry 없이 두 번의 readiness GET을 유지한 최종 clean full integration은 exit 0, 1/1, 329.7초로 upgrade/untrusted materializer, active-v2 scheduled forged lineage/valid exact clone, blocked/pass/replay 및 D1 postcondition까지 통과했다.
- 최종 local gate는 typecheck, lint, unit 6/6+47/47, build 5/5, security 0 vulnerabilities, Drizzle check/generate no-op, fresh 0000→0013와 upgrade 0000→0012→0013 FK 0, blueprint/0000→0012 baseline 불변, domain/adapter-ID branch scan 0, `git diff --check` 통과다. BP-E04는 `독립 재승인 대기`, BP-E09는 부분이며 BP-E07, live-model/remote staging/Pi/provider-fault는 계속 미완료·외부 미검증이다.

## 20. V04-R1 독립 audit REJECT와 V04-R2 로컬 보완

- 독립 재감사 `msg_6f6707b1c16a`와 `C:\Users\dlryt\AppData\Local\Temp\schedio-v04r1-independent-audit.md`는 trusted policy ref가 정확해도 active scheduled RunIntent의 저장 decision만 `data_insufficient→pass`로 바꾸면 materializer가 이를 재평가하지 않고 정상 model/result 경로를 실행하는 단일 integrity blocker로 V04-R1을 REJECT했다. 감사 재현과 local 첫 stale-build 재현 모두 altered intent가 `materialized`되고 run/snapshot/checkpoint/normal artifact/provider·model·usage가 생기는 기존 결함을 확인했다.
- V04-R2는 pinned historical DomainDefinition policy, exact trusted QualityPolicyRef, evidence requirements, adapter refs와 evidence items로 deterministic decision을 derived row 생성 전에 항상 재계산하고 complete canonical JSON(outcome, policyRef, violations와 nested IDs/ref/detail, requirement/evidence ID 순서)을 저장 decision과 비교한다. 불일치는 `EVIDENCE_QUALITY_DECISION_INTEGRITY_FAILED`로 intent를 fail-closed quarantine하며, conditional D1 batch가 `run_intent_materialization_failed` operation audit를 정확히 한 번만 추가한다. 이 경계는 run/snapshot/checkpoint/model/usage/artifact보다 앞서므로 evaluator를 SQL에 중복 구현하는 cosmetic migration보다 강하고, 0000~0013 schema는 변경하지 않았다.
- 실제 enabled/active scheduled occurrence 기반 integration은 `data_insufficient→pass`, `fail→pass`, `pass→fail` decision-only 공격을 D1 insert한 뒤 모두 failed intent, derived row/provider-model-usage 0, audit 1로 직접 확인했다. exact decision clone은 materialize되어 source decision/evidence bytes/checkpoint가 동일했고, same-evidence replay는 source ref/decision/evidence bytes를 유지했으며 explicit refresh는 source historical policy identity로 재평가됐다. 기존 untrusted legacy, forged digest/evaluator/self-consistent ref, identity immutability, preview→approval 및 blocked/pass assertions도 clean full integration에서 함께 통과했다.
- 최종 local gate는 focused quality unit 4/4, full unit 6/6+48/48, typecheck, lint, build 5/5, security 0 vulnerabilities, Drizzle check와 db:generate no-op, clean integration 1/1(377.7초), focused E2E desktop/mobile 2/2, full E2E 11 passed/7 project-scope skipped, fresh 0000→0013와 upgrade 0000→0012→0013 FK 0, blueprint/0000→0013 baseline hash 불변, core domain/adapter-ID branch scan 0, `git diff --check` 통과다. BP-E04는 새 독립 재승인 전까지 `독립 재승인 대기`, BP-E09는 부분이며 BP-E07과 live-model/remote staging/Pi/provider-fault gate는 계속 미완료·외부 미검증이다.

## 21. V04-R2 독립 audit ACCEPT

- 독립 재감사 `msg_1b987fa3a1bd`와 `C:\Users\dlryt\AppData\Local\Temp\schedio-v04r2-independent-audit.md`는 V04-R1의 decision-integrity blocker가 닫혔다고 판정하고 BP-E04/V04 로컬 수직 단위를 ACCEPT했다.
- 감사자는 read-only로 complete canonical decision 재계산 순서, 세 방향 위변조의 pre-write 격리, stable error·derived row 0·audit 1, exact clone·same-evidence replay·refresh, untrusted legacy·forged policy identity, genuine data-insufficient 전용 artifact와 데스크톱/모바일 과거 결과 비노출을 독립 검증했다.
- 독립 gate는 typecheck, lint, unit 6/6+48/48, focused quality unit 4/4, build 5/5, production security 0 vulnerabilities, Drizzle check와 외부 복제본 generate no-op, fresh/upgrade FK 0, clean integration 1/1(378.8초), focused E2E 2/2, full E2E 11 passed/7 project-scope skipped를 통과했다. 따라서 BP-E04는 `충족`으로 승격하지만 BP-E07, BP-E09 잔여 범위와 live-model/remote staging/Pi/provider-fault gate를 완료로 추론하지 않는다.

## 22. V05 generic Memory UI와 Portfolio 5→7 로컬 self-audit

### 22.1 설계와 불변 조건

- 최소 계약은 `MemoryUiSchema` contract version 1.0의 bounded JSON data다. record view는 selector·columns·edit fields를, action은 allowlisted feedback mapping ID와 typed fields를 선언하며 함수·표현식·component name·임의 code는 허용하지 않는다. `lib/memoryUiSchema.ts`가 unknown key, bound, pointer, finite value를 fail-closed 검증하고 유효한 계약이 없는 historical Generic/JSON Schema memory는 사람이 읽는 generic fields와 quick create/edit/remove fallback을 사용한다. raw JSON은 primary control이 아니라 advanced disclosure다.
- schema는 DomainDefinition/Pack와 함께 versioned되어 API preview→approval, persistence, predefined copy와 user-defined declaration을 통과한다. `0014_cute_scorpion.sql`은 기존 행의 nullable historical readability를 보존하면서 새 insert의 non-null·json-valid 최소 shape, UI schema UPDATE immutability, 전체 Pack identity UPDATE immutability를 강제한다. 0000~0013 SQL/snapshot bytes는 accepted hash와 일치하며 변경하지 않았다.
- trusted Pack 구현은 `(id, version, contractVersion, implementationDigest)` 전체 exact identity로 보존·resolve한다. historical Portfolio 1.0.0 구현과 digest는 `lib/domainPacks/portfolioTrackerV1.ts`에 그대로 격리했고 새 생성만 2.0.0을 선택한다. forged·missing version, digest, contractVersion은 fail-closed이며 non-legacy historical call site는 current pack ID fallback을 쓰지 않는다.
- Portfolio v2 calculator는 published 6-decimal scale, BigInt, half-up rounding을 사용하고 buy average cost에 fees를 정확히 한 번 포함한다. normalized symbol·market·currency·account identity가 둘 이상이면 첫 행 선택 없이 거절하며 fractional/fee/sell/exact-sell/oversell/negative/nonfinite를 결정적으로 처리한다. broker/order side effect는 없다.
- human preview는 transaction create와 position update를 한 pending proposal로 보이고 before→after, averageCost, next-prompt impact, target Memory vNext와 pinned intent boundary를 설명한다. cancel/reject는 memory를 바꾸지 않고 approve만 v2와 append-only event/user-update/link history를 원자 추가한다. 승인 전 queued v1 intent는 승인 후 consume해도 v1·quantity 5이고 이후 occurrence만 v2·quantity 7이며 historical checkpoint/replay bytes는 불변이다.
- core UI는 Pack ID·record type·업무 field name을 해석하지 않는다. table scroll container는 `role=region`, `tabIndex=0`, 고유 accessible name을 가진 keyboard-focusable 영역이며 mobile card layout은 horizontal viewport overflow 없이 같은 declarative form을 유지한다.

### 22.2 변경 표면과 직접 증거

- 계약·core: `types/domain.ts`, `types/automation.ts`, `lib/memoryUiSchema.ts`, `lib/domainRegistry.ts`, `lib/feedbackContract.ts`, `lib/promptCompiler.ts`, `lib/server/inputAdapters.ts`, `lib/server/executionService.ts`, `lib/server/memoryKernelRepository.ts`.
- trusted Pack: `lib/domainPacks/portfolioTrackerV1.ts`, `lib/domainPacks/portfolioTracker.ts`.
- persistence: `db/schema.ts`, `drizzle/0014_cute_scorpion.sql`, `drizzle/meta/0014_snapshot.json`, `drizzle/meta/_journal.json`.
- UI: `components/MemorySchemaRenderer.tsx`, `components/AutomationDetailPanel.tsx`, `components/CreateScheduleDialog.tsx`, `components/ResultWorkspace.tsx`, `app/globals.css`.
- tests: `tests/memory-ui-schema.test.ts`, `tests/core-domain-boundary.test.mjs`, `tests/memory-kernel.test.ts`, `tests/api-integration.test.mjs`, `tests/e2e/dashboard.spec.ts`, `package.json`.

| 명령/검증 | V05 최종 결과 | 판정 |
|---|---|---|
| focused unit + `npm run test:unit` | focused 22/22; full group 7/7 + 56/56, fail 0 | 성공 |
| `npm run typecheck` / `npm run lint` | 각각 exit 0 | 성공 |
| `npm run build` | 최종 exit 0, 5/5 environments; 한 중간 시도는 종료된 E2E가 남긴 Wrangler output lock으로 `EPERM`이었고 소유가 확인된 spawn process만 종료한 재시도와 접근성 변경 후 최종 재빌드는 성공 | 성공, 중간 환경 잠금은 제품 실패로 집계하지 않음 |
| `npm run test:security` | exit 0, production vulnerabilities 0 | 성공 |
| `npx drizzle-kit check` | exit 0, `Everything's fine` | 성공 |
| 외부 임시 복사본 schema generate | `C:\Users\dlryt\AppData\Local\Temp\schedio-v05-schema-noop-2fa809b410934b75adde6c8d76bf7557`, 27 tables, `No schema changes, nothing to migrate` | 성공 |
| clean `npm run test:integration` | exit 0, 1/1, 424.45초; fresh 0000→0014와 upgrade 0000→0012→0013→0014, direct D1 negative triggers, FK 0, historical v1 service와 V05 v2 pinning 포함 | 성공 |
| focused V05 E2E | desktop/mobile 2/2, named table region focus 포함 | 성공 |
| full `npm run test:e2e` | exit 0, 13 passed, 7 project-scope skipped, fail 0 | 성공 |
| core domain boundary scan | 1/1; renderer·server·schema·shared types 금지 업무 branch 0 | 성공 |
| ledger structure | canonical 55 rows/55 unique, coverage 31 rows, 모든 canonical ID mapped, canonical table 8 data columns와 Markdown split 10 tokens, 현재 exact-match 실제 인용 경로 53개·누락 0, trailing whitespace 0 | 성공 |
| baseline/hash preservation | blueprint와 0000~0013 SQL/snapshot accepted hashes 일치; tracked 0000~0007 diff 0; 새 forward migration은 0014만 존재 | 성공 |
| `git diff --check` | exit 0; CRLF conversion 안내 외 whitespace 진단 0 | 성공 |

### 22.3 판정과 잔여 gate

- BP-M01/M02/M03/M04, BP-U05/U06와 BP-C03의 V05 로컬 acceptance는 직접 증거가 닫혔으나 모두 `독립 감사 대기`다. BP-C05/C06의 기존 충족 계약은 유지되고 V05 복수-operation/exact-Pack 확장분만 독립 감사 대기다.
- simulator는 실제 모델 증거가 아니다. live model, remote staging, Pi timer/heartbeat, live market/provider fault, report/evidence/IT Trend/operations 범위는 실행하지 않았고 외부 미검증 또는 후속 canonical 상태를 그대로 유지한다.

## 23. V05-R2 독립 REJECT 보완 self-audit

### 23.1 설계와 불변식

- Pack 해석 키는 `id + version + contractVersion + implementationDigest` 전체다. 기존 Portfolio `1.0.0`과 `2.0.0` 구현·digest는 변경하지 않고 `2.1.0`을 새 exact implementation으로 등록했으며, registry는 JSON 계약 graph를 등록 시 snapshot/deep-freeze하되 신뢰 함수 구현은 보존한다.
- historical restore는 저장된 exact non-legacy `DomainPackRef`, `MemoryUiSchema` 또는 null fallback, report/data/evidence/quality 계약을 그대로 운반한다. current-by-id 재해석은 없고 forged/missing ref는 proposal insert 전에 fail-closed한다.
- `MemoryUiSchema`는 own data descriptor만 검사하는 bounded JSON-only 계약이다. getter/accessor, function, symbol, non-enumerable·sparse state, cycle, unsafe prototype, unknown key, nonfinite value를 거부하고 recursion 전에 depth/node/count/byte budget을 적용하며 edit pointer는 `/value/...`, action pointer는 input schema로 resolve한다.
- Portfolio `2.1.0`은 NFKC/trim/case canonical identity와 account 생략 시 0/1/복수 candidate 규칙, currency가 포함된 새 position identity, 검증된 canonical `executedAt`, 6-decimal BigInt half-up 및 fees-once 계산을 사용한다.
- approval 마지막 automation CAS는 stale이면 `NOT NULL` 위반으로 같은 D1 batch 전체를 abort한다. retry·동시 동일 proposal·두 stale proposal race·중간 operation 뒤 late failure 모두 일부 snapshot/record/event/update/link를 남길 수 없다.
- persistence 변경은 forward-only `0015_memory_ui_contract_v2.sql`뿐이며 `0000`~`0014` byte는 보존했다. `0015` insert trigger는 historical null row를 허용하면서 FK-valid unknown-root execute payload와 최소 shape/bounds 위반을 SQL bypass에서도 거부한다.

### 23.2 R2 변경 표면과 직접 증거

- 계약·registry: `lib/memoryUiSchema.ts`, `lib/domainRegistry.ts`, `tests/memory-ui-schema.test.ts`, `tests/memory-kernel.test.ts`.
- exact historical Pack과 Portfolio reducer: `lib/domainPacks/portfolioTrackerV21.ts`, `lib/server/memoryKernelRepository.ts`, `tests/memory-kernel.test.ts`, `tests/api-integration.test.mjs`.
- DB 경계: `drizzle/0015_memory_ui_contract_v2.sql`, `drizzle/meta/0015_snapshot.json`, `drizzle/meta/_journal.json`, `tests/api-integration.test.mjs`.
- integration은 persisted V1 definition/intent와 active V2.1을 함께 만들고 restore proposal/approval의 exact ref, preserved UI fallback, prompt projection과 V1 behavior를 검증했다. V2.1 활성 중에도 old queued/replayed intent는 V1 ref·Memory v1·quantity 5 prompt를 유지하고 새 action은 V2.1을 사용한다.
- approval safety는 clean D1에서 동일 proposal 동시 승인 1 winner/1 stable 409, retry 409, 두 stale proposal 1 winner/1 409, 고의 late event failure 409를 검증하고 각각 정확한 row delta와 memory 불변/rollback을 확인했다.

| Gate | V05-R2 결과 | 판정 |
|---|---|---|
| Focused unit | `node --experimental-strip-types --test tests/memory-ui-schema.test.ts tests/memory-kernel.test.ts` → 27 passed, 0 failed | 성공 |
| Typecheck / lint | `npm run typecheck`, `npm run lint` → exit 0 | 성공 |
| Full unit | JS prelude 7/7, TypeScript 61/61 | 성공 |
| Security | `npm run test:security` → vulnerabilities 0 | 성공 |
| Build | `npm run build` → exit 0, 5/5 environments | 성공 |
| Drizzle | `npx drizzle-kit check` → Everything fine | 성공 |
| Outside-repo no-op generate | `C:\Users\dlryt\AppData\Local\Temp\schedio-v05-r2-schema-26631f7ef561414da1ff340ee05e22c1` → No schema changes | 성공 |
| Fresh + upgrade integration | final clean `npm run test:integration` → 1 passed, 0 failed, 475.13s; fresh through 0015, upgrade 0000~0012 then 0013~0015, FK 0 | 성공 |
| Superseded integration run | 0015가 더 이르게 막아 기존 오류 문구 regex만 불일치했고 제품 assertion은 통과했다. harness가 신규/기존 trigger 메시지를 모두 허용하도록 보강한 뒤 clean 재실행 성공 | superseded harness failure, 최종 성공 |
| Focused desktop/mobile E2E | generic table named focusable region, axe, no-overflow → 2 passed | 성공 |
| Full E2E | 13 passed, 7 project-scope skipped, 0 failed | 성공 |
| Core scan | `tests/core-domain-boundary.test.mjs` → 1 passed; generic JS `Symbol` descriptor 검사만 좁게 allowlist | 성공 |
| Migration/hash | accepted `0000`~`0014` 유지; 0015 SQL `81a3a38cf83886ec3f5632386580f6de6c9c5c0a4007b5f080d6044205253aec`, snapshot `30ec3fb5d536e448117a94d244274cd451a99ba3f5718a6127c705b124333879` | 성공 |
| Ledger / diff | canonical 55 unique, coverage 31 rows, unmapped 0, canonical table 10 tokens, trailing whitespace 0, `git diff --check` exit 0 | 성공 |

### 23.3 판정과 잔여 gate

- 기존 canonical 상태는 승격하지 않았다. BP-M01/M02/M03/M04, BP-U05/U06, BP-C03과 BP-C05/C06 V05 확장 증거는 이 R2 self-audit 뒤에도 `독립 감사 대기`다.
- simulator는 실제 모델 증거가 아니다. live model, remote staging, Pi timer/heartbeat, live market/provider fault, report/evidence/IT Trend/operations는 실행하지 않았으며 외부 미검증 또는 후속 canonical 범위로 남긴다.

## 24. V05-R3 독립 REJECT 보완 self-audit

### 24.1 설계와 불변식

- stale historical domain restore rebase는 저장된 proposed definition의 `kind`, full four-field `DomainPackRef`, report/memory UI/data/evidence/quality/validation/feedback 계약과 migration operations를 다시 제출하고 `preserveDefinitionContract`로 exact Pack 구현을 해석한다. nonlegacy missing·forged ref는 replacement insert 전에 fail-closed하며 원 proposal을 supersede하지 않는다. 명시적 `sha256:legacy`만 normal historical restore와 같은 제한 정책으로 현재 exact ref에 정규화한다.
- forward-only `0016_memory_ui_contract_v3.sql`은 `0015`와 그 이전 migration/snapshot을 수정하지 않는 companion INSERT guard다. historical NULL row와 기존 immutable UPDATE trigger는 유지하면서 nested member allowlist, control·format·option·bound, 안전한 pointer와 depth/byte/node budget, 지원 JSON Schema subset, field pointer resolution을 D1 경계에서도 domain-neutral하게 강제한다.
- action input JSON Schema의 local `$ref`는 앱과 D1에서 root JSON Pointer로 exact resolve한다. composition과 `$ref` closure를 함께 따라가는 유효한 `/order/amount` field는 허용하고, malformed·dangling·non-object target ref는 앱 preview와 D1 insert 모두 거부한다. 임의 외부 ref나 실행 코드는 허용하지 않는다.
- approval 원자성, append-only history, pinned RunIntent/checkpoint, generic renderer와 Advanced raw JSON, core domain neutrality 및 accepted V01~V05-R2 동작은 변경하지 않았다.

### 24.2 R3 변경 표면과 직접 증거

- exact restore rebase: `lib/server/memoryKernelRepository.ts`, `tests/api-integration.test.mjs`. clean D1에서 active Portfolio 2.1 중 exact V1 restore proposal을 stale로 만든 뒤 rebase·approve하여 V1 four-field ref/digest, historical UI fallback, feedback mappings, quantity 5 prompt, V1 reducer, checkpoint와 same-evidence replay를 확인했다. missing digest와 forged contractVersion rebase는 409, proposal count 불변, original pending·`supersededBy=null`이다. ordinary record proposal rebase도 기존 assertion을 유지한다.
- application contract: `lib/memoryUiSchema.ts`, `tests/memory-ui-schema.test.ts`. local `$ref`와 `allOf`를 거친 field path는 issue 0이며 dangling ref는 fail-closed한다. 기존 descriptor/getter 0-call, JSON-only bounds, unsafe pointer와 unsupported schema 공격 assertion을 그대로 통과한다.
- D1 contract: `drizzle/0016_memory_ui_contract_v3.sql`, `drizzle/meta/0016_snapshot.json`, `drizzle/meta/_journal.json`, `tests/api-integration.test.mjs`. 독립 audit의 nested `execute`와 `/constructor` payload, unknown nested keys, invalid control/options/format/bounds, over-depth·unsafe pointer, unsupported keyword/composition, unresolved field, dangling local `$ref`, byte/depth overflow를 direct D1에서 거부했다. 유효 Portfolio·Generic·local-ref+composition schema는 insert되고 기존 NULL rows는 upgrade 뒤 읽힌다.
- HTTP parity: 유효 local-ref UI Domain preview는 201로 exact schema를 제안한 뒤 reject됐고, dangling-ref UI preview는 400이며 proposal count를 늘리지 않았다.

| Gate | V05-R3 최종 결과 | 판정 |
|---|---|---|
| Focused unit | R3 original focus 27/27; local-ref 보완 후 `tests/memory-ui-schema.test.ts` 7/7 | 성공 |
| Typecheck / lint | local-ref 보완 후 `npm run typecheck`, `npm run lint` 각각 exit 0 | 성공 |
| Full unit | JS prelude 7/7, TypeScript 62/62, fail 0 | 성공 |
| Security / build | `npm run test:security` vulnerabilities 0; `npm run build` exit 0, 5/5 environments | 성공 |
| Drizzle / outside-repo generate | `npx drizzle-kit check` → Everything fine; 외부 임시 복사본 27 tables, no schema changes | 성공 |
| Fresh + upgrade integration | local-ref 최종 clean `npm run test:integration` → 1/1, 536.31초; fresh through 0016, upgrade through 0016, direct D1 guards와 FK 0 | 성공 |
| Superseded integration | 첫 R3 clean run은 `select` control의 missing options가 SQL NULL 3-valued logic로 통과하여 0/1이었다. `IS NOT 'array'` guard로 실제 결함을 수정했고 보완 전 clean 1/1 및 local-ref 보완 후 clean 1/1을 재현했다. | 실제 결함 발견·수정, 최종 성공 |
| Focused / full E2E | desktop/mobile 2/2; full 13 passed, 7 project-scope skipped, fail 0. local-ref 보완은 renderer를 변경하지 않았다. | 성공 |
| Core scan | `tests/core-domain-boundary.test.mjs` 1/1, 업무 도메인 branch/table 0 | 성공 |
| Migration / hash | accepted `0000`~`0015` bytes 유지; 0016 SQL `598751c56011c54e49fd6c162d72e08ffa6e0c4ccb417ec29c7a2d5d79c69991`, snapshot `953faaad073f2640eed7c05c66aa6b75abb122b12391b80023e0a5e41acaa289`; journal idx 16/tag `0016_memory_ui_contract_v3`, snapshot prevId가 0015 id와 일치 | 성공 |
| Ledger / diff | canonical 상태 승격 없음; 55 unique, coverage 31, unmapped 0, table 구조와 trailing whitespace, `git diff --check` 재검증 | 성공 |

### 24.3 판정과 잔여 gate

- 기존 canonical 행은 승격하지 않았다. BP-M01/M02/M03/M04, BP-U05/U06, BP-C03과 BP-C05/C06의 V05 확장 증거는 R3 self-audit 뒤에도 `독립 감사 대기`다.
- simulator는 실제 모델 증거가 아니다. live model, remote staging, Pi timer/heartbeat, live market/provider fault와 후속 report/evidence/IT Trend/operations는 완료로 주장하지 않으며 외부 미검증 또는 후속 canonical 범위로 남긴다.

## 26. V05-R5 embedded NUL·empty JSON Pointer parity self-audit

### 26.1 설계와 불변식

- R5는 R4 독립 REJECT의 두 persistence parity 항목만 보완한다. `lib/memoryKernel.ts`의 portable pattern validator는 U+0000을 길이·grammar 검사 전에 명시적으로 거부하고, forward-only `drizzle/0018_memory_ui_contract_v5.sql`은 `pattern` 값과 `patternProperties` key를 BLOB으로 변환해 `x'00'` byte를 찾으므로 SQLite text `length`/`substr`의 NUL 종료 의미에 의존하지 않는다. 다른 control 문자나 기존 유효 portable pattern 정책은 바꾸지 않았다.
- 0018 ref tokenizer는 `remainder IS NULL`을 “token 없음”, 빈 문자열을 “빈 token 하나 남음”으로 구분한다. ordinal과 token count로 정확히 마지막 token까지 소비한 object만 target으로 인정하고, 동일 exact target을 ref cycle edge에도 사용한다. 실제 빈 key가 있는 `#/$defs/`와 두 개의 연속 빈 token을 정확히 찾는 ref는 허용하며, `#/$defs/group/`와 target이 하나 부족한 연속 빈 token ref는 거부한다.
- 0018은 INSERT companion trigger뿐이며 `0000`~`0017` SQL/snapshot을 수정하지 않았다. historical NULL readability, 0014/0015 immutable UPDATE guard, preview→explicit approval, append-only history, pinned execution inputs, exact Pack identity, generic renderer와 core 업무-domain neutrality는 그대로 유지했다.

### 26.2 R5 변경 표면과 직접 증거

- application·unit: `lib/memoryKernel.ts`, `tests/memory-ui-schema.test.ts`. plain U+0000과 NUL+`**`·`^`·`{00001}`·`]`·300 literals를 `pattern` 및 `patternProperties`에서 모두 거부하고 기존 safe patterns, 실제 빈 token과 유효 연속 빈 token ref, dangling single/consecutive empty ref를 검증한다.
- persistence·lineage: `drizzle/0018_memory_ui_contract_v5.sql`, `drizzle/meta/0018_snapshot.json`, `drizzle/meta/_journal.json`. 0018 snapshot은 0017 ID를 `prevId`로 가지며 ID 필드를 제외한 schema graph가 동일하다.
- HTTP·full-chain D1: `tests/api-integration.test.mjs`. 모든 NUL matrix와 dangling trailing/consecutive empty ref는 HTTP 400이고 proposal count가 늘지 않으며 direct D1 insert도 v5에서 거부한다. 실제 빈 token과 유효 연속 빈 token ref는 HTTP 201 후 reject되고 direct D1에도 exact ref 그대로 저장된다. fresh·upgrade through 0018, historical NULL read, immutable UPDATE, FK 0과 기존 V01~V05 lineage를 같은 clean run에서 검증했다.
- 독립 21-case differential probe는 두 safe pattern을 양쪽에서 허용하고 여섯 NUL shape의 `pattern`/`patternProperties` 12건, single/consecutive dangling ref와 empty-target cycle을 양쪽에서 거부했으며 valid single/consecutive empty refs를 양쪽에서 허용했다. mismatch 0, historical NULL 1, FK violation 0이었다.

| Gate | V05-R5 최종 결과 | 판정 |
|---|---|---|
| Focused unit | `tests/memory-ui-schema.test.ts` + `tests/memory-kernel.test.ts` 30/30 | 성공 |
| Typecheck / lint | `npm run typecheck`, `npm run lint` 각각 exit 0 | 성공 |
| Full unit | JS prelude 7/7, TypeScript 64/64, fail 0 | 성공 |
| Security / build | production vulnerabilities 0; build 5/5 environments | 성공 |
| Drizzle / outside-repo generate | `npx drizzle-kit check` 성공; `C:\Users\dlryt\AppData\Local\Temp\schedio-v05-r5-schema-6e04357d7ecd4cc9b7d2ef76358be4c6` 27 tables, no schema changes | 성공 |
| Fresh + upgrade integration | 최종 clean `npm run test:integration` 1/1, 619.73초; fresh·upgrade through 0018, HTTP/direct D1 matrix, NULL/immutable/FK 및 기존 lineage 통과 | 성공 |
| Focused / full E2E | desktop/mobile focus 2/2; 변경 없는 full retry 13 passed, 7 project-scope skipped, fail 0 | 성공 |
| Core / differential | core boundary 1/1, 업무 branch/table 0; independent app/D1 matrix 21 cases, mismatch 0 | 성공 |
| Migration / hash | accepted `0000`~`0017` 유지; 0018 SQL `d930de0ad4891b0fc2d16175cbef6787c3834131f5ed1183f6e7ff75998eec52`, snapshot `685cad5325c969ce8ffe702dc5adb7b8e762f87e1eaa10c15a8312bd2e669493`; journal idx 18/tag `0018_memory_ui_contract_v5` | 성공 |
| Ledger / preservation | canonical 상태 승격 없음; 55 unique, coverage 31, unmapped 0, trailing whitespace·diff·staging 재검증 | 성공 |

Superseded 결과도 보존한다. 첫 integration은 source unit과 SQL probe를 통과한 뒤 stale `dist` HTTP가 plain NUL을 201로 반환해 0/1이었고, 현재 source를 build한 뒤 새 clean context에서 재현되지 않았다. 다음 clean run은 v5가 기존 R3 dangling payload를 올바르게 먼저 거부했지만 helper가 v3/v4 문자열만 허용해 0/1이었으며, companion v3/v4/v5 중 어느 fail-closed guard가 먼저 거부해도 수용하도록 assertion만 보정한 뒤 clean 1/1을 통과했다. 최종 valid-consecutive 보강 뒤 clean 1/1을 다시 통과했다. 첫 full E2E는 기존 keyboard locator timeout 후 Wrangler가 종료돼 4 passed·9 failed·7 skipped였으나 변경 없는 retry가 13 passed·7 skipped·0 failed여서 superseded local harness failure로 분류한다.

### 26.3 판정과 잔여 gate

- canonical 행은 승격하지 않았다. BP-M01/M02/M03/M04, BP-U05/U06, BP-C03과 BP-C05/C06의 V05 확장 증거는 R5 self-audit 뒤에도 `독립 감사 대기`다.
- local simulator와 D1/Playwright 증거는 live model·remote staging·실 Pi·live provider 증거가 아니다. report/evidence/IT Trend/operations 후속 slice와 해당 외부 gate도 완료로 주장하지 않는다.

## 25. V05-R4 D1/application JSON Schema parity self-audit

### 25.1 설계와 불변식

- R4는 R3 독립 REJECT의 action `inputSchema` persistence parity 한 항목만 보완한다. 앱과 D1이 함께 지원하는 portable pattern subset은 Unicode literal, `.`, ASCII 영문·숫자 범위를 가진 문자 클래스, 시작/끝 anchor, `?`·`*`·`+`, 네 자리 이하 exact `{n}`이다. SQLite에서 JavaScript와 안전하게 같은 의미를 재현할 수 없는 escape, group/lookaround, alternation, backreference, range quantifier는 양쪽에서 보수적으로 거부한다. 기존 실제 패턴 `^https?://`, `^[a-f0-9]{64}$`과 arbitrary domain의 단순 안전 패턴은 계속 유효하다.
- local `$ref`는 `#` 또는 `#/...`만 허용하고 각 pointer token의 `~0`·`~1` 외 escape, trailing `~`, unsafe decoded segment, 외부·dangling·non-object target과 pointer budget 초과를 fail-closed한다. containment, `$defs`/properties, allOf/anyOf/oneOf와 ref edge를 하나의 유한 reachability graph로 만들어 direct 및 composition-mediated cycle을 명시적으로 거부한다.
- forward-only `0017_memory_ui_contract_v4.sql`은 companion INSERT trigger만 추가한다. `0016`과 이전 SQL/snapshot은 수정하지 않았고 historical NULL readability 및 기존 immutable UPDATE trigger를 유지한다. core renderer, approval, append-only history, pinned inputs, exact historical Pack과 업무-domain-neutral DB 경계는 변경하지 않았다.

### 25.2 R4 변경 표면과 직접 증거

- application: `lib/memoryKernel.ts`의 `validateSafePattern`을 documented portable parser로 고정했다. `tests/memory-ui-schema.test.ts`는 유효 local ref+composition+safe pattern과 malformed `~2`, trailing `~`, external/unsafe/dangling ref, direct/composition cycle, lookaround, nested repetition, backreference, repeated dot wildcard, overlength와 malformed class를 검증한다.
- persistence: `drizzle/0017_memory_ui_contract_v4.sql`, `drizzle/meta/0017_snapshot.json`, `drizzle/meta/_journal.json`. ref token 검사, exact target walk, containment+ref cycle closure와 동일 portable pattern grammar를 domain-neutral SQL로 강제한다.
- HTTP/direct D1: `tests/api-integration.test.mjs`는 valid acyclic local ref+composition 및 safe pattern preview/persist를 허용하고 모든 invalid HTTP preview가 400이며 proposal count를 늘리지 않음을 검증한다. 같은 payload를 direct D1에 주입해 거부하고 valid Generic/Portfolio/local-ref/safe-pattern definition, upgrade-era NULL row, fresh·upgrade migration과 FK 0을 확인한다. 별도 in-memory SQLite adversarial probe도 valid 1건과 malformed escape·mixed containment/ref cycle·safe-pattern 음성 10건을 0017 단독으로 확인했다.

| Gate | V05-R4 최종 결과 | 판정 |
|---|---|---|
| Focused unit | `tests/memory-ui-schema.test.ts` + `tests/memory-kernel.test.ts` 최종 29/29 | 성공 |
| Typecheck / lint | `npm run typecheck`, `npm run lint` 각각 exit 0 | 성공 |
| Full unit | JS prelude 7/7, TypeScript 63/63, fail 0 | 성공 |
| Security / build | production vulnerabilities 0; build 5/5 environments | 성공 |
| Drizzle / outside-repo generate | `npx drizzle-kit check` 성공; `C:\Users\dlryt\AppData\Local\Temp\schedio-v05-r4-schema-ctx62e650bb6297` 27 tables, no schema changes | 성공 |
| Fresh + upgrade integration | 최종 `npm run test:integration` 1/1, 574.45초; fresh·upgrade through 0017, HTTP no-insert, direct D1, historical NULL, FK 0 | 성공 |
| Focused / full E2E | desktop/mobile focus 2/2; 최종 full 13 passed, 7 project-scope skipped, fail 0 | 성공 |
| Core / standalone SQL probe | core boundary 1/1, 업무 branch/table 0; 0017-only SQLite valid 1·invalid 10 통과 | 성공 |
| Migration / hash | accepted `0000`~`0016` bytes 유지; 0017 SQL `0c178ecd98f45cc1615312f461e6b1fe5620c2ffc439012afa385df4d2c24374`, snapshot `3ee7dd36cb5a6037484bfc757a07b4935412de338d6715c4bbf294bc20a05375`; journal idx 17/tag `0017_memory_ui_contract_v4`, snapshot prevId가 0016 id와 일치 | 성공 |
| Ledger / diff | canonical 상태 승격 없음; 55 unique, coverage 31, unmapped 0, Markdown-aware table 구조와 trailing whitespace, staged diff 0, `git diff --check` 재검증 | 성공 |

Superseded 결과는 숨기지 않는다. 첫 focused unit은 새 거부 메시지가 기존 `/반복/` assertion을 만족하지 않아 28/29였고 메시지에 group repetition 분류를 명시한 뒤 최종 29/29였다. 첫 integration은 새 v4 trigger가 올바르게 거부했지만 기존 helper가 v3 오류 문자열만 허용해 0/1이었으며 v3/v4 companion 중 어느 것이 먼저 거부해도 수용하도록 바꾼 뒤 clean 1/1이었다. 첫 full E2E는 Wrangler dev proxy가 빈 오류로 약 60초에 종료되어 최초 기존 keyboard test timeout 뒤 8건이 connection-refused로 연쇄 실패했지만, 변경 없이 재실행한 full gate는 13 passed·7 skipped·0 failed여서 superseded local harness failure로 분류한다.

### 25.3 판정과 잔여 gate

- canonical 행은 승격하지 않았다. BP-M01/M02/M03/M04, BP-U05/U06, BP-C03과 BP-C05/C06의 V05 확장 증거는 R4 self-audit 뒤에도 `독립 감사 대기`다.
- simulator는 실제 모델 증거가 아니다. live model, remote staging, Pi timer/heartbeat, live market/provider fault와 후속 report/evidence/IT Trend/operations는 완료로 주장하지 않으며 외부 미검증 또는 후속 canonical 범위로 남긴다.

## 27. V05-R5 독립 ACCEPT와 canonical 승격

- 2026-07-29 독립 read-only 감사 `task_865fc72724ee` / `ctx_ed039b42a475`가 `ACCEPT`를 판정했다. 외부 보고서는 `C:\Users\dlryt\AppData\Local\Temp\schedio-v05-r5-independent-audit.md`에 있고 감사자는 저장소 파일을 수정하지 않았다.
- 독립 app/full-D1 25-case differential은 mismatch 0이었다. NUL 12 placements를 거부하고 safe patterns 3건과 valid single/consecutive empty-token refs를 허용했으며 dangling·malformed·empty-target cycle을 거부하고 shared DAG를 허용했다. split upgrade는 historical NULL, immutable UI/Pack UPDATE guards, journal/snapshot lineage와 FK 0을 재현했다.
- 독립 gate는 focused 30/30, full unit 7/7+64/64, typecheck·lint·security·build·Drizzle/no-op generate, clean integration 1/1(653.1초), focused desktop/mobile E2E 2/2, full E2E 13 passed·7 intentional skipped·0 failed, core boundary 1/1, ledger 55/55·coverage 31·unknown/unmapped 0, staged 0과 동일 checkout 상태를 통과했다.
- 이 증거로 BP-C03, BP-M01/M02/M03/M04, BP-U05/U06을 `충족`으로 승격하고 BP-C05/C06의 V05 복수-operation·exact-Pack 확대분도 독립 승인된 것으로 기록했다. 다른 canonical 상태는 바꾸지 않는다.
- 이 승격은 V05 범위에 한정된다. report renderer/history, 추가 evidence projection, IT Trend, live market/news provider, provider fault·partial source, 실모델, remote staging, Pi wall-clock timer/heartbeat와 operations/release gate는 계속 미구현 또는 외부 미검증이다.

## 28. V06 immutable report artifact·source integrity·history self-audit

### 28.1 설계와 불변식

- 현재 write envelope는 `2.0`이며 model source에는 `evidenceId`와 표시 제목만 허용한다. `lib/resultIntegrity.ts`가 정확한 pinned `EvidenceSnapshot.items`에서 URL, publisher, publishedAt, capturedAt, freshness, fetch/trust/content 상태를 서버 소유 값으로 투영한다. unknown·duplicate·failed/missing evidence, claim/source 불일치와 model provenance 위조는 정상 artifact 저장 전에 fail-closed한다.
- `ResultArtifact` read model의 provenance는 현재 automation pointer가 아니라 정확한 run, checkpoint, trigger version, PromptVersion, MemorySnapshot, EvidenceSnapshot, DomainDefinitionVersion과 full Pack ref에서 조립한다. current non-legacy dependency 누락·불일치는 409이며, 과거 1.0/no-version envelope는 row rewrite 없이 `legacy_unverified` compatibility view로만 읽힌다. raw output은 `includeRaw=1` disclosure에서만 가져오고 기본 artifact/run 응답은 private no-store다.
- citation claim이 0건이면 coverage를 1로 꾸미지 않고 `citationState=not_applicable`, `citationCoverage=null`로 저장·표시한다. historical numeric summary는 `legacy_numeric`으로 읽히며 현재 검증값으로 승격하지 않는다.
- `lib/reportProjection.ts`와 `components/ReportDataRenderer.tsx`는 pinned report schema의 label/property order를 사용해 object·array·scalar·null을 data-only React text로 렌더한다. depth/node/item/text budget과 schemaless fallback을 두고 HTML/code 실행이나 업무 field inference가 없다.
- run history는 모든 상태의 exact row를 keyboard button으로 선택하며 selected run ID를 workspace refresh에서 유지한다. 선택한 failed/data-insufficient run은 다른 successful artifact로 fallback하지 않는다. evidence UI는 source/published/captured, fetch succeeded/failed/missing과 freshness fresh/stale/unknown을 별도 상태로 표시한다.
- forward-only `0019_result_artifact_integrity.sql`은 accepted artifact의 structured content/renderer/validation/createdAt과 EvidenceSnapshot UPDATE를 차단하되 기존 raw-body lifecycle purge와 명시적 retention delete는 보존한다. 0000~0018 SQL/snapshot byte는 변경하지 않았다.

### 28.2 구현 표면과 직접 증거

- contracts/projection: `types/automation.ts`, `types/platform.ts`, `lib/resultSchema.ts`, `lib/resultIntegrity.ts`, `lib/resultEvaluator.ts`, `lib/reportProjection.ts`, `lib/mockModelGateway.ts`, `lib/server/modelGateway.ts`, `lib/server/evaluationService.ts`.
- exact execution/read API: `lib/server/executionService.ts`, `lib/server/schedioRepository.ts`, `lib/client/schedioApi.ts`, `app/api/runs/[id]/route.ts`, `app/api/runs/[id]/artifact/route.ts`.
- generic UI/history: `components/ReportDataRenderer.tsx`, `components/ResultWorkspace.tsx`, `components/AutomationDetailPanel.tsx`, `app/globals.css`.
- persistence: `drizzle/0019_result_artifact_integrity.sql`, `drizzle/meta/0019_snapshot.json`, `drizzle/meta/_journal.json`.
- tests: `tests/result-schema.test.ts`, `tests/result-integrity.test.ts`, `tests/report-projection.test.ts`, `tests/fixtures.ts`, `tests/core-domain-boundary.test.mjs`, `tests/api-integration.test.mjs`, `tests/e2e/dashboard.spec.ts`, `package.json`.

Integration은 current artifact 기본 응답에 raw가 없고 private no-store임, cross-owner 404, exact Prompt/Memory/Evidence/Domain/report schema provenance, raw opt-in, legacy bytes 불변과 visible unverified adapter, 두 historical run의 서로 다른 Prompt/Memory/Evidence/trigger/checkpoint lineage, direct artifact/EvidenceSnapshot UPDATE 거부와 retention 성공을 검증한다. runtime evidence 성공 run은 structured source의 모든 서버 필드를 exact persisted EvidenceSnapshot JSON과 직접 비교하며 V04 data-insufficient/fail·V05 Portfolio/pinned-run 전체 assertion을 함께 통과한다.

| Gate | V06 최종 결과 | 판정 |
|---|---|---|
| Baseline | edit 전 `npm run typecheck` exit 0; focused result schema 6/6 | 성공 |
| Focused / full unit | V06 focused 12/12; full JS 7/7 + TS 70/70 | 성공 |
| Typecheck / lint | 최종 각각 exit 0 | 성공 |
| Security / build | production vulnerabilities 0; vinext 5/5 environments | 성공 |
| Drizzle / outside-repo generate | `npx drizzle-kit check` 성공; `C:\Users\dlryt\AppData\Local\Temp\schedio-v06-schema-probe` 27 tables, no schema changes | 성공 |
| Fresh + upgrade integration | 최종 clean `npm run test:integration` 1/1, 661.54초; fresh·upgrade through 0019, restore/retention, FK 0 | 성공 |
| Focused E2E | desktop V06 pass; mobile clean rerun 1/1; keyboard, axe, overflow, exact history/provenance/evidence 상태 | 성공 |
| Full E2E | Wrangler 장기 proxy 중단을 서버 재시작 경계로 격리한 전체 desktop 7 pass·3 skip + mobile 6 pass·4 skip = 13 pass·7 intentional skip | 성공, superseded harness 실패 별도 기록 |
| Core boundary | 1/1; 새 renderer/projection/server helper 포함 업무-domain branch/table 0 | 성공 |
| Migration / hash | accepted 0000~0018 SQL/snapshot hash 일치; 0019 SQL `f1ef4c87907bd94f6edee7c265b7a26907a5c15d20675100a7fb9106fdc89f91`, snapshot `2dca3019c126c312ffd43a1e3f011a9dec88150c34610e8aec46b3e2477baed5`; journal idx 19/tag `0019_result_artifact_integrity` | 성공 |
| Diff / staging | `git diff --check`와 staged-empty를 최종 재검증; shared checkout uncommitted 유지 | 성공 |

Superseded 결과를 숨기지 않는다. Integration의 앞선 네 실행은 새 assertion fixture가 citation 상태, legacy 필수 필드, evidence read-model의 ID 및 sourceRef/URL 의미를 잘못 기대해 각각 중단됐고 제품 계약을 약화하지 않고 fixture를 바로잡은 뒤 clean 1/1이었다. 첫 focused E2E는 memory 0 fixture 오류, 다음은 Wrangler `ProxyWorker Network connection lost`, 다음 mobile은 30초 timeout이었으며 범용 seed와 90초 test budget 뒤 desktop/mobile 모두 통과했다. 첫 full E2E는 focused state 오염으로, 다음 clean full은 empty-workspace artifact state의 실제 React 오류로 실패해 guard를 수정했다. 마지막 단일 full 명령은 desktop 1~9 통과 뒤 Wrangler proxy가 종료됐으나 clean state를 유지하고 서버만 재시작한 project별 전체 실행은 합계 13 passed·7 skipped였다.

### 28.3 판정과 잔여 gate

- BP-C07, BP-E07, BP-E08, BP-E12, BP-U07, BP-U08 canonical 행은 이 self-audit에서 승격하지 않고 기존 상태를 유지한다. 위 로컬 증거는 `독립 감사 대기`이며 independent acceptance 전 충족으로 주장하지 않는다.
- simulator는 실모델 증거가 아니다. live model, remote staging, Pi, live provider와 market/news, partial-source/provider-fault, Pack evaluator/publish-risk 잔여 BP-E09, occurrence/global navigation, IT Trend, operations/release/deployment은 이번 V06 범위 밖이며 완료로 주장하지 않는다.

## 29. V06-R1 renderer budget·raw purge·run-keyed disclosure self-audit

### 29.1 설계와 불변식

- `lib/reportProjection.ts`는 반환 node를 만들기 전에 하나의 전역 budget에서 slot을 예약한다. sibling traversal은 budget 소진 시 즉시 멈추며 omission region마다 marker를 최대 하나만 예약하므로 marker를 포함한 전체 반환 node 수가 256을 넘지 않는다. scalar·label·marker text는 ellipsis를 포함해 최대 2,000 UTF-16 code unit이고 surrogate pair 경계에서 자르지 않는다.
- forward-only `drizzle/0020_result_artifact_raw_purge.sql`은 `result_artifacts.raw_output`, `raw_output_ref`, `raw_output_bytes` UPDATE를 정확한 no-op 또는 terminal `NULL`/`NULL`/`0` 전이로만 제한한다. forge·rehydration·ref substitution·partial clear·bytes-only 변경은 거부하고 기존 retention/R2 cleanup의 coordinated purge 및 whole-row DELETE는 보존한다. 0000~0019 SQL/snapshot은 수정하지 않았다.
- `components/AutomationDetailPanel.tsx`의 raw disclosure state는 run ID와 monotonically increasing request sequence에 묶인다. selection·새 run·unmount가 이전 request를 무효화하며 늦은 A 응답은 B의 loading/error/value를 덮지 않고, B 오류 뒤 disclosure 재시도와 A→B→A 선택은 exact run 상태만 표시한다. 기본 artifact 응답의 raw omission과 명시적 `includeRaw=1` 계약은 바꾸지 않았다.

### 29.2 직접 증거와 복구 후 상태

- `tests/report-projection.test.ts` adversarial wide/deep/mixed/Unicode matrix는 최종 4/4였다. 모든 반환 node를 재귀 계수해 `<=256`, 모든 scalar·marker·label text의 `<=2000`, surrogate 무결성, deterministic truncation과 hostile-looking string의 inert text 보존을 검증한다.
- isolated full-chain D1 probe는 no-op과 coordinated terminal purge를 허용하고 forge, rehydrate, partial clear, ref substitution, bytes-only 변경의 다섯 금지 UPDATE를 모두 `result artifact raw output is purge-only`로 거부했으며 최종 raw 상태가 정확히 `NULL`/`NULL`/`0`임을 확인했다. `tests/api-integration.test.mjs`에는 fresh/upgrade 0020 적용, retry R2 cleanup, authorized delete와 FK 검증 assertion이 포함된다.
- `tests/e2e/dashboard.spec.ts`의 지연-response 시나리오는 A raw request를 보류한 상태에서 B를 선택하고 B의 첫 오류 후 재시도해 B raw를 표시한 뒤 A를 해제한다. focused desktop 실행은 1/1이었고 A raw가 B에 나타나지 않으며 B가 독립적으로 fetch됨을 검증했다.
- R1 작업 중 `npm run typecheck`, `npm run lint`, `npm run test:unit`(JS 7/7 + TypeScript 72/72), `npm run build`(5/5), `npm run test:security`(0 vulnerabilities), `npx drizzle-kit check`가 통과했다. 0020 snapshot은 0019 ID를 exact `prevId`로 가지며 schema graph가 동일하고 journal은 idx 20/tag `0020_result_artifact_raw_purge`다.
- 장기 `npm run test:integration`은 실행 중 worker terminal interruption으로 최종 출력이 유실되었으므로 이 self-audit에서 full-integration pass로 주장하지 않는다. coordinator recovery 과정에서 원래 D1/R2 state는 복구되고 생성된 진단 state는 repository 밖 Temp에 보존되었다.

### 29.3 판정과 잔여 gate

- 독립 REJECT의 세 직접 blocker에 대한 구현과 focused 증거는 일치하지만 BP-C07, BP-E07, BP-E08, BP-E12, BP-U07, BP-U08 canonical 행은 승격하지 않고 독립 재감사 대기로 유지한다. 장기 full integration 및 complete desktop/mobile matrix의 이번 worker terminal 최종 출력은 미확정이다.
- simulator는 실모델 증거가 아니다. live model/provider, remote staging, Pi/deployment, production retention job, market/news·IT Trend·operations 및 후속 blueprint slice는 계속 외부 미검증 또는 범위 밖이다.

## 30. BP-S04 versioned CalendarProviderRegistry worker self-audit

### 30.1 설계와 경계

- `CalendarProviderRef`는 provider `id`, `version`, `implementationDigest`의 exact tuple이고 `calendar-provider/{id}/{version}/{digest}` canonical 문자열로 불변 `ScheduleTriggerDefinitionVersion.calendarRef`에 고정한다. registry 등록은 exact `DomainPackRef`를 source로 요구하며 trusted code에서만 가능하고, HTTP·User-defined 입력으로 handler를 등록하거나 실행하는 경로는 추가하지 않았다.
- occurrence compiler는 기존 recurrence와 사용자 holiday를 먼저 적용한 뒤 provider의 domain-neutral `closed` 또는 `adjustedTime` 결과만 사용한다. explicit canonical ref의 missing version 또는 digest mismatch는 fail closed하며 provider 부재는 기존 weekday·사용자 holiday·timezone/DST 경로를 그대로 사용한다.
- 기존 `calendar_ref` TEXT가 exact ref와 immutable schedule-version provenance를 이미 저장하므로 DB 구조 변경이나 0021 migration은 만들지 않았다. 기존 저장·authoring 호환을 위해 `generic/business-days/v1`은 trusted Generic Pack에 결박된 no-op compatibility alias로만 명시 해석하고 새 preview/create/update 저장 값은 exact canonical ref로 정규화한다.

### 30.2 구현 표면과 직접 증거

- 계약·registry·compiler는 `types/schedule.ts`, `lib/calendarProviderRegistry.ts`, `lib/schedule.ts`에 있고, 입력 정규화는 `lib/server/validation.ts`, dispatcher advancement와 legacy primary projection 재계산 연결은 각각 `lib/server/executionService.ts`, `lib/server/schedioRepository.ts`에 있다.
- `tests/schedule.test.ts` focused 9/9는 exact v1/v2 선택, closed-day skip, shortened-day time adjustment, missing/mismatched explicit ref와 미등록 exact DomainPack source 거절, 등록 원본 mutation 후 descriptor/ref/handler 불변, provider 없는 fallback과 legacy alias, IANA timezone/DST를 검증했다. `npm run typecheck`와 `npm run lint`도 exit 0이었다.
- 이 bounded worker 요청에 따라 full integration·E2E·regression은 실행하지 않았다. added-line core scan, migration 비변경, ledger canonical 상태 비승격과 `git diff --check`는 최종 worker report에 기록한다.

### 30.3 self-verdict와 잔여 gate

- BP-S04의 최소 registry/occurrence-planning 계약은 로컬 focused 증거와 일치하지만 canonical BP-S04 행은 이 self-audit에서 승격하지 않고 독립 감사 대기로 유지한다. 실제 외부 calendar provider, remote staging, live-model, Pi/deployment 및 후속 blueprint 범위는 검증·완료로 주장하지 않는다.

## 31. BP-E09/E10 publication-quality + BP-E05 Portfolio-half worker self-audit

### 31.1 Design and immutable provenance

- `lib/publicationEvaluator.ts` defines a domain-neutral trusted evaluator registry. Each registration has an exact `id`/`version`/`implementationDigest` and is bound to one exact immutable `DomainPackRef`; descriptor/list surfaces expose only the frozen ref, never an executable handler. Generic result schema, citation, and pinned evidence-quality validation runs first, then an explicitly registered Predefined Pack evaluator, and outcome precedence `blocked > data_insufficient > pass` prevents a Pack from weakening a generic result.
- New service-created RunIntents and immutable ExecutionCheckpoints pin the canonical publication pipeline identity in the existing `result_validator_version` field. Result artifacts persist the complete server-computed `PublicationDecision` in immutable `validation_summary_json`, and read provenance exposes the same pipeline identity/decision. Reads recompute the complete outcome, normalized violations, and exact refs from the pinned result, EvidenceSnapshot, and evidence-quality decision; mismatch fails closed. Existing `0019_result_artifact_content_immutable` rejects direct D1 mutation of `validation_summary_json`, including a blocked-to-pass rewrite.
- Existing storage is sufficient: RunIntent/Checkpoint `result_validator_version`, immutable artifact validation JSON, exact DomainPack refs, and the 0019 update guard provide the required lineage, so no `0021` migration was added. Historical exact Portfolio 1.0/2.0/2.1 Packs and legacy generic validator checkpoints remain readable/replayable; new exact Portfolio publication behavior is isolated in Pack version 2.2.

### 31.2 Portfolio-only trusted policy and local evidence

- `lib/domainPacks/portfolioTrackerV22.ts` is the only business-aware implementation. Its trusted evaluator blocks concrete buy/sell actions containing quantity or price unless a required, fresh, successful evidence item with exact adapter provenance passed the pinned evidence-quality decision and is linked by the action, a result claim, and a projected source. Scenario/risk discussion without a concrete action remains allowed. Core evaluator/runtime code contains no Portfolio, finance, market, news, or technology condition branch and performs no adapter-ID dispatch.
- Focused evaluator/result/registry/Portfolio/history tests pass 32/32, including generic-first ordering, monotonic stricter composition, exact Pack/evaluator mismatch rejection, Generic no-code fallback, action block/pass/discussion, model-forged decision rejection, complete stored-decision tamper rejection, and same-evidence byte stability. `npm run typecheck`, targeted ESLint, `tests/core-domain-boundary.test.mjs` (1/1), core branch/adapter-ID scan, no-0021 check, and `git diff --check` pass. Full repository lint currently remains red only in concurrent V06 UI files `AutomationDetailPanel.tsx` and `SchedioDashboard.tsx` (three React hook errors plus one warning); this worker did not modify or weaken those shared changes.

### 31.3 Strict self-verdict and nonclaims

- The bounded local implementation is ready for independent audit, but canonical BP-E05/BP-E09/BP-E10 rows are not promoted here. BP-E05 remains incomplete because the IT half is explicitly outside this slice; BP-E09 still has its other declared policy/risk work and BP-E10 requires independent acceptance. BP-E07, live providers/models, remote staging, Pi, provider-fault gates, and all other Packs remain unimplemented or externally unverified.

## 32. BP-S04-R1 preserved calendar reference remediation self-audit

- The independent BP-S04 audit at `C:\Users\dlryt\AppData\Local\Temp\schedio-s04-independent-audit.md` rejected blocker B1: the legacy top-level schedule PATCH reused a preserved compatibility-primary `calendarRef` alias instead of resolving it to an exact trusted provider identity before planning and appending the replacement version.
- `updateAutomation` now canonicalizes a non-null preserved primary calendar reference exactly once, before preparing or executing any replacement-version or automation write, and reuses that exact value for next-run calculation, compatibility config, and the new immutable `ScheduleTriggerDefinitionVersion`. The historical alias version remains byte-for-byte unchanged; missing or forged preserved refs return `VALIDATION_ERROR` before the automation revision, trigger pointer/revision, or version count changes.
- Focused schedule tests pass 10/10; `tests/api-integration.test.mjs` contains direct D1 lineage and no-write assertions and passes syntax validation. Typecheck and targeted ESLint pass, no migration was added or edited, and full integration/E2E/regression were intentionally not run for this narrow remediation; canonical BP-S04 remains unchanged pending independent re-audit.

## 33. BP-E09/E10 + BP-E05 Portfolio-half R1 worker self-audit

### 33.1 Independent blockers and bounded design

- The independent audit `C:\Users\dlryt\AppData\Local\Temp\schedio-e09-e10-independent-audit.md` rejected three bounded defects: Portfolio 2.2 treated ordinary runtime variables as market evidence, covered only a narrow buy/sell shape, and exposed a production evaluator registration boundary that did not prove DomainRegistry ownership.
- Historical Portfolio 1.0/2.0/2.1/2.2 identities and behavior remain registered unchanged. New Portfolio 2.3 alone installs a trusted Pack-owned `portfolio_market_snapshot` adapter through the generic DomainRegistry registration hook and binds its actionable-output evaluator to the exact installed adapter id/version/source-derived digest, exact requirement ID, and pinned quality-decision evidence IDs.
- The 2.3 Pack-owned structured contract covers buy, sell, hold, rebalance, target-allocation/targetWeights, and generic `StructuredResult.actionItems` with declarative evidence mapping. Concrete/actionable output requires fresh, succeeded, primary, exact market items linked by the action, a claim, and a projected source; runtime variables, public HTTP, forged refs, wrong requirements, stale/failed/unlinked items, and missing quality-decision membership cannot authorize publication, while discussion-only output remains allowed.

### 33.2 Registry ownership, verification, and nonclaims

- Production evaluator registration is now private to DomainRegistry's exact four-field Pack transaction. Immutable object ownership, capability/ref agreement, duplicate detection, and adapter/evaluator preflight occur before commit; fabricated descriptors, forged Pack/evaluator digests, copied objects, missing registrations, duplicates, and failed registration are rejected without leaving an exact Pack/evaluator registration behind. The former independently callable production registration function/class is absent.
- Focused evaluator/result/memory/evidence-registry tests pass 52/52; `npm run typecheck`, targeted ESLint, core-boundary 1/1, exact adapter digest resolution, core Pack-term/adapter-ID branch scans, and raw-registration-boundary scan pass. The migration inventory remains 21 files ending at `0020_result_artifact_raw_purge.sql`, no 0021 exists, the migration-manifest digest is `9ee31060584a91b955aae201caabd227773ea726aec8899d3591c7524556cecc`, and the Blueprint digest remains `1796ce17ec1d0a87b8bdd3fa3e341d1d7555463a0b599143e1001a662797bfc3`.
- Canonical BP-E05/BP-E09/BP-E10 rows are not promoted by this worker self-audit. BP-E05 remains partial because the IT half is explicitly out of scope; BP-E07, live providers/models, remote staging, Pi/deployment, provider-fault injection, full integration, and E2E remain unimplemented, externally unverified, or intentionally not run for this bounded remediation.

## 34. BP-S07 self-host scheduler driver·heartbeat worker self-audit

### 34.1 설계와 forward-only lineage

- Cloudflare scheduled handler와 인증된 `POST /internal/scheduler/tick`은 같은 `observedSchedulerTick` 경계를 호출한다. 이 경계만 canonical `schedulerTick`을 한 번 실행하고 성공·실패 모두에 bounded count/error code를 포함한 단일 observation을 append하므로 caller별 이중 기록 경로가 없다.
- forward-only `0021_needy_tomas.sql`은 domain-neutral `scheduler_tick_observations`와 latest-time index를 추가한다. 행 UPDATE는 DB trigger가 거절하고 retention을 위한 명시적 DELETE만 허용한다. 현재 0000~0020 manifest SHA-256 `9ee31060584a91b955aae201caabd227773ea726aec8899d3591c7524556cecc`와 Blueprint SHA-256 `1796ce17ec1d0a87b8bdd3fa3e341d1d7555463a0b599143e1001a662797bfc3`는 유지됐다.
- authenticated `GET /internal/scheduler/heartbeat`는 latest exact tick과 `missing`·`fresh`·`stale`·`failed` 상태를 no-store로 반환하고 fresh만 HTTP 200으로 표시한다. freshness는 60~86400초 범위, 기본 180초이며 애플리케이션의 일반 local/test readiness를 강제로 차단하지 않는다.

### 34.2 local driver·운영 자산·focused 증거

- repository one-shot driver는 explicit base URL/internal key, bounded timeout, exclusive lock, secret-redacted structured JSON과 실패 시 non-zero exit를 제공한다. systemd oneshot service와 every-minute `Persistent=true` timer는 EnvironmentFile·generic working-directory placeholder를 사용하며, 재기동 뒤 한 번 catch-up하고 canonical trigger missed-run policy가 occurrence 처리를 결정한다.
- `npm run test:scheduler`는 7/7로 heartbeat 네 상태, 성공/실패 단일 기록, driver auth/timeout/redaction/non-zero/overlap, fresh 0000→0021과 upgrade 0000→0020→0021 FK=0, immutable row/latest index, Cloudflare/self-host parity와 systemd source 계약을 검증했다. 기존 self-host adapter/API contract 7/7, typecheck, targeted ESLint, Drizzle check, 다음 generate no-op과 core domain/adapter branch scan도 통과했다.

### 34.3 strict self-verdict와 외부 gate

- BP-S07의 저장소 내부 vertical slice는 local focused 증거에 부합하지만 canonical BP-S07 행은 이 worker self-audit에서 승격하지 않고 독립 감사 대기로 유지한다. 실제 Pi 배포, 장시간 wall-clock heartbeat와 예정 occurrence 증거는 BP-O04 외부 gate이며 이번 작업에서 실행·완료로 주장하지 않는다. full integration·E2E·build·live service 호출도 bounded 요청에 따라 실행하지 않았다.

### 34.4 strict-auth·exact-response R1 worker remediation

- 공용 내부 API의 기존 localhost 개발 호환성은 유지하고 tick·heartbeat만 `requireSchedulerInternalRequest`에 격리했다. 이 두 endpoint는 localhost에서도 설정된 `SCHEDIO_INTERNAL_SECRET`과 raw header가 정확히 일치해야 하며, 비교 전에 trim하지 않는다. empty·whitespace-only 설정과 missing·wrong·length·leading/trailing-whitespace mismatch를 모두 거절한다.
- self-host driver는 호출 전 canonical UTC `scheduledAt`을 검증하고, 성공 응답의 exact `scheduledAt`, `self_host_internal`, `self-host-systemd-v1`, success outcome, error-code 부재와 응답/observation의 동일한 bounded count 집합을 검증한다. URL·redirect·timeout·exclusive lock과 secret-redacted 실패 계약은 유지된다.
- 실행 실패 뒤 observation draft 생성·시각 검증·append 중 어느 단계가 실패해도 원 실행 오류 identity를 보존하고 raw error·secret 없이 bounded code만 `scheduler_tick_observation_write_failed` 구조화 로그로 남긴다. 실행은 성공했지만 해당 관측 경계가 실패하면 tick 요청을 실패시켜 heartbeat 유실이 성공으로 은폐되지 않게 한다. 기존 append-only 0021~0023 저장소를 재사용해 새 migration은 없다.
- 2026-07-30 fixed reviewer는 최초 구현의 trim 기반 credential 동등성(B1)과 draft 검증이 record catch 밖에 있어 clock rollback이 원 실행 오류를 대체하던 경로(B2)를 REJECT했다. R1은 raw exact secret 비교와 observation-path 전체 catch로 두 경로를 수정했고, 독립 재감사는 두 blocker가 닫혔음을 확인해 BP-S07 로컬 T/API/TEST를 ACCEPT했다.
- R1 fixed-review 증거는 `npm run test:scheduler` 16/16, `node --experimental-strip-types --test tests/execution-reliability.test.ts` 5/5, `npm run typecheck`, 관련 파일 targeted ESLint와 diff check 통과다. scheduler migration test는 이후 migration과 독립적으로 0000~0023만 적용하므로 0025 알려진 예외를 우회하거나 전체 fresh D1 성공으로 오인하지 않는다.
- 이 ACCEPT는 저장소 내부 timer·driver·strict endpoint·heartbeat vertical slice에만 적용한다. 실제 Pi 설치·활성화·장시간 tick/heartbeat·실제 예정 occurrence·remote D1/R2 증거는 BP-O04 외부 gate로 유지하며 S07 로컬 완료와 혼동하지 않는다.

## 35. Portfolio 2.6 calendar·provider provenance B1/B2 remediation fixed-reviewer ACCEPT

### 35.1 이전 REJECT와 이후 보완 경계

- `C:\Users\dlryt\AppData\Local\Temp\schedio-portfolio-calendar-independent-audit.md`의 이전 REJECT는 당시 두 blocker를 기록한 역사 증거로 유지한다. B1은 Portfolio 2.6 trusted source authority가 표준 `tsx + Cloudflare loader` 산출물을 허용하지 못한 문제였고, B2는 compatibility translation이 누락·위조된 provider/adapter identity를 신뢰된 2.5 identity로 세탁할 수 있던 fail-open 문제였다.
- 이후 remediation은 `lib/domainPacks/portfolioTrackerV26Authority.ts`에 strip-types, transform-types, `tsx + scripts/node-cloudflare-loader.mjs` 세 실행 표면의 독립 검토 source identity를 모두 결박했다. `lib/domainPacks/portfolioTrackerV26.ts`는 provider와 adapter의 모든 identity 필드를 exact-match한 경우에만 2.5 compatibility input으로 변환하며, 누락·위조 값은 그대로 남겨 publication evaluator가 차단한다.
- 이 재검수에는 별도 Temp report 파일이 없다. 2026-07-30 고정 검수 Agent `/root/runtime_audit`가 현재 소스와 명령 결과를 직접 대조해 ACCEPT했으며, 이전 REJECT 문서의 판정을 삭제하거나 소급 변경하지 않는다.

### 35.2 직접 검증과 불변 identity

- authority는 세 loader mode 각각 2/2, provider는 각각 15/15, schedule·등록 rollback은 11/11이었다. source mutation과 환경 우회 공격 21/21은 모두 거절됐고, direct evaluator는 정상 3/3 `pass`, 악성 identity·lineage 19/19 `blocked`, core business-domain boundary는 1/1이었다.
- immutable historical source SHA-256은 Portfolio 2.4 `145381d22072bd7588ba76070506c33693d1db3ad982dfec761230bb439fdb9b`, Portfolio 2.5 `650cac86066ca6c28e630c2c6b8e4c4e502b7e21fe5e4aff7eb41fbb8db62df9`, 2.5 authority `10d94ffcc7ac96b67da4cdc050bf5798e252f9fa17f1919afc097f910a15a61b`로 보존됐다.
- 현재 independently reviewed authority digest는 `sha256:6a904af61806bc37e491771414fa764edc2b2ae6fe692079c44a3ab16d8eae23`, Portfolio 2.6 contract digest는 `sha256:ae7b75070bbf1467dc6b3e112f61ef08d23568b59aa5819691f81361378f4ad2`, bundle/Pack digest는 `sha256:59d09d1c1b8153be138db08140b8d1226492866e507d5091d158cbc7d6c0b05a`다.

### 35.3 canonical 판정과 nonclaim

- 이 ACCEPT로 BP-S04는 로컬 registry·Pack calendar provider·휴장/조기 폐장·fallback·선택 UI/API 계약까지 `충족`으로 승격한다. BP-P01은 Portfolio 2.6의 로컬 adapter/provider/calendar/report/evaluator/5→7 세로 흐름이 독립 승인됐지만 `EXT`를 포함하므로 `부분`을 유지하고, 남은 사유를 live provider/model·remote staging·provider-fault로 한정한다.
- fixture와 trusted local provider 검증은 실제 거래소 network 응답, 실제 Model Gateway 투자 리포트, 원격 staging, Pi 또는 출시 완료의 증거가 아니다. BP-O02/O03/O04와 전체 Blueprint 완료 상태는 승격하지 않는다.

## 36. 표준 unit loader 분리 fixed-reviewer ACCEPT

- `package.json`의 표준 `npm run test:unit`은 plain Node `.mjs`, `--experimental-strip-types`로 직접 해석 가능한 TypeScript, 그리고 path alias·TypeScript 변환이 필요한 `tsx + scripts/node-cloudflare-loader.mjs`의 세 그룹으로 분리됐다. 기존 19개 unit test 파일은 누락 없이 모두 한 번씩 포함된다.
- 2026-07-30 fixed reviewer `/root/runtime_audit`는 loader 대상 focused 명령 33/33과 표준 명령의 plain Node 10/10, strip-types 111/111, loader 33/33을 재현했다. 합계는 154/154이며 fail, skip, cancelled, todo는 모두 0이다.
- 이 판정은 표준 unit gate의 실행기 정합성과 현재 단위 회귀만 승인한다. D1 migration, integration, E2E, live provider/model, staging 또는 release gate를 대신하지 않는다.

## 37. fresh D1 0025 expression-depth 알려진 예외

### 37.1 직접 재현과 later-migration 한계

- `drizzle/0025_compiler_input_lineage_guards.sql`의 단일 `BEFORE INSERT` trigger는 `WHEN ... AND (...)`에 100개 predicate와 99개 top-level `OR`를 둔다. D1/workerd의 SQLite expression-depth 100 경계에서 0000→0024는 적용되지만 0025 준비가 `Expression tree is too large (maximum depth 100)`로 실패하며 trigger와 `d1_migrations` 기록이 모두 생성되지 않는다.
- 동일 제한의 인메모리 probe에서 원본 0025는 실패했고, 동일 100개 조건을 25개씩 네 companion trigger로 분할한 대체 구조는 0000→0029와 `PRAGMA foreign_key_check = 0`을 통과했다. 기존 Node `DatabaseSync` migration 검사는 expression-depth 1000이라 이 D1 portability defect를 검출하지 못한다.
- Wrangler는 실패한 migration에서 중단하므로 0026 이후 또는 새 0030은 fresh DB에서 실행 기회를 얻지 못한다. 따라서 기존 0025를 보존한다는 제약 아래 later migration 하나만 추가하는 방식으로 fresh install을 복구할 수 없다.

### 37.2 권고 lineage와 승인 gate

- 권고안은 0000→0029 legacy chain을 불변 보존하고, 이미 0025가 적용된 DB에는 새 forward-only migration으로 oversized trigger를 네 동등 trigger로 교체하며, fresh DB에는 원본 0025를 재생하지 않는 versioned epoch baseline을 사용하는 것이다. 빈 DB와 exact legacy-complete DB만 자동 채택하고 partial·unknown state는 fail closed한 뒤 export→fresh baseline import로 복구한다.
- epoch baseline은 Drizzle snapshot만 신뢰하지 않고 legacy SQL hash, normalized `sqlite_schema` hash와 manual trigger inventory를 immutable manifest로 검증해야 한다. Drizzle/Vite/Wrangler/self-host migrator의 active migration directory 전환과 운영 runbook도 같은 승인 단위로 결박한다.
- 이 baseline/cutover는 아직 구현·승인되지 않았다. migration-lineage와 운영 절차를 바꾸므로 사용자 또는 maintainer의 명시적 아키텍처·운영 승인과 실제 DB 적용 승인이 필요하다. 해소 전까지 fresh D1, clean integration/E2E와 release gate는 미충족이며 전체 Blueprint 완료를 주장하지 않는다.

## 38. 모델 비용 관측 로컬 하위 단위 R2 fixed-reviewer ACCEPT

### 38.1 가격 snapshot과 고정 identity

- 가격 권위는 2026-07-30에 조회한 공식 OpenAI pricing snapshot `https://developers.openai.com/api/docs/pricing`이다. 정확히 `gpt-4.1-mini` Standard의 입력 `$0.40 / 1M tokens`, cached 입력 `$0.10 / 1M tokens`, 출력 `$1.60 / 1M tokens`만 known 가격으로 등록하며, 페이지가 별도 효력일을 선언하지 않아 `effectiveDate`는 `null`로 보존한다.
- 새 실행은 가격 source·조회일·service tier·요율·canonical digest를 가진 `pricingRef`를 model profile/checkpoint에 고정하고, usage JSON에는 같은 `pricingRef`와 version·implementation digest를 가진 `estimatorRef`를 함께 고정한다. 기존 행은 migration으로 덮어쓰지 않고 ref 부재를 historical unknown으로 해석한다.
- 실제 응답의 model/service tier 또는 필수 usage·cached-token detail이 없거나 불일치하고, 가격·estimator ref가 불완전하거나 canonical하지 않으면 비용은 `unknown`과 `null`로 fail closed한다. simulator는 canonical simulator pricing ref, exact estimator ref와 비용 `0`을 모두 만족할 때만 `not_applicable`로 인정한다.

### 38.2 REJECT → R1 REJECT → R2 ACCEPT 연대기

- 최초 fixed-reviewer REJECT는 exact provider/model 행의 usage 부재를 관측에서 누락하고, evaluation이 누락 token/cost를 `0`으로 바꾸며 unknown 비용까지 평균에 포함할 수 있던 문제와 그 focused 회귀 증거 부족을 기록했다.
- R1은 operations에서 known 비용만 합산하고 unknown/N/A 건수와 provider/model 관측을 분리했으며 evaluation의 nullable 비용·known-only 평균·unknown 보존·nullable drift를 구현했다. 그러나 `projectEvaluationUsage({ costStatus: "not_applicable" })`처럼 숫자 비용과 ref가 없는 상태-only 행도 N/A로 인정해 fixed reviewer가 다시 REJECT했다.
- R2는 projection과 historical evaluation aggregation이 같은 fail-closed 분류를 사용하도록 보완했다. known은 유효한 숫자 비용과 exact estimator/canonical known pricing ref를 모두 요구하고, N/A는 canonical simulator pricing ref, exact estimator ref와 비용 `0`을 모두 요구한다. status-only, ref 누락, 숫자 누락, 위조·불일치 행은 unknown/null이며 unknown count에 포함된다. 정상 simulator usage는 N/A/0을 유지한다.
- R2 focused `tests/evaluation-metrics.test.ts`와 `tests/model-pricing.test.ts`는 7/7 통과했고 `npm run typecheck`와 관련 파일 targeted ESLint도 통과했다. 고정 검토자는 이 로컬 비용 관측 하위 단위만 ACCEPT했으며 migration, full unit/integration/E2E/build 또는 live 호출은 이 판정에서 실행·승인되지 않았다.

### 38.3 canonical nonclaim

- operations metrics는 known 비용만 합산하고 unknown과 N/A 건수를 별도로 보고하며, evaluation fixture와 baseline도 unknown 비용을 `0`으로 바꾸지 않는다. 이 로컬 관측 계약은 비용의 사실성·감사 가능성을 높이지만 budget reservation이나 실행 차단 기능은 아니다.
- BP-O02의 실제 모델 금융·IT staging 품질·latency·token/cost 증거는 여전히 외부 미검증이다. BP-O03의 Adapter observability 로컬 하위 단위는 별도 R2 ACCEPT를 받았고 snapshot 생성 전 실패 event는 이후 §43의 R1에서 승인됐다. hard cost limit의 로컬 계약은 §65 O03-COST-R2에서 구현했지만 provider/data-adapter fault·rate-limit·stale·partial 및 success-masking의 live 주입, 실제-model limit 증거, remote staging·Pi는 여전히 미완료다. 따라서 BP-O02/O03과 전체 Blueprint의 canonical 상태는 승격하지 않는다.

## 39. Adapter observability 로컬 하위 단위 R2 fixed-reviewer ACCEPT

### 39.1 서버 소유 관측 계약과 실행 의미

- 각 영속 EvidenceSnapshot coverage는 서버가 해석한 exact `adapterRef`의 id·version·implementationDigest, exact requirement ID와 input authority를 versioned adapter observation에 기록한다. adapter 출력이나 호출자 변수가 telemetry 필드를 주입해도 서버 소유 관측을 덮어쓰지 못하며 prompt·quality·domain value와 evidence input hash는 관측 추가 전후 동일하다.
- 실제 수집 `collected`는 서버 monotonic clock으로 잰 non-negative duration, attempt 1, succeeded·partial·failed outcome, item/freshness/error count를 가진다. `same_evidence` replay는 source EvidenceSnapshot ID를 가진 `reused`, attempt 0, duration `null`이며 새 수집·latency로 계산하지 않는다. `refresh_evidence`는 source를 재사용하지 않고 실제 새 수집 observation을 만든다.
- raw 오류 문자열은 안전한 bounded error code로 정규화하고, adapter/requirement/version identity가 shared registry 계약과 맞지 않거나 coverage가 legacy·malformed이면 해당 snapshot 전체를 `unobserved`로 fail closed한다. 악성 identity나 오류 URL·token을 metrics에 반사하지 않고 성공 0건으로 환산하지 않는다.

### 39.2 snapshot-only operations와 Today UI

- operations의 24시간 adapter 집계는 영속 EvidenceSnapshot coverage만 읽고 exact adapterRef별 collected attempts, reused count, outcome, p50·p95 collected latency, item freshness와 sanitized error count를 계산한다. replay reuse duration은 latency percentile에서 제외하고 legacy·malformed snapshot은 `unobservedSnapshotCount`로 분리한다.
- Today 화면의 `AdapterObservabilityPanel`은 exact adapter 버전별 수집·재사용, 성공·부분·실패, p50·p95, fresh·stale·unknown과 오류 code를 표시하며 loading, error/retry, empty와 관측 계약 이전 snapshot 상태를 구분한다.
- 기존 EvidenceSnapshot coverage JSON에 저장하므로 SQL migration은 없다. 이 R2 승인 당시에는 snapshot이 생성된 실행만 관측했고, snapshot 생성 전에 종료된 adapter 실패를 별도 append-only event로 남기는 기능은 없었다. 이 공백은 이후 §43의 별도 R1에서 승인됐다.

### 39.3 REJECT B1~B5 → R1 identity REJECT → R2 ACCEPT

- 최초 fixed-reviewer REJECT B1~B5의 실제 결함은 B1 malformed/null stored observation을 받아들이거나 crash하던 경로, B2 handler의 top-level telemetry가 `EvidenceItem`과 evidence fingerprint에 영속되던 경로, B3 unsafe `errorCode` URL·secret 노출, B4 typecheck 실패, B5 adapter test의 표준 unit 등록 누락이었다.
- R1은 B1~B5를 모두 수정했지만 observation identity parser가 registry 계약과 달리 URL형 identifier와 공백이 든 version을 받아들이고, registry가 허용하는 정상 100자 version을 거절해 fixed reviewer가 identity REJECT를 유지했다.
- R2는 새 collected/reused 관측과 stored coverage adapter가 동일한 registry identity 경계를 사용하도록 정렬하고, 경계 안 exact identity는 보존하며 초과·악성·불일치 identity는 raw 값을 노출하지 않은 채 unobserved 또는 stable rejection으로 수렴시켰다. fixed reviewer는 이 보완 뒤 Adapter observability 로컬 하위 단위만 ACCEPT했다.
- focused `tests/adapter-observability.test.ts`는 9/9 통과했다. 이전 API·platform·mobile·execution-reliability 영향 검사는 계속 통과했고 `npm run typecheck`와 관련 파일 targeted ESLint도 통과했다. 이 판정에서 SQL migration, live provider 호출, remote staging 또는 Pi 검증은 수행되지 않았다.

### 39.4 canonical nonclaim

- 이 R2 ACCEPT는 BP-O03 중 영속 snapshot에서 복원 가능한 로컬 adapter 관측 하위 단위에만 적용됐다. 당시 failure-before-snapshot append-only observation event는 미완료였고 이후 §43의 별도 R1에서 승인됐다. hard cost limit의 로컬 계약은 §65를 따르며 live provider fault/rate-limit/stale/partial injection, success-masking 음성 staging, 실제-model limit 증거, remote staging과 Pi는 계속 미완료다.
- 따라서 BP-O03 상태는 `외부 미검증`이고 전체 Blueprint canonical 상태도 승격하지 않는다. snapshot 지표와 pre-snapshot operation event를 모든 adapter 시도 또는 외부 출시 환경의 완전한 telemetry로 해석하지 않는다.

## 40. BP-U10 visibility-aware occurrence polling fixed-reviewer ACCEPT

### 40.1 구현 전 → 로컬 polling 계약

- 구현 전 dashboard 갱신은 initial load, online 이벤트와 mutation 뒤 명시적 reload에 의존해 canonical BP-U10이 `미구현`이었다. 로컬 구현은 `createVisibilityRefreshController`를 occurrence dashboard에 연결해 visible 상태에서 15초 polling을 시작한다.
- 실제 실패는 30초, 60초, 120초로 증가하고 120초에서 제한된다. `applied` 결과는 15초로 초기화하며 stale request의 `superseded`는 성공도 실패도 아닌 neutral 결과라 기존 backoff를 증가시키거나 초기화하지 않는다.
- hidden 상태에서는 timer를 두지 않고 visibility 복귀와 online 신호는 backoff를 초기화해 immediate refresh를 요청한다. 여러 recovery 신호는 진행 중 요청 뒤 한 번으로 coalesce하며 singleflight, stop 후 무재예약, latest-request gate의 stale 응답 차단을 유지한다.

### 40.2 제품 오류 경계와 fixed-review

- background non-auth 실패는 이미 성공한 dashboard를 보존하고 retrying 상태만 표시한다. 401/403 auth 실패는 이전 화면을 정상으로 위장하지 않고 fail closed하며, adapter metrics 갱신 실패·stale 응답은 occurrence dashboard 적용과 별도 요청 gate로 격리된다.
- fixed reviewer는 polling/controller와 기존 영향 검사를 합친 31/31, `npm run typecheck`, 관련 파일 targeted ESLint 통과를 직접 확인해 BP-U10 로컬 하위 단위를 ACCEPT했다. SQL migration이나 저장 계약 변경은 없다.
- 이 ACCEPT는 브라우저 로컬 polling controller와 dashboard 연결에 한정한다. 실제 scheduled occurrence의 UI 상태 전이를 보는 E2E는 실행하지 않았고 live scheduler/Pi, migration·외부 gate를 검증하지 않았다. 이 BP-U10 승인 시점에는 BP-U02와 BP-O05가 `부분`이었으며, BP-O05만 이후 §44 R2에서 별도 로컬 승인됐다. BP-U02와 전체 Blueprint 상태는 승격하지 않는다.

## 41. BP-U08 failed-run exact evidence fixed-reviewer ACCEPT

### 41.1 성공 artifact source → artifact-independent run evidence

- 기존 성공 결과 경로는 서버가 고정 EvidenceSnapshot의 `evidenceId`로 source metadata를 투영하고 `EvidenceSnapshotPanel`에서 source·publisher·publishedAt·capturedAt·freshness를 표시한다. 그러나 evidence-quality 단계에서 실패해 artifact가 없는 run은 이 artifact 경로만으로 자기 고정 근거를 열 수 없었다.
- `GET /api/runs/:id/evidence`는 owned exact run을 기준으로 Checkpoint, 선택적 RunIntent, EvidenceSnapshot, DomainDefinitionVersion, Domain Pack과 quality-policy 계보를 다시 검증한다. artifact table이나 artifact read service에 의존하지 않으므로 failed run도 자기 snapshot을 읽고, 다른 성공 run 또는 최신 artifact의 근거로 대체하지 않는다.
- 응답은 `schedio-run-evidence-v1`과 `private, no-store`를 사용한다. evidence 계보가 선언되지 않은 run은 `404 RUN_EVIDENCE_NOT_FOUND`, incomplete·swapped·forged lineage는 `409 RUN_EVIDENCE_LINEAGE_INTEGRITY_FAILED`로 fail closed한다.

### 41.2 제품 표시와 fixed-review

- 자동화 상세의 근거 탭은 선택한 exact run마다 별도 요청 sequence를 사용한다. loading, not-found, integrity-error, transient error/retry와 ready를 구분하고 stale 응답이나 artifact fallback을 허용하지 않는다.
- `RunEvidencePanel`은 EvidenceSnapshot/Checkpoint/RunIntent/DomainDefinition/Pack/quality-policy identity, quality outcome, requirement별 missing·failed·stale·unknown·adapter-mismatch와 exact adapter ref, 각 item의 source·publisher·published/captured time·freshness·fetch status·trust/error를 표시한다. 이 경로와 기존 성공 artifact renderer를 합치면 BP-U08의 canonical Evidence 화면/source block 표시 계약을 로컬에서 닫는다.
- fixed reviewer는 focused gate 9/9, 12/12, 2/2와 `npm run typecheck`, 관련 파일 targeted ESLint를 확인해 BP-U08 로컬 evidence read/UI 단위를 ACCEPT했다. 기존 저장 행을 읽으므로 SQL migration은 없다.

### 41.3 canonical nonclaim

- 이 ACCEPT는 simulator와 source-contract 기반 로컬 read/UI 검증이다. 실제 integration/E2E, fresh D1, live provider·실제 모델·원격 staging/Pi와 migration 0025 해소를 실행하거나 승인한 증거가 아니다.
- 이 BP-U08 승인 시점에는 BP-U02, BP-U07, BP-O05가 `부분`이었다. 이후 BP-U07의 paginated exact artifact 흐름은 §42, BP-O05의 report discovery·webhook 로컬 흐름은 §44 R2에서 별도 승인됐다. BP-U02, 전체 Blueprint와 외부 출시 gate는 승격하지 않는다. artifact 없는 failed-run 조회 성공 자체를 성공 report 이력 선택이나 실제 scheduled occurrence 발견의 완료로 해석하지 않는다.

## 42. BP-U07 historical page-2 exact artifact fixed-reviewer ACCEPT

### 42.1 첫 page·Reports → 전체 이력 keyset pagination

- 기존 workspace는 최신 20개 run과 전역 Reports occurrence 진입을 제공하고 성공 artifact의 exact renderer/provenance를 지원했지만, 20개보다 오래된 성공 결과에 도달하는 제품 흐름은 없었다.
- `GET /api/automations/:id/runs`는 owner/workspace를 먼저 확인하고 `createdAt DESC, id DESC`로 한 번의 owned query를 수행한다. 기본 limit 20, canonical decimal 1~50만 허용하며 empty·duplicate·invalid cursor/limit은 `RUN_CURSOR_INVALID` 또는 `RUN_LIMIT_INVALID` 400으로 거절한다.
- 서버 발급 `run1.` opaque v1 cursor는 canonical base64url의 `(createdAt,id)` composite boundary라 동일 timestamp run을 보존하고 concurrent newer insert를 뒤 page에 섞지 않는다. source run/artifact 삭제 뒤에도 cursor는 유효하다. strict canonical ISO legacy cursor는 읽기 호환만 제공하며 timestamp-only 경계이므로 같은 timestamp sibling을 건너뛸 수 있고 서버는 이를 새로 발급하지 않는다.

### 42.2 marker-only page와 exact artifact open

- page query는 run과 선택적 `artifactId` marker만 읽고 artifact structured result·raw output을 싣지 않는다. workspace 첫 page도 같은 20개 boundary와 `runsNextCursor`를 제공한다.
- 이력 UI는 cursor를 opaque하게 전달하고 singleflight/request sequence/automation identity/unmount guard를 사용한다. 새 page는 run ID로 중복 제거하며 반복 cursor를 오류로 처리하고, page 오류는 retry 가능 상태로 남긴다.
- page-2 성공 행의 marker를 선택하면 exact run ID로 artifact를 조회한다. artifact 요청도 request sequence로 stale 응답을 차단하고 404·일시 오류에서 최신 성공 결과로 fallback하지 않는다. raw output은 목록이나 기본 artifact 조회에 없고 사용자가 고급 disclosure를 열 때만 별도 `includeRaw=1` 요청을 한다. verified artifact의 provenance panel은 당시 data time, trigger label/version, Prompt·Memory·Evidence, Domain/Pack과 report-schema lineage를 표시한다.

### 42.3 fixed-review와 canonical nonclaim

- fixed reviewer는 관련 40/40, duplicate timestamp·concurrent insert·deleted source/artifact·malformed/duplicate query·stale UI response를 포함한 adversarial matrix, `npm run typecheck`, 관련 파일 targeted ESLint, core domain boundary와 diff check를 확인해 BP-U07 로컬 단위를 ACCEPT했다. 기존 저장 구조와 marker를 사용하므로 SQL migration은 없다.
- 이 ACCEPT는 기존 첫-page/Reports와 새 page-2 exact open을 합친 로컬 report-history 계약이다. 실제 브라우저 E2E, integration, fresh D1은 실행하지 않았으며 live provider/model, remote staging/Pi와 migration 0025 해소의 증거가 아니다. 이 BP-U07 승인 시점에는 BP-U02와 BP-O05가 `부분`이었고, BP-O05만 이후 §44 R2에서 별도 로컬 승인됐다. BP-U02와 전체 Blueprint·외부 gate는 승격하지 않는다.

## 43. BP-O03 pre-snapshot failure observation R1 fixed-reviewer ACCEPT

### 43.1 snapshot-only 공백과 기존 operation event 재사용

- EvidenceSnapshot coverage의 adapter observation은 snapshot이 생긴 실행만 집계하므로 pinned preparation 또는 evidence 수집이 snapshot 쓰기 전에 예외로 끝나면 흔적이 없었다. 이 공백은 snapshot 지표를 변형하지 않고 별도 append-only operation event로 보완한다.
- `operation_events`와 workspace/owner/automation 범위의 `recordOperation`은 `drizzle/0002_orange_riptide.sql`, `db/schema.ts`, `lib/server/schedioRepository.ts`에 이미 존재한다. 새 event는 `execution_pre_snapshot_failed`, outcome `failure`를 사용하고 아직 run이 없으므로 run ID를 꾸며내지 않는다. 기존 저장 구조로 충분해 SQL migration은 없다.

### 43.2 exact path·safe metadata·원래 오류 보존

- `lib/server/executionService.ts`의 `preparePinnedExecution` 관측 경계는 `runNow`, `runTriggered`의 event/webhook, `dispatchDueAutomations`의 scheduled path에서 RunIntent·Run·EvidenceSnapshot보다 먼저 실행된다. `insertQueuedRun`은 pinned evidence를 그대로 재사용하지 않는 unpinned 또는 refresh path의 `collectExecutionContext`를 `collect_execution_context` 단계로 관측하고 run/snapshot INSERT보다 앞에 둔다.
- `lib/preSnapshotFailureObservation.ts`의 metadata whitelist는 contract version, `prepare_pinned_execution | collect_execution_context`, trigger type, 안전한 trigger definition/version ID, canonical `scheduledFor`, 대문자 bounded error code 또는 `INTERNAL_ERROR`, retryable과 선택적 exact adapter ID/version/requirement ID만 허용한다. adapter·requirement ID는 shared 80자, adapter version은 shared 120자 predicate를 그대로 사용한다. message/details, prompt, variables, credentials, source URL과 임의 adapter payload는 event에 반사하지 않는다.
- `lib/evidenceFabric.ts`는 실패한 동일 오류 객체에 exact adapter/version/requirement identity를 private `WeakMap`으로 연결하고 오류를 감싸거나 변형하지 않는다. 관측 wrapper는 실패 경계마다 `recordOperation`을 정확히 한 번 시도하고 성공에는 event를 만들지 않으며, append 또는 fallback logger가 실패해도 최초 오류 객체와 code/status/retryable/details를 그대로 다시 던진다.

### 43.3 최초 REJECT 두 blocker → R1 ACCEPT와 한계

- 최초 fixed-reviewer REJECT의 두 blocker는 safe identity projection이 registry의 canonical 80자 ID/120자 version predicate와 exact 정렬되지 않아 유효 identity 보존과 fail-closed 경계가 어긋난 점, 그리고 operation write 실패를 알리는 sync/async callback 자체가 실패하면 원래 실행 오류를 대체할 수 있던 점이었다.
- R1은 shared evidence identity predicate를 직접 사용하고, observation append와 observation-failure callback을 각각 격리해 어느 쪽 오류도 원래 AppError를 바꾸지 못하게 했다. fixed reviewer는 pre-snapshot과 기존 영향 검사를 합친 53/53, `npm run typecheck`, 관련 파일 targeted ESLint와 diff check를 확인해 이 로컬 하위 단위를 ACCEPT했다.
- exact-once는 로컬 observed boundary가 살아 있고 operation store가 응답하는 동안 실패당 한 번의 append 시도를 뜻한다. D1/operation DB 자체가 장애면 append는 best-effort라 영속 event를 보장할 수 없으며, 안전한 `execution_pre_snapshot_observation_write_failed` 로그 뒤 원래 실행 오류를 보존한다.
- live provider/model fault·rate-limit·stale·partial·success-masking 장애 주입, hard cost limit의 실제-model/remote 검증과 staging·Pi는 실행·승인되지 않았다. 따라서 BP-O03은 `외부 미검증`을 유지하고 전체 Blueprint·release gate도 승격하지 않는다.

## 44. BP-O05 webhook claim·in-app report discovery R2 fixed-reviewer ACCEPT

### 44.1 전송 뒤 기록 공백과 기존 저장 구조 재사용

- 이전 webhook 경로는 outbound `fetch`가 끝난 뒤 `delivery_attempts`를 `onConflictDoNothing`으로 기록했다. 따라서 같은 target/run/attempt를 두 worker가 동시에 처리하면 unique row는 하나만 남더라도 외부 side effect는 먼저 두 번 발생할 수 있었다.
- 보완 구현은 기존 `delivery_attempts`와 `delivery_attempts_idempotency_idx`를 그대로 사용한다. `drizzle/0005_outstanding_otto_octavius.sql` 이후 저장 구조를 바꾸지 않으므로 SQL migration은 없다.

### 44.2 exact local claim·send·finalize 계약

- `lib/server/deliveryService.ts`는 publication-eligible artifact를 확인한 뒤 target ID, run ID와 attempt로 만든 같은 idempotency identity의 `pending` 행을 outbound `fetch` 전에 insert한다. conflict 없이 실제 한 행을 만든 호출만 전송하고, 나머지는 duplicate로 종료한다. outbound `x-schedio-delivery-id`에도 같은 key를 보낸다.
- 전송 결과는 `lib/deliveryReliability.ts`의 한 경계에서 `succeeded | retrying | failed`로 투영한다. finalize는 claim에서 만든 정확한 row ID, target ID, run ID, `pending` 상태, attempt와 idempotency key를 모두 조건으로 한 CAS이며 다른 target/run/attempt를 갱신하지 않는다.
- fixed reviewer는 동시 두 호출의 send 1회, 모든 기존 상태의 중복 억제, HTTP·timeout·최종 attempt 상태, exact source ordering·CAS 조건과 기존 영향 검사를 합친 15/15, `npm run typecheck`, 관련 파일 targeted ESLint와 diff check를 확인해 이 로컬 하위 단위를 ACCEPT했다.

### 44.3 복구 한계와 canonical nonclaim

- 이 계약은 같은 local target/run/attempt의 pre-send 중복 경쟁을 막을 뿐 remote exactly-once를 제공하지 않는다. claim 뒤 process가 전송 전 중단되거나 receiver 처리 뒤 finalize 전에 중단되면 행은 `pending`에 남고, 현재 retry worker는 `retrying`만 읽으므로 pending lease·timeout reaper·reconcile이 없다. finalize CAS 실패도 이미 발생했을 수 있는 외부 side effect를 되돌리지 못한다.
- HTTP timeout이나 응답 유실은 receiver가 처리하지 않았다는 증거가 아니다. 다음 attempt는 새 idempotency key를 사용하므로 receiver가 자체 dedupe를 보장하지 않으면 동일 report가 다시 처리될 수 있다. live webhook endpoint에 대한 fault/recovery 검증도 수행되지 않았다.
- 이 webhook 하위 단위 승인 시점에는 holistic BP-O05 audit과 앱 내 새 report discovery의 직접 제품 증거가 없어 BP-O05가 `부분`이었다. 이후 아래 R2가 로컬 API/UI/TEST 범위를 별도 승인했으며, webhook의 remote exactly-once·pending 복구 한계는 그대로다.

### 44.4 최초 REJECT 세 blocker와 R1 보완

- 최초 O05 review는 직전 dashboard payload와만 비교하는 previous-only session dedupe를 REJECT했다. 한 payload에서 사라졌다 다시 나타난 artifact가 같은 session에서 새 것으로 재발견될 수 있었다. R1은 이미 본 artifact ID를 session seen 집합에 유지해 직전 payload에 없는 ID도 다시 알리지 않도록 보완했다.
- 최초 review는 report를 열 때 exact artifact 응답 identity를 검증하지 않은 채 unread를 지울 수 있는 점도 REJECT했다. R1은 요청한 run에 대해 기본 no-raw artifact를 읽고 응답의 automation/run/artifact identity와 request sequence가 맞은 성공 뒤에만 unread를 지우도록 보완했다.
- 최초 review는 같은 건수의 연속 batch가 동일한 `aria-live` text를 만들어 보조기기가 다음 알림을 읽지 않을 수 있는 점을 REJECT했다. R1은 monotonic announcement sequence를 문구에 포함해 count가 같아도 매 batch의 text를 다르게 만들었다.

### 44.5 정식 R1 재감사 REJECT 세 blocker와 R2 보완

- 정식 R1 재감사는 single seen 집합을 scope 전환 때 clear/reseed하는 구조를 REJECT했다. R2의 `createNewArtifactDiscoverySession`은 canonical dashboard `from/to`마다 별도 `Set<artifactId>`를 유지한다. 처음 scope 진입뿐 아니라 이미 방문한 scope로 재진입하는 모든 switch payload는 현재 보이는 available ID를 그 scope 집합에 조용히 seed하고 알림을 반환하지 않는다. 따라서 사용자가 다른 scope에 있는 동안 새로 보이게 된 ID도 복귀 payload에서 알리지 않으며, 그 scope가 이전에 기억한 ID는 버리지 않는다.
- 정식 R1 재감사는 fresh dashboard occurrence와 artifact ID까지 포함한 4-ID chain이 빠진 점을 REJECT했다. R2는 automation ID, occurrence identity, run ID, artifact ID가 모두 같은 available occurrence를 fresh dashboard에서 다시 찾고, artifact 응답의 automation/run/artifact ID와 stale request sequence까지 맞은 성공 callback만 같은 pending unread를 제거한다.
- 정식 R1 재감사는 알림 대상 run이 workspace 첫 page 밖이고 exact `runDetail` fetch가 실패했을 때 inline retry가 없는 점을 REJECT했다. R2는 page 밖 exact run detail의 wrong-ID·stale 응답을 거절하고 같은 실행의 inline retry를 제공한다. 기본 no-raw artifact의 404·일시 오류에도 별도 retry를 남기며 어느 실패도 최신 run/artifact로 대체하지 않는다.
- session seen의 전역 상한은 정확히 10,000개다. ID를 퇴출하거나 scope 집합을 지우지 않으며, 상한에 도달해 포화되면 이후 discovery 전체가 fail quiet하고 이미 보존한 scope별 ID는 그대로 남는다.
- 이 in-app 흐름은 앞 절의 webhook claim-before-send·exact CAS 계약과 같은 BP-O05에 결합되지만 새 API, DB table 또는 migration을 추가하지 않는다.

### 44.6 R2 ACCEPT와 nonclaim

- fixed reviewer는 최초 REJECT에 대한 R1 수정과 정식 R1 재감사의 세 blocker를 닫은 R2 adversarial 회귀, 기존 report/history/mobile/delivery 영향을 합친 66/66, `npm run typecheck`, 관련 파일 targeted ESLint와 diff check를 확인해 BP-O05의 로컬 API/UI/TEST 완료 기준을 ACCEPT했다. canonical BP-O05는 `충족`으로 승격한다.
- 이 판정은 session-local discovery와 로컬 source/test 계약이다. session 간 unread persistence는 구현하지 않았고 완료 조건으로 주장하지 않는다. 실제 scheduled occurrence가 browser polling 뒤 배지·exact artifact로 이어지는 E2E도 실행하지 않았다.
- live webhook 성공·장애·timeout, receiver dedupe, remote exactly-once, orphan `pending` lease/reaper/reconcile, Pi·remote staging·물리 기기 등 외부 증거와 fresh D1 migration 0025 해소는 미검증이다. BP-U02와 다른 canonical 항목, 전체 Blueprint 및 release gate는 승격하지 않는다.

## 45. BP-U02 occurrence shell R1 fixed-reviewer ACCEPT

### 45.1 최초 구현과 fixed-reviewer REJECT B1/B2

- 최초 occurrence shell은 running, next, completed, pending approval과 failed/missing/stale를 occurrence 단위로 투영했지만, non-expected pre-run/no-run occurrence를 열 때 실행 선택이 명시적인 `none`이 아니었다. B1은 이 공백 때문에 선택 occurrence와 무관한 automation의 latest run이 result/evidence/raw 경로로 이어질 수 있다는 REJECT였다.
- Today와 Reports가 하나의 가변 range 상태와 이미 적용된 occurrence 목록을 공유한 것도 B2였다. 범위 전환·loading·failure에서 이전 range occurrence가 남고, Reports range 복원과 Today의 local-day 전환, polling 대상이 서로 어긋날 수 있었다. request sequence만으로는 active request range 및 응답 payload range가 일치하지 않는 값을 O05 artifact discovery에 넘기는 cross-range 경쟁도 완전히 차단하지 못했다.

### 45.2 R1 explicit no-run과 독립 range 경계

- `lib/occurrenceShell.ts`의 `occurrenceRunSelectionMode`와 `resolveExactRunSelection`은 non-expected occurrence에 `runId`가 없으면 explicit `none`을 반환한다. `components/SchedioDashboard.tsx`는 fresh occurrence 확인 뒤 이 mode를 detail focus에 고정하고, `components/AutomationDetailPanel.tsx`는 explicit empty result/evidence 상태를 먼저 렌더한다. 따라서 unrelated latest run 선택, artifact·evidence 요청, raw disclosure fetch와 결과 표시가 모두 0이며 다른 최신 결과로 fallback하지 않는다. 아직 실행 전인 expected occurrence와 proposal/memory 진입은 기존 default 선택 의미를 유지한다.
- Today와 Reports는 각각 `todayRangeRef`, `reportsRangeRef`를 보존하고 `activeDashboardRangeRef`만 현재 요청 범위로 전환한다. range switch는 이전 occurrence를 즉시 비우고 loading·failure에서도 다른 범위의 occurrence를 다시 표시하지 않는다. Reports는 사용자가 선택한 범위를 복원하고, Today는 viewer local-day 경계를 다시 계산하며 polling은 항상 active range를 읽어 날짜 전환에도 같은 규칙을 적용한다.
- dashboard 적용 순서는 latest request gate → active requested-range identity → response `payload.range` identity → O05 `artifactDiscoverySession.observe` → state commit이다. stale 또는 cross-range 응답은 discovery·unread·occurrence state에 닿기 전에 `superseded`/failure로 차단된다.

### 45.3 R1 ACCEPT와 canonical nonclaim

- fixed reviewer는 원 REJECT B1/B2를 닫은 R1과 기존 occurrence/report/polling 영향을 합친 53/53, component 2/2, contract 14/14, `npm run typecheck`, 관련 파일 targeted lint와 diff check를 확인해 BP-U02의 로컬 T/API/UI/TEST 완료 기준을 ACCEPT했다. canonical BP-U02는 `충족`으로 승격하며 API endpoint, DB table, SQL migration은 바뀌지 않았다.
- 이 판정은 실제 browser E2E, D1 integration, build, 실제 wall-clock scheduler/Pi, remote staging을 실행·승인한 증거가 아니다. live provider/model과 fresh D1 migration 0025를 포함한 외부·출시 gate도 그대로 남는다.
- §40~§44와 canonical BP-U07/U08/U10/O05의 “당시 BP-U02 부분” 문구는 각 승인 시점의 연대기를 보존한다. 이 §45만 그 이후 수행된 BP-U02 독립 R1 승격의 권위 기록이며, O05·U10 등 이미 승인된 다른 항목의 상태나 nonclaim을 넓히지 않는다.

## 46. BP-C04/E10 historical publication-policy restore R1 fixed-reviewer ACCEPT

### 46.1 최초 구현 REJECT와 원인

- 최초 구현은 historical domain restore에서 저장 policy가 없을 때 digest/evaluator identity의 존재를 truthiness로 판정했다. 그 결과 빈 문자열 identity가 원시 저장값으로 존재해도 “부재”로 취급되어 legacy default policy로 내려갈 수 있었고, 불완전하거나 손상된 계보를 진짜 legacy 행과 구분하지 못했으므로 fixed reviewer가 REJECT했다.

### 46.2 R1 exact historical 계약

- R1의 `resolveHistoricalDeclarativePublicationPolicy`는 policy, stored digest와 stored evaluator의 존재를 raw `null`/`undefined`로만 판정한다. exact historical custom policy는 저장 digest/evaluator와 재계산 identity가 모두 일치해야 하고, 설치된 exact Domain Pack과 publication pipeline도 복원 proposal을 만들기 전에 검증한다.
- policy/digest/evaluator 세 원시 값이 모두 실제 `null` 또는 `undefined`인 진짜 legacy 행만 generic default policy를 compatibility read로 사용한다. 빈 문자열·공백, 한쪽만 존재하는 identity, policy만 있거나 identity만 있는 partial row와 digest/evaluator mismatch는 모두 preview와 write 전에 fail closed한다.
- 이 수정은 기존 서버 preview → 영속 pending proposal → 명시적 사용자 승인 → append-only event/snapshot 계약을 바꾸지 않는다. API endpoint/schema, table, SQL migration, core 업무 도메인 분기 또한 추가하지 않았다.

### 46.3 R1 ACCEPT와 canonical nonclaim

- fixed reviewer는 historical resolver 5/5, restore/API 경계 3/3, publication policy/evaluator 10/10, 영향 회귀 22/22와 `npm run typecheck`, 관련 파일 targeted lint, diff check를 확인해 이 restore 하위 단위를 ACCEPT했다. 최초 REJECT와 R1 수정의 순서는 위 연대기로 보존한다.
- 이 판정은 current application restore 구현의 로컬 하위 단위다. current v2 publication lineage의 `result_validator_version`, publication policy ref와 Pack ref를 RunIntent/Run/Checkpoint INSERT에서 권위 있게 함께 강제하는 DB guard는 없으며, fresh D1은 0025 expression-depth 실패로 0026+ publication policy storage/ref migration에 도달하지 못한다.
- 따라서 이 restore R1 승인 시점의 canonical BP-C04와 BP-E10은 모두 `부분`을 유지했다. 이후 epoch `1101`이 current DB parity를 닫은 현재 판정은 §64가 권위이며, 이 절은 당시 연대기를 보존한다.

## 47. BP-E12 schema-driven domainData renderer R1 fixed-reviewer ACCEPT

### 47.1 최초 구현 REJECT와 R1 no-throw 보완

- 최초 구현은 exact artifact의 `domainData`와 pinned `reportSchema`를 연결하고 bounded schema-driven renderer를 제공했지만, malformed schema의 `title: 42`가 schema validation 경계에서 throw해 generic fallback과 warning까지 도달하지 못했다. fixed reviewer는 이 crash를 BP-E12 fail-safe 계약의 blocker로 REJECT했다.
- R1은 renderer가 사용하기 전 schema/ref graph의 plain-object shape, local ref, cycle·depth·node·collection 제한을 검사하고 전체 validation을 예외 경계로 감쌌다. malformed·unsupported schema는 throw하지 않고 `invalid_fallback`과 명시적 warning을 가진 bounded generic projection으로 내려가며, 올바른 local `$ref`는 계속 schema-driven label과 순서를 보존한다.

### 47.2 exact selected-run 표시 계약

- 기존 no-raw artifact read payload의 `structuredResult.domainData`와 pinned `reportSchema`를 원자적으로 사용한다. UI는 selected run과 artifact run ID가 같고 load state가 `ready`인 payload만 표시하며 cross-run, current verified envelope 불일치, loading·not-found·integrity-error·일반 오류에는 stale/current/latest artifact로 대체하지 않는다.
- 진짜 historical legacy envelope는 pinned current schema로 재검증하지 않고 bounded generic `legacy_unverified` 보기와 경고로 표시한다. React text escaping, depth/node/array/object/text budget, narrow single-column layout, keyboard-focusable region과 status warning을 유지하며 core 업무 도메인 조건분기나 trusted 임의 코드를 추가하지 않는다.
- 이 하위 단위는 기존 artifact API를 소비하므로 endpoint/request/response 계약을 변경하지 않았다. DB table, SQL migration, Domain Pack 분기와 BP-U04 범위도 추가하거나 변경하지 않았다.

### 47.3 R1 ACCEPT와 canonical nonclaim

- fixed reviewer는 `title: 42`를 포함한 26-case adversarial matrix, renderer·component·mobile focused 53/53, core boundary/API contract 10/10, `npm run typecheck`, 관련 파일 targeted lint와 diff check를 확인해 BP-E12의 로컬 T/API/UI/TEST 완료 기준을 ACCEPT했다. canonical BP-E12는 `충족`으로 승격한다.
- integration, 실제 browser E2E, build, fresh D1, live provider/model, Pi·remote staging·physical device는 실행·승인하지 않았다. §28·§29 등 이전 self-audit의 당시 BP-E12 상태와 BP-U07/U08/O05를 포함한 다른 canonical 항목의 연대기·상태·nonclaim은 그대로다.

## 48. BP-U04 automation detail·schedule preview R2 fixed-reviewer ACCEPT

### 48.1 초기 audit blocker와 최초 구현

- 초기 U04 audit은 상세 화면이 설계의 일곱 논리 영역을 정확히 분리하지 않고 overview가 별도 또는 중복 의미로 남은 점, 일정별 next-run timeline과 server-normalized preview → explicit save가 없는 점, memory에서 human current/pending 흐름보다 raw·고급 계약이 앞선 점을 blocker로 기록했다.
- 최초 구현은 `개요·최신 결과 → 일정 → 프롬프트 → 메모리 → 리포트·실행 이력 → 근거 → 고급`의 정확한 7개 순서로 overview를 결과에 병합했다. 일정 탭은 다음 실행 순 timeline과 create/update preview를 제공하고, 같은 응답의 `normalizedDraft`만 별도 save에서 사용하며 입력 수정이나 늦은 응답을 무효화한다. 메모리는 current human view·quick action → pending proposal → audit → raw JSON → Domain Studio 순서로 재배치했다.

### 48.2 R1 REJECT와 경계·capacity 보완

- 최초 구현 뒤 R1 review는 preview와 save 사이 계산 경계가 drift할 수 있고 guard가 정확한 mutation identity를 충분히 묶지 못한 점, preview 시점의 20개 count 확인만으로 동시 create 경쟁을 막을 수 없는 점을 REJECT했다.
- R1은 save 시각의 projected next run을 다시 계산하고 canonical draft digest, operation, enabled, update의 trigger ID·expected revision을 guard와 비교한다. malformed guard와 어느 불일치도 `409 PREVIEW_STALE`로 D1 write 전에 fail closed한다. create는 `automation_triggers` INSERT 자체의 schedule count `< 20` 조건과 그 exact trigger/active-version 존재에 결박된 version INSERT를 같은 batch에서 실행해 capacity race와 orphan version을 막는다.
- UI는 `PREVIEW_STALE`·`VERSION_CONFLICT`에서 preview를 무효화하고 local/parent workspace를 함께 refresh하며 재미리보기를 요구한다. update preview가 no-op이면 저장 버튼을 차단하고 guarded direct save도 `NO_CHANGES`로 새 version을 만들지 않는다.

### 48.3 R1 재검토 REJECT와 R2 read-only ownership

- R1 재검토는 guarded create/update가 guard 검증 전에 기존 ownership helper를 거치면서 legacy owner claim write를 간접 수행할 수 있는 점을 REJECT했다. unowned 또는 malformed guarded 요청도 원래 mutation과 무관한 write를 일으킬 가능성이 있었다.
- R2는 guarded schedule 경로가 owner/workspace를 SELECT만 하는 read-only ownership 경계를 먼저 통과하도록 바꿨다. 그 뒤 validation·guard 검증을 수행하므로 unowned, malformed, stale 요청은 모두 zero-write로 종료한다. guard가 없는 기존 direct create/update는 하위 호환을 위해 종전 ownership 경로를 유지한다.

### 48.4 R2 ACCEPT와 canonical nonclaim

- fixed reviewer는 R2 영향 범위 92/92, component 6개, compiler contract 14개, `npm run typecheck`, 관련 파일 targeted lint와 diff check를 확인해 BP-U04의 로컬 T/API/UI/TEST 완료 기준을 ACCEPT했다. canonical BP-U04는 `충족`으로 승격한다.
- preview guard는 서버가 저장하는 승인 토큰이나 서명된·위조 불가능한 capability가 아니다. 현재 preview/save UI의 deterministic correlation·staleness 경계이며, 모든 direct trigger API가 preview를 반드시 요구한다고 주장하지 않는다. 새 DB table, SQL migration 또는 core 업무 도메인 분기는 없다.
- full integration, 실제 browser E2E, build, fresh D1, real Cloudflare runtime, live provider/model, Pi·remote staging·physical device는 실행·승인하지 않았다. 앞 절과 다른 canonical 항목의 상태·연대기·nonclaim은 변경하지 않는다.

## 49. BP-E08 citation denominator integrity fixed-reviewer ACCEPT

### 49.1 실제 blocker와 구현 계약

- 기존 canonical 행은 claim 0건을 100%로 표시한다고 기록했지만 현재 result summary는 이미 `not_applicable`과 nullable coverage를 사용했다. 남은 실제 blocker는 Evaluation aggregate가 null/no-claim fixture를 0으로 더하면서 전체 fixture 수로 나눠 citation 평균과 baseline drift의 분모를 왜곡하는 점, malformed current summary와 duplicate claim ID가 분모 무결성을 훼손할 수 있는 점, 사용되지 않은 stale snapshot item까지 결과 경고에 포함하는 점이었다.
- Evaluation fixture 결과 JSON은 `citationState`, `citationCoverage`, `claimCount`, `citedClaimCount`를 함께 보존한다. Aggregate는 state·coverage·count 불변식을 만족하는 `measured` 관측만 citation 평균 분모에 넣고 `citationMeasuredObservationCount`, `citationNotApplicableObservationCount`, `citationLegacyObservationCount`, `citationInvalidObservationCount`를 별도로 반환한다. measured가 하나도 없으면 aggregate와 그 baseline drift는 `null`이며 no-claim은 0%나 100%에 기여하지 않는다. state가 없고 bounded numeric만 가진 과거 fixture는 legacy로 분류해 현재 측정값에 섞지 않는다.
- current `ReportValidationSummary` adapter는 legal state, finite `[0,1]` coverage, nonnegative integer counts, `citedClaimCount <= claimCount`, measured ratio, `not_applicable`의 정확한 `null`·0/0을 검증한다. malformed current 값은 현재 0%로 표시하지 않고 usable summary에서 제외하며, state가 없는 bounded historical numeric만 `legacy_numeric` read-only compatibility로 정규화한다. UI는 이를 “과거 수치 · claim 수 미보존”으로 표시해 권위 없는 0/0을 만들지 않는다.
- current result schema와 direct integrity 경계는 duplicate claim ID를 거절한다. `staleEvidenceIds`는 result가 cited 또는 selected한 evidence만 포함하고 snapshot의 사용되지 않은 stale item은 경고 분모·표시에 섞지 않는다. exact source projection은 변경하지 않았다.

### 49.2 검증과 canonical 판정

- 구현 Agent의 focused pure 23/23, component 7/7, filtered platform evaluator 1/1과 generic publication evaluator 1/1, `npm run typecheck`, 관련 파일 targeted lint와 scoped diff check가 통과했다. 전체 unit, integration, browser E2E와 migration은 실행하지 않았다.
- fixed reviewer는 measured-only 분모, 과거·malformed 분리, nullable aggregate/drift, strict current summary, duplicate claim ID, cited/selected stale와 UI no-fake-0/0 계약 및 직접 테스트를 확인해 BP-E08의 로컬 T/API/UI/TEST 완료 기준을 ACCEPT했다. canonical BP-E08은 `충족`으로 승격한다.
- 이 승인은 minimum-claim publication rule을 추가하지 않으며 claim 0건 자체의 게시를 차단한다는 뜻이 아니다. stale evidence를 일괄 차단하지 않고 BP-E07의 source와 pinned allowed-stale policy 결박도 승인하지 않는다. DB table·SQL migration·업무 도메인 분기는 없고 integration/full test/build/fresh D1/live provider/model/Pi·remote staging·physical device와 다른 canonical 상태는 그대로다.

## 50. BP-U01/U09 전역 IA·모바일 shell fixed-reviewer ACCEPT

### 50.1 정확한 전역 IA와 고급 기능 경계

- 전역 제품 내비게이션의 표시명을 Blueprint와 동일한 `오늘 → 리포트 → 자동화 → 승인·주의 작업`으로 교정했다. 내부 `today`, `reports`, `automations`, `approvals` ID와 기존 상태·route 전환은 바꾸지 않았고, 선택 화면의 `aria-current` 및 ArrowLeft/Right·Home·End keyboard 이동 계약도 그대로 유지한다.
- 자동화 상세는 `개요·최신 결과 → 일정 → 프롬프트 → 메모리 → 리포트·실행 이력 → 근거 → 고급`의 일곱 영역을 유지한다. replay, event/webhook trigger, delivery와 evaluation harness는 전역 제품 화면으로 노출하지 않고 자동화별 `고급`에서만 제공한다.

### 50.2 모바일 current-first shell과 승인 경계

- 760px 이하에서는 같은 네 제품 영역을 safe-area를 반영한 fixed bottom navigation으로 표시한다. Today는 running/current, 다음 expected occurrence, 최신 완료 report와 failed·data-insufficient·missing·failed/stale/unknown evidence signal을 분리하며 approval/attention과 새 report 수를 bounded badge로 노출한다.
- 선택 자동화가 있을 때 persistent quick memory action은 정확한 자동화의 메모리 탭·업데이트 초점으로 이동한다. server proposal preview와 approval diff/approve는 공통 action sheet를 사용하며 모바일에서는 bottom sheet가 된다. dialog는 `aria-modal`, focus trap, Escape close, background inert, scroll lock과 trigger return-focus를 보존한다.
- 모바일 CSS는 bottom bar와 quick action의 safe-area 여백, 최소 44px touch target, single-column/min-width 0, bounded wrapping과 overflow containment를 선언한다. 360×800·390×844에서 fixed placement, touch target, horizontal overflow와 axe를 검사하는 browser 시나리오의 selector도 정확한 한국어 label로 동기화했다.

### 50.3 검증과 canonical nonclaim

- focused `tests/mobile-ux.test.ts` 16/16, 관련 파일 targeted ESLint, strict UTF-8와 diff check가 통과했다. fixed reviewer는 정확한 label·stable ID, keyboard/advanced-only 경계와 모바일 nav/current-first/quick action/action sheet/static accessibility 계약을 확인해 BP-U01의 로컬 UI/TEST와 BP-U09의 로컬 코드+정적 UI/TEST 완료 기준을 ACCEPT했다. 두 canonical 상태를 `충족`으로 승격한다.
- 이번 판정에서 실제 browser E2E를 재실행하지 않았다. axe 결과, rendered fixed-bottom placement, 실제 horizontal overflow·focus loop·touch target, physical device, integration, build, fresh D1, remote staging, Pi와 live provider/model은 실행·승인하지 않은 nonclaim이다. API 계약, DB table, migration, core 업무 도메인 분기와 다른 canonical 상태·과거 연대기는 변경하지 않는다.

## 51. BP-P02 trusted IT Trend Pack R1 fixed-reviewer local ACCEPT

### 51.1 최초 로컬 후보와 fixed-reviewer REJECT

- 최초 감사 후보는 trusted `it-trend@1.0.0` registration, fixed HTTPS feed catalog, bounded RSS parser/fetcher, URL canonicalization·mirror dedupe, 결정적 Top 5 ranking, freshness·quality·이전 artifact 비교, declarative report/UI와 feedback 계약을 구현했고 focused IT unit 9/9를 통과했다.
- fixed reviewer는 성공 EvidenceItem의 권위 `publisher`가 실제 catalog feed publisher가 아니라 `trusted/it-trend-pack`으로 저장되는 문제와 trusted publication evaluator가 candidate·report의 publisher/publishedAt을 exact EvidenceItem에 결속하지 않아 domainData와 generic source projection이 갈라져도 통과하는 문제를 REJECT했다.

### 51.2 R1 권위 결속과 검증

- R1은 성공 EvidenceItem에 OpenAI·Cloudflare·GitHub 등 선택된 fixed-catalog feed의 실제 publisher를 보존한다. caller 변수나 RSS author 값은 publisher 권위가 없고 adapter 신뢰는 exact `adapterRef`와 `trustTier`에 남는다. 복수 feed의 identity는 item별로 유지된다.
- trusted evaluator는 evidence candidate와 EvidenceItem, domainData Top 5와 result source를 publisher·publishedAt·contentHash·sourceRef로 exact 결속한다. candidate, domainData 또는 source의 publisher/publishedAt 위조는 fail closed하며 결정적 순위·보안 경계·이전 exact Pack 비교는 그대로 유지한다.
- fixed reviewer는 multi-feed publisher와 generic source projection, caller publisher 무시, candidate/domainData/source 위조 차단을 포함한 focused IT unit 10/10, `npm run typecheck`, targeted ESLint와 scoped diff check를 확인해 BP-P02 로컬 T/API/UI/TEST를 ACCEPT했다. DB table·migration·core 업무 도메인 분기는 없다.

### 51.3 canonical 부분 판정과 외부 nonclaim

- canonical BP-P02는 로컬 vertical slice 완료에도 `T/API/UI/TEST/EXT` 항목이므로 `부분`을 유지한다. 실제 live RSS, 애플리케이션 Model Gateway, integration·browser E2E, remote staging·Pi는 실행·승인하지 않았다.
- feed 일부만 실패했을 때 성공 item과 failure observation을 함께 보존하는 partial-feed 관측, live provider fault·rate-limit·stale·partial·success-masking 주입과 hard limit의 실제-model/remote 검증은 BP-O03 외부 미검증이다. 이번 R1은 이를 구현하거나 완료로 주장하지 않는다.

## 52. BP-E07 server-owned source provenance fixed-reviewer ACCEPT

### 52.1 모델 입력과 서버 권위 투영

- current model source는 표시 identity인 `id`, exact `evidenceId`, `title`만 제출한다. 서버는 run에 고정된 EvidenceSnapshot의 exact item에서 URL, publisher, publishedAt, capturedAt, freshness, fetch status, trust tier, source type/ref, requirement ID와 content hash를 새 `SourceItem`에 투영하며 model이 provenance를 선택하거나 덮어쓰게 하지 않는다.
- source ID 또는 evidence ID 중복, unknown evidence, failed·missing unavailable evidence, claim이 고른 evidence에 대응 source가 없는 경우, 허용되지 않은 source field나 제출된 provenance 값이 pinned projection과 다른 경우는 artifact 저장 전에 fail closed한다. 이 검증은 publisher 문자열의 현실 진위를 새로 판정하는 것이 아니라 pinned EvidenceItem의 권위 값을 정확히 재사용한다.

### 52.2 실행 순서와 현재·과거 읽기

- 실행 서비스의 정확한 순서는 model output source projection→동일 structured result의 trusted publication evaluation→artifact persistence다. projection 실패는 structured source의 artifact persistence를 막는다. publication이 `blocked`이면 결정과 projection을 가진 `review_required` artifact가 감사·검토용으로 persist될 수 있지만 `succeeded` 또는 정상 게시 결과로 취급되지 않는다.
- current envelope의 UI source는 `verified`와 exact evidence ID를 표시한다. 과거 1.0 또는 version 없는 envelope는 저장 row를 다시 쓰거나 current EvidenceSnapshot으로 재검증하지 않고 `legacy_unverified` compatibility read로만 표시해 “과거 source · 미검증”을 명시한다.

### 52.3 fixed-review 증거와 nonclaim

- fixed reviewer는 model 최소 source, server-only projection, duplicate·unknown·unavailable·claim-source·forged provenance 거절과 non-mutation을 포함한 focused 17/17 및 별도 duplicate source ID·duplicate selected evidenceId 직접 probe 2개를 확인해 BP-E07 로컬 T/API/UI/TEST를 ACCEPT했다. projection→publication evaluation→persistence ordering과 current/legacy historical read는 static source inspection으로 확인했다. 새 DB table·migration·core 업무 도메인 분기는 없다.
- stale evidence의 허용 정책·threshold와 exact cited-source policy 결박은 BP-E09 범위다. publisher의 실제 세계 진위는 BP-E03과 provider/adapter 권위에 의존하며 이 projection이 독립적으로 보증하지 않는다.
- 서비스 경계를 우회한 privileged direct DB INSERT·원시 DB tamper는 이번 승인 범위가 아니다. live provider/model, integration, 실제 browser E2E, fresh D1, remote staging·Pi도 실행·승인하지 않았으며 다른 canonical 상태를 변경하지 않는다.

## 53. BP-U03 6단계 생성·Pack schedule template fixed-reviewer ACCEPT

### 53.1 실제 6단계 생성 흐름과 최종 preview

- `CreateScheduleDialog`의 실제 DOM, fieldset legend와 step rail은 `목적과 도메인 템플릿 선택 → 사용자 프롬프트와 리포트 형식 → 복수 일정 → 초기 메모리 → 데이터·근거 요구사항 확인 → 일정별 최종 실행 미리보기`의 정확한 순서를 사용한다. 단계 표시는 desktop 6열과 mobile horizontal rail에 같은 순서로 남고 native form control과 기존 keyboard 접근 경계를 유지한다.
- 최종 preview는 서버가 정규화한 각 trigger의 next run·compiler version·compiled prompt와 실행 변수를 각각 표시하고, data/evidence/publication 계약과 초기 MemorySnapshot을 함께 확인한다. 저장은 기존 compiler preview freshness·normalized input fingerprint·서버 재컴파일 parity를 통과한 schedule과 고정 입력만 사용하며 preview 이후 편집은 저장 가능 상태를 무효화한다.

### 53.2 optional schedule template discovery 계약

- `DomainPackDescriptor.scheduleTemplates`는 실행 구현이 아닌 선택적 생성 suggestion metadata다. 각 template은 bounded `id`, 명시적 `version`, label·선택적 description과 1~20개의 범용 `ScheduleTriggerInput`만 선언한다. registry는 template 1~12개 상한, exact data-object·JSON shape, 중복 ID, time/timezone·요일·휴일·missed-run policy, context key·크기를 검증하고 canonical JSON의 `templateDigest`를 계산한다.
- 내부 registry snapshot은 깊게 frozen되고 공개 descriptor는 매 조회마다 detached clone이다. 같은 template id/version의 payload drift는 digest 변화로 관찰할 수 있지만 이 digest는 discovery-only 식별자이며 trusted Pack authority, `manifest.implementationDigest` 또는 runtime 권한 입력이 아니다.
- Portfolio Pack은 한국·미국 장의 장 전·장 중·마감 전 template을, IT Trend Pack은 평일 아침·주간 template을 자기 선언에 둔다. core/UI는 Pack ID나 업무 의미로 분기하지 않는다. UI는 선택한 template의 triggers를 `structuredClone`해 일반 `scheduleTriggers` draft로만 복사하며 이후 편집·추가·삭제는 template 선택과 preview를 무효화한다. create/save/runtime은 template ID·version·digest를 저장하거나 신뢰하지 않는다.

### 53.3 fixed-review 증거와 canonical nonclaim

- focused schedule-template/6-stage 계약 3/3과 기존 compiler-preview 계약 5/5, worker `npm run typecheck`, 관련 파일 targeted ESLint, strict UTF-8와 diff check가 통과했다. fixed reviewer는 registry bounds·digest·immutability·detached descriptor, generic schedule copy·edit invalidation, 정확한 6단계와 기존 normalized preview/save parity를 확인해 BP-U03의 로컬 T/API/UI/TEST 완료 기준을 ACCEPT했다. canonical BP-U03은 `충족`으로 승격한다.
- 공개 endpoint, DB table, SQL migration, trusted Pack implementation digest와 core 업무 도메인 분기는 추가하지 않았다. `/api/domain-packs`의 optional descriptor field는 기존 client가 무시할 수 있는 하위 호환 확장이다.
- browser E2E·axe·실제 keyboard/mobile interaction, integration, build, full test, fresh D1, live provider/model/scheduler, remote staging과 Pi는 실행·승인하지 않았다. 이 판정은 다른 canonical 상태, 전체 Blueprint 또는 release gate를 승격하지 않는다.

## 54. BP-E06 Prompt Compiler v3.1 exact contract fixed-reviewer ACCEPT

### 54.1 정확한 8-block과 비가역 서버 경계

- `schedio-prompt-compiler-v3.1`은 `비가역 안전·출처·근거 규칙 → 사용자 PromptVersion → DomainDefinition·Pack 선언 계약 → 승인 MemorySnapshot DATA → 고정 EvidenceSnapshot DATA → Trigger occurrence DATA → 이전 실행 요약 DATA → ResultEnvelope·domain report 계약`의 정확한 여덟 header를 순서와 단일 출현으로 고정한다.
- 첫 block은 뒤따르는 사용자·domain·DATA가 서버 안전 규칙을 무효화하지 못하게 하고, 사실·해석 구분, exact evidenceId, 서버 provenance, missing/failed/stale, citation·schema·risk/publication 규칙을 고정한다. 마지막 report block과 최종 reminder는 source evidenceId, provenance, report schema와 게시 위험 규칙의 제거·대체를 다시 금지한다.
- 사용자 instruction과 output instruction은 각 줄을 `USER>`·`OUTPUT>`으로, Domain/Pack fragment는 `DOMAIN>`으로 quote한다. 따라서 입력 안의 forged block header는 top-level header가 되지 않는다. memory, evidence, trigger와 previous-run payload는 명령이 아닌 한 줄 canonical `DATA_JSON`이며 evidence마다 exact adapter id/version/implementationDigest와 source/provenance 상태를 보존한다.

### 54.2 결정적 직렬화와 preview→runtime derivation

- 공통 serializer는 JSON graph를 getter 실행 없이 detached snapshot으로 만들고 Unicode scalar-value 순서로 object key를 정렬한다. accessor·sparse/non-index array, unsafe prototype·hidden/symbol/forbidden property, function/non-finite 등 non-JSON, cycle, unpaired surrogate와 depth/node/array/key/string/total/compiled-byte budget 위반은 truncate나 보정 없이 fail closed한다. 같은 의미의 입력은 object insertion order나 ICU/locale에 관계없이 같은 canonical bytes와 SHA-256 fingerprint를 만든다.
- 생성 preview는 execution 전에는 아직 없는 EvidenceSnapshot·previous artifact를 명시적 unavailable state로 둔 base compiler contract, fingerprint와 compiled prompt를 trigger별로 반환한다. create는 normalized input fingerprint와 서버 재생성 bytes를 대조한 preview만 받아들인다.
- runtime은 같은 base identity에서 exact trigger definition/version, scheduledFor·label·context, PromptVersion ID, MemorySnapshot ID, EvidenceSnapshot ID와 previous ResultArtifact ID를 결속한 resolved contract/fingerprint와 derivation fingerprint를 만든다. 그 exact compiled bytes, compiler version, base/resolved fingerprints·derivation, IDs와 context를 RunIntent, ExecutionRun과 ExecutionCheckpoint lineage에 고정하고 consume 전에 contract 재컴파일 bytes와 계보를 검증한다.

### 54.3 fixed-review 증거와 canonical nonclaim

- focused `tests/prompt-compiler.test.ts` 14/14와 `tests/prompt-preview-contract.test.mjs` 5/5 및 scoped diff check가 통과했다. fixed reviewer는 8-block 순서·단일성, first/final safety, USER/DOMAIN quoting, prompt-injection DATA 격리, adapter identity, deterministic fail-closed serializer와 preview base→runtime resolved fingerprint/derivation·pinned bytes 계보를 확인해 BP-E06의 로컬 T/API/TEST 완료 기준을 ACCEPT했다. canonical BP-E06은 `충족`으로 승격한다.
- legacy compiler v2/v3 run은 저장된 compiled bytes를 compatibility read/replay에 사용할 수 있다. replay variable override가 과거 bytes 뒤에 별도 override JSON을 붙이는 경로도 존재한다. 이 두 호환 경로는 current v3.1 input contract·8-block·resolved derivation을 충족하거나 재보증한다는 뜻이 아니다.
- 새 endpoint, DB table, SQL migration 또는 core 업무 도메인 분기는 추가하지 않았다. integration, build, browser E2E, fresh D1, live provider/model, remote staging과 Pi는 실행·승인하지 않았으며 다른 canonical 상태·전체 Blueprint·release gate를 변경하지 않는다.

## 55. BP-C01 PromptVersion application CAS R1 fixed-reviewer ACCEPT, 당시 canonical 부분

### 55.1 최초 독립 감사와 남은 DB 경계

- 기존 타입·테이블·작성/복원 route·UI와 active PromptVersion compiler 투영, RunIntent의 prompt ID·compiled bytes pinning은 존재했다. 그러나 prompt append는 precheck 뒤 무조건 vNext를 INSERT하고 active pointer CAS UPDATE를 수행해, 무관한 automation revision 경합에서 UPDATE 0건이어도 orphan prompt/audit가 남아 같은 vNext 재시도를 막을 수 있었다.
- DB에는 `prompt_versions` 직접 UPDATE/DELETE를 막는 trigger가 없다. local legacy compatibility의 creator attribution UPDATE와 permanent automation lifecycle DELETE가 실제로 존재하므로 단순한 무조건 금지 trigger가 아니라 두 의미를 명시적으로 조정하는 forward migration이 필요하다. 이 DB 경계는 R1 구현 권한 밖이며 해소되지 않았다.

### 55.2 R1 guarded CAS와 readable history

- vNext INSERT는 exact automation owner/workspace/revision/active prompt와 exact prior row가 모두 맞을 때만 실행한다. active pointer·revision UPDATE는 방금 삽입된 exact vNext/previous identity에 묶고, audit INSERT는 새 active pointer와 incremented revision이 확인될 때만 실행한다. batch의 세 변화가 정확히 `1/1/1`이 아니면 API는 `VERSION_CONFLICT` 409를 반환한다.
- 같은 owner/workspace에서 precheck 뒤 unrelated revision이 전진한 stale/race 요청은 guarded batch의 세 단계가 모두 `0/0/0`이며 `VERSION_CONFLICT` 409로 끝나 prompt row, active pointer와 audit를 바꾸지 않는다. 현재 revision으로 같은 vNext를 다시 저장할 수 있다. 다른 owner/workspace의 API 요청은 batch에 도달하지 않고 `assertOwnedAutomation`에서 `AUTOMATION_NOT_FOUND` 404로 끝난다. 별도 direct SQL guard probe는 cross-owner 입력 자체도 `0/0/0`임을 확인하지만 이를 cross-owner API의 409 동작으로 해석하지 않는다. 정상 저장은 vNext의 exact `previousVersionId`, active current version과 audit 1건을 만든다.
- Prompt UI는 각 버전의 instruction과 outputInstruction을 각각 이전→현재로 읽을 수 있게 하고 기존 changeReason, creator, timestamp와 과거 내용을 새 버전으로 복원하는 동작을 유지한다. source proof는 새 occurrence intent가 저장 시점의 active prompt를 고정하고, 이미 queued인 intent materialization은 그 intent의 과거 `promptVersionId`와 stored compiled bytes만 사용함을 확인한다.

### 55.3 fixed-review 증거와 canonical nonclaim

- focused `tests/prompt-version-cas.test.ts` 5/5, `npm run typecheck`, 관련 파일 targeted ESLint와 scoped diff check가 통과했다. fixed reviewer는 same-owner stale/race zero-write 409와 retry, cross-owner route 404 및 별도 SQL guard `0/0/0`, exact success previous/current/audit, readable output history와 old queued/future active prompt pin source proof를 확인해 BP-C01의 no-migration application R1을 ACCEPT했다.
- 이 application-only R1 승인 시점의 canonical BP-C01 상태는 `부분`이었다. 당시 permanent lifecycle hard delete와 legacy ownership `created_by_id` UPDATE를 조정할 DB-level immutability migration이 없었기 때문이다. 이후 epoch `1100`과 lifecycle 변경으로 닫힌 현재 판정은 §64가 권위이며, 이 절은 당시 연대기를 보존한다.

## 56. BP-P03 declarative Pack UI·report wiring R1 fixed-reviewer ACCEPT

### 56.1 최초 로컬 후보와 fixed-reviewer REJECT

- 최초 로컬 후보는 Portfolio와 IT Trend Pack의 선언형 descriptor를 같은 `DomainRegistry`에 고정하고, 생성 입력 form, generic memory UI와 schema-driven report projection을 Pack ID·업무 의미 분기 없이 연결했다. registry·Pack·renderer 중심 focused 검증 68/68은 통과했다.
- fixed reviewer는 registration이 immutable snapshot과 capability identity만 검사하고 `memorySchema`, `reportSchema`, `feedbackInputSchema`, prompt/data requirement, sample memory operation, evidence requirement와 quality/publication policy의 의미 검증을 map mutation 전에 수행하지 않는다고 판정해 REJECT했다. 따라서 malformed 선언이 등록된 뒤 다른 경계에서 늦게 실패할 수 있었고 최초 68/68만으로 P03 완료를 주장할 수 없었다.

### 56.2 R1 semantic preflight와 원자적 registry 경계

- R1은 `memorySchema`, `reportSchema`, `feedbackInputSchema`를 공통 JSON Schema definition validator로, `memoryUiSchema`와 action input·feedback schema 결속을 기존 UI schema validator와 canonical 비교로 검증한다. prompt fragment는 최대 8,000자, data requirement는 최대 20개·각 1~120자의 canonical unique string으로 제한한다.
- sample memory는 create-only exact operation shape와 bounded record ID·namespace·record type·key·label을 먼저 확인하고, Pack reducer나 사용자 코드를 실행하지 않은 채 generic `reduceMemory`로 관리 상태, note, priority, tags, 32KB JSON value와 선택적 memory schema를 검증한다. evidence requirement는 후보 exact adapter graph를 구성한 뒤 공통 registry validator를 사용하고 evidence quality policy와 declarative publication policy도 각 공통 validator로 fail closed한다.
- 이 semantic preflight는 `exactPacks`, `latestPacks`, Evidence adapter와 publication evaluator map을 변경하기 전에 끝난다. 실패는 기존 latest/exact Pack·adapter·evaluator를 그대로 보존하고, capability commit의 기존 역순 rollback도 유지한다. 내부 선언 graph는 깊게 frozen되며 public descriptor는 매 조회마다 detached clone이다. 각 선언 표면의 기존 크기 제한을 통과한 32KB sample value가 합산 descriptor 크기 때문에 거절되지 않도록, 이미 검증된 immutable graph의 공개 projection은 별도 detached JSON clone을 사용한다.

### 56.3 검증 증거와 canonical nonclaim

- 적대적 검증은 잘못된 memory/report/feedback schema, 8,001자 prompt, `drop` operation, 숫자 data requirement, malformed/unknown Evidence requirement, 잘못된 evidence quality·declarative publication policy를 모두 등록 전에 거절한다. 경계 양성은 8,000자 prompt, 20×120자 data requirement, record field 최대 길이, 20개 tag, 2,000자 note와 정확한 32KB JSON value를 등록·조회하고 source/list mutation 격리와 deep freeze를 확인한다. 동일 기존 Pack ID의 실패 후보가 new exact/latest·adapter·evaluator를 부분 등록하지 않는 것도 검증한다.
- worker는 focused Pack/registry/report 영향 63/63, core domain boundary·UI contract 6/6, `npm run typecheck`, targeted ESLint와 scoped diff check를 통과했다. fixed reviewer는 R1 집중 25/25, core 업무 도메인 경계 1/1과 diff를 독립 확인해 BP-P03 로컬 T/API/UI/TEST 완료 기준을 ACCEPT했다. canonical BP-P03은 `충족`으로 승격한다.
- broad integration, 실제 browser E2E, build, live provider/model, fresh D1, remote staging과 Pi는 실행·승인하지 않았다. 새 DB table·SQL migration, core 업무 도메인 분기나 사용자 정의 서버 코드 실행은 없으며 다른 canonical 상태·전체 Blueprint·release gate는 변경하지 않는다.

## 57. BP-E02 exact Evidence requirement authoring fixed-reviewer ACCEPT

### 57.1 current authoring의 exact version·config·trust 경계

- current automation create/preview와 DomainDefinition edit·clone·restore-as-new에서 caller가 `evidenceRequirements`를 제공하면 각 requirement는 nonblank registered `adapterVersion`을 명시해야 한다. 서버는 exact id/version descriptor의 config schema와 trust 계약까지 동일한 registry 경계에서 검증하고 누락·unknown·불일치 입력을 persistence 전에 fail closed한다. automation create/preview 표면은 이를 `VALIDATION_ERROR` 400으로, DomainDefinition 변경 표면은 `EVIDENCE_REQUIREMENT_INVALID` 400으로 반환한다.
- 인증된 adapter descriptor와 기존 생성 UI helper는 선택한 exact version을 authoring JSON에 넣는다. 같은 id/version의 구현 교체나 중복 등록은 거절되며, 실행은 RunIntent·EvidenceSnapshot·ExecutionCheckpoint에 고정된 exact id/version/implementationDigest를 사용한다. User-defined 정의는 선언형 설정만 저장하며 임의 서버 코드를 등록하거나 실행하지 않는다.

### 57.2 Predefined materialization과 안정적인 legacy 해석

- Predefined Pack의 현재 descriptor와 그 Pack으로 만드는 새 Definition은 immutable Pack 선언에 남은 version omission을 등록된 current authoring default v2의 exact version으로 materialize한다. 이 projection은 원 Pack bytes와 Pack digest를 변경하지 않으며 core에 Pack ID나 업무 도메인 조건분기를 추가하지 않는다.
- Registry는 변경 가능한 current authoring default와 최초 등록 시 고정된 immutable legacy default를 분리한다. 따라서 version 없이 이미 저장된 active definition의 read, 새 run materialization과 replay는 current default가 v2로 이동해도 최초 default v1을 계속 해석한다. 반면 그 legacy 정의를 restore-as-new 등 current mutation으로 다시 저장할 때는 version을 명시해야 하며 누락을 조용히 다시 기록하지 않는다.
- reviewed source authority에 등록된 historical native/tsx implementation digest alias는 exact adapter id/version/source authority가 맞을 때 원래 ref 그대로 EvidenceItem과 coverage에 보존한다. canonical digest로 세탁하지 않으며 forged·미검토 digest와 source/authority 불일치는 거절한다.

### 57.3 검증 증거와 canonical nonclaim

- fixed reviewer는 current authoring focused 6/6, native legacy/default·alias 4/4, tsx 동등 계약 4/4, core 업무 도메인 경계 1/1과 scoped diff를 확인해 BP-E02 로컬 T/API/TEST 완료 기준을 ACCEPT했다. worker의 DomainRegistry focused 3/3, typecheck와 targeted ESLint도 통과했다.
- 별도 native alias-loader로 전체 current-authoring fixture를 직접 변환한 command-only probe는 검토된 native/tsx 두 source representation 밖의 제3 함수 문자열을 만들어 source authority에서 거절됐다. 이는 제품 loader 경로나 제품 test 실패가 아니며, 승인 증거는 지원되는 native strip·tsx 경로의 exact alias 검증이다.
- integration, live provider/model, 실제 browser E2E, build, fresh D1, remote staging과 Pi는 실행·승인하지 않았다. 추가 provider/Pack 출시, DB table·SQL migration, core 업무 도메인 분기와 사용자 정의 서버 코드 실행은 없고 다른 canonical 상태·전체 Blueprint·release gate는 변경하지 않는다.

## 58. BP-C07 immutable artifact provenance R2 fixed-reviewer ACCEPT

### 58.1 최초 후보와 두 차례 REJECT

- 최초 후보는 selected run의 trigger label·scheduledFor·context와 publication pipeline/policy/decision/checkpoint를 artifact UI에 표시했지만 compiler version·base/resolved/derivation 계보가 payload와 UI에 없고, checkpoint/run/trigger compiler 불일치와 data-insufficient provenance 누락을 막지 못해 REJECT됐다.
- R1은 compiler provenance와 strict parity, data-insufficient panel을 추가했지만 v2/v3 checkpoint의 all-absent compiler 계보가 `current_verified` artifact에서도 허용돼 `verified`와 `compilerLineage unavailable`이 공존할 수 있었고, same-evidence replay integration의 source/label 불일치가 남아 다시 REJECT됐다.

### 58.2 R2 exact current/legacy 경계

- R2는 all-absent 예외를 artifact compatibility와 결속해 `legacy_unverified`에서만 허용한다. `current_verified`는 checkpoint compiler가 v2/v3이어도 all-absent 또는 partial compiler lineage를 409로 거절하며 verified artifact의 completeness guard가 compiler unavailable 상태를 막는다.
- exact artifact read는 checkpoint와 run의 prompt/compiler/input contract, base/resolved/derivation fingerprint·identity, compiled bytes와 scheduled trigger definition/version의 compiler·base lineage를 재계산한다. mismatch는 다른 최신 artifact로 대체하지 않고 fail closed한다.
- replay는 execution source와 compiler trigger label을 모두 `replay`/`Replay run` 의미로 맞춘다. success와 data-insufficient artifact는 같은 bounded provenance panel에서 trigger/context, Prompt/Memory/Evidence, compiler와 publication pipeline/policy/decision/checkpoint를 표시한다.

### 58.3 독립 증거와 nonclaim

- fixed reviewer는 관련 API/history 21/21, compiler/UI 23/23, result schema/integrity 17/17, canonical compiler-lineage integration 1/1, v2/v3 current-reject·legacy-allow 직접 probe, typecheck, targeted lint와 diff check를 확인해 BP-C07을 ACCEPT했다.
- DB table·migration·core 업무 도메인 분기는 추가하지 않았다. privileged direct INSERT/DELETE, purge-only raw terminal update, fresh D1 0025, live provider/model, remote staging과 Pi는 이번 승인 범위가 아니다.

## 59. BP-E05 publication fail-closed R1 fixed-reviewer ACCEPT, canonical 외부 부분

### 59.1 fixed-reviewer REJECT와 R1

- 최초 로컬 후보는 generic/Portfolio/IT evaluator와 pass-only side effect를 주장했지만, IT feed 하나가 실패해도 다른 feed로 Top 5가 채워지면 failure를 버리고 quality `pass`가 되는 partial-source masking이 있었다. 또한 legacy result의 publication decision 부재를 pass로 취급해 review-required run도 proposal/delivery side effect에 들어갈 수 있었고 Portfolio unit runner도 잘못 배치돼 REJECT됐다.
- R1은 성공 Top 5와 bounded failed-feed EvidenceItem을 함께 보존한다. 실패 item은 exact adapter/source/error identity와 observation `partial`을 만들고 required Evidence Quality와 publication은 `data_insufficient`로 수렴해 normal success를 가장하지 않는다.
- execution과 delivery는 persisted run `status=succeeded`와 exact stored `publicationDecision.outcome=pass`가 동시에 맞을 때만 proposal/delivery side effect를 허용한다. missing/unknown/blocked/data-insufficient/review-required 및 decision 없는 legacy summary는 fail closed한다.

### 59.2 독립 증거와 canonical 상태

- fixed reviewer direct partial probe는 5 succeeded + 1 failed, observation partial, quality/publication data-insufficient를 확인했다. E05 focused 47/47, core boundary, typecheck, lint와 diff check가 통과했고 Portfolio provider test는 올바른 loader에서 정확히 한 번 실행됐다.
- canonical BP-E05는 `T/API/TEST/EXT` 항목이다. 저장소의 generic·Portfolio 2.6·IT Trend fail-closed 계약은 승인됐지만 live market/RSS/model의 failure·rate-limit·stale·partial 주입, 원격 staging과 Pi는 실행되지 않았으므로 상태는 `부분`을 유지한다.

## 60. BP-D01~D05 권위 문서 동기화 fixed-reviewer ACCEPT

- `docs/ARCHITECTURE_CONFORMANCE.md`는 주 기능 부합을 현재 로컬 multi-schedule·exact Adapter/Pack·선언형 UI 범위로 한정하고 simulator·live 외부 gate를 분리한다.
- `docs/UNIVERSAL_RUNTIME_ARCHITECTURE.md`는 multi-trigger immutable lineage·idempotency와 versioned Evidence Adapter Registry의 exact config/trust/digest·fail-closed 품질 계약을 정의한다.
- `docs/API.md`는 과거 event/webhook-only 제한과 현재 schedule/event/webhook, 불변 version·최대 20개·preview/guarded save를 구분한다. `docs/SCHEDIO_CORE_DESIGN.md`는 로컬 multi-schedule 완료 기준과 외부 wall-clock/Pi gate를 분리한다.
- `docs/OPERATIONS.md` §7.1은 실제 Model Gateway·live source를 사용하는 Portfolio 여섯 시장 시점, 5→7 승인 경계, IT Trend Top 5, source/failure 음성 사례와 증거 묶음을 정의하고 §8은 self-host timer·heartbeat 절차를 제공한다.
- fixed reviewer는 BP-D01~D05를 모두 ACCEPT했고 strict UTF-8, replacement 문자 없음, local Markdown link 14개, scheduler 자산 4개와 diff check를 확인했다. 실제 리허설 실행은 문서 완료 판정에 포함하지 않으며 BP-O02~O04/O06과 BP-P01/P02의 외부 상태를 바꾸지 않는다.

## 61. 표준 unit gate 회귀 수정 fixed-reviewer ACCEPT

- E03 portable source identity 이후 built-in reviewed identity를 잘못 상속한 altered test handler 두 곳을 고유 local adapter identity와 실제 registration source graph digest로 교체했다. reviewed built-in handler 위조는 계속 `EVIDENCE_ADAPTER_REVIEWED_SOURCE_MISMATCH`로 거절되고 digest allowlist는 추가하지 않았다.
- TypeScript transform과 Cloudflare loader가 필요한 `memory-kernel`, `schedule`, `portfolio-provider`를 tsx+Cloudflare group으로 이동했다. package contract는 기존 unit 파일 30개가 존재하고 정확히 한 번씩 실행되며 세 파일이 올바른 group에 있는지를 고정한다. test 삭제·skip·only는 없다.
- fixed reviewer는 canonical `npm run test:unit` 263/263, `npm run typecheck`, full lint, core domain boundary 1/1과 diff check를 독립 재현해 ACCEPT했다. DB migration과 core 업무 도메인 분기는 추가하지 않았다.

## 62. Pi 외부 gate 접근 재발견과 preliminary readiness 증거

- 저장소와 과거 로컬 작업 기록은 Tailscale Linux host `dogbook7`의 self-host Schedio와 `schedio-scheduler.timer` 배포 시도를 가리킨다. 2026-07-30 현재 Tailscale status는 peer를 `online=true`로 보고했다. `active`는 최근 연결 사용에 따라 변하는 값이므로 서비스 생존 증거로 기록하지 않는다.
- 2026-07-30T09:10:11.7401918Z `http://dogbook7.tailf9981e.ts.net:8080/api/health/ready` 직접 GET은 HTTP 200과 `ready=true`, D1/R2 true, internal auth configured, queue depth 0, latency 2ms를 반환했다. 동시에 model check는 `simulator`였다. IP 직접 요청의 404는 Host routing 차이이며 DNS endpoint의 readiness를 무효화하지 않는다.
- strict known-host IP로 SSH를 시도했지만 publickey/password 인증이 없어 거절됐다. Tailscale SSH wrapper도 server-advertised ED25519 host key가 없어 연결되지 않았다. 내부 secret과 OpenAI/provider/Cloudflare credential도 현재 Process/User/Machine 환경에 없다.
- 따라서 이 증거는 Pi 서비스 생존과 O02의 simulator 상태를 확인할 뿐 O04 timer active/enabled, 장시간 heartbeat·실제 예정 occurrence, O02 실제 모델, O03 live fault injection 또는 O06 release를 승인하지 않는다. 다음 gate에는 `dogbook7` SSH 또는 Tailscale SSH 권한, 내부 heartbeat 조회 권한, 실제 model/provider 자격 증명과 격리 staging 권한이 필요하다.

## 63. Migration epoch baseline·cutover 설계 R1 fixed-reviewer ACCEPT

- [상세 설계](./MIGRATION_EPOCH_CUTOVER_DESIGN.md)는 legacy `0000`~`0029` SQL·journal·snapshot bytes를 봉인하고 original 0025를 재생하지 않는 fresh baseline과 exact legacy-complete forward split을 분리한다. empty와 exact-complete만 승인 plan으로 진행하고 partial·unknown은 zero-write 후 export→fresh baseline data-only 이관 또는 별도 DBA 결정으로 돌린다.
- immutable manifest는 SQL 30개, journal, snapshot 30개 raw hash와 aggregate, normalized `sqlite_schema`, manual trigger inventory를 단계별로 결박한다. 기존 50개에서 oversized trigger 1개를 네 개로 분할하고 receipt UPDATE/DELETE guard 두 개를 추가해 epoch entry 55개, C01 1100 이후 59개, publication lineage 1101 이후 66개를 exact inventory로 사용한다.
- branch별 `epoch_entry`, ordered `forward_prefix(n)`, `epoch_current`는 schema·trigger·ledger·receipt 네 hash의 exact 조합이다. 각 DDL+ledger+receipt는 하나의 transaction/atomic batch이며 crash 전에는 이전 prefix로 rollback, crash 후에는 다음 prefix로 수렴한다. half-state·mismatch는 unknown/zero-write이고 approved exact-prefix만 resume한다.
- 1100은 legacy creator mapping과 1회성 user-approved erasure authorization을 전제로 PromptVersion UPDATE와 일반 DELETE를 금지한다. 1101은 EvidenceSnapshot을 포함한 intent→run→evidence→checkpoint의 exact publication policy/pipeline/Pack/validator parity를 DB INSERT에서 결박한다.
- fixed reviewer R1은 실제 snapshot/SQL/journal hash, 55→59→66 inventory, crash-safe state machine과 기존 split/fail-closed/runner/backup·rollback/C01/publication/승인 gate를 ACCEPT했다. 이 설계 R1 승인 시점에는 migration·schema·runner가 아직 구현되지 않았으며, 후속 로컬 구현 상태는 §64가 갱신한다. DB별 inspect/plan/apply와 binding cutover는 여전히 각각 별도 승인이다.

## 64. Migration epoch 로컬 구현 정합화와 canonical DB closure

- `migrations/manifests/epoch-0001.json`은 legacy SQL 30개, snapshot 30개와 journal, baseline/adopt 및 1100/1101 bytes와 `after1101(66)`을 봉인한 predecessor다. current `epoch-0002.json`은 그 manifest의 raw-byte hash와 self digest를 고정하고 `1200_domain_publication_evaluator_authority.sql`을 append해 fresh/legacy와 exact epoch-0001-current가 `after1200/epoch_current(69)`로 수렴하게 한다. original `0025`는 fresh 경로에서 재생하지 않는다.
- `scripts/migration-epoch/{planner,executor,inspectors,d1-cli}.mjs`는 empty/exact legacy/prefix/current/partial/unknown을 네 hash로 분류하고 partial·unknown·stale·forged·expired plan을 zero-write로 닫는다. 각 schema+ledger+receipt unit은 SQLite transaction 또는 D1 `batch` 한 번으로 적용되며 exact `--approve-plan`과 backup/DB/manifest identity가 필요하다.
- `scripts/self-host-migrate.mjs`는 service-stop·WAL checkpoint·backup·candidate·plan/apply·explicit activate를 분리하고 `self-host-state.mjs`/startup은 exact `epoch_current` pointer만 연다. Drizzle/Vite/restore config는 current forward인 `migrations/epoch-0002/forward`, build는 current manifest와 predecessor·packaged SQL hash를 검증하며 package/Playwright/integration은 raw legacy apply 대신 planner를 사용한다.
- `1100_prompt_version_governance.sql`은 PromptVersion direct UPDATE/unauthorized DELETE·runtime creator mutation을 닫고 exact one-use erasure만 허용한다. `1101`은 current policy/pipeline/Pack/validator lineage를 결박하고 `1200`은 installed Pack에서 서버가 만든 exact nullable evaluator authority를 DomainDefinition/current intent에 독립 결박한다. historical NULL은 backfill하지 않는다. REVIEW-1100-C01과 REVIEW-1101-EVALUATOR-R1 ACCEPT에 따라 BP-C01/C04/E09/E10의 현재 canonical 상태는 `충족`이다.
- 직접 근거는 `tests/migration-epoch-{manifest,baseline,runner}.test.mjs`, `tests/prompt-version-governance.test.mjs`, `tests/publication-pipeline-lineage.test.ts`와 package의 표준 unit 등록이다. 이번 DOC-EPOCH 정합화에서는 전체 test를 재실행하지 않고 current source·test 계약을 직접 확인했으며 문서 path/stale scan과 diff check만 수행한다.
- BP-E05/E11/P01/P02는 live provider/model `EXT`가 없어 `부분`, BP-O02/O03/O04/O06은 `외부 미검증`을 유지한다. 어떤 실제 DB에도 이번 작업이 inspect/plan/apply를 실행하거나 binding을 바꾸지 않았고 old DB도 폐기하지 않았다. DB별 inspect, exact plan, apply, binding cutover와 관찰 기간 뒤 old DB 폐기는 서로 독립된 승인 gate다.

## 65. O03-COST-R2 실행별 hard model cost limit fixed-reviewer ACCEPT

- current `ModelProfileRef`는 exact `pricingRef`, canonical `schedio-server-model-cost-limit@1.0.0`, 실행당 `50,000` micro-USD와 compiled-prompt UTF-8 byte upper bound/`8,000` output-token envelope를 함께 고정한다. worst-case는 non-cached input/output rate로 결정적으로 계산하고 simulator canonical N/A만 0으로 통과시킨다.
- `processExecutionRun`이 `executeModel`보다 먼저, gateway가 provider fetch보다 다시 gate를 실행한다. unknown pricing, 누락/위조 policy, prompt-envelope mismatch와 한도 초과는 non-retryable cost code로 닫혀 artifact/R2 raw, proposal, publication/delivery를 만들지 않으며 secret-free `model_cost_gate_blocked` append를 시도한다.
- `withPinnedRetryModelProfile`은 pinned context와 profile 존재를 분리하고 source Run·Checkpoint의 exact 동일 profile이 모두 있을 때만 retry/replay를 계속한다. manual retry, replay, automatic retry의 NULL 또는 policy/envelope 없는 historical profile은 current runtime profile로 합성하지 않으며, enqueue·replay scenario write·evidence refresh 전에 source run에 path별 `legacy_unverified` cost-gate observation을 남기고 fail closed한다. current under-budget retry는 exact policy/pricing/envelope를 보존하고 current replay만 새 compiled prompt envelope를 다시 결박한다.
- 기존 `model_profile_json`의 intent→run→checkpoint exact equality와 immutable update guard로 계약을 닫았으므로 schema와 migration은 없다. sealed epoch-0001/epoch-0002 manifest와 SQL bytes도 수정하지 않았다.
- focused cost-policy/pricing과 service 음성은 세 path의 NULL/legacy에서 evidence fetch·provider/model gateway·artifact·proposal·delivery가 모두 0이고 observation이 `legacy_unverified` 원인과 safe path만 보존함을 검증한다. REVIEW-O03-COST-R2는 이 증거와 typecheck, targeted lint, diff check를 ACCEPT했다. live OpenAI/provider fault·rate-limit·stale·partial·success-masking, actual charged cost와 remote staging/Pi는 실행하지 않아 BP-O03과 전체 Blueprint 상태는 `외부 미검증`을 유지한다.

## 66. 최종 fixed-review 판정 canonical 동기화

- REVIEW-1100-C01, REVIEW-1101-EVALUATOR-R1, REVIEW-PORTFOLIO-REPLAY, REVIEW-PACK-EPOCH, REVIEW-O03-COST-R2는 모두 현재 로컬 저장소 범위에서 ACCEPT다. 이 판정은 §§2~7 matrix에 흡수했으며 과거 REJECT·`부분`·구현 전 문구는 해당 검수 당시의 연대기로만 읽는다.
- current epoch authority는 sealed epoch-0001을 predecessor로 검증하는 epoch-0002다. 1200은 nullable Pack evaluator authority를 추가하고 fresh/legacy/prior-current가 trigger 69개의 같은 current state로 수렴한다. Portfolio/IT integration harness 2/2와 표준 `test:integration:packs` 연결은 이 current epoch helper를 사용하는 로컬 TEST 증거다.
- 55개 canonical ID의 현재 분포는 `충족` 46, `부분` 4, `외부 미검증` 4, `비목표 유지` 1이다. BP-E05/E11/P01/P02의 live `EXT`는 `부분`, BP-O02/O03/O04/O06은 `외부 미검증`을 유지하며 O03의 로컬 hard-cost/pre-snapshot/adapter 승인도 live fault·actual charged cost·remote gate를 완료로 바꾸지 않는다.
- 이 문서 동기화와 앞선 로컬 검수는 실제 DB inspect/plan/apply, application·scheduler binding 또는 self-host pointer 전환, rollback 관찰과 old DB 폐기를 실행하거나 승인하지 않았다. 대상 DB별 각 단계는 별도 운영 승인 gate다.
