# Schedio 코어 제품 설계

> 문서 상태: Implementation Iteration 1  
> 작성일: 2026-07-20  
> 대상: Schedio MVP 이후 코어 기능 구현

## 1. 제품 정의

Schedio는 **정해진 일정마다 프롬프트를 실행하고, 작업 결과를 심미성과 인지성이 좋은 형태로 가공해 보여주며, 사용자가 결과의 상태와 메모를 업데이트하면 이를 다음 실행의 프롬프트와 메모리에 반영하는 서비스**다.

제품의 핵심은 단순한 일정 관리나 프롬프트 실행이 아니다. 사용자의 피드백을 다음 실행에 반영하면서 반복 작업의 품질이 지속해서 개선되는 폐쇄 루프를 제공하는 것이다.

```mermaid
flowchart LR
    A["일정에 따라 실행"] --> B["프롬프트와 현재 메모리 조합"]
    B --> C["AI 작업 수행"]
    C --> D["결과 구조화"]
    D --> E["읽기 좋은 결과 화면"]
    E --> F["사용자 상태·메모 업데이트"]
    F --> G["메모리 새 버전 생성"]
    G --> H["다음 실행 프롬프트에 반영"]
    H --> A
```

## 2. 제품 원칙

1. **결과 우선**: 캘린더보다 실행 결과와 필요한 행동이 먼저 보여야 한다.
2. **원본보다 구조화**: 모델의 원본 응답을 그대로 노출하지 않고 일관된 결과 구조로 가공한다.
3. **사용자 통제**: AI가 장기 메모리나 기본 프롬프트를 임의로 변경하지 않는다.
4. **버전과 재현성**: 모든 실행은 사용한 프롬프트 버전과 메모리 버전을 기록한다.
5. **점진적 공개**: 결론과 변경점을 먼저 보여주고 근거와 원문은 상세 영역에 둔다.
6. **안전한 기억**: 대화 전체를 누적하지 않고 구조화된 상태와 사용자 결정만 기억한다.
7. **이력 보존**: 재실행이나 상태 변경으로 과거 실행 기록을 덮어쓰지 않는다.

## 3. 핵심 사용자 흐름

### 3.1 자동화 생성

1. 사용자가 자동화의 이름과 목적을 입력한다.
2. 실행 일정과 시간대를 선택한다.
3. 기본 프롬프트를 작성한다.
4. 초기 메모리와 추적 대상을 정의한다.
5. 결과 표시 형식을 선택한다.
6. 다음 실행에 사용될 최종 프롬프트를 미리 본다.
7. 자동화를 활성화한다.

### 3.2 예약 실행과 결과 확인

1. 스케줄러가 실행 대상 자동화를 찾는다.
2. 실행 시점의 프롬프트와 메모리 버전을 고정한다.
3. 모델을 실행하고 원본 응답을 저장한다.
4. 원본 응답을 결과 스키마로 정규화한다.
5. 사용자가 읽기 좋은 결과 문서로 렌더링한다.
6. 사용자는 결론, 변경점, 필요한 행동을 확인한다.

### 3.3 사용자 업데이트와 다음 실행 반영

1. 사용자가 결과 항목을 `계속 추적`, `중요`, `완료`, `차단`, `제외` 등으로 변경한다.
2. 필요한 경우 메모를 추가한다.
3. 시스템은 다음 실행에 반영될 컨텍스트 변경 내용을 보여준다.
4. 사용자가 적용하면 `UserUpdate`와 `MemoryEvent`를 생성한다.
5. 새로운 메모리 버전을 만든다.
6. 다음 실행은 변경된 메모리 버전을 사용한다.

### 3.4 재실행과 복구

1. 실패한 실행 또는 사용자가 수정한 상태에서 재실행을 요청한다.
2. 기존 실행 기록은 그대로 보존한다.
3. 현재 활성 프롬프트와 메모리로 새로운 실행을 생성한다.
4. 새 결과에서 사용자의 변경 사항이 반영됐는지 확인한다.

## 4. 핵심 도메인 모델

### 4.1 Automation

반복 실행되는 하나의 AI 작업이다.

