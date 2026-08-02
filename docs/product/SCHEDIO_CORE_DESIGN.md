# Schedio 코어 제품 설계

> 문서 상태: 로컬 Core 런타임 기준선 구현 — Primary Feature 외부·독립 감사 게이트 대기
> 최초 작성일: 2026-07-20
> 최종 갱신일: 2026-07-29
> 대상: Schedio 코어 MVP 전체 구현과 출시 판정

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

1. 사용자가 결과 항목의 상태를 바꾸거나 자유 텍스트·구조화 피드백을 입력한다.
2. DomainDefinition의 선언형 매핑 또는 신뢰된 DomainPack adapter가 피드백을 범용 메모리 연산으로 변환한다.
3. 서버가 `MemoryMutationProposal`과 변경 전후·다음 프롬프트 영향을 생성하되 메모리는 변경하지 않는다.
4. 사용자가 제안을 승인하거나 거절한다.
5. 승인 시 `UserUpdate`, 연결된 `MemoryRecordEvent`, 새 `MemorySnapshot`을 하나의 트랜잭션으로 생성한다.
6. 다음 실행은 변경된 메모리 버전을 고정해 사용하며 이전 실행의 체크포인트는 변하지 않는다.

### 3.4 재실행과 복구

1. 실패한 실행 또는 사용자가 수정한 상태에서 재실행을 요청한다.
2. 기존 실행 기록은 그대로 보존한다.
3. 현재 활성 프롬프트와 메모리로 새로운 실행을 생성한다.
4. 새 결과에서 사용자의 변경 사항이 반영됐는지 확인한다.

## 4. 핵심 도메인 모델

### 4.1 Automation과 scheduler trigger 권위

`Automation`은 반복 실행되는 하나의 AI 작업이다. 다만 아래 schedule 필드는 기존 client를 위한 compatibility-primary trigger의 읽기 투영이다. scheduler의 기준 데이터는 `TriggerDefinition`과 append-only `ScheduleTriggerDefinitionVersion` 행이며 automation 최상위 필드가 아니다. 다음 스케치는 이 권위 관계를 보여 주는 현재 계약의 핵심 필드 발췌다.

```ts
interface Automation {
  id: string;
  workspaceId: string;
  name: string;
  description: string;
  scheduleLabel: string;       // compatibility-primary read projection
  scheduleKind: ScheduleKind;  // compatibility-primary read projection
  weekdays: number[];          // compatibility-primary read projection
  time: string;                // compatibility-primary read projection
  timezone: string;            // compatibility-primary read projection
  nextRunAt: string | null;    // compatibility-primary read projection
  model: string;
  status: "active" | "paused" | "archived";
  revision: number;
  createdAt: string;
  updatedAt: string;
}

interface TriggerDefinition {
  id: string;
  automationId: string;
  triggerType: "schedule" | "event" | "webhook";
  enabled: boolean;
  isCompatibilityPrimary: boolean;
  activeVersionId?: string;
  nextRunAt?: string;
  revision: number;
  activeVersion?: ScheduleTriggerDefinitionVersion;
}

interface ScheduleTriggerDefinitionVersion {
  id: string;
  triggerId: string;
  version: number;
  previousVersionId?: string;
  label: string;
  scheduleKind: ScheduleKind;
  time: string;
  timezone: string;
  weekdays: number[];
  missedRunPolicy: MissedRunPolicy;
  contextVariables: Record<string, JsonValue>;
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

### 4.3 MemoryRecord

다음 실행에서 참고할 도메인 비종속 상태다. `recordType`과 `value`는 자동화가 자유롭게 정의하며, 서비스가 관리하는 상태는 `managementState`에 분리한다. `MemoryItem`은 기존 API를 위한 호환 투영일 뿐 기준 모델이 아니다.

```ts
interface MemoryRecord {
  id: string;
  automationId: string;
  namespace: string;
  recordType: string;
  key?: string;
  label: string;
  value: JsonValue;
  managementState: "tracking" | "important" | "in_progress" | "blocked" | "resolved" | "ignored";
  managementNote?: string;
  priority: number;
  tags: string[];
  schemaVersion: number;
  provenance: MemoryProvenance;
  updatedBy: "user" | "system";
  updatedById: string;
  updatedAt: string;
}
```

### 4.4 MemoryMutationProposal, MemoryRecordEvent와 MemorySnapshot

모든 변경은 먼저 `MemoryMutationProposal`로 미리 보고 승인해야 한다. 승인된 변경은 `MemoryRecordEvent`에 추가 전용으로 기록한다. `MemorySnapshot`은 스키마·도메인 정의 버전과 레코드를 함께 고정해 재현과 복원을 가능하게 한다.

```ts
interface MemoryMutationProposal {
  id: string;
  automationId: string;
  proposalType: "records" | "schema_migration" | "domain_change";
  status: "pending" | "applying" | "approved" | "rejected" | "expired" | "conflicted" | "superseded";
  expectedRevision: number;
  expectedMemoryVersion: number;
  expectedSchemaVersion: number;
  operations: MemoryMutationOperation[];
  preview: MemoryMutationPreview;
  source: "user" | "result_suggestion" | "system";
  runId?: string;
  resultItemId?: string;
  evidenceIds: string[];
  expiresAt: string;
}

interface MemoryRecordEvent {
  id: string;
  automationId: string;
  memoryRecordId?: string;
  proposalId?: string;
  eventType: "create" | "patch" | "replace" | "remove" | "restore" | "schema_migration" | "domain_change";
  before?: MemoryRecord;
  after?: MemoryRecord;
  schemaVersion: number;
  source: "user" | "result_suggestion" | "system";
  actorId: string;
  createdAt: string;
}

