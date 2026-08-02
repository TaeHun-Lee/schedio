# Schedio 범용 도메인·메모리 런타임 아키텍처

> 구현 기준일: 2026-07-29
>
> 상태: 로컬 multi-trigger·pinned-input 런타임 구현. 실제 모델, live provider, Pi와 원격 staging은 별도 외부 게이트

## 1. 설계 목표

Schedio 코어는 금융·IT·뉴스 같은 업무 의미를 알지 않는다. 코어가 책임지는 것은 버전, 승인, 실행, 근거, 감사와 복원이고 업무 의미는 `DomainDefinitionVersion`과 선택적인 trusted `DomainPack`이 제공한다.

1. **Generic Domain**: 문자열·JSON 메모리에 범용 validator/reducer/projector와 안전한 fallback을 사용한다.
2. **User-defined Domain**: 제한된 JSON Schema, prompt/report schema, evidence requirements, 선언형 validation·feedback mapping을 버전으로 정의한다. 사용자 코드는 실행하지 않는다.
3. **Predefined Domain Pack**: trusted validator/reducer/projector/input/feedback/evaluator 구현을 registry에 등록한다. 코어 분기나 도메인 전용 저장소를 만들지 않는다.

## 2. 불변 실행 흐름

```text
AutomationTrigger + immutable ScheduleTriggerDefinitionVersion
  -> due occurrence (scheduledFor, triggerId/version, context, idempotency key)
  -> RunIntent
       PromptVersion + compiler ref
       MemorySnapshot + MemorySchemaVersion
       DomainDefinitionVersion + exact full DomainPackRef
       EvidenceRequirement + exact EvidenceAdapterRef
       quality policy ref + decision
       model + pricing ref + hard cost policy/envelope + result validator ref
  -> immutable EvidenceSnapshot
  -> ExecutionCheckpoint (the same pinned inputs)
  -> Model Gateway
  -> current ResultEnvelope
  -> source/schema/citation/freshness validation
  -> immutable ResultArtifact
  -> optional persisted MemoryMutationProposal / DeliveryAttempt
  -> explicit user approval
  -> UserUpdate + MemoryRecordEvent links + new MemorySnapshot
```

`RunIntent`는 실행에 필요한 입력과 exact ref를 고정한 `pending` 행으로 먼저 영속화한다. 그 뒤 materialization batch가 `ExecutionRun`, immutable `EvidenceSnapshot`, `ExecutionCheckpoint`, `run_queued` 감사 이벤트를 원자적으로 생성하고, 성공한 경우에만 intent를 조건부로 `materialized`로 전진시킨다. 중간 중단으로 영속 `pending` intent가 남으면 reconcile이 이미 생성된 run을 연결해 복구하거나, 안전하게 재물질화할 수 없는 intent를 `failed`로 격리하고 감사 이벤트를 남긴다. 따라서 intent insert 자체는 materialization batch에 포함되지 않는다. non-legacy Pack/Adapter ref가 없거나 id·version·contract/digest가 다르면 current-by-id 또는 Generic으로 대체하지 않고 실행 전에 실패한다.

current `model_profile_json`은 exact pricing ref와 서버 소유 hard-cost policy identity, compiled-prompt UTF-8 byte upper bound와 최대 출력 token envelope를 함께 고정한다. 실행은 고정된 known pricing으로 worst-case 비용을 결정적으로 계산하고 unknown pricing, policy/envelope 불일치 또는 한도 초과를 provider 호출과 artifact·proposal·delivery 전에 실패시킨다. 기존 profile shape는 `legacy_unverified` 읽기 호환으로만 유지하며 retry/replay가 누락된 policy를 current verified shape로 승격하지 않는다.

## 3. Multi-trigger lineage와 idempotency

- 한 automation은 최대 20개의 schedule trigger를 가질 수 있고 event와 signed webhook도 같은 trigger 컬렉션에 존재한다.
- schedule 생성·편집은 `ScheduleTriggerDefinitionVersion`을 append-only로 만들고 active pointer만 전진시킨다. 기존 intent/checkpoint는 당시 version을 계속 참조한다.
- due 판정은 trigger별 `nextRunAt`, timezone, weekdays/month-end, holiday policy, missed-run policy와 enabled 상태를 사용한다.
- occurrence identity는 automation·trigger·definition version·scheduled time을 포함하며, dispatcher 재호출과 event/webhook 재전송은 같은 idempotency key의 intent/run을 중복 생성하지 않는다.
- trigger context variables는 RunIntent에 복제되어 이후 trigger 편집이나 compatibility schedule 투영과 분리된다.
- 자동화 최상위 schedule 필드는 compatibility-primary trigger의 읽기 투영일 뿐 scheduler 권위 원천이 아니다.

## 4. Evidence Adapter Registry와 품질 경계

`EvidenceAdapterRegistry`는 adapter id별 단일 mutable 구현이 아니라 versioned descriptor와 명시적 default version을 보존한다. exact ref에는 id, version, implementation digest와 검증된 config/output/trust 계약이 포함되며, registry는 등록 data graph를 분리·동결해 caller mutation으로 pinned digest의 의미가 바뀌지 않게 한다.