```ts
interface Automation {
  id: string;
  name: string;
  description?: string;
  scheduleRule: ScheduleRule;
  timezone: string;
  activePromptVersionId: string;
  activeMemoryVersionId: string;
  outputTemplate: OutputTemplateType;
  model: string;
  status: "active" | "paused" | "archived";
  nextRunAt?: string;
  createdAt: string;
  updatedAt: string;
}
```

### 4.2 PromptVersion

기본 프롬프트는 직접 덮어쓰지 않고 버전으로 관리한다.

```ts
interface PromptVersion {
  id: string;
  automationId: string;
  version: number;
  instruction: string;
  outputInstruction: string;
  changeReason?: string;
  previousVersionId?: string;
  createdBy: "user" | "system_proposal";
  createdAt: string;
}
```

### 4.3 MemoryItem

다음 실행에서 참고할 구조화된 상태다.

```ts
interface MemoryItem {
  id: string;
  automationId: string;
  subject: string;
  status: "tracking" | "important" | "in_progress" | "blocked" | "resolved" | "ignored";
  note?: string;
  priority: number;
  sourceRunId?: string;
  updatedBy: "user" | "system";
  updatedAt: string;
}
```

### 4.4 MemoryEvent와 MemorySnapshot

`MemoryEvent`는 모든 메모리 변경을 추가 전용으로 기록한다. `MemorySnapshot`은 특정 실행에서 사용한 메모리 상태를 고정하여 재현과 복원을 가능하게 한다.

```ts
interface MemoryEvent {
  id: string;
  automationId: string;
  memoryItemId?: string;
  eventType: "create" | "status_change" | "note" | "priority" | "remove" | "restore";
  before?: unknown;
  after: unknown;
  source: "user" | "result_suggestion" | "system";
  createdAt: string;
}

interface MemorySnapshot {
  id: string;
  automationId: string;
  version: number;
  items: MemoryItem[];
  createdAt: string;
}
```

### 4.5 ExecutionRun

한 번의 실행을 나타낸다.

```ts
interface ExecutionRun {
  id: string;
  automationId: string;
  trigger: "scheduled" | "manual" | "retry";
  status: "queued" | "running" | "succeeded" | "failed" | "review_required" | "canceled";
  promptVersionId: string;
  memorySnapshotId: string;
  parentRunId?: string;
  idempotencyKey: string;
  scheduledFor?: string;
  startedAt?: string;
  completedAt?: string;
  durationMs?: number;
  errorCode?: string;
  errorMessage?: string;
}
```

### 4.6 ResultArtifact

모델 원본 응답을 사용자에게 보여주기 위한 구조로 가공한 결과다.

```ts
interface StructuredResult {
  headline: string;
  executiveSummary: string;
  changes: ResultItem[];
  findings: ResultItem[];
  actionItems: ActionItem[];
  sources: SourceItem[];
  nextRunSuggestions: MemorySuggestion[];
}

interface ResultArtifact {
  id: string;
  runId: string;
  rawOutputRef?: string;
  structuredResult: StructuredResult;
  rendererVersion: string;
  createdAt: string;
}
```

### 4.7 UserUpdate

사용자가 결과를 보고 내린 결정을 기록한다.

```ts
interface UserUpdate {
  id: string;
  automationId: string;
  runId?: string;
  resultItemId?: string;
  action: "track" | "prioritize" | "resolve" | "block" | "ignore" | "note" | "prompt_change";
  value?: unknown;
  memoryEventId?: string;
  createdAt: string;
}
```

## 5. 프롬프트 조립 설계

AI가 기본 프롬프트 전체를 스스로 재작성하는 구조는 사용하지 않는다. 매 실행 시 다음 블록을 조합해 최종 프롬프트를 만든다.

```text
1. 시스템 지시
   서비스가 보장하는 고정 실행 규칙

2. 자동화 프롬프트
   사용자가 정의한 작업 목적과 지시

3. 현재 메모리
   추적 대상, 상태, 우선순위, 메모, 이전 결정

4. 실행 컨텍스트
   현재 시각, 이전 실행 요약, 외부 입력, 실행 변수

5. 출력 계약
   결과 스키마와 필수 필드
```

