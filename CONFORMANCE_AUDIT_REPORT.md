# Schedio 핵심 폐쇄 루프 구현 적합성 감사 보고서

> 감사일: 2026-07-26
> 기준: `CONFORMANCE_AUDIT_PROMPT.md`
> 방법: 설계-타입-DB-저장소-API-런타임-UI 정적 추적, 전체 로컬 회귀 테스트 실행

## 1. 최종 판정

현재 구현은 **예약 실행, 실행 시점 버전 고정, 승인된 메모리의 프롬프트 투영, 결과 저장, 메모리 버전·감사 이력**이라는 핵심 골격을 실제 코드로 갖추고 있다. 특히 승인된 `managementNote`와 domain `value`가 Generic projector를 통해 다음 실행 프롬프트에 포함되고, 이후 예약 실행은 자동화가 가리키는 최신 MemorySnapshot을 고정한다.

그러나 사용자가 생각한 전체 제품 흐름을 기준으로는 **부분 충족**이다. 결과가 만든 장기 메모리 제안은 영속 `MemoryMutationProposal`로 자동 생성되지 않고 ResultArtifact 안의 일시적 `nextRunSuggestions`로 남는다. 결과 화면의 사용자 피드백은 상태와 관리 메모만 변경할 수 있으며 임의 도메인 `value` 변경이나 새로운 범용 레코드 생성으로 연결되지 않는다. 또한 가장 중요한 `첫 실행 → 고유 피드백 승인 → Memory v2 → 다음 예약 실행 → 실제 compiledPrompt에 고유 피드백 포함` 시나리오를 하나의 통합/E2E 테스트가 직접 입증하지 않는다.

따라서 현재 상태를 “핵심 루프가 완전히 구현·검증되었다”고 출시 승인하는 것은 이르다. **런타임 골격은 정상에 가깝지만, 제품 수준 피드백 계약과 최종 세로 회귀 테스트를 보완한 뒤 승인해야 한다.** 실 OpenAI 모델 품질과 원격 스테이징 운영은 별도의 외부 검증 대기 상태다.

## 2. 요구사항 대조표

| 요구사항 | 판정 | 실제 상태 |
|---|---|---|
| 일정·시간대·프롬프트·초기 메모리 자동화 생성 | 충족 | 하나의 D1 batch로 Automation, Prompt v1, schedule trigger, Domain/Schema/Memory v1과 감사 이벤트를 생성한다. |
| 예약 시각 실행과 중복 방지 | 충족(로컬) | RunIntent와 예약 idempotency key를 만들고 동일 시각 동시 dispatch를 하나의 run으로 수렴시킨다. |
| 실행별 Prompt/Memory/Schema/Domain/Pack/Evidence 고정 | 충족 | queued run, EvidenceSnapshot, ExecutionCheckpoint를 한 batch에 기록하며 pack 불일치는 fail-closed다. |
| 승인된 메모리 domain value·관리 상태·피드백의 프롬프트 반영 | 부분 충족 | projector와 실행 경로는 구현됐지만 승인 후 두 번째 실행의 실제 compiledPrompt를 확인하는 직접 세로 테스트가 없다. |
| 결과 원본·구조화 결과·검증 결과 저장 | 충족(로컬) | ResultEnvelope와 ResultArtifact를 저장하고 schema/citation/freshness를 검증한다. 실모델 평가는 별도다. |
| 결과가 장기 메모리 변경 제안을 영속 생성 | 부분 충족 | 결과에는 `nextRunSuggestions`가 있지만 실행 완료 시 `MemoryMutationProposal`을 생성하지 않는다. |
| 사용자 피드백 미리보기와 명시적 승인 | 부분 충족 | Memory 탭은 서버 preview/approve를 사용한다. 결과 화면은 클라이언트 미리보기 후 compatibility API가 제안 생성과 승인을 한 요청에서 연속 수행한다. |
| 결과 화면에서 임의 도메인 메모리 업데이트 | 부분 충족 | 상태와 `managementNote`만 변경한다. 범용 `value` patch/create는 Memory 탭에서만 가능하다. |
| 승인 후 MemoryEvent·Snapshot·버전 전진 | 충족 | 승인 batch가 record event, snapshot, proposal 상태와 automation memoryVersion을 함께 갱신한다. |
| 거절·충돌·만료 시 현재 메모리 불변 | 충족 | 상태 전이와 expected revision/version 검사가 있으며 충돌·rebase·supersede 테스트가 있다. |
| UserUpdate와 실행·결과·메모리 이벤트 계보 | 부분 충족 | run/result/proposal 간접 계보는 남지만 action이 항상 `note`, 실제 값은 요약뿐이고 `memoryEventId`는 비어 있다. |
| 승인 후 다음 예약 실행이 새 버전 사용 | 부분 충족 | 코드 경로는 최신 automation.memoryVersion을 조회한다. 이 연결 전체를 직접 단언하는 테스트가 없다. |
| 과거 실행·프롬프트·메모리 재현과 복원 | 충족(로컬) | 과거 run은 고정 버전을 유지하며 복원은 새 Domain/Schema/Memory 버전을 만든다. |
| Generic/User-defined/Predefined의 공통 런타임 | 충족(로컬) | 코어 도메인 조건문이나 전용 테이블 없이 DomainDefinition/registry 계약을 사용한다. |
| 실모델 결과 품질과 운영 일정 실행 | 외부 검증 대기 | 실제 OpenAI 자격 증명과 원격 스테이징 리허설이 수행되지 않았다. |

