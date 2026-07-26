# Schedio API 계약

> 기준일: 2026-07-27

모든 개인 API는 workspace-auth identity로 사용자·워크스페이스·자동화·실행 소유권을 서버에서 검사하며 `private, no-store` 응답 정책과 공통 오류 envelope를 사용한다. POST 명령은 same-origin 정책, 64KB 요청 상한과 도메인별 더 작은 필드 제한을 적용한다.

## 자동화와 실행

- `POST /api/automations/preview`: 일정, DomainDefinition, MemorySchema, 초기 MemorySnapshot을 검증하고 다음 실행 시각과 최종 compiled prompt를 반환한다.
- `POST /api/automations`: Generic, User-defined, Predefined 중 하나의 domain과 초기 MemoryRecord를 같은 범용 저장 구조로 생성한다.
- `POST /api/automations/:id/runs`: 현재 Prompt/Memory/Schema/Domain/Evidence 버전을 고정한 수동 실행을 만든다.
- `POST /internal/scheduler/dispatch`: due 자동화를 idempotent scheduled run으로 만든다.
- `POST /internal/executions/consume`: 영속 큐를 소비한다.
- `GET /api/runs/:id`, `GET /api/runs/:id/artifact`: 실행 checkpoint와 권한이 확인된 결과를 조회한다.

실행이 결과를 안전하게 저장한 뒤 `nextRunSuggestions` 각각을 `source=result_suggestion`인 영속 `MemoryMutationProposal`로 변환한다. `(runId, resultItemId, source)`가 idempotency identity이며, 실행 중 기준 버전이 바뀌면 자동 rebase하지 않고 `conflicted`로 보존한다. Proposal 생성 실패는 결과 실행을 실패로 되돌리지 않고 operation event에 별도로 기록한다.

## 피드백과 메모리 승인

제품 UI의 쓰기 흐름은 항상 두 요청으로 분리된다.

```text
POST /api/runs/:id/feedback/preview
  -> persisted pending MemoryMutationProposal
  -> 사용자 before/after와 promptImpact 확인
POST /api/automations/:id/memory-mutations/:proposalId/approve
  -> MemoryRecordEvent + UserUpdate + link rows + MemorySnapshot
  -> automation Memory version 전진
```

`feedback/preview`가 받는 mode:

- `free_text`: 원문을 추측 없이 Generic `feedback/user_feedback` record에 보존한다.
- `status_note`: 사용자가 지정한 record의 관리 상태·관리 메모만 변경한다.
- `patch_record`: 명시적인 범용 JSON Patch를 reducer와 현재 schema로 검증한다.
- `create_record`: 명시적인 MemoryRecord 생성 operation으로 변환한다.
- `structured`: User-defined의 선언형 `feedbackMappings` 또는 등록된 trusted Domain Pack `feedbackAdapter`를 사용한다.

User-defined mapping은 create operation과 allowlist placeholder만 지원하며 임의 표현식이나 서버 코드를 실행하지 않는다. `reject`, `rebase`, `supersede` endpoint는 기존 snapshot을 덮어쓰지 않는다. Approval Inbox는 결과 제안과 사용자 피드백 제안을 같은 proposal ID·상태로 조회한다.

`POST /api/automations/:id/memory-events`와 `POST /api/runs/:id/updates`는 기존 클라이언트용 deprecated compatibility adapter다. 신규 제품 UI는 이 경로를 호출하지 않는다.

## DomainDefinition과 Domain Pack

- `GET /api/domain-packs`: registry에 등록된 descriptor, schema, feedback input schema와 sample memory operations를 반환한다.
- `GET /api/automations/:id/domain`: 현재 definition과 불변 버전 이력, 사용 가능한 pack을 반환한다.
- `POST /api/automations/:id/domain`: schema/domain/migration 변경의 영속 preview proposal을 만든다.

세 domain 형태는 동일한 automation runtime, reducer, proposal approval, snapshot, evidence, prompt compiler와 result validator를 사용한다. Core API와 D1 schema에는 특정 업무 도메인 전용 분기나 테이블이 없다.

## 감사와 데이터 수명주기

- Proposal 승인 batch는 정규화된 operations, 원문/구조화 feedback, run/result lineage와 evidence IDs를 `UserUpdate.valueJson`에 보존한다.
- `user_update_memory_record_events`는 하나의 UserUpdate가 만든 여러 MemoryRecordEvent를 연결한다.
- Export schema v4는 proposal, feedback/evidence lineage, record events, UserUpdate 연결 행을 포함한다.
- 영구 삭제는 연결 행을 부모보다 먼저 제거한다. 구조화 감사 데이터는 사용자 삭제 시까지 보존된다.
- `POST /api/automations/:id/export`는 비동기 R2 export job, `GET`은 하위 호환 즉시 export다.

## 검증 기준

로컬 자동 검증은 Generic schemaless 피드백, User-defined value patch, Predefined structured adapter, 승인 전 불변성, 거절 불변성, stale conflict, 중복 방지, scheduled Run 2의 Memory v2·compiled prompt 반영, 다른 사용자 접근 차단, export/삭제/백업 복원을 포함한다.