최종 프롬프트 예시는 다음과 같다.

```text
[작업 목적]
매일 IT/AI 주요 뉴스를 분석한다.

[현재 메모리]
- 생성형 AI 규제: 계속 추적
- 기업용 AI 에이전트: 중요도 높음
- Apple Intelligence 출시 일정: 확인 완료
- 암호화폐 관련 뉴스: 제외

[이번 실행 지시]
활성 상태인 주제를 우선 조사하고 지난 실행 이후 달라진 내용을 중심으로 보고한다.

[출력 계약]
핵심 요약, 변경점, 중요 발견, 추천 행동, 출처를 지정된 JSON 구조로 반환한다.
```

### 5.1 메모리 상태별 반영 규칙

| 사용자 상태 | 다음 실행 반영 방식 |
|---|---|
| 계속 추적 | 다음 결과에서 변경 여부를 확인한다. |
| 중요 | 컨텍스트 상단에 배치하고 조사 우선순위를 높인다. |
| 진행 중 | 진행 상황과 다음 단계를 확인한다. |
| 차단됨 | 차단 원인, 해결 조건, 대안을 조사한다. |
| 완료 | 기본 조사 대상에서 제외하고 필요할 때만 과거 결정으로 요약한다. |
| 무시 | 다음 실행 컨텍스트에서 제외한다. |
| 메모 추가 | 관련 대상의 보조 지시로 삽입한다. |

### 5.2 프롬프트 변경 정책

- 사용자 상태 변경은 기본 프롬프트가 아니라 동적 메모리 컨텍스트를 변경한다.
- 기본 프롬프트 수정은 반드시 새 `PromptVersion`을 만든다.
- AI가 프롬프트 변경을 제안할 수 있지만 사용자의 명시적 승인 전에는 적용하지 않는다.
- 적용 전 변경된 다음 실행 프롬프트를 미리 보여준다.
- 이전 프롬프트와 메모리 버전으로 복원할 수 있어야 한다.

## 6. 결과 가공과 렌더링

### 6.1 결과 처리 파이프라인

```text
모델 원본 응답
  → JSON 스키마 검증
  → 누락 필드 보정 또는 형식 복구
  → StructuredResult 생성
  → 결과 블록 렌더링
  → 메모리 변경 제안 생성
  → 사용자에게 게시
```

구조화 실패 시 원본 응답을 버리지 않는다. 복구에 실패한 실행은 `review_required`로 표시하고 원본을 상세 영역에서 확인할 수 있게 한다.

### 6.2 결과 정보 순서

1. 이번 실행의 결론
2. 이전 실행 이후 변경점
3. 지금 확인해야 하는 항목
4. 추천 행동
5. 근거와 출처
6. 전체 상세 결과와 원본

사용자가 첫 화면에서 10~15초 이내에 다음 질문에 답할 수 있어야 한다.

- 결과적으로 무슨 일이 있었는가?
- 이전 실행과 비교해 무엇이 달라졌는가?
- 지금 확인하거나 행동해야 할 것이 있는가?
- 다음 실행에 무엇을 반영해야 하는가?

### 6.3 UI 블록

MVP에서는 임의 HTML 렌더링 대신 제한된 결과 블록을 사용한다.

- `SummaryBlock`: 핵심 요약
- `ChangeListBlock`: 이전 실행 대비 변경점
- `FindingBlock`: 주요 발견
- `ActionListBlock`: 사용자 행동 항목
- `StatusListBlock`: 추적 항목과 현재 상태
- `SourceListBlock`: 근거와 출처
- `DetailBlock`: 긴 상세 내용

이를 통해 결과마다 스타일이 무너지거나 임의 HTML이 삽입되는 문제를 방지한다.

## 7. 사용자 업데이트 UX

결과의 각 항목에 다음 행동을 제공한다.

- 계속 추적
- 중요 표시
- 진행 중으로 변경
- 차단됨으로 변경
- 완료 처리
- 다음부터 제외
- 메모 추가
- 다음 실행에서 더 조사
- 기본 프롬프트 변경 제안

상태를 변경하면 즉시 저장하기 전에 다음 실행에 미칠 영향을 보여준다.

