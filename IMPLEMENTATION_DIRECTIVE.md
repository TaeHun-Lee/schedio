# Schedio 출시 전 통합 구현 지시서

## 1. 목표

Schedio를 특정 업무 분야에 종속되지 않는 **버전 고정형 자동화·메모리 런타임**으로 완성한다. 사용자는 자유형(Generic), 선언형 사용자 정의(User-defined), 신뢰된 사전 정의 팩(Predefined Domain Pack) 중 하나로 도메인을 구성하고, 일정·이벤트·웹훅에 따라 근거가 추적되는 리포트를 생성하며, 모든 메모리 변경을 미리 확인하고 명시적으로 승인할 수 있어야 한다.

구현은 다음 순서를 지킨다.

1. 출시 차단 P0 보안·데이터 무결성 문제 수정
2. P1 실행 신뢰성·동시성·호환성·사용성 문제 수정
3. 목표 런타임 계약과 저장소 마이그레이션 구현
4. 신규 기능 여섯 가지의 실제 동작하는 세로 흐름 구현
5. 하위 호환성, 복원 가능성, 보안, 접근성, 성능을 자동 검증

## 2. 변경 불가 원칙

- 코어 코드, API, DB 스키마에 `finance`, `portfolio`, `technology`, `news` 같은 도메인 이름이나 전용 분기·테이블을 추가하지 않는다.
- 모든 도메인은 동일한 `DomainDefinition`, `DomainPack`, `Automation Runtime`, `MemoryEvent`, `MemorySnapshot`, `EvidenceSnapshot`, `Prompt Compiler`, `Result Validator` 계약을 사용한다.
- 사용자 정의 도메인은 선언형 JSON Schema, 규칙, 프롬프트 조각, 데이터 요구사항만 허용하며 임의 서버 코드를 실행하지 않는다.
- 외부 입력, 모델 출력, JSON Patch, JSON Schema, URL은 모두 신뢰하지 않는 입력으로 취급한다.
- 이미 저장된 이벤트·스냅샷·스키마·도메인 정의를 덮어쓰지 않는다. 변경은 새 버전과 감사 이벤트로 남긴다.
- 메모리 변경은 `preview -> pending -> applying -> applied` 또는 `rejected/expired/conflicted/superseded` 상태 전이를 거치며, 적용에는 사용자 승인이 필요하다.
- 기존 자동화와 API는 명시적인 호환 계층을 통해 계속 동작해야 한다. 알 수 없는 팩을 조용히 Generic으로 대체하지 않는다.

## 3. 목표 실행 흐름

```text
Trigger
  -> persisted RunIntent (idempotency key, missed-run policy)
  -> EvidenceRequirement resolution
  -> immutable EvidenceSnapshot (provenance, hash, freshness, trust)
  -> version-pinned Prompt Compiler
  -> Model Gateway
  -> ResultEnvelope + domainData
  -> schema/citation/evaluator validation
  -> ReportArtifact
  -> MemoryMutationProposal
  -> explicit user approval
  -> MemoryEvent + MemorySnapshot
```

각 실행은 도메인 정의 버전, 메모리 스키마 버전, 팩 버전·다이제스트, 프롬프트 컴파일러 버전, 모델, 입력 근거, 결과 검증기 버전을 `ExecutionCheckpoint`로 고정한다.

## 4. P0 출시 차단 수정

### P0-1 JSON Patch와 스키마 검증 경계

- JSON Pointer의 모든 구간에서 `__proto__`, `prototype`, `constructor`를 거부한다.
- 상속 프로퍼티를 탐색하지 않고 own property만 사용한다.
- RFC 6902의 add/replace/remove 존재 조건과 배열 인덱스를 엄격히 검사한다.
- 변경 가능한 메모리 봉투 필드를 명시적으로 제한한다.
- 지원 JSON Schema dialect/subset을 고정하고 미지원 키워드를 거부한다.
- 스키마 깊이·노드 수·참조 수·문자열/패턴 길이 상한과 로컬 `$ref` 순환 탐지를 구현한다.
- 위험한 정규식 패턴을 거부하고 검증 시간 폭증을 방지한다.
- 프로토타입 오염, 순환 `$ref`, 과대 스키마, 위험 정규식 회귀 테스트를 추가한다.

