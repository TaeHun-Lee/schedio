# Schedio 범용 도메인·메모리 런타임 아키텍처

> 구현 기준일: 2026-07-27
> 상태: 로컬 출시 게이트와 Codex CLI 실제 모델 표본 검증 통과, 원격 스테이징 리허설 대기

## 1. 설계 목표

Schedio 코어는 금융·IT·뉴스 같은 업무 의미를 알지 않는다. 코어가 책임지는 것은 버전, 승인, 실행, 근거, 감사, 복원뿐이다. 업무 의미는 자동화별 `DomainDefinitionVersion`과 선택적인 `DomainPack`이 제공한다.

지원 형태는 다음 세 가지다.

1. **Generic Domain**: 스키마 없는 문자열·자유형 JSON 메모리와 범용 validator/reducer/projector를 사용한다.
2. **User-defined Domain**: Generic 계약 위에 JSON Schema, 프롬프트 조각, report schema, evidence requirements, 선언형 검증 규칙과 feedback mapping을 버전으로 정의한다. 임의 서버 코드는 실행하지 않는다.
3. **Predefined Domain Pack**: 신뢰된 코드로 만든 선택적 validator/reducer/projector/input adapter/feedback adapter/evaluator를 registry에 등록한다. 코어 분기와 전용 저장소는 만들지 않는다.

## 2. 런타임 흐름

```text
TriggerDefinition
  -> RunIntent (idempotency key, missed-run policy)
  -> EvidenceRequirement / trusted adapter
  -> immutable EvidenceSnapshot
  -> ExecutionCheckpoint
       PromptVersion
       MemorySnapshot + MemorySchemaVersion
       DomainDefinitionVersion + exact DomainPackRef
       Prompt Compiler / Result Validator version
       model + EvidenceSnapshot
  -> Model Gateway
  -> stable ResultEnvelope { envelopeVersion, claims, domainData, ... }
  -> schema + citation + freshness validation
  -> ResultArtifact
  -> result suggestion별 영속 pending MemoryMutationProposal
  -> optional DeliveryAttempt
  -> 사용자 feedback -> 서버 preview MemoryMutationProposal
  -> user approval
  -> UserUpdate + MemoryRecordEvent links + new MemorySnapshot
```

실행 생성, 근거 스냅샷, 체크포인트, `run_queued` 감사 이벤트는 하나의 D1 batch에 저장한다. 고정된 pack 버전·계약·구현 digest가 설치된 구현과 다르면 실행은 명확하게 실패한다.

## 3. 범용 메모리 계약

`MemoryRecord`의 `namespace`, `recordType`, `key`, `value`는 도메인이 정한다. 코어는 이를 해석하지 않는다.

- 관리 상태: `managementState`, `managementNote`, `priority`, `tags`
- 도메인 값: `value: JsonValue`
- 출처: `provenance`
- 계약 고정: `schemaVersion`

변경은 `preview -> pending -> applying -> approved` 또는 `rejected / expired / conflicted / superseded` 상태를 따른다. 승인 경쟁은 automation별 단일 `applying` partial unique index와 조건부 갱신으로 직렬화한다. 충돌 제안은 현재 버전으로 rebase해 새 제안을 만들거나 supersede할 수 있다.

결과 제안은 `(runId, resultItemId, source)` unique identity로 중복 생성을 막는다. 결과 artifact 저장 후 proposal 생성이 실패해도 성공 실행을 되돌리지 않으며 별도 operation event로 감사한다. 실행 중 memory/schema/domain 기준이 바뀌면 proposal을 최신 상태에 자동 적용하지 않고 원래 checkpoint 기반 preview와 충돌 이유를 보존한다.

사용자 피드백은 자유형 원문, 관리 상태·메모, 명시적 JSON Patch, 범용 record 생성, 선언형 mapping 또는 trusted pack adapter로만 operation이 된다. Generic fallback은 원문을 `user_feedback` record로 보존할 뿐 업무 사실을 추론하지 않는다. 모든 경로는 서버 preview와 별도 approve를 공유한다.

과거 메모리 복원 시 당시 Domain/Schema 계약이 현재와 다르면 과거 행을 재사용하거나 덮어쓰지 않는다. 당시 계약을 복제한 새 Domain/Schema 버전과 새 MemorySnapshot을 승인 제안으로 만든다. 정확한 과거 pack 구현이 없으면 복원을 중단한다.

## 4. 스키마·입력 보안 경계