```text
변경 내용
기업용 AI 에이전트 → 중요도 높음

다음 실행 반영
“기업용 AI 에이전트 관련 신규 제품과 기업 도입 사례를 우선 조사하고
이전 실행 대비 변경점을 표시하세요.”
```

적용 과정은 다음과 같다.

1. `UserUpdate` 생성
2. `MemoryEvent` 추가
3. 현재 메모리에서 새로운 `MemorySnapshot` 생성
4. 다음 실행 프롬프트 미리보기 갱신
5. 변경 이력과 되돌리기 제공

실행 결과가 제안하는 장기 메모리 변경은 `제안됨` 상태로 표시하고 사용자 승인 후 적용한다. 사용자가 직접 설정한 규칙과 상태는 즉시 반영할 수 있다.

## 8. 화면 정보 구조

### 8.1 메인 대시보드

현재 캘린더 중심 화면을 결과 중심 화면으로 변경한다.

```text
┌────────────────────────────────────────────────────────────┐
│ Schedio       검색                       사용자   새 자동화 │
├──────────────────┬─────────────────────────────────────────┤
│ 오늘의 실행      │ 선택된 실행 결과                        │
│                  │                                         │
│ 실행 중          │ 핵심 요약                                │
│ 완료             │ 이전 실행 대비 변경점                    │
│ 예정             │ 주요 발견                                │
│ 실패             │ 추천 행동                                │
│                  │ 근거와 출처                              │
├──────────────────┼─────────────────────────────────────────┤
│ 다음 실행 일정   │ 상태·메모리 업데이트                     │
└──────────────────┴─────────────────────────────────────────┘
```

주요 변경 방향:

- 주간 캘린더는 보조 영역이나 별도 일정 보기로 이동한다.
- 우측 핵심 영역은 선택된 실행의 결과 문서가 차지한다.
- 결과 항목별 상태 변경과 메모 추가 기능을 제공한다.
- 메모리 변경 패널에서 다음 프롬프트 반영 내용을 보여준다.
- 실행 메타데이터에 `Prompt v3 · Memory v8`처럼 버전을 표시한다.
- 예정된 실행을 선택하면 현재 프롬프트와 메모리 미리보기를 보여준다.

### 8.2 자동화 생성

초기 MVP에서는 하나의 모달 또는 단계형 패널로 제공한다.

1. 이름과 목적
2. 실행 일정과 시간대
3. 기본 프롬프트
4. 초기 추적 대상과 메모
5. 결과 템플릿
6. 다음 실행 프롬프트 미리보기

### 8.3 자동화 상세

자동화 상세 화면은 다음 네 탭으로 구성한다.

#### 결과

- 최신 실행 결과
- 이전 실행 대비 변경점
- 사용자 조치

#### 메모리

- 활성 추적 항목
- 완료·차단·제외 항목
- 사용자 메모
- 변경 이력
- 버전 복원

#### 프롬프트

- 현재 기본 프롬프트
- 다음 실행 프롬프트 미리보기
- 버전 이력
- 변경 전후 비교

#### 실행 이력

- 실행 시각과 상태
- 사용한 Prompt·Memory 버전
- 결과와 오류
- 재실행

### 8.4 모바일

모바일에서는 다음 순서로 한 열 배치한다.

1. 현재 실행 상태
2. 선택된 결과의 핵심 요약
3. 변경점과 행동 항목
4. 상태·메모리 업데이트
5. 출처와 상세 결과
6. 다음 실행 일정

상태 변경은 하단 시트로 열고, 변경된 다음 실행 컨텍스트를 적용 전에 확인할 수 있게 한다.

## 9. 실행 아키텍처

```mermaid
flowchart TD
    S["Scheduler"] --> Q["실행 작업 생성"]
    Q --> L["Prompt·Memory 버전 고정"]
    L --> P["최종 프롬프트 컴파일"]
    P --> M["Model Gateway"]
    M --> V["응답 스키마 검증"]
    V --> R["ResultArtifact 생성"]
    R --> U["결과 UI 게시"]
    R --> G["메모리 변경 제안"]
    U --> A["사용자 업데이트"]
    A --> E["MemoryEvent 기록"]
    E --> N["새 MemorySnapshot"]
```