## 3. 핵심 폐쇄 루프의 실제 증거

### 3.1 생성과 예약

- `lib/server/schedioRepository.ts:394-487`: 자동화, Prompt v1, 기본 schedule trigger, 초기 memory kernel, operation event를 하나의 D1 batch로 저장한다.
- `lib/server/executionService.ts:1075-1205`: due automation을 조회하고 RunIntent, 예약 idempotency key와 queued run을 만든 뒤 다음 실행 시각을 전진시킨다.
- `lib/server/executionService.ts:1269-1278`: 운영 cron 진입점은 dispatch, reconcile, queued-run consume을 동일 tick에서 실행한다.
- `worker/index.ts:53-66`: Cloudflare scheduled handler가 `schedulerTick`을 호출한다.

### 3.2 실행 버전 고정과 프롬프트 조립

- `lib/server/executionService.ts:99-139`: 자동화의 현재 promptVersion, memoryVersion, domainDefinitionVersion을 조회한다.
- `lib/server/executionService.ts:184-389`: MemorySnapshot, DomainDefinition과 pack digest를 검증하고 compiledPrompt, run, EvidenceSnapshot, ExecutionCheckpoint를 함께 기록한다.
- `lib/promptCompiler.ts:58-117`: DomainPack projector, DomainDefinition, evidence, 이전 실행 요약과 출력 계약을 조합한다.
- `lib/memoryKernel.ts:683-706`: Generic projector가 domain `value`, 관리 상태, 우선순위, `managementNote`를 프롬프트 문자열에 포함한다.

따라서 사용자가 입력한 피드백이 `managementNote`에 승인 저장되면 다음 새 실행의 프롬프트에 들어가는 코드 연결은 존재한다. 이미 queued된 과거 실행은 고정 snapshot을 유지하고, 승인 이후 새로 dispatch되는 실행만 새 snapshot을 사용한다.

### 3.3 모델 실행과 결과

- `lib/server/executionService.ts:620-694`: 고정된 snapshot의 records와 compiledPrompt로 모델을 실행하고 검증 요약과 ResultArtifact를 저장한다.
- `lib/server/executionService.ts:695-728`: 검토 필요 상태, 감사, 알림과 전달을 처리한다.
- `types/automation.ts:156-168`: 안정된 ResultEnvelope에 결과 블록, claims, `domainData`, `nextRunSuggestions`가 정의되어 있다.