- JSON Pointer의 `__proto__`, `prototype`, `constructor` 차단
- own-property 기반 탐색과 RFC 6902 add/replace/remove 존재·배열 인덱스 규칙
- 변경 가능한 record envelope 필드 allowlist
- JSON Schema dialect와 키워드 subset 고정
- schema 깊이·노드·속성·조합·검증 단계 예산
- 순환 local `$ref`, 위험한 정규식, 과대 스키마 거절
- 프롬프트 메모리 projection 100 records / 24,000자 예산
- public HTTP evidence와 webhook delivery의 HTTP(S), credential, port, loopback, link-local, private IPv4/IPv6 차단
- mutation API same-origin 확인, 개인 API `private, no-store`, CSP와 보안 헤더

## 5. 여섯 가지 제품 기능

### Evidence Fabric

선언형 `EvidenceRequirement`를 `runtime_variables`와 제한된 `public_http` adapter로 해결한다. 각 항목은 URL, publisher, published/captured 시각, SHA-256, trust tier, freshness와 fetch 상태를 보존한다. 결과 claim의 evidence ID를 검증해 citation coverage, 누락, stale, 근거 없는 inference 경고를 생성한다.

### Domain Studio

생성 단계에서 Generic/Predefined/User-defined를 선택하고 초기 MemoryRecord와 snapshot을 서버 preview한다. Domain Studio에서는 pack 정의를 User-defined로 복제하고 메모리 schema, report schema, prompt fragment, 데이터·근거 요구사항, 검증 규칙, feedback mappings, migration operations를 편집하며 샘플 record 검증·schema 추론·변경 diff를 확인한다.

### Replay & Scenario Lab

과거 체크포인트에서 같은 evidence 또는 새 evidence로 분기 실행한다. 변수 override, 부모 실행 lineage와 상태·headline·citation, 원본·재실행의 영속 proposal ID·상태 비교를 `ReplayScenario`에 저장하며 원본 실행과 proposal은 변경하지 않는다.

### Approval Inbox

자동화 전체의 pending/conflicted/expired 제안을 모아 before/after, prompt impact, 만료·충돌 이유를 표시한다. 승인·거절·rebase·supersede는 제안 상태와 `operation_events` 감사 이력에 남는다.

### Triggers & Delivery

기본 schedule, 내부 event, SHA-256 secret digest를 사용하는 signed webhook을 지원한다. schedule은 `skip / run_once / catch_up` missed-run policy를 가진다. webhook/event는 요청 안에서 모델을 실행하지 않고 RunIntent와 queued run을 반환한다. In-app·HTTPS webhook delivery는 attempt별 idempotency, timeout, 최대 3회 exponential backoff를 사용하며 미연결 채널은 성공으로 위장하지 않고 `unsupported`가 된다.

### Evaluation Harness

버전된 golden fixture suite를 같은 Automation Runtime으로 실행한다. schema success, citation coverage, latency, token, cost와 실제 영속 proposal의 개수·operation·상태 validity를 threshold regression 및 evaluator version과 함께 보존한다.

## 6. 저장 모델

D1은 26개 범용 테이블의 기준 저장소다. 도메인 전용 테이블은 없다.

- 자동화·버전: `automations`, `prompt_versions`, `domain_definition_versions`, `memory_schema_versions`
- 메모리·승인·감사: `memory_records`, `memory_mutation_proposals`, `memory_record_events`, `memory_snapshots`, `user_updates`, `user_update_memory_record_events`
- 실행·재현: `automation_triggers`, `run_intents`, `execution_runs`, `execution_checkpoints`, `evidence_snapshots`, `result_artifacts`, `replay_scenarios`
- 전달·평가: `delivery_targets`, `delivery_attempts`, `evaluation_suites`, `evaluation_runs`
- 운영·이전 데이터 승격: legacy memory tables, `attention_items`, `operation_events`
- 데이터 수명주기: `data_lifecycle_jobs`

큰 원본과 비동기 export는 R2에 저장한다. D1은 object ref와 content hash를 보존한다. R2 삭제 실패는 `r2_delete` tombstone job으로 남아 최대 5회 백오프 재시도된다.

## 7. 호환성과 외부 출시 게이트

Legacy 저장 행은 내부 migration adapter에서만 Generic 계약으로 승격한다. 현재 HTTP·클라이언트 계약은 canonical `MemoryRecord`와 preview → approve, 비동기 export만 제공한다. pack 누락을 조용히 Generic으로 대체하지 않는다.

로컬 simulator, D1/R2 통합, 백업 복구, Playwright와 보안 audit는 자동 검증한다. 다음 항목은 외부 환경이 필요하므로 완료로 간주하지 않는다.

- 애플리케이션 Model Gateway를 통한 대표 domain의 원격 품질·지연·비용 end-to-end 평가
- 원격 D1/R2 스테이징 마이그레이션·복구·배포 롤백 리허설
- public HTTP adapter의 DNS rebinding을 포함한 네트워크 egress 정책 검증