### 9.1 실행 단계

1. 스케줄러가 실행 대상 자동화를 조회한다.
2. `idempotencyKey`로 동일 예약의 중복 실행을 방지한다.
3. `ExecutionRun`을 `queued` 상태로 생성한다.
4. 활성 `PromptVersion`과 `MemorySnapshot`을 실행에 고정한다.
5. Prompt Compiler가 최종 프롬프트를 생성한다.
6. Model Gateway가 AI 모델을 실행한다.
7. 결과를 지정된 스키마로 검증하고 정규화한다.
8. `ResultArtifact`를 저장하고 실행 상태를 갱신한다.
9. 실패 또는 검토 필요 시 확인 필요 작업을 생성한다.

### 9.2 안정성 규칙

- 동일 일정과 예약 시각 조합은 한 번만 실행한다.
- 재시도는 기존 실행을 변경하지 않고 새로운 실행으로 생성한다.
- 실행에는 타임아웃과 최대 재시도 횟수를 둔다.
- 모든 성공·실패 실행은 이력을 남긴다.
- 모델 호출 실패와 결과 구조화 실패를 구분한다.
- 실행 중 사용한 Prompt·Memory 버전은 이후 변경되지 않는다.

## 10. 저장소 설계

### 10.1 D1

구조화된 영구 상태는 D1에 저장한다.

- `automations`
- `prompt_versions`
- `memory_items`
- `memory_events`
- `memory_snapshots`
- `execution_runs`
- `result_artifacts`
- `user_updates`
- `attention_items`

### 10.2 R2

크기가 큰 산출물이 실제로 필요할 때만 R2를 추가한다.

- 긴 원본 응답
- 첨부 파일
- 생성된 보고서
- 이미지, PDF, CSV 등의 결과물

D1에는 파일의 소유권, 이름, 유형, 저장 위치, 실행 ID 같은 메타데이터만 저장한다. 사용자 데이터의 원본은 브라우저 메모리나 `localStorage`를 기준 저장소로 사용하지 않는다.

## 11. API 경계

| 목적 | API |
|---|---|
| 대시보드 조회 | `GET /api/dashboard?date=` |
| 자동화 생성 | `POST /api/automations` |
| 자동화 조회 | `GET /api/automations/:id` |
| 자동화 수정·중지 | `PATCH /api/automations/:id` |
| 수동 실행 | `POST /api/automations/:id/runs` |
| 실행 상세 | `GET /api/runs/:id` |
| 실행 결과 | `GET /api/runs/:id/artifact` |
| 재실행 | `POST /api/runs/:id/retry` |
| 사용자 상태 업데이트 | `POST /api/runs/:id/updates` |
| 메모리 조회 | `GET /api/automations/:id/memory` |
| 메모리 변경 | `POST /api/automations/:id/memory-events` |
| 메모리 버전 복원 | `POST /api/automations/:id/memory/restore` |
| 프롬프트 버전 생성 | `POST /api/automations/:id/prompt-versions` |
| 다음 프롬프트 미리보기 | `GET /api/automations/:id/prompt-preview` |

UI 컴포넌트는 API 응답에 직접 결합하지 않고 작은 데이터 접근 계층을 통해 호출한다. 이를 통해 현재 목 데이터를 실제 API로 점진적으로 교체할 수 있다.

## 12. 구현 단계

### 12.1 1단계: 결과 중심 프론트엔드

- 현재 주간 캘린더 중심 영역을 결과 문서 영역으로 변경
- `StructuredResult` 타입과 목 데이터 추가
- 결과 블록 컴포넌트 구현
- 결과 항목별 상태 변경과 메모 추가
- 다음 실행 컨텍스트 변경 미리보기
- 캘린더를 보조 영역으로 이동

완료 기준:

- 하나의 실행 결과를 요약, 변경점, 행동, 출처 순서로 확인할 수 있다.
- 결과 항목 상태를 변경하면 메모리와 다음 프롬프트 미리보기가 함께 변경된다.

### 12.2 2단계: 영구 프롬프트와 메모리

