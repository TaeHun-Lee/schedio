# Schedio API 계약

> 기준일: 2026-07-27

모든 개인 API는 workspace-auth identity로 사용자·워크스페이스·자동화·실행 소유권을 검사하며 `private, no-store` 응답 정책과 공통 오류 envelope를 사용한다. 쓰기 명령은 same-origin 정책, 64KB 요청 상한과 필드·schema별 제한을 적용한다.

## 현재 제품 API 목록

| 기능 | Method | 경로 |
|---|---|---|
| 대시보드 | GET | `/api/dashboard` |
| 자동화 목록·생성 | GET, POST | `/api/automations` |
| 생성 미리보기 | POST | `/api/automations/preview` |
| 자동화 조회·수정·영구 삭제 | GET, PATCH, DELETE | `/api/automations/:id` |
| 자동화 보관 | POST | `/api/automations/:id/archive` |
| 컴파일 프롬프트 미리보기 | GET | `/api/automations/:id/prompt-preview` |
| Prompt 이력·새 버전 | GET, POST | `/api/automations/:id/prompts`, `/api/automations/:id/prompt-versions` |
| Prompt 복원 | POST | `/api/automations/:id/prompts/restore` |
| Memory 현재 상태·이력 | GET | `/api/automations/:id/memory` |
| Memory 변경 미리보기 | POST | `/api/automations/:id/memory-mutations/preview` |
| Memory 복원 미리보기 | POST | `/api/automations/:id/memory/restore/preview` |
| Proposal 승인·거절·rebase·supersede | POST | `/api/automations/:id/memory-mutations/:proposalId/{approve,reject,rebase,supersede}` |
| Domain 조회·변경 미리보기 | GET, POST | `/api/automations/:id/domain` |
| Domain Pack 목록 | GET | `/api/domain-packs` |
| 자동화 실행 목록·수동 실행 | GET, POST | `/api/automations/:id/runs` |
| 실행 조회·산출물 | GET | `/api/runs/:id`, `/api/runs/:id/artifact` |
| 실행 취소·재시도·replay | POST | `/api/runs/:id/{cancel,retry,replay}` |
| 실행 결과 피드백 미리보기 | POST | `/api/runs/:id/feedback/preview` |
| 전체 승인함 | GET | `/api/approvals` |
| 확인 필요 항목·행동 | GET, POST | `/api/attention-items`, `/api/attention-items/:id/actions` |
| Trigger 목록·생성·수정 | GET, POST, PATCH | `/api/automations/:id/triggers` |
| Signed webhook·내부 event | POST | `/api/hooks/:triggerId`, `/api/internal/events/:triggerId` |
| Delivery 목록·생성 | GET, POST | `/api/automations/:id/deliveries` |
| 평가 suite 목록·생성·실행 | GET, POST | `/api/automations/:id/evaluations`, `/api/evaluation-suites/:id/run` |
| 비동기 export 생성 | POST | `/api/automations/:id/export` |
| export 상태·다운로드 | GET | `/api/exports/:id`, `/api/exports/:id/download` |
| 운영 지표·readiness | GET | `/api/operations/metrics`, `/api/health/ready` |

## 내부 런타임 API

| 기능 | Method | 경로 |
|---|---|---|
| 예약 dispatch | POST | `/internal/scheduler/dispatch` |
| 실행 큐 consume·reconcile | POST | `/internal/executions/consume`, `/internal/executions/reconcile` |
| export·R2 삭제 작업 처리 | POST | `/internal/data-lifecycle/process` |
| 보존 정책 실행 | POST | `/internal/retention` |

내부 API는 `SCHEDIO_INTERNAL_SECRET` 경계를 사용한다. webhook과 event는 요청 안에서 모델을 실행하지 않고 idempotent run intent와 queued run을 만든다.

## 메모리·피드백 계약

제품의 모든 메모리 쓰기는 두 요청으로 분리된다.

```text
preview 또는 feedback/preview
  -> persisted pending MemoryMutationProposal
  -> 사용자가 before/after와 promptImpact 확인
approve
  -> MemoryRecordEvent + UserUpdate + link rows + MemorySnapshot
  -> automation Memory version 전진
```

`feedback/preview`는 `free_text`, `status_note`, `patch_record`, `create_record`, `structured` mode를 지원한다. User-defined mapping은 선언형 create operation과 allowlist placeholder만 사용하며 임의 서버 코드를 실행하지 않는다. `reject`, `rebase`, `supersede`와 복원은 기존 snapshot을 덮어쓰지 않는다.

레거시 일괄 변경 경로 `/memory-events`, `/runs/:id/updates`, `/memory/restore`와 동기 `GET /automations/:id/export`는 제거됐다. 이전 D1 행을 읽어 범용 record로 승격하는 내부 저장 데이터 adapter만 유지하며 현재 HTTP·클라이언트 계약에는 노출하지 않는다. 생성 입력도 `initialMemoryRecords`만 받으며 `initialMemoryItems`는 명시적으로 거절한다.

## Domain 계약

Generic, User-defined, Predefined는 같은 automation runtime, reducer, proposal approval, snapshot, evidence, prompt compiler와 result validator를 사용한다. Domain Pack은 registry로만 연결하며 core API와 D1 schema에는 업무 도메인 조건문이나 전용 테이블이 없다.

## UI 호환성과 기능 커버리지

| 사용자 기능 | UI/client 경로 | 서버 계약 | 검증 |
|---|---|---|---|
| 생성·Domain 선택·초기 추적 대상 | `CreateScheduleDialog` | preview, create, domain packs | Playwright + 통합 |
| 일정·Prompt 관리 | `AutomationDetailPanel` | automation PATCH, prompt version/restore/preview | Playwright + 통합 |
| 실행·결과·피드백 폐루프 | `ResultWorkspace` | runs, artifact, feedback preview, proposal approve | 두 실행 E2E + 통합 |
| Memory 변경·복원·감사 | 상세 패널·승인함 | mutation preview/actions, restore preview, memory GET | 통합 |
| Trigger·Delivery·Replay·Evaluation | 상세 패널 | 해당 목록·명령 API | 단위 + 통합 |
| Export·보관·삭제 | 상세 패널 | async export job/status/download, archive/delete | 통합 |

`tests/api-contract.test.mjs`가 모든 `route.ts`와 method의 정확한 목록, 제거된 경로 부재, 제품 클라이언트의 canonical API 사용을 고정한다. `tests/api-integration.test.mjs`는 ownership, stale version, 승인 전 불변성, scheduled Run 2 반영, export와 복구를 실제 D1/R2 simulator에서 검증한다.

## 감사와 데이터 수명주기

- Proposal 승인 batch는 operations, feedback, run/result lineage와 evidence IDs를 `UserUpdate.valueJson`에 보존한다.
- `user_update_memory_record_events`는 하나의 UserUpdate가 만든 복수 MemoryRecordEvent를 연결한다.
- Export schema v4는 proposal, feedback/evidence lineage, record events와 연결 행을 포함한다.
- 영구 삭제는 연결 행을 부모보다 먼저 제거하며 R2 실패는 재시도 가능한 tombstone job으로 남긴다.