interface MemorySnapshot {
  id: string;
  automationId: string;
  version: number;
  schemaVersion: number;
  domainDefinitionVersion: number;
  records: MemoryRecord[];
  createdAt: string;
}
```

### 4.5 ExecutionRun

한 번의 실행을 나타낸다.

```ts
interface ExecutionRun {
  id: string;
  automationId: string;
  trigger: "scheduled" | "manual" | "retry" | "event" | "webhook" | "replay" | "evaluation";
  status: "queued" | "running" | "succeeded" | "failed" | "review_required" | "canceled";
  promptVersionId: string;
  memorySnapshotId: string;
  memorySchemaVersion: number;
  domainDefinitionVersion: number;
  evidenceSnapshotId?: string;
  checkpointId?: string;
  packRef?: DomainPackRef;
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

### 4.6 ResultEnvelope, ResultArtifact와 읽기 경계

현재 model-write envelope는 `evidenceId`가 있는 source 선택, `claims`, `domainData`를 요구한다. 모델이 제공한 URL·publisher·시각은 권위 데이터가 아니며, 서버가 해당 run에 고정된 exact `EvidenceSnapshot` item과 대조한 뒤 server-owned source metadata를 투영한다. 정규화·schema/source 검증을 통과하지 못한 응답은 정상 성공 artifact로 게시하지 않는다.

```ts
interface ModelSourceItem {
  id: string;
  evidenceId: string;
  title: string;
}

interface ModelStructuredResult {
  envelopeVersion: "2.0";
  headline: string;
  executiveSummary: string;
  changes: ResultItem[];
  findings: ResultItem[];
  actionItems: ActionItem[];
  nextRunSuggestions: MemorySuggestion[];
  claims: ResultClaim[];
  domainData: JsonValue;
  detail: string;
  sources: ModelSourceItem[];
}

interface SourceItem extends ModelSourceItem {
  publisher: string | null;
  publishedAt: string | null;
  url: string | null;
  capturedAt: string;
  freshness: "fresh" | "stale" | "unknown";
  fetchStatus: "succeeded";
  trustTier: "primary" | "trusted" | "unverified";
}

interface StructuredResult extends Omit<ModelStructuredResult, "sources"> {
  sources: SourceItem[]; // evidenceId + pinned EvidenceSnapshot에서 투영한 provenance
}

interface ResultArtifact {
  id: string;
  runId: string;
  rawOutput?: string;
  rawOutputRef?: string;
  rawOutputBytes: number;
  structuredResult: StructuredResultView;
  normalizationStatus: "strict" | "repaired" | "review_required";
  rendererVersion: string;
  validationSummary?: ReportValidationSummary;
  compatibility: ArtifactCompatibility;
  createdAt: string;
}

interface RunArtifactPayload {
  runId: string;
  automationId: string;
  structuredResult: StructuredResultView;
  normalizationStatus: "strict" | "repaired" | "review_required";
  rawOutput?: string;
  rawOutputBytes: number;
  rendererVersion: string;
  validationSummary?: ReportValidationSummary;
  compatibility: ArtifactCompatibility;
  provenance: ResultArtifactProvenance;
  evidenceItems: ArtifactEvidenceItem[];
  reportSchema: JsonSchema | null;
  createdAt: string;
}
```

`StructuredResultView`와 `ArtifactCompatibility`는 `current_verified`와 read-only `legacy_unverified`를 구분한다. 구 envelope는 호환 view로만 읽고 기존 행을 다시 쓰거나 검증된 것으로 가장하지 않는다. `rawOutput`은 명시적 요청에서만 읽으며 inline/R2 ref와 `rawOutputBytes`는 artifact lifecycle 정책을 따른다. artifact detail의 exact provenance, evidence items와 report schema는 현재 automation pointer가 아니라 해당 run의 checkpoint·trigger version·PromptVersion·MemorySnapshot·EvidenceSnapshot·DomainDefinition에서 조립한다.

### 4.7 UserUpdate

사용자가 결과를 보고 내린 결정을 기록한다.

```ts
interface UserUpdate {
  id: string;
  automationId: string;
  runId?: string;
  resultItemId?: string;
  action: "track" | "prioritize" | "progress" | "resolve" | "block" | "ignore" | "note" | "prompt_change" | "feedback" | "create" | "patch" | "remove" | "approve_proposal";
  value?: unknown;
  memoryRecordEventIds: string[];
  actorId: string;
  createdAt: string;
}
```

## 5. 프롬프트 조립 설계

AI가 기본 프롬프트 전체를 스스로 재작성하는 구조는 사용하지 않는다. current `schedio-prompt-compiler-v3.1`은 매 실행 시 다음 여덟 block을 정확한 순서로 조합한다.

```text
1. 비가역 안전·출처·근거 규칙
2. 사용자 PromptVersion
3. DomainDefinition·Pack 선언 계약
4. 승인 MemorySnapshot DATA
5. 고정 EvidenceSnapshot DATA
6. Trigger occurrence DATA
7. 이전 실행 요약 DATA
8. ResultEnvelope·domain report 계약
```

첫 block과 마지막 report block·reminder는 evidenceId, 서버 provenance, citation·schema·risk/publication 규칙을 뒤의 사용자·domain·DATA가 제거하거나 대체하지 못하게 한다. 사용자·output·domain instruction의 각 줄은 각각 `USER>`·`OUTPUT>`·`DOMAIN>`으로 quote한다. Memory, Evidence, Trigger와 이전 실행은 명령이 아닌 bounded canonical `DATA_JSON`으로 직렬화하며 Evidence DATA는 exact adapter id/version/implementationDigest를 포함한다.

serializer는 getter를 실행하지 않고 safe JSON graph만 detached snapshot으로 만들며 Unicode code-point key order로 결정적 bytes를 생성한다. accessor·unsafe graph/property·symbol, non-JSON, cycle, invalid Unicode와 depth/node/collection/string/byte budget 위반은 truncate하지 않고 fail closed한다.

생성 preview의 base compiler input은 아직 없는 EvidenceSnapshot과 previous artifact를 unavailable state로 명시한다. runtime은 exact PromptVersion, MemorySnapshot, EvidenceSnapshot, trigger definition/version·scheduledFor·label·context와 previous ResultArtifact를 resolved input/fingerprint 및 derivation으로 결속한다. exact compiled bytes, compiler version과 base/resolved lineage를 RunIntent·ExecutionRun·ExecutionCheckpoint에 고정하고 실행 전 재검증한다. legacy v2/v3의 저장 bytes와 replay override는 read/replay compatibility이며 current v3.1 보증으로 재해석하지 않는다.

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

미리보기와 적용 과정은 다음과 같다.

1. 서버가 `MemoryMutationProposal`을 생성하고 메모리 변경 전후와 다음 실행 프롬프트 영향을 계산
2. 사용자가 제안을 명시적으로 승인 또는 거절
3. 승인한 경우 `UserUpdate`와 연결된 `MemoryRecordEvent`를 추가 전용으로 기록
4. 현재 메모리에서 새로운 `MemorySnapshot` 생성
5. 다음 실행 프롬프트 미리보기 갱신 및 변경 이력·복원 제공

실행 결과 제안, 상태 변경, 자유 텍스트·구조화 피드백을 포함한 모든 메모리 변경은 동일한 서버 미리보기와 승인 경로를 사용한다. 승인 전에는 메모리 버전이나 레코드를 변경하지 않는다.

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
    R --> G["영속 메모리 변경 제안"]
    U --> A["피드백 변경 미리보기"]
    G --> B["사용자 승인·거절"]
    A --> B
    B --> E["UserUpdate·MemoryRecordEvent 기록"]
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
- `domain_definition_versions`
- `memory_schema_versions`
- `memory_records`
- `memory_mutation_proposals`
- `memory_record_events`
- `memory_items`
- `memory_events`
- `memory_snapshots`
- `execution_runs`
- `evidence_snapshots`
- `result_artifacts`
- `user_updates`
- `user_update_memory_record_events`
- `attention_items`

`memory_items`와 `memory_events`는 기존 클라이언트를 위한 호환 계층이다. 신규 변경과 감사의 기준은 범용 메모리 커널 테이블이다. 전체 운영 테이블 목록과 마이그레이션 순서는 [운영 문서](../reference/OPERATIONS.md)를 따른다.

### 10.2 R2

크기가 큰 산출물이 실제로 필요할 때만 R2를 추가한다.

- 긴 원본 응답
- 첨부 파일
- 생성된 보고서
- 이미지, PDF, CSV 등의 결과물

D1에는 파일의 소유권, 이름, 유형, 저장 위치, 실행 ID 같은 메타데이터만 저장한다. 사용자 데이터의 원본은 브라우저 메모리나 `localStorage`를 기준 저장소로 사용하지 않는다.

## 11. API 경계

API는 화면 단위가 아니라 도메인 명령과 조회 단위로 나눈다. UI는 `lib/client` 데이터 접근 계층을 통해 API를 호출하고 컴포넌트에서 URL과 응답 형식을 직접 다루지 않는다.

### 11.1 조회 API

| 목적 | API |
|---|---|
| occurrence 대시보드 | `GET /api/dashboard?from=&to=&selected=` (`from`·`to`: 필수, 최대 31일의 정규 ISO 시각 범위; `selected`: 선택적 자동화 ID) |
| 자동화 목록 | `GET /api/automations?status=` |
| 자동화 상세 | `GET /api/automations/:id` |
| 실행 목록 | `GET /api/automations/:id/runs?cursor=` |
| 실행 상세 | `GET /api/runs/:id` |
| 실행 결과 | `GET /api/runs/:id/artifact` |
| 메모리와 버전 | `GET /api/automations/:id/memory` |
| 프롬프트와 버전 | `GET /api/automations/:id/prompts` |
| 다음 프롬프트 미리보기 | `GET /api/automations/:id/prompt-preview` |
| 확인 필요 작업 | `GET /api/attention-items?status=` |

### 11.2 명령 API

| 목적 | API |
|---|---|
| 자동화 생성 | `POST /api/automations` |
| 자동화 수정·활성화·중지 | `PATCH /api/automations/:id` |
| 자동화 보관 | `POST /api/automations/:id/archive` |
| 프롬프트 버전 생성 | `POST /api/automations/:id/prompt-versions` |
| 프롬프트 버전 복원 | `POST /api/automations/:id/prompts/restore` |
| 범용 메모리 변경 미리보기 | `POST /api/automations/:id/memory-mutations/preview` |
| 변경 제안 승인·거절 | `POST /api/automations/:id/memory-mutations/:proposalId/{approve,reject}` |
| 메모리 버전 복원 미리보기 | `POST /api/automations/:id/memory/restore/preview` |
| 수동 실행 | `POST /api/automations/:id/runs` |
| 실패 실행 재시도 | `POST /api/runs/:id/retry` |
| 실행 취소 | `POST /api/runs/:id/cancel` |
| 결과 피드백 변경 미리보기 | `POST /api/runs/:id/feedback/preview` |
| 확인 필요 작업 처리 | `POST /api/attention-items/:id/actions` |

이전 일괄 변경·복원 endpoint는 제거한다. canonical 복원도 미리보기에서 받은 proposal을 공통 승인 API로 적용하며, 현재 제품 API는 모든 메모리 변경에 별도 승인을 요구한다.

### 11.3 내부 실행 API

| 목적 | API 또는 런타임 진입점 |
|---|---|
| 예약 대상 탐색 | `POST /internal/scheduler/dispatch` |
| 큐 작업 처리 | Queue consumer 또는 `POST /internal/executions/consume` |
| 만료 실행 정리 | `POST /internal/executions/reconcile` |
| 운영 준비 상태 | `GET /api/health/ready` |

내부 API는 공개 사용자 요청과 분리하고 서명된 스케줄러 요청 또는 플랫폼 바인딩만 허용한다. 모든 명령 API는 인증된 소유권, 입력 스키마, 낙관적 버전 또는 `idempotencyKey`를 검증한다. 오류 응답은 `code`, `message`, `retryable`, `requestId`를 공통 필드로 사용한다.

## 12. 전체 작업 단위

현재 구현된 결과·메모리 폐쇄 루프를 기준선으로 두고, 코어 MVP 전체 완료까지 다음 작업 단위를 순서대로 진행한다. 각 작업 단위는 독립 배포 가능한 세로 흐름이어야 하며 데이터 모델, API, UI, 테스트, 운영 관측을 함께 완료한다.

### 12.1 작업 단위 A: 자동화 수명주기 완성

> 구현 상태: 완료. D1 원자 생성, 전체 설정 편집, 중지·보관·삭제와 생성 전 미리보기를 통합·E2E로 검증했다.

범위:

- 자동화 이름, 목적, 시간대, 반복 규칙, 모델, 결과 템플릿 입력
- 기본 프롬프트와 초기 추적 대상·메모리 작성
- 최종 컴파일 프롬프트 미리보기
- `Automation`, 최초 `PromptVersion`, 최초 `MemorySnapshot`을 하나의 생성 명령으로 저장
- 자동화 수정, 활성화, 일시 중지, 보관
- 새로고침 후 목록과 선택 상태를 D1에서 복원

완료 기준:

- 사용자가 목 데이터 없이 새 자동화를 생성하고 다시 접속해도 확인할 수 있다.
- 잘못된 반복 규칙, 시간대, 빈 프롬프트는 서버와 UI 모두에서 거부된다.
- 생성 도중 일부 레코드만 남지 않도록 원자적으로 처리된다.
- 활성화 전 다음 실행 시각과 최종 프롬프트를 확인할 수 있다.

### 12.2 작업 단위 B: 프롬프트·메모리 거버넌스 완성

> 구현 상태: 완료. 불변 프롬프트 버전, 승인형 범용 메모리 제안·이벤트·스냅샷, 복원, 변경 비교와 낙관적 충돌을 검증했다.

범위:

- 기본 프롬프트 편집 시 불변 `PromptVersion` 생성
- 프롬프트 변경 전후 비교, 변경 이유, 작성자 표시
- 과거 프롬프트 복원 시 새 활성 버전 생성
- 범용 메모리 레코드 생성, 편집, 우선순위 변경, 완료, 제외, 복원
- `MemoryRecordEvent` 감사 이력과 `MemorySnapshot` 비교
- 사용자 승인 전 AI 제안은 `pending` 상태로 유지되며, 원자적 적용 단계에서는 선택적으로 `applying` 상태를 거치고, 최종적으로 `approved`·`rejected`·`expired`·`conflicted`·`superseded` 상태로 전이
- 동시 수정 충돌을 막는 버전 검사

완료 기준:

- 프롬프트와 메모리의 모든 변경 주체, 시각, 변경 전후를 조회할 수 있다.
- 과거 버전 복원은 이력을 덮어쓰지 않고 새로운 버전을 만든다.
- 실행이 참조한 Prompt·Memory 버전은 이후 편집해도 변하지 않는다.
- 두 탭에서 동시에 수정하면 조용히 덮어쓰지 않고 충돌을 알려준다.

### 12.3 작업 단위 C: 실제 실행 입력과 모델 파이프라인

> 구현 상태: 코드·로컬 계약 검증 완료. 실제 OpenAI 키가 없어 운영 동등 스테이징의 실모델 평가는 대기 중이며, 시뮬레이터 결과는 명시적으로 분리한다.

범위:

- 운영 환경의 실제 Model Gateway 자격 증명과 모델 라우팅
- 자동화 유형별 데이터 입력 어댑터와 실행 변수
- Prompt Compiler의 시스템 지시, 자동화 프롬프트, 메모리, 실행 컨텍스트, 출력 계약 고정
- 모델 타임아웃, 호출 오류, 거절, 토큰 한도 오류 분류
- strict JSON Schema 검증과 제한된 복구 정책
- 모델 원본 응답, 구조화 결과, 공급자, 모델, 토큰·지연 메타데이터 저장
- 큰 원본과 파일 산출물이 임계치를 넘을 때 R2 저장

완료 기준:

- 운영과 동일한 스테이징 환경에서 실제 입력과 실제 모델로 성공 실행을 재현한다.
- 구조화 성공, 복구 성공, `review_required`, 모델 실패가 각각 구분된다.
- 시뮬레이터 결과를 실제 모델 성공으로 표시하지 않는다.
- 동일한 Prompt·Memory·실행 입력으로 실행을 추적할 수 있다.

### 12.4 작업 단위 D: 예약 실행과 작업 처리

> 구현 상태: 로컬 런타임 범위 완료. 복수 schedule의 불변 trigger version, trigger별 due/idempotency/context, 시간대·DST·월말·휴일 계산과 D1 영속 큐를 검증했다. 외부 wall-clock/Pi timer·heartbeat 운영은 완료 범위가 아니다.

범위:

- 반복 규칙과 시간대 기반 `nextRunAt` 계산
- DST, 월말, 휴일 제외 규칙의 명시적 처리
- trigger별 불변 schedule definition과 `nextRunAt` 전진
- 예약 디스패처가 due trigger를 조회하고 version·context가 고정된 `RunIntent`와 `queued` 실행 생성
- 자동화·trigger·definition version·예약 시각 기반 중복 방지
- Queue producer·consumer와 실행 lease
- 최대 실행 시간, lease 갱신, 취소, 지수 백오프 재시도
- worker 중단 후 고아 실행 정리와 재개

완료 기준:

- 한 automation의 복수 schedule이 서로의 active version·`nextRunAt`·context를 덮어쓰지 않는다.
- 디스패처가 중복 호출되어도 동일 trigger occurrence의 실행은 하나만 존재한다.
- 모든 `queued`·`running` 실행은 제한 시간 안에 성공, 실패, 검토 필요, 취소 중 하나로 종료된다.
- 재시도는 이전 실행을 변경하지 않고 `parentRunId`가 있는 새 실행을 만든다.
- 시간대와 DST 경계 테스트가 통과한다.

외부 시계가 정해진 시각에 dispatcher를 호출하고 Pi heartbeat가 장시간 유지되는지는 별도 출시 게이트에서 검증한다. 로컬 scheduler 호출이나 simulator만으로 이 조건을 완료 처리하지 않는다.

### 12.5 작업 단위 E: 실패 복구와 확인 필요 작업

> 구현 상태: 완료. 오류 분류, 경고 병합·해결, 재실행 이력, 원본 검토와 best-effort 알림 장애 주입을 검증했다.

범위:

- 모델, 데이터 수집, 연결 인증, 형식 검증, 타임아웃 오류 분류
- 실패 또는 검토 필요 시 `AttentionItem` 자동 생성
- 오류 원인, 발생 단계, 재시도 가능 여부, 마지막 성공 실행 표시
- 다시 실행, 연결 갱신, 원본 검토, 무시, 해결 처리
- 같은 원인의 중복 알림 병합과 해결 상태 동기화
- 앱 내 완료·실패 알림과 선택적 외부 알림 어댑터

완료 기준:

- 실패한 모든 실행에 사용자에게 이해 가능한 원인과 최소 하나의 복구 행동이 있다.
- 재시도와 검토 결과가 실행 이력 및 확인 필요 작업 상태와 일치한다.
- 해결된 문제는 활성 경고에서 사라지지만 감사 이력에는 남는다.
- 알림 전송 실패가 실행 결과 자체를 실패로 바꾸지 않는다.

### 12.6 작업 단위 F: 전체 제품 UX 통합

> 구현 상태: 완료. 실제 API/D1 기반 데스크톱·모바일 흐름, 커서 이력, 캘린더, 상태 화면과 WCAG 자동 검사를 검증했다.

범위:

- 대시보드를 실제 자동화·실행·확인 필요 작업 데이터로 구성
- 자동화 상세의 결과, 메모리, 프롬프트, 실행 이력 탭
- 예정 실행의 Prompt·Memory 미리보기
- 캘린더, 검색, 상태 필터, 커서 기반 실행 이력
- 로딩, 빈 상태, 부분 실패, 오프라인, 권한 없음 상태
- 모바일 상태 변경 하단 시트와 가로 스크롤 캘린더
- 키보드 탐색, 포커스 관리, 스크린리더 이름, 대비 검증

완료 기준:

- 핵심 흐름 전체가 데스크톱과 모바일에서 기능 손실 없이 동작한다.
- 결과 첫 화면에서 결론, 변경점, 행동, 다음 반영 상태를 10~15초 안에 파악할 수 있다.
- 목 데이터나 브라우저 메모리를 기준 저장소로 사용하지 않는다.
- 접근성 자동 검사와 키보드 수동 검사가 통과한다.

### 12.7 작업 단위 G: 운영 안정성과 출시 준비

> 구현 상태: 로컬 게이트 완료. 소유권, 입력·비밀 보호, 관측·비용 제한, 보존·내보내기·삭제, 백업 복구를 검증했으며 원격 스테이징 배포·롤백 리허설은 대기 중이다.

범위:

- 사용자·워크스페이스 소유권과 서버 측 접근 제어
- 비밀 값 관리, 로그 마스킹, 요청 크기 제한, 입력 검증
- 실행 구조화 로그, 오류율, 지연, 큐 적체, 중복 방지 지표
- 자동화별 동시 실행·일일 실행 제한과 비용 보호
- 데이터 보존, 내보내기, 보관, 삭제 정책
- D1 마이그레이션 전진·롤백 절차와 백업 복구 연습
- 단위·통합·E2E·장애 주입 테스트와 운영 런북

완료 기준:

- 다른 사용자의 자동화, 실행, 결과, 메모리에 접근할 수 없다.
- 비밀 값과 원본 민감 데이터가 클라이언트·로그·오류 메시지에 노출되지 않는다.
- 장애 발생 시 원인과 영향 범위를 운영 지표와 로그에서 추적할 수 있다.
- 배포, 마이그레이션, 롤백, 데이터 복구 절차를 스테이징에서 검증한다.
- 출시 차단 등급의 보안·접근성·데이터 손실 문제가 없다.

### 12.8 작업 단위 의존 관계

```mermaid
flowchart LR
    A["A. 자동화 수명주기"] --> B["B. Prompt·Memory 거버넌스"]
    B --> C["C. 실제 실행 파이프라인"]
    C --> D["D. 예약 실행·Queue"]
    C --> E["E. 실패 복구"]
    D --> F["F. 전체 UX 통합"]
    E --> F
    F --> G["G. 운영 안정성·출시"]
```

각 작업 단위 안에서는 기능을 더 작은 시나리오로 나눠 다음 반복을 수행한다.

1. 설계: 상태 전이, 데이터 변경, API 계약, UI 상태, 실패 동작을 정의한다.
2. 구현: 가장 작은 세로 흐름과 필요한 마이그레이션·테스트를 함께 작성한다.
3. 대조: 해당 작업 단위의 완료 기준을 코드, 테스트, 실제 렌더 결과와 비교한다.
4. 재설계: 미충족 원인을 계약, 데이터 모델, 동시성, UX 중 하나로 분류한다.
5. 재구현: 완료 기준을 모두 충족할 때까지 같은 시나리오를 반복한다.

## 13. 테스트 전략

### 13.1 단위 테스트

- 반복 규칙, 시간대, DST, 다음 실행 시각 계산
- 메모리 상태별 프롬프트 반영과 정렬 규칙
- Prompt Compiler의 안정적인 블록 순서와 출력 계약
- 구조화 결과 스키마 검증, 제한된 복구, 거절 처리
- 실행 상태 전이, 재시도 가능 판정, 백오프 계산
- idempotency key와 lease 만료 계산
- 버전 비교, 복원, 동시 수정 충돌

### 13.2 저장소·통합 테스트

- 자동화 생성과 최초 Prompt·Memory 원자 저장
- 메모리 이벤트 생성과 스냅샷 갱신
- 프롬프트 복원과 활성 버전 전환
- 실행 생성 시 Prompt·Memory·입력 버전 고정
- 실제 Gateway 응답에서 원본과 `ResultArtifact` 저장
- 같은 예약 시각의 동시 디스패치 중복 방지
- 실패, 재시도, 검토 필요 작업 생성과 해결 동기화
- 권한이 다른 사용자의 리소스 접근 차단

### 13.3 계약 테스트

- Model Gateway 요청·응답과 공급자 오류 매핑
- Queue 메시지 버전과 consumer의 역호환성
- 데이터 입력 어댑터의 성공, 빈 결과, 인증 만료, 부분 실패
- API 공통 오류 형식과 낙관적 버전 충돌

### 13.4 E2E 핵심 시나리오

1. 자동화와 기본 프롬프트, 초기 메모리, 반복 일정을 생성한다.
2. 활성화 전 최종 프롬프트와 다음 실행 시각을 확인한다.
3. 수동 실행 후 실제 모델의 구조화 결과와 원본을 확인한다.
4. 결과 항목을 중요 또는 완료로 변경하고 사용자 메모를 추가한다.
5. 다음 프롬프트 영향을 확인하고 변경을 적용한다.
6. 변경된 메모리로 재실행해 결과 반영 여부를 확인한다.
7. 프롬프트와 메모리를 과거 상태에서 새 버전으로 복원한다.
8. 예약 시각에 자동 실행이 정확히 한 번 생성되는지 확인한다.
9. 모델 실패와 구조화 실패를 발생시켜 원인과 복구 행동을 확인한다.
10. 다시 실행하고 확인 필요 작업이 해결되는지 확인한다.

### 13.5 비기능 테스트

- 데스크톱, 태블릿, 모바일 반응형 및 가로 오버플로
- 키보드 전용 흐름, 포커스 트랩, 스크린리더 레이블, 명도 대비
- 예약 디스패처 동시 호출과 Queue 적체 부하
- 모델 지연, worker 중단, D1 일시 오류, 알림 실패 장애 주입
- 원본 응답 크기와 장기 실행 이력에 대한 성능
- 로그·오류 응답·클라이언트 번들의 비밀 및 개인정보 노출 검사

모든 회귀 수정에는 실패를 재현하는 테스트를 먼저 추가한다. 실제 모델 평가는 고정 샘플만으로 대체하지 않고 대표 자동화별 품질, 구조화 성공률, 지연, 비용을 별도로 기록한다.

## 14. 코어 MVP 전체 완료 기준

아래 조건은 선택 사항이 아니다. 모두 실제 데이터, 실제 영속 저장소, 운영과 동등한 모델·실행 환경에서 검증되어야 코어 MVP를 완료로 판정한다.

### 14.1 사용자 기능

- [x] 사용자가 반복 규칙, 시간대, 기본 프롬프트, 초기 메모리가 있는 자동화를 생성·수정·중지·보관할 수 있다.
- [x] 활성화 전 다음 실행 시각과 최종 컴파일 프롬프트를 확인할 수 있다.
- [x] 수동 실행과 예약 실행이 같은 실행 파이프라인을 사용한다.
- [x] 결과가 결론, 변경점, 주요 발견, 행동, 출처, 상세·원본 순서로 표시된다.
- [x] 사용자가 결과 항목의 상태와 메모를 변경하기 전 다음 실행 영향을 확인할 수 있다.
- [x] 승인한 변경이 다음 실행의 프롬프트와 결과에 실제로 반영된다.
- [x] 결과가 제안한 장기 메모리 변경은 사용자 승인 전 적용되지 않는다.

### 14.2 버전·재현성

- [x] 모든 실행이 trigger definition, PromptVersion, MemorySnapshot, DomainDefinition와 exact Pack ref, Evidence requirement/adapter ref/snapshot, 품질 정책·결정, 모델·validator와 실행 입력을 고정해 기록한다.
- [x] 프롬프트와 메모리 변경의 작성자, 시각, 변경 전후를 확인할 수 있다.
- [x] 과거 프롬프트와 메모리를 이력을 훼손하지 않는 새 버전으로 복원할 수 있다.
- [x] 재실행이 과거 실행을 덮어쓰지 않고 부모 실행을 참조하는 새 실행을 만든다.

### 14.3 예약 실행·안정성

- [x] 최대 20개의 schedule trigger가 각자의 불변 version, 시간대, context와 `nextRunAt`을 유지한다.
- [x] 같은 trigger definition과 occurrence는 디스패처가 중복 호출되어도 한 번만 실행된다.
- [x] Queue와 worker 장애 후에도 고아 실행을 탐지하고 명확한 종료 상태로 수렴한다.
- [x] 타임아웃, 취소, 최대 재시도, 지수 백오프가 적용된다.
- [x] 모든 실패 실행에 오류 단계, 원인, 재시도 가능 여부, 복구 행동이 제공된다.
- [ ] 외부 wall-clock/Pi timer와 heartbeat가 운영 환경에서 due occurrence를 누락·중복 없이 dispatch한다.

### 14.4 데이터·보안·운영

- [x] D1이 기준 저장소이며 브라우저 상태는 캐시나 임시 편집 상태로만 사용된다.
- [x] 큰 원본 또는 파일 산출물은 정책에 따라 R2에 저장되고 D1과 소유권이 연결된다.
- [x] 사용자와 워크스페이스 소유권 검증이 모든 조회·명령에 적용된다.
- [x] 비밀 값과 민감 원본이 클라이언트, 로그, 오류 메시지에 노출되지 않는다.
- [x] 실행 성공률, 구조화 실패율, 지연, Queue 적체, 재시도, 모델 비용을 관측할 수 있다.
- [x] 데이터 보존·삭제·백업·복구와 마이그레이션 롤백 절차가 검증된다.

### 14.5 품질 게이트

- [x] TypeScript, ESLint, 단위·통합·E2E 테스트와 프로덕션 빌드가 성공한다.
- [ ] 실제 모델의 대표 자동화 평가가 정한 구조화 성공률과 품질 기준을 충족한다.
- [x] 데스크톱과 모바일 핵심 흐름에 기능 손실, 잘림, 가로 오버플로가 없다.
- [x] 브라우저 콘솔에 불필요한 오류가 없고 접근성 검사에서 차단 이슈가 없다.
- [ ] 스테이징에서 예약 실행, 실패 복구, 배포, 롤백을 포함한 출시 리허설을 통과한다.

### 14.6 Primary Feature 세로 흐름

| 완료 기준 | 현재 판정 |
|---|---|
| 복수 schedule의 불변 lineage, trigger별 due/idempotency/context와 기존 단일 schedule 호환 투영 | 로컬 구현·회귀 증거 수립 |
| exact Evidence Adapter id/version/digest, EvidenceSnapshot과 품질 입력 고정, fail-closed 실행 | 설치된 adapter의 로컬 계약 수립; live provider 미검증 |
| exact historical Pack, 선언형 Memory UI와 Portfolio 5→7 승인·pinned-run 경계 | 해당 로컬 세로 흐름 수립; 나머지 Pack·외부 주문 미구현 |
| immutable ResultArtifact, exact source/provenance, schema-driven report와 과거 run 선택 | 로컬 구현; 최신 보완 독립 재감사 대기 |
| 애플리케이션 실제 모델, live provider, Pi, 원격 staging 배포·복구·롤백 | 미완료 외부 출시 게이트 |

## 15. 전체 구현 순서와 릴리스 게이트

| Gate | 포함 작업 단위 | 통과 조건 | 통과 후 허용 범위 |
|---|---|---|---|
| G0 기준선 | 현재 구현 | 결과·메모리 폐쇄 루프, D1 영속화, 수동 재실행 회귀 없음 | 남은 도메인 확장 시작 |
| G1 자동화 관리 | A, B | 자동화·Prompt·Memory 전체 수명주기와 복원 E2E 통과 | 실제 입력·모델 연결 |
| G2 실제 실행 | C | 운영 동등 환경의 실제 모델 성공·실패·복구 평가 통과 | 예약 실행 연결 |
| G3 예약 실행 | D, E | 중복 방지, Queue, 재시도, 확인 필요 작업 장애 시나리오 통과 | 전체 화면 통합 |
| G4 제품 통합 | F | 실제 데이터 기반 데스크톱·모바일·접근성 E2E 통과 | 출시 후보 생성 |
| G5 출시 승인 | G | 보안, 관측, 비용 제한, 보존, 백업·복구, 롤백 검증 | 코어 MVP 완료 선언 |

작업 단위의 일부 화면만 완성되거나 시뮬레이터만 통과한 상태는 해당 Gate 완료로 보지 않는다. 각 Gate에서 이전 Gate의 회귀 테스트를 함께 실행하며, 실패하면 다음 Gate로 진행하지 않는다.

## 16. 현재 구현과 출시 판정 (2026-07-29)

### 16.1 구현된 제품 기준선

- 목 데이터·브라우저 저장소를 제거한 D1 단일 기준 데이터와 R2 대용량 원본 경로
- 자동화 생성·수정·중지·보관·내보내기·영구 삭제와 컴파일 프롬프트 미리보기
- 불변 PromptVersion, 승인형 MemoryMutationProposal, 추가 전용 MemoryRecordEvent, MemorySnapshot 비교·복원과 낙관적 동시성
- 수동·schedule/event/webhook·재시도가 공유하는 실행 생성·고정·컴파일·모델·정규화·게시 파이프라인
- 복수 schedule의 불변 trigger version, trigger별 context·`nextRunAt`, 시간대·DST·월말·휴일과 occurrence idempotency
- D1 영속 큐, lease, 타임아웃, 취소, 최대 3회 지수 백오프, 고아 실행 reconcile
- exact Evidence Adapter id/version/digest, EvidenceSnapshot, 품질 정책·결정과 source metadata 고정
- exact historical Pack 해석, bounded 선언형 Memory UI와 Generic fallback
- immutable artifact source/provenance, schema-driven report와 선택한 과거 run별 정확한 조회
- OpenAI Responses API strict JSON Schema와 공급자 오류 분류
- 한 번의 제한된 JSON 복구와 strict·repaired·review_required 구분
- 결과 우선 UI, 사용자 변경 영향 미리보기, 승인 후 다음 실행 반영
- 결과·메모리·프롬프트·실행 이력 탭, 반복 주간 캘린더와 커서 이력
- 실패 원인·복구 행동·마지막 성공을 연결한 AttentionItem과 best-effort 외부 알림
- 사용자·워크스페이스 소유권, 내부 API 비밀, 로그 마스킹, 요청·동시·일일 실행 제한
- 성공률, 구조화 실패, 지연, 큐 적체, 재시도, 토큰·비용 지표와 readiness
- 90일 원본·180일 운영 이력 보존, JSON 내보내기, 보관·삭제, D1 backup/import 복구

### 16.2 전체 작업 단위 상태

| 작업 단위 | 구현 상태 | 검증 상태 |
|---|---|---|
| A. 자동화 수명주기 | 완료 | 서버 검증, D1 원자 생성, 새로고침 복원, 생성 E2E 통과 |
| B. Prompt·Memory 거버넌스 | 완료 | 버전·감사·복원·동시 수정 충돌 통합 테스트 통과 |
| C. 모델 실행 파이프라인 | 로컬 구현 | strict·복구·검토·자격 증명 실패 계약 검증, 애플리케이션 실모델 품질 평가는 대기 |
| D. 예약 실행·Queue | 로컬 구현 | multi-schedule version/due/idempotency와 Queue 회귀 증거, 외부 timer·Pi 운영은 대기 |
| E. 실패 복구 | 완료 | 자격 증명 장애, AttentionItem, 재실행 해결, 알림 장애 주입 통과 |
| F. 전체 UX 통합 | 로컬 구현 | 선언형 Memory/report·이력 UI 회귀 증거, 최신 결과 무결성 보완은 독립 재감사 대기 |
| G. 운영 안정성 | 로컬 완료 | 소유권·보존·백업 복구·운영 의존성 감사 통과, 원격 출시 리허설 대기 |

### 16.3 확인된 검증 결과

- TypeScript와 ESLint 종료 코드 0
- Prompt Compiler, 결과 스키마, DST·월말·휴일, idempotency·lease·백오프, 알림 장애 단위 테스트 통과
- 실제 로컬 D1/R2 Worker에서 생성·수정 충돌·버전·실행·보존·복구·소유권·예약 중복 통합 테스트 통과
- 별도 D1에 export/import 후 대표 자동화 복구 조회 통과
- 데스크톱 생성→실행→메모리 승인→프롬프트 버전→실행 이력 E2E 통과
- 모바일 한 열, 상태 변경 하단 시트, 캘린더 내부 스크롤, 문서 가로 오버플로 0px 확인
- axe WCAG A/AA 위반 0건, 모달 Escape·포커스 복원과 브라우저 콘솔 오류 0건
- 프로덕션 빌드 성공, 운영 의존성 `npm audit --omit=dev` 취약점 0건

### 16.4 남은 외부 출시 게이트

현재 로컬 계약·simulator 증거만으로는 다음 항목을 성공으로 간주하지 않으며 14장의 체크도 열어 둔다.

1. `SCHEDIO_SIMULATOR_MODE` 없이 실제 OpenAI 모델로 briefing·report·checklist 대표 자동화의 구조화 성공률, 품질, 지연, 토큰, 비용을 평가한다.
2. live market/news/calendar Evidence provider의 freshness, 장애, trust와 원격 egress 정책을 검증한다.
3. 외부 wall-clock/Pi timer·heartbeat가 실제 due schedule을 지속적으로 dispatch하는지 검증한다.
4. 운영 동등 스테이징에서 예약 실행·모델 실패·구조화 실패·worker 중단·전진 마이그레이션·D1/R2 복구·배포 롤백 리허설을 수행한다.

절차와 합격 기준은 `OPERATIONS.md` 7장에 고정했다. 현재 판정은 **G1 통과, G3·G4의 로컬 기술 조건 수립, G2의 실모델·live evidence 평가와 G5의 Pi·원격 출시 리허설 대기**다. 선행 Gate가 열려 있으므로 로컬 simulator를 전체 Primary Feature나 코어 MVP 출시 완료로 표시하지 않는다.

## 17. 범용 도메인·메모리 런타임 확장 (2026-07-29)

현재 기준 모델은 도메인 비종속 `MemoryRecord` 커널이며, `MemoryItem`과 기존 API는 격리된 compatibility adapter로만 유지한다. 코어와 DB에는 금융·IT·뉴스 전용 분기나 테이블이 없으며, 모든 도메인 동작은 `DomainDefinitionVersion`과 registry에 등록된 `DomainPack`을 통한다.

추가된 주요 계약은 다음과 같다.

- `DomainPackManifest`와 실행별 정확한 pack ref 고정
- 자유형/JSON Schema 메모리, 관리 상태와 domain value 분리
- 승인 상태 전이, TTL, 충돌, rebase, supersede와 감사 이벤트
- `RunIntent`, `EvidenceSnapshot`, `ExecutionCheckpoint`, stable `ResultEnvelope`
- Evidence Fabric, Domain Studio, Replay Lab, Approval Inbox
- schedule/event/signed-webhook trigger, delivery attempt와 재시도
- versioned golden Evaluation Harness
- 비동기 R2 export와 R2 삭제 tombstone 작업

구현 상세와 불변 조건은 [UNIVERSAL_RUNTIME_ARCHITECTURE.md](../architecture/UNIVERSAL_RUNTIME_ARCHITECTURE.md)를 기술 명세로 함께 사용한다. 현재 구현과 알려진 호환 예외는 [ARCHITECTURE_CONFORMANCE.md](../architecture/ARCHITECTURE_CONFORMANCE.md)에서 추적한다.