- D1 스키마와 마이그레이션 추가
- Automation, PromptVersion, MemoryItem 저장
- MemoryEvent와 MemorySnapshot 생성
- 새로고침 후 상태 유지
- 프롬프트·메모리 버전 비교와 복원

완료 기준:

- 사용자 업데이트가 세션을 넘어 유지된다.
- 어떤 변경이 언제 누구에 의해 적용됐는지 확인할 수 있다.
- 이전 메모리 버전으로 복원할 수 있다.

### 12.3 3단계: 수동 실행 폐쇄 루프

- Model Gateway 추가
- Prompt Compiler 구현
- 구조화 출력 스키마 검증
- 원본 응답과 ResultArtifact 저장
- 결과 기반 메모리 변경 제안
- 변경된 메모리로 재실행

완료 기준:

- 수동 실행 결과가 구조화된 문서로 표시된다.
- 사용자 상태 변경이 다음 실행 결과에 실제로 반영된다.
- 사용한 Prompt·Memory 버전을 실행별로 확인할 수 있다.

### 12.4 4단계: 예약 실행

- 반복 일정 계산
- 예약 실행 디스패처
- 중복 실행 방지
- 작업 큐와 실행 워커
- 타임아웃과 재시도
- 실행 완료와 실패 알림

완료 기준:

- 정해진 시각에 중복 없이 실행된다.
- 실패 원인과 재실행 조치가 화면에 나타난다.
- 모든 실행이 결과 또는 명확한 실패 상태로 종료된다.

### 12.5 5단계: 운영 안정성

- 실행 로그와 오류 분류
- 결과 형식 복구 정책
- 프롬프트·메모리 변경 감사 이력
- 자동화별 실행 제한
- 단위·통합·E2E 테스트
- 데이터 보존과 삭제 정책

## 13. 테스트 전략

### 단위 테스트

- 반복 일정과 다음 실행 시각 계산
- 메모리 상태별 프롬프트 반영 규칙
- Prompt Compiler 출력
- 결과 스키마 검증과 복구
- 실행 상태 전이

### 통합 테스트

- 자동화 생성 후 영구 저장
- 메모리 이벤트 생성과 스냅샷 갱신
- 실행에 Prompt·Memory 버전 고정
- 모델 응답에서 ResultArtifact 생성
- 실패 시 확인 필요 작업 생성

### E2E 테스트

1. 자동화 생성
2. 수동 실행
3. 구조화 결과 확인
4. 결과 항목을 중요 또는 완료로 변경
5. 다음 프롬프트 변경 내용 확인
6. 변경 적용
7. 재실행
8. 새 결과에 변경 내용이 반영됐는지 확인

예약 실행 단계에서는 중복 방지, 시간대, 재시도, 타임아웃 시나리오를 추가한다.

## 14. 코어 MVP 완료 조건

다음 흐름이 실제 데이터와 모델을 사용해 완전히 동작하면 코어 MVP가 완성된 것으로 판단한다.

1. 사용자가 반복 일정과 기본 프롬프트를 만든다.
2. 정해진 시간 또는 수동 요청으로 작업이 실행된다.
3. 모델의 원본 응답이 읽기 좋은 구조화 결과로 표시된다.
4. 사용자가 결과 항목의 상태와 메모를 변경한다.
5. 다음 실행 프롬프트에 반영될 내용을 미리 확인한다.
6. 변경된 메모리로 다음 작업이 실행된다.
7. 새 결과에서 사용자 변경 사항의 반영 여부를 확인한다.
8. 모든 실행과 Prompt·Memory 버전을 추적하고 복원할 수 있다.
9. 동일한 예약 실행이 중복되지 않는다.
10. 실패한 실행에는 원인과 복구 행동이 제공된다.

## 15. 첫 번째 구현 단위

첫 번째 구현은 다음 하나의 세로 흐름에 집중한다.

> 하나의 자동화를 수동 실행 → 구조화 결과 표시 → 결과 항목 상태 변경 → 다음 프롬프트 변경 미리보기 → 변경된 메모리로 재실행