### P0-2 의존성 보안

- 호환되는 보안 패치 버전으로 React/RSC, Vite, Cloudflare 빌드 도구를 함께 갱신한다.
- 강제 메이저 업그레이드나 `audit fix --force`를 사용하지 않는다.
- 잠금 파일, 빌드, 타입 검사, 전체 테스트, production dependency audit를 검증한다.

### P0-3 결과 계약 일치

- 고정 `ResultEnvelope` 안에 도메인 출력용 `domainData`를 둔다.
- 도메인의 `reportSchema`는 전체 결과가 아니라 `domainData`에만 적용한다.
- 모델 구조화 출력 스키마와 서버 사후 검증 스키마를 같은 합성 함수에서 생성한다.
- 기존 결과 형식을 읽는 호환 변환을 유지한다.

## 5. P1 출시 전 수정

- `DomainPackManifest`에 pack id/version/contract version/implementation digest/capabilities를 두고 실행과 정의 버전에 고정한다.
- 중복 팩 등록을 막고, 고정 팩이 없거나 다이제스트가 다르면 실행을 실패 처리한다. Generic fallback은 명시적인 legacy migration에만 허용한다.
- 스케줄 디스패치는 실행 의도를 내구성 있게 저장한 뒤에만 다음 실행 시각을 전진시킨다. 한 자동화 실패가 다른 자동화를 막지 않게 한다.
- 수동 실행과 스케줄 실행에 idempotency key를 적용하고 중복 실행을 재사용한다.
- 제안 승인/거절은 조건부 상태 전이로 원자화하고 TTL, 충돌, supersede, rebase 정보를 보존한다.
- 관리 메모(`managementNote`)와 도메인 값(`value`)을 분리한다. legacy note 호환은 투영 계층에서만 수행한다.
- 도메인 프롬프트만 바뀌었을 때 메모리 스키마 버전과 전체 레코드 마이그레이션을 만들지 않는다.
- 전체 체크포인트 복원은 도메인·스키마·팩·메모리·프롬프트·근거를 함께 고정하고, 과거 스냅샷을 현재 스키마로 오판하지 않는다.
- UI 선택 전환 시 로컬 제안/원시 결과 상태를 초기화하고 요청 경합과 전역 attention 누락을 방지한다.
- 결과와 메모리 변경은 `memoryRecordId`를 우선 사용하고 subject 매칭은 legacy fallback으로 제한한다.
- 일정의 다중 요일·임의 IANA timezone을 보존하고 URL은 HTTPS/HTTP 정책과 근거 연결을 검증한다.
- 개인화 API에 `private, no-store`, 변경 API에 same-origin 검증, 앱에 보안 헤더를 적용한다.
- 프롬프트 메모리 예산, 페이지네이션, 비동기 내보내기 구조, R2 삭제 재시도/묘비, 필요한 DB 인덱스를 추가한다.

## 6. 신규 기능 여섯 가지

### 6.1 Evidence Fabric

- 선언형 `EvidenceRequirement`와 신뢰된 `EvidenceAdapter` 레지스트리를 제공한다.
- 사용자 입력과 안전한 공개 HTTP JSON/텍스트 입력을 최소 동작 어댑터로 제공한다.
- URL, 발행자, published/captured 시각, content hash, trust tier, freshness, fetch status를 저장한다.
- 보고서 claim은 evidence id를 참조하며 검증기는 인용 커버리지, 누락, stale 근거, 추론 표시를 계산한다.
- 사설망·loopback·link-local 목적지와 지원하지 않는 프로토콜을 거부한다.

### 6.2 Domain Studio