현재 설치된 `runtime_variables`와 제한된 `public_http` adapter는 로컬 구현 범위다. 각 EvidenceSnapshot item은 source URL, publisher, published/captured 시각, content hash, trust tier, freshness와 fetch 상태를 보존한다. Evidence requirement, exact adapter ref, quality policy digest/evaluator version과 decision은 RunIntent/checkpoint에 고정된다. required evidence의 missing/failed/stale/unknown 또는 ref mismatch는 pinned policy에 따라 fail/data-insufficient로 닫히며 정상 성공으로 위장하지 않는다.

모델은 evidence ID와 표시 제목을 제안할 수 있지만 URL, publisher, 시각, freshness, trust/fetch 상태의 권위 원천은 pinned EvidenceSnapshot이다. unknown/duplicate/mismatched ID나 failed/missing evidence 인용은 정상 artifact 게시 전에 실패한다.

## 5. 범용 메모리와 승인 계약

`MemoryRecord`의 `namespace`, `recordType`, `key`, `value`는 도메인이 정하고 코어는 의미를 추론하지 않는다. 관리 상태와 도메인 값, provenance와 schema version은 분리한다.

변경은 `preview -> pending -> applying -> approved` 또는 `rejected / expired / conflicted / superseded` 상태를 따른다. 승인 batch만 append-only record events, UserUpdate links와 새 MemorySnapshot을 만들며 취소·거절은 메모리를 바꾸지 않는다. stale proposal은 원래 checkpoint와 exact historical contract를 보존한 채 명시적으로 rebase/supersede하고 current Pack으로 재해석하지 않는다.

User-defined mapping과 Memory UI/report schema는 bounded JSON-only 선언형 데이터다. unsafe pointer/prototype, 임의 코드, accessor/function/symbol, cycle, unsafe regex/schema 조합과 예산 초과는 application과 D1 경계에서 fail closed한다.

## 6. 결과·보고서 계약

current result source는 `evidenceId`를 요구하며 서버가 정확한 EvidenceSnapshot item에서 표시 metadata를 투영한다. zero-claim citation은 100%가 아니라 검증할 claim 없음으로 표현한다. artifact provenance는 해당 run/checkpoint/trigger/evidence/domain 행에서 조립하고 current automation pointer를 사용하지 않는다.

보고서는 pinned report schema만 해석하는 bounded·data-only renderer를 사용한다. 과거 schema/envelope가 없는 artifact는 명시적인 legacy/unverified fallback으로 읽되 기존 행을 다시 쓰지 않는다. 이 결과 무결성 세로 흐름은 로컬 구현 상태이며 최신 보완은 독립 재감사 전까지 출시 완료 증거로 승격하지 않는다.

## 7. 저장과 도메인 중립 경계

D1은 28개 범용 테이블의 기준 저장소이며 도메인 전용 테이블은 없다.

- 자동화·버전: `automations`, `prompt_versions`, `domain_definition_versions`, `memory_schema_versions`
- 메모리·승인·감사: `memory_records`, `memory_mutation_proposals`, `memory_record_events`, `memory_snapshots`, `user_updates`, `user_update_memory_record_events`
- trigger·실행·재현: `automation_triggers`, `schedule_trigger_definition_versions`, `run_intents`, `execution_runs`, `execution_checkpoints`, `evidence_snapshots`, `result_artifacts`, `replay_scenarios`
- 전달·평가·운영: `delivery_targets`, `delivery_attempts`, `evaluation_suites`, `evaluation_runs`, `attention_items`, `operation_events`, `scheduler_tick_observations`, `data_lifecycle_jobs`와 legacy compatibility tables

D1 migration은 forward-only다. immutable history와 accepted artifact는 update guard로 보호하고, raw artifact body는 no-op 또는 terminal purge만 허용한다. R2 삭제 실패는 tombstone lifecycle job으로 재시도한다.

## 8. 구현과 target-only 범위

현재 구현은 schedule/event/webhook API, per-trigger immutable lineage, due/idempotency, installed adapter exact resolution, pinned quality/input 계약과 범용 승인·보고서 경계를 포함한다.

다음은 target 또는 외부 게이트이며 현재 완료로 간주하지 않는다.

- 외부 wall-clock/Pi timer driver와 heartbeat를 포함한 실제 상시 scheduler 운영
- 애플리케이션 Model Gateway의 실제 모델 대표 자동화 평가
- live market/news/calendar provider와 DNS rebinding·장애·freshness를 포함한 원격 egress 검증
- blueprint의 나머지 Predefined Pack과 실제 외부 주문/업무 실행
- 원격 D1/R2 staging migration, 배포, 복구와 rollback 리허설

로컬 simulator와 fixture는 계약 회귀 증거이며 위 외부 게이트의 대체물이 아니다. 현재 HTTP 계약은 [API.md](../reference/API.md), 알려진 판정 예외는 [ARCHITECTURE_CONFORMANCE.md](./ARCHITECTURE_CONFORMANCE.md)를 따른다.