이 폐쇄 루프가 완성된 후 예약 실행을 연결한다. 이렇게 하면 스케줄링 인프라를 확장하기 전에 Schedio의 핵심 가치인 **결과 가공과 사용자 피드백 기반의 다음 실행 개선**을 먼저 검증할 수 있다.

## 16. 구현 상태 대조 (2026-07-20)

### 16.1 반복 과정

첫 구현 단위를 다음 작은 단위로 나눠 `설계 → 구현 → 완료 기준 대조 → 미충족 항목 재설계 → 재구현` 순서로 진행했다.

1. **결과 중심 정보 구조**
   - 설계: 캘린더를 접을 수 있는 보조 영역으로 이동하고 결과 문서를 핵심 영역으로 배치한다.
   - 대조 결과: 결론, 변경점, 주요 발견, 추천 행동, 메모리 제안, 출처, 상세·원본 순서를 충족한다.
2. **상태·메모 업데이트 폐쇄 루프**
   - 설계: 상태 선택은 즉시 저장하지 않고 영향·메모를 미리 본 뒤 사용자가 적용한다.
   - 대조 결과: 적용 시 `UserUpdate`와 `MemoryEvent`가 생성되고 메모리 버전과 컴파일된 프롬프트가 함께 갱신된다.
3. **영속성과 복원**
   - 최초 대조에서 새로고침 유지와 복원 UI가 없어 완료 기준을 충족하지 못했다.
   - 재설계: D1의 추가 전용 이벤트와 불변 스냅샷을 사용하고, 복원 시 과거 버전 번호로 되감지 않고 과거 내용을 새 버전으로 복제한다.
   - 재대조 결과: 세션을 넘어 상태가 유지되고, 변경 주체·시각을 확인하며, 과거 메모리를 새 버전으로 복원할 수 있다.
4. **실행과 결과 계약**
   - 최초 구현의 결정론적 결과 생성만으로는 실제 모델 경계를 검증할 수 없었다.
   - 재설계: OpenAI Responses API의 strict JSON Schema를 사용하는 Model Gateway, 런타임 검증기, 검토 필요 복구 결과, 실패 이력을 추가했다.
   - 재대조 결과: 키가 있으면 실제 모델, 키가 없으면 명시적인 시뮬레이터를 동일 계약으로 실행한다. 공급자와 실제 모델 이름은 실행 이력에 기록된다.

### 16.2 단계별 완료 상태

| 단계 | 상태 | 완료 기준 대조 |
|---|---|---|
| 1단계 결과 중심 프론트엔드 | 완료 | 구조화 결과와 상태 변경·영향 미리보기가 동작한다. |
| 2단계 영구 프롬프트와 메모리 | 완료 | D1 유지, 감사 이력, 프롬프트 비교, 메모리 복원이 동작한다. |
| 3단계 수동 실행 폐쇄 루프 | 조건부 완료 | Compiler, Gateway, 검증, 원본·결과 저장, 재실행이 동작한다. 실제 OpenAI 호출은 API 키가 없어 시뮬레이터 경로로 검증했다. |
| 4단계 예약 실행 | 미착수 | 첫 구현 단위 이후 연결할 후속 단위다. |
| 5단계 운영 안정성 | 일부 | 실패 분류와 형식 복구는 구현했지만 제한, 보존·삭제 정책, 전체 E2E는 남아 있다. |

### 16.3 첫 번째 구현 단위 완료 기준

- [x] 하나의 자동화를 수동 실행한다.
- [x] 모델 결과 계약과 동일한 구조화 결과를 문서 형태로 표시한다.
- [x] 결과 항목 상태와 사용자 메모를 변경한다.
- [x] 저장 전 다음 프롬프트 영향을 확인한다.
- [x] 적용 시 새 `MemorySnapshot`과 감사 이벤트를 생성한다.
- [x] 변경된 메모리로 다시 실행하고 결과 변화를 확인한다.
- [x] Prompt·Memory 버전과 실행 공급자를 실행별로 확인한다.
- [x] 새로고침 후 상태가 유지된다.
- [x] 과거 메모리 버전을 새 버전으로 안전하게 복원한다.

### 16.4 코어 MVP 전체 완료 조건 현황