### 3.4 결과 피드백과 메모리 승인

- `components/ResultWorkspace.tsx:487-528`: 결과의 `nextRunSuggestions`를 표시하고 사용자가 영향 미리보기를 시작할 수 있다.
- `components/AutomationDetailPanel.tsx:136-175`: 결과 레코드와 기존 메모리를 연결하고 상태·사용자 메모의 클라이언트 미리보기를 만든 뒤 적용 요청을 보낸다.
- `lib/server/memoryKernelRepository.ts:1745-1803`: compatibility 요청을 범용 MemoryMutationOperation으로 변환하고 내부적으로 preview 후 즉시 approve한다.
- `lib/server/memoryKernelRepository.ts:1092-1210`: 변경 records, MemoryRecordEvent, 새 MemorySnapshot, UserUpdate, proposal audit를 batch에 넣는다.
- `lib/server/memoryKernelRepository.ts:1217-1262`: expected revision/memory/schema version을 조건으로 automation.memoryVersion을 1 증가시킨다.
- `components/AutomationDetailPanel.tsx:882-963`: Memory 탭에서는 arbitrary JSON `value`를 포함한 create/replace/remove를 서버 제안과 별도 승인으로 처리할 수 있다.

## 4. 설계 주장과 구현의 차이

### 4.1 결과에서 영속 제안이 자동 생성되지 않는다

`SCHEDIO_CORE_DESIGN.md:293`과 `UNIVERSAL_RUNTIME_ARCHITECTURE.md:34`는 결과 처리 뒤 `MemoryMutationProposal`이 생성되는 파이프라인을 정의한다. 실제 `processExecutionRun`은 ResultArtifact 저장, 알림, 전달까지 수행하지만 제안을 만들지 않는다. 제안은 사용자가 결과 화면의 버튼을 누른 뒤에야 생성되고, compatibility 경로에서는 같은 요청에서 즉시 승인된다.

영향: 결과 제안을 중앙 Approval Inbox에서 사전에 검토하거나, 만료·충돌·재기준화 상태로 관리하거나, 사용자가 나중에 검토하기가 어렵다.

### 4.2 결과 피드백 경로가 범용 MemoryRecord 계약보다 좁다

ResultEnvelope의 `MemorySuggestion`은 `memoryRecordId`, `subject`, `recommendedStatus`, `rationale`만 표현한다. 결과 UI 역시 `nextStatus`와 `nextNote`만 받는다. 사용자가 “오늘 A 주식을 10주 더 샀다”, “설비 부품을 교체했다”, “연구 가설을 폐기했다”처럼 새로운 도메인 사실을 입력해 `value`를 patch하거나 새 record를 만들 수 있는 결과 연결형 피드백 계약은 없다.

Memory 탭에서는 arbitrary JSON 편집이 가능하므로 범용 커널 자체가 막힌 것은 아니다. 하지만 사용자가 생각한 자연스러운 결과-피드백 폐쇄 루프는 완성되지 않았다.

### 4.3 결과 피드백의 서버 승인 경계가 두 단계가 아니다

Memory 탭은 `previewMemoryMutation`과 `approveMemoryMutation`을 분리한다. 반면 결과 화면은 프론트엔드에서 preview를 계산하고 `POST /memory-events`를 승인 명령처럼 호출한다. 서버는 내부 제안을 저장하자마자 같은 요청에서 승인한다.

사용자는 적용 버튼을 별도로 누르므로 UX상 명시적 동의는 존재하고, 서버의 버전 충돌 검사도 동작한다. 하지만 “서버가 계산·저장한 미리보기 ID를 사용자가 별도 승인한다”는 상위 아키텍처 계약과는 다르다.

### 4.4 UserUpdate 감사 정보가 축약된다