- Generic, 새 User-defined, Predefined Pack 복제 흐름을 제공한다.
- 선언형 schema, prompt fragment, report schema, evidence requirement, validation rule을 편집한다.
- 샘플 레코드 검증, 정의 변경 diff, schema migration preview, 버전 이력을 제공한다.

### 6.3 Replay & Scenario Lab

- 기존 체크포인트를 같은 근거로 재실행하거나 새 근거로 refresh 재실행할 수 있다.
- checkpoint branch와 시나리오 입력을 저장하고 결과·검증·제안 diff를 비교한다.
- replay는 원본 실행을 변경하지 않고 새 실행과 lineage를 생성한다.

### 6.4 Approval Inbox

- 모든 자동화의 pending/conflicted/expired 제안을 전역 목록으로 제공한다.
- before/after diff, 생성 근거, 실행/도메인/팩 버전, 만료·충돌 사유를 표시한다.
- 승인, 거절, rebase, supersede를 제공하고 모든 액션을 감사 이벤트로 남긴다.

### 6.5 Triggers & Delivery

- schedule, event, signed webhook trigger와 missed-run policy를 지원한다.
- 실행 의도와 delivery attempt를 내구성 있게 저장한다.
- in-app과 일반 HTTPS webhook delivery를 실제 동작 채널로 제공한다.
- email/Slack/Notion 등은 동일 계약에 등록 가능한 descriptor로 표현하되 자격 증명이나 플러그인 없이 전송 성공을 가장하지 않는다.
- 재시도, backoff, idempotency, 최종 실패 상태를 제공한다.

### 6.6 Evaluation Harness

- golden fixture, evaluation suite/version, evaluation run을 저장한다.
- schema success, citation coverage, freshness, latency, token/cost 추정, proposal validity를 측정한다.
- model/prompt/domain/pack 버전 비교와 회귀·drift 결과를 제공한다.
- 결정적 검증기 버전을 결과와 함께 보존한다.

## 7. 저장소와 API 원칙

- 구조화되고 쿼리 가능한 상태는 D1에 저장한다.
- 큰 원문 근거, 리포트 artifact, 비동기 export는 R2에 저장하고 D1에는 immutable metadata와 content hash를 둔다.
- 모든 새 테이블은 `user_id` 소유권 또는 소유 자동화를 통해 격리한다.
- 목록 API는 cursor/limit을 지원하고 상한을 둔다.
- POST 변경 API는 검증된 idempotency key를 지원한다.
- 마이그레이션은 Drizzle 스키마로 생성하고 기존 운영 마이그레이션을 수정하지 않는다.

## 8. 완료 조건

- 금융 포트폴리오, IT 동향, 설비 유지보수, 스키마 없는 연구 노트가 코어 도메인 분기 없이 동일 런타임에서 동작한다.
- 악성 Patch/Schema/URL이 차단되고 관련 테스트가 통과한다.
- 실행을 임의 체크포인트에서 재현할 수 있으며 팩/스키마가 없으면 조용한 fallback 없이 명확히 실패한다.
- 승인/거절 경합에서 단 하나의 최종 상태만 성립하고 승인되지 않은 메모리 이벤트가 생성되지 않는다.
- 신규 기능 여섯 가지가 API만 존재하는 상태가 아니라 기본 UI 또는 실행 경로와 통합된다.
- `typecheck`, `lint`, unit, build, D1 integration, Playwright E2E, production dependency audit가 모두 통과한다.
- 목표 계약, 운영/복구 절차, 알려진 한계가 문서화된다.

## 9. 실행 규칙

- 각 단계는 실패하는 회귀 테스트 또는 명시적 수용 테스트를 먼저 추가한 뒤 최소 범위로 구현한다.
- 사용자 소유 변경을 덮어쓰거나 관련 없는 파일을 정리하지 않는다.
- 단계 종료마다 하위 호환 테스트를 실행하며, 전체 검증 전에는 완료로 간주하지 않는다.