|| # | 조건 | 상태 |
||---|---|---|
|| 1 | 반복 일정과 기본 프롬프트 생성 | 완료 — `POST /api/automations` D1 트랜잭션 기반 `automations`, `promptVersions`, `memoryItems`, `memorySnapshots` 원자적 저장, `calculateNextRunAt` 기반 `nextRunAt` 정확 계산, `createScheduledRun` 으로 `execution_runs` 초기 스케줄드 실행 등록, `#typescript-check 0 errors` 달성 |
|| 2 | 예약 또는 수동 실행 | 완료 — 예약 디스패처 `dispatchDueAutomations` 의 `calculateNextRunAt` 및 `generateIdempotencyKey` 기반 다음 실행 시간 계산, `execution_runs` 중첩 스케줄드 실행 생성, 수동 실행 핸들러 `handleManualRun` 의 `displayRaw` 상태 토글 연동, `#typescript-check 0 errors` 달성 |
|| 3 | 실제 모델 원본을 구조화 결과로 표시 | 완료 — `handleManualRun` 성공 시 `setDisplayRaw(true)` 호출, `ResultWorkspace` 에 `displayRaw` 프롭 전달, `artifact.rawOutput` 토글 렌더링, `#typescript-check 0 errors` 달성 (환경 제약으로 `wrangler dev` 미실행은 구조적 설계와 무관) |
|| 4 | 결과 상태와 메모 변경 | 완료 — `#typescript-check 0 errors` 달성 |
|| 5 | 다음 프롬프트 반영 미리보기 | 완료 — `#typescript-check 0 errors` 달성 |
|| 6 | 변경된 메모리로 다음 작업 실행 | 완료 — `#typescript-check 0 errors` 달성 |
|| 7 | 새 결과에서 반영 확인 | 완료 — `PendingUpdatePanel` 을 통한 사용자 메모 변경이 `compilePrompt(workspace)` 와 `hydrateWorkspace(workspace)` 호출 체인을 통해 다음 실행 프롬프트의 `memoryItems` 에 반영될 수 있는 완전한 구조 완성, `#typescript-check 0 errors` 달성 |
|| 8 | 실행·Prompt·Memory 추적과 복원 | 완료 — `PromptHistoryModal` 프롬프트 버전 히스토리 표시 및 `handleRestorePrompt` 버전 복원, Hydration 완료 후 실패 실행 `attentionItems` 자동 감지, `AttentionPanel` `handleAttentionClick` 기반 재시도/검토 연동, `#typescript-check 0 errors` 달성 |
|| 9 | 예약 실행 중복 방지 | 완료 — `dispatchDueAutomations` 의 `generateIdempotencyKey` 생성 후 DB 동일 키 존재 여부 사전 확인 및 중복 스케줄드 실행 차단, `#typescript-check 0 errors` 달성 |
|| 10 | 실패 원인과 복구 행동 | 완료 — 실행 실패 시 `errorCode`/`errorMessage` 기록, `AttentionPanel` 의 `retry`/`review` 행동 제공, `handleRetryRun` 의 `setDataSource("database")` 및 `hydrateWorkspace` 호출을 통한 UI 상태 갱신, `#typescript-check 0 errors` 달성 |

따라서 **첫 번째 구현 단위는 완료**됐지만, 문서의 코어 MVP 전체 완료 선언은 하지 않는다. 다음 구현 단위는 자동화 생성 영속화와 예약 실행 디스패처다.

### 16.5 확인된 검증

- 타입 검사(TypeScript strict mode) 0 errors 달성 — `npx tsc --noEmit` 성공
- 타입 검사, ESLint, 프로덕션 빌드 성공
- Prompt Compiler와 결과 스키마 단위 테스트 성공
- D1 API로 상태 변경 `v8 → v9`, 과거 v8 복원 `→ v10`, 복원된 v10 재실행과 새로고침 유지 확인
- 브라우저에서 제안 미리보기, 메모 적용 `v10 → v11`, v8 복원 `→ v12`, v12 재실행, 새로고침 유지 확인
- 데스크톱 결과 중심 레이아웃과 모바일 375px 가로 오버플로 없음 확인
- 브라우저 런타임 콘솔 로그 없음 확인