승인 시 `user_updates.action`은 실제 상태 변화와 관계없이 항상 `note`이며, `value_json`은 proposal ID와 summary만 저장한다. 새 `memory_record_events`와 연결할 수 있는 직접 FK가 없고 기존 `memory_events`용 `memoryEventId`는 null이다. MemoryRecordEvent의 before/after로 변경 자체는 복원할 수 있지만 UserUpdate만 조회하면 사용자가 무엇을 선택하고 어떤 피드백을 입력했는지 완전하게 해석하기 어렵다.

### 4.5 완료 체크가 테스트 증거보다 강하다

`SCHEDIO_CORE_DESIGN.md:800`은 승인된 변경이 다음 실행의 프롬프트와 결과에 실제 반영된다고 완료 표시한다. 현재 E2E는 첫 실행 뒤 피드백을 적용하고 Memory v2를 확인하지만 두 번째 실행을 만들지 않는다(`tests/e2e/dashboard.spec.ts:45-81`). 통합 테스트도 메모리 변경 후 실행의 버전 번호는 확인하지만 고유 피드백 문자열이 해당 run의 compiledPrompt와 결과에 들어갔는지는 직접 단언하지 않는다.

## 5. 심각도순 결함과 완료 조건

### P0 검증 공백 — 핵심 제품 계약의 완전한 세로 테스트 부재

현재 구현이 작동할 가능성은 높지만, 제품의 존재 이유인 폐쇄 루프를 하나의 자동화와 두 번의 실행으로 검증하지 않는다. 출시 전에 다음을 하나의 D1 통합 테스트와 브라우저 E2E 중 최소 통합 테스트에서 직접 단언해야 한다.

1. Run 1은 Memory v1을 고정한다.
2. 고유 문자열 피드백을 서버 preview하고 승인한다.
3. Memory v2 snapshot에 해당 문자열이 존재한다.
4. 다음 예약 Run 2는 Memory v2를 고정한다.
5. Run 2의 `compiledPrompt`에 해당 문자열이 존재한다.
6. Run 1의 checkpoint와 prompt는 변하지 않는다.

### P1 기능 간극 — 결과 제안의 영속 Proposal 변환

ResultArtifact 생성 후 DomainDefinition/DomainPack 계약을 이용해 `nextRunSuggestions` 또는 구조화 mutation 후보를 영속 pending proposal로 변환하되, 승인 전 records와 memoryVersion은 절대 변경하지 않아야 한다. 제안 생성 실패는 결과 게시를 실패시키지 말고 별도 검토 상태로 남겨야 한다.

### P1 기능 간극 — 범용 피드백 입력 계약

결과 화면 또는 별도 feedback composer에서 사용자가 자유 텍스트/구조화 JSON을 입력하고 다음 중 하나로 안전하게 변환할 수 있어야 한다.

- 기존 record의 management state/note 변경
- 기존 record `value` JSON Patch
- 새 record create
- domain schema가 요구하는 입력 adapter 변환

변환은 임의 서버 코드를 실행하지 않고 Generic reducer 또는 등록된 trusted DomainPack을 사용해야 하며, 반드시 서버 preview와 별도 승인 단계를 거쳐야 한다.

### P1 계약 간극 — 결과 피드백도 공통 preview/approve API 사용

`/memory-events` compatibility 경로는 기존 클라이언트용으로만 남기고 제품 UI는 `/memory-mutations/preview`와 `/approve`를 사용해야 한다. 결과의 runId와 resultItemId를 proposal에 고정하여 Approval Inbox와 충돌 처리 경로를 공유해야 한다.

### P2 감사 품질 — UserUpdate 의미와 이벤트 연결

UserUpdate의 action을 실제 사용자 동작으로 기록하고, 사용자 입력 원문 또는 정규화된 피드백, proposalId, 생성된 MemoryRecordEvent ID 목록을 보존해야 한다. 새 커널 이벤트와의 직접 관계를 스키마로 표현하는 편이 안전하다.

### 외부 게이트 — 실모델과 원격 운영

실제 모델에서 금융/IT/설비/연구 노트의 결과 품질, JSON 구조화 성공률, 인용 정확도, 비용·지연을 평가하고 원격 스테이징에서 예약 cron, worker 중단, 마이그레이션과 롤백을 검증해야 한다.

## 6. 여섯 가지 확장 기능의 위치

| 기능 | 판정 | 핵심 루프와의 관계 |
|---|---|---|
| Evidence Fabric | 부분 충족/외부 대기 | immutable evidence와 검증은 구현됐다. 실제 신뢰 데이터 어댑터의 운영 품질은 외부 검증이 필요하다. |
| Domain Studio | 충족(로컬) | schema/report/prompt/validation 변경과 pack 복제를 지원한다. 생성 단계 UX는 legacy 초기 메모리 중심이다. |
| Replay & Scenario Lab | 충족(로컬) | 동일/갱신 evidence replay와 lineage 비교를 지원한다. |
| Approval Inbox | 부분 충족 | 저장된 proposal에는 동작하지만 ResultArtifact의 suggestion은 자동으로 inbox에 들어오지 않는다. |
| Triggers & Delivery | 충족(지원 채널 한정) | schedule/event/signed webhook과 in-app/HTTPS webhook이 동작한다. descriptor 채널은 unsupported로 명시된다. |
| Evaluation Harness | 부분 충족/외부 대기 | 기술 지표와 baseline drift는 구현됐다. 실모델 도메인 품질 gate는 아직 실행되지 않았다. |

## 7. 실행한 검증과 보장 범위

실행 결과:

- TypeScript typecheck: 통과
- ESLint: 통과
- 단위 테스트: 29/29 통과
- 프로덕션 빌드: 통과
- D1/R2 통합 테스트: 1/1 통과
- Playwright: 3 통과, 프로젝트 비대상 3 스킵, 실패 0
- production dependency audit: 취약점 0
- `git diff --check`: 오류 0, 줄바꿈 변환 경고만 존재

현재 테스트가 직접 보장하는 것:

- 범용 4개 도메인 예시의 MemoryRecord 저장·검증
- JSON Patch/Schema 보안 경계
- 일정 계산, DST, idempotency, lease와 retry
- D1에서 메모리 preview/approve/reject/conflict/rebase/restore
- 실행별 prompt/memory/schema/domain/evidence/checkpoint 버전 기록
- schedule/webhook/event, delivery, replay, evaluation, export/restore
- 브라우저에서 생성, 첫 실행, 피드백 미리보기·적용, Memory v2 표시

현재 테스트가 직접 보장하지 않는 것:

- 피드백 승인 후 두 번째 실행의 compiledPrompt에 동일 피드백 문자열 포함
- 두 번째 실행 결과가 새 domain value를 사용했다는 관찰 가능한 단언
- ResultArtifact가 자동 생성한 pending MemoryMutationProposal
- 결과 화면에서 임의 JSON domain value를 변경하는 범용 피드백
- 실제 OpenAI 모델의 품질과 원격 cron/worker 동작

## 8. 권장 수정 순서

1. 먼저 핵심 두 실행 세로 통합 테스트를 추가해 현재 코드의 실제 동작을 고정한다.
2. 결과 제안을 `MemoryMutationProposal`로 영속화하고 Approval Inbox에 연결한다.
3. 결과 피드백 UI를 범용 feedback composer와 서버 preview/approve로 교체한다.
4. UserUpdate 감사 스키마와 MemoryRecordEvent 연결을 바로잡는다.
5. Generic, User-defined, Predefined Pack 각각에 동일한 피드백-다음 실행 계약 테스트를 추가한다.
6. 마지막으로 실모델 평가와 원격 스테이징 출시 리허설을 수행한다.
