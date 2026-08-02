# Schedio 주요 기능 기준 구현 분석 및 목표 설계

> 기준일: 2026-07-28  
> 기준 커밋: `f6be8c0`  
> 분석 범위: 제품 설계, 타입, D1 스키마, API, 예약 실행, 프롬프트, 메모리, 근거 수집, 결과 검증, 제품 UI, 단위·통합·E2E 테스트, 현재 Raspberry Pi 실행 구성  
> 상위 계약: [코어 제품 설계](./SCHEDIO_CORE_DESIGN.md), [범용 런타임 아키텍처](../architecture/UNIVERSAL_RUNTIME_ARCHITECTURE.md), [API 계약](../reference/API.md), [운영 런북](../reference/OPERATIONS.md)

## 1. 최종 판정

현재 Schedio는 다음 범용 폐쇄 루프의 기술 기반을 실제 코드와 테스트로 구현했다.

```text
사용자 프롬프트 + 현재 메모리
  → 정해진 일정 또는 수동 실행
  → 프롬프트·메모리·도메인·근거 버전 고정
  → 구조화 결과 저장
  → 메모리 변경 미리보기
  → 사용자 승인
  → 새 MemorySnapshot
  → 이후 실행에 반영
```

그러나 사용자가 정의한 대표 제품 경험인 다음 흐름은 아직 완성되지 않았다.

```text
한 투자 전략 자동화
  ├─ 한국 장 시작 전
  ├─ 한국 장 중
  ├─ 한국 장 마감 전
  ├─ 미국 장 시작 전
  ├─ 미국 장 중
  └─ 미국 장 마감 전

모든 실행이 같은 포트폴리오 메모리를 사용
  → 사용자가 KODEX 미국S&P500 수량 5를 7로 수정
  → 승인된 새 메모리를 이후 모든 시점의 분석에 사용
  → 최신 시장 근거를 포함한 신뢰 가능한 투자 전략 리포트 생성
```

핵심 판정은 **“범용 메모리·승인·단일 예약 실행 기반은 구현됐지만, 복수 일정·실시간 근거·도메인 편집기·도메인 리포트까지 연결된 주요 기능은 부분 구현”**이다.

현재 구조로 우회하려면 한국·미국장의 각 시점을 서로 다른 자동화로 만들어야 한다. 그러면 메모리가 `automationId`별로 분리되어 포트폴리오를 여러 번 수정해야 하므로 사용자가 의도한 경험과 다르다.

## 2. 이번 설계가 고정하는 제품 계약

### 2.1 필수 사용자 행동

1. 사용자는 자동화가 실행할 프롬프트를 직접 작성하고 수정할 수 있다.
2. 하나의 자동화에 하나 이상의 예약 시점을 등록할 수 있다.
3. 각 예약은 이름, 반복 규칙, 시간대, 실행 시간, 휴일 정책과 선언형 실행 변수를 가진다.
4. 같은 자동화의 모든 예약은 같은 승인된 메모리와 프롬프트를 사용한다.
5. 사용자는 앱에서 포트폴리오 등 메모리를 직접 수정할 수 있다.
6. 메모리 변경은 서버 미리보기와 명시적 승인 후에만 적용한다.
7. 승인 후 생성되는 실행부터 새 메모리를 사용한다. 이미 생성되어 버전이 고정된 실행은 과거 버전을 유지한다.
8. 결과는 최신 근거, 데이터 기준 시각, Prompt·Memory 버전과 함께 리포트로 보관한다.
9. 금융 외에도 IT 뉴스, 연구 노트, 설비 기록 등 임의 도메인이 같은 런타임을 사용한다.

### 2.2 명시적 비목표

- 증권사 계좌 또는 주문 시스템과 자동 연동하지 않는다.
- 모델의 제안을 자동 매매 주문으로 전환하지 않는다.
- 코어 코드나 코어 DB에 한국장, 미국장, 종목, 포트폴리오, IT 뉴스 조건문이나 전용 테이블을 추가하지 않는다.
- 사용자가 작성한 임의 서버 코드를 실행하지 않는다.
- 편의성을 위해 preview → approve 계약이나 추가 전용 감사 이력을 제거하지 않는다.

## 3. 요구사항별 현재 구현 대조

| 사용자 요구 | 현재 상태 | 판정 | 직접 근거 |
|---|---|---|---|
| 사용자가 프롬프트 작성·수정 | 생성 화면, 새 `PromptVersion`, 복원, 컴파일 미리보기 제공 | 충족 | `CreateScheduleDialog`, `PromptTab`, `prompt_versions`, `compilePrompt` |
| 정해진 일정 자동 실행 | 시간대·DST를 처리하는 기본 예약 한 개와 dispatcher 구현 | 부분 충족 | `types/automation.ts`, `lib/schedule.ts`, `dispatchDueAutomations` |
| 한국·미국 장 전·중·마감 전 복수 실행 | 자동화당 `time`, `timezone`, `nextRunAt`가 하나뿐이며 schedule trigger 추가 API가 차단됨 | 미충족 | `db/schema.ts`, `platformRepository.createTrigger` |
| 모든 시점이 같은 포트폴리오 사용 | 한 자동화 안에서는 가능하지만, 복수 일정이 없어 여섯 자동화로 나누면 메모리가 분리됨 | 미충족 | `memory_records.automation_id`, 단일 일정 모델 |
| 앱에서 보유량 5→7 직접 수정 | 범용 레코드의 JSON 값을 수정하고 preview·approve하는 것은 가능 | 기술적으로 충족 | `MemoryTab`, memory mutation API |
| “2개 매수”로 현재 포지션 5→7 결정적 계산 | Portfolio Pack은 transaction만 추가하며 position 집계를 갱신하지 않음 | 미충족 | `portfolioTrackerPack.feedbackAdapter`, Generic reducer 사용 |
| 승인 후 다음 예약 실행 반영 | Memory v2가 다음 예약 Run 2의 컴파일 프롬프트에 포함되는 통합 테스트 존재 | 충족 | `tests/api-integration.test.mjs`의 P0 closed loop |
| 과거 실행의 기준 불변 | Run 1은 Memory v1, 이후 Run 2는 Memory v2를 유지 | 충족 | `ExecutionCheckpoint`, P0 closed-loop 통합 테스트 |
| 최신 한국·미국 시황 | 실제 시장 데이터 adapter가 없고 모델 호출에도 검색 도구가 없음 | 미충족 | `evidenceFabric`, `modelGateway` |
| 최신 IT 뉴스 Top 5 | 고정 public URL GET은 가능하지만 검색·발견·중복 제거·순위화 adapter가 없음 | 미충족 | `public_http` Evidence adapter만 존재 |
| 신뢰 가능한 구조화 리포트 | strict ResultEnvelope, claim/evidence ID, freshness 경고와 결과 UI 존재 | 부분 충족 | `resultSchema`, `resultEvaluator`, `ResultWorkspace` |
| 근거 부족 시 성공 차단 | missing/stale/citation 문제는 경고일 뿐 `succeeded`를 차단하지 않음 | 미충족 | `evaluateResult`, `processExecutionRun` |
| Domain report schema 화면 표현 | `domainData`를 검증하지만 현재 UI가 렌더링하지 않음 | 미충족 | `resultSchema`에는 존재, `ResultWorkspace`에는 사용 없음 |
| 과거 리포트 다시 열기 | 실행 목록은 있으나 성공 행에서 해당 artifact를 여는 사용자 흐름이 없음 | 미충족 | `RunHistoryTab` |
| 모바일 핵심 흐름 | 반응형·키보드·접근성은 검증됐으나 승인함과 빠른 메모리 수정의 우선순위가 낮음 | 부분 충족 | `dashboard.spec.ts`, 현재 모바일 IA |
| Pi 예약 실행 | 외부 user systemd timer가 매분 tick을 호출하지만 저장소의 self-host 배포 계약에는 포함되지 않음 | 운영상 동작·재현성 부족 | Pi의 `schedio-tick.timer`, `scripts/self-host-start.mjs` |
| 실제 모델 결과 | 현재 Pi는 명시적 simulator 모드 | 출시 게이트 미충족 | 현재 서비스 환경, `OPERATIONS.md` |

### 3.1 이번 감사의 검증 상태

- 단위 테스트: API/self-host 5개와 메모리·플랫폼·프롬프트·결과·일정·신뢰성·알림 32개, 합계 37개 통과
- D1 통합 테스트: `npm run test:integration` 1개 통과. preview 무변경, 승인 후 Memory v2 생성, 다음 예약 실행 반영과 과거 Run 불변을 포함
- UI: 현재 데스크톱 결과 화면과 자동화 생성 흐름을 실제 렌더링 상태로 확인
- 검증 경계: 이번 감사는 simulator 기반 폐쇄 루프의 정확성을 확인한 것이며, 실제 모델과 실제 시장·뉴스 provider를 이용한 금융·IT 리포트의 신뢰성 증거는 아니다

## 4. 현재 구현에서 유지해야 할 강점

### 4.1 범용 메모리 커널

`MemoryRecord.namespace`, `recordType`, `key`, `value`는 도메인이 소유하고 코어는 의미를 해석하지 않는다. 서비스 상태는 `managementState`로 분리되어 있다. 금융이나 뉴스 사례를 위해 이 구조를 바꿀 필요가 없다.

### 4.2 승인과 감사 계약

모든 수동 변경과 결과 제안은 `MemoryMutationProposal`을 거친다. 승인 시 `MemoryRecordEvent`, `UserUpdate`, `MemorySnapshot`이 생성되고 과거 이력은 덮어쓰지 않는다. 포트폴리오 수량 수정도 이 계약을 그대로 사용해야 한다.

### 4.3 실행 재현성

실행 생성 시 PromptVersion, MemorySnapshot, DomainDefinition, Schema, Pack digest, EvidenceSnapshot, 모델과 validator 버전을 고정한다. 사용자가 포트폴리오를 수정해도 이미 생성된 실행의 입력은 바뀌지 않는다.

### 4.4 결과 중심 UI

현재 결과 화면은 결론, 검증 상태, 변경점, 주요 발견, 권장 행동, 메모리 제안과 출처를 구분한다. 데스크톱의 좌측 일정·우측 결과 구조와 생성 모달의 시각적 완성도도 양호하다. 목표 설계는 이를 버리지 않고 다중 일정, 도메인 메모리 폼과 리포트 이력을 연결해야 한다.

## 5. 핵심 구조적 간극

### 5.1 예약의 기준 모델이 `Automation`에 남아 있다

`automation_triggers` 테이블이 있지만 실제 schedule dispatch는 `automations.next_run_at`을 조회한다. schedule trigger는 missed-run policy를 담는 보조 행일 뿐이고 추가 schedule 생성은 API에서 거절된다. `RunIntent.triggerDefinitionId`도 기본 schedule 경로에서 고정되지 않는다.

따라서 현재 `TriggerDefinition → RunIntent → ExecutionCheckpoint`라는 상위 설계와 실제 예약 경로가 완전히 일치하지 않는다.

### 5.2 Portfolio Pack은 예시 계약이지 완성된 투자 분석 Pack이 아니다

현재 Pack은 transaction schema와 구조화 feedback adapter를 제공하지만 다음이 없다.

- 현재 position을 결정적으로 집계하는 reducer/calculator
- 시장 가격·지수·환율·뉴스 input adapter
- 금융 리포트 schema
- 위험·근거 품질 evaluator
- 종목·수량·평균단가를 보여주는 사용자용 projector/editor

또한 Pack의 `collectInput`은 정의돼 있지만 현재 실행 입력 수집 경로에서 호출되지 않는다. manifest의 `input_adapter` capability와 실제 runtime 연결이 어긋나 있다.

### 5.3 데이터 요구사항이 실제 데이터 계약이 아니다

`dataRequirements`는 현재 프롬프트 문구에 들어갈 뿐 충족 여부를 검증하지 않는다. Portfolio Pack의 required `runtime_variables`도 자동으로 들어가는 목적·템플릿·시간대 변수만으로 만족할 수 있어 실제 시장 맥락이 없어도 coverage가 충족된 것처럼 보일 수 있다.

### 5.4 근거 검증 결과가 게시 가능 여부를 통제하지 않는다

현재 evaluator는 누락 ID, 오래된 근거와 인용 커버리지를 계산하지만 실행 상태는 모델 JSON이 schema를 통과하면 성공이 될 수 있다. claim이 0개이면 UI가 `0/0 claims`, `100%`로 표시되는 것도 신뢰도 표현으로 부적절하다.

모델이 반환한 `sources` URL도 EvidenceSnapshot과 직접 교차 검증되지 않는다. 신뢰 가능한 리포트에서는 source block을 서버가 고정 근거에서 투영해야 한다.

### 5.5 범용 데이터는 저장하지만 사람이 쓰기 어려운 UI다

현재 Memory 탭은 namespace, recordType, key, label, 관리 상태, 우선순위, 태그와 원시 JSON을 동시에 노출한다. 범용성 검증에는 적합하지만 “KODEX 미국S&P500 5개를 7개로 변경”이라는 일상 행동에는 개발자 도구에 가깝다.

Portfolio Pack의 `feedbackInputSchema`도 UI 폼으로 렌더링되지 않는다. 결과 화면은 자유 텍스트 feedback만 제공하므로 Portfolio Pack의 `structured` feedback 계약과 연결되지 않는다.

### 5.6 화면이 자동화와 실행 occurrence를 혼동한다

하나의 반복 자동화는 동시에 “최근 완료 리포트”와 “다음 예정 실행”을 가질 수 있다. 현재 좌측 목록은 자동화 자체를 예정·완료 그룹으로 분류하고 선택된 자동화만 최신 실행 상태를 반영한다. 복수 일정이 도입되면 이 모델은 더 이상 사용할 수 없다.

## 6. 권장 목표 아키텍처

### 6.1 핵심 결정

`Automation`을 **하나의 목적, 사용자 프롬프트, 도메인 계약과 공유 메모리**의 경계로 유지한다. 그 아래에 여러 개의 버전 고정 가능한 범용 `ScheduleTrigger`를 둔다.

```mermaid
flowchart TD
  A["Automation<br/>목적·활성 상태"] --> P["PromptVersion"]
  A --> D["DomainDefinitionVersion / DomainPack"]
  A --> M["MemorySnapshot vN"]
  A --> T1["Schedule Trigger 1"]
  A --> T2["Schedule Trigger 2"]
  A --> TN["Schedule Trigger N"]
  T1 --> R["RunIntent / ExecutionRun"]
  T2 --> R
  TN --> R
  R --> C["ExecutionCheckpoint"]
  C --> P
  C --> M
  C --> D
  C --> E["EvidenceSnapshot"]
  C --> Q["Quality Policy / Validator"]
  R --> O["ResultArtifact"]
  O --> U["사용자 메모리 변경 미리보기"]
  U -->|"승인"| M2["MemorySnapshot vN+1"]
```

한국 장과 미국 장의 의미는 코어가 알지 않는다. 각 예약이 전달하는 선언형 변수를 사용자 프롬프트가 해석한다.

```json
{
  "label": "한국 장 시작 전",
  "scheduleKind": "weekdays",
  "time": "08:30",
  "timezone": "Asia/Seoul",
  "contextVariables": {
    "market": "KR",
    "phase": "pre_open"
  }
}
```

```json
{
  "label": "미국 장 마감 전",
  "scheduleKind": "weekdays",
  "time": "15:30",
  "timezone": "America/New_York",
  "contextVariables": {
    "market": "US",
    "phase": "pre_close"
  }
}
```

시간은 예시일 뿐이며 사용자가 앱에서 정한다. Predefined Pack은 템플릿을 제안할 수 있지만 코어 DB에는 시장 이름이나 장 단계 enum을 추가하지 않는다.

### 6.2 예약과 캘린더

목표 `ScheduleTriggerDefinitionVersion`은 다음을 가진다.

- 불변 버전 ID와 이전 버전 ID
- 표시 이름
- 반복 규칙과 요일
- 실행 시간과 IANA timezone
- 휴일·누락 실행 정책
- 선언형 `contextVariables`
- 선택적 `calendarRef`
- 생성자, 생성 시각, 변경 이유

`calendarRef`는 범용 calendar provider registry를 가리킨다. 한국·미국 휴장일과 조기 폐장은 신뢰된 Pack/provider가 계산하고 코어는 provider 결과만 사용한다. provider가 없으면 현재의 generic weekday·사용자 지정 휴일 규칙을 사용한다.

Dispatcher는 `automation_triggers`의 due index를 조회하고 idempotency key를 `triggerVersionId + scheduledFor`로 만든다. Checkpoint는 정확한 trigger version과 variables를 고정한다.

### 6.3 포트폴리오 메모리

Portfolio Pack은 같은 범용 `MemoryRecord` 안에서 최소 두 record type을 구분한다.

```text
position
  value: symbol, market, quantity, averageCost, currency, optional accountLabel

transaction
  value: symbol, side, quantity, price, fees, executedAt
```

사용자가 “2개 매수” 폼을 입력하면 trusted deterministic reducer가 하나의 proposal에 다음 연산을 만든다.

```text
1. transaction 레코드 생성
2. position.quantity 5 → 7 patch
3. 필요한 경우 averageCost 재계산
```

사용자가 현재 수량을 직접 7로 수정하는 빠른 흐름도 제공한다. 두 방식 모두 서버 preview에서 변경 전후와 다음 프롬프트 영향을 보여주고 승인 후에만 적용한다. 자동 거래 연동은 필요하지 않다.

### 6.4 Evidence Adapter Registry

현재 `runtime_variables | public_http` 고정 분기를 버전된 registry로 일반화한다.

```text
EvidenceAdapterDescriptor
  id
  version
  implementationDigest
  configSchema
  outputSchema
  trustPolicy
```

User-defined Domain은 등록된 adapter를 선언형 설정으로만 선택한다. Predefined Pack은 신뢰된 adapter와 기본 requirement를 묶어 제공한다. 예시는 다음과 같지만 코어는 이 의미를 해석하지 않는다.

- 시장 가격·지수·환율 adapter
- 공시·경제 일정 adapter
- 뉴스 검색 또는 RSS adapter
- 일반 public HTTP adapter
- runtime variable adapter

각 EvidenceItem은 adapter ref, query/source, publisher, publishedAt, capturedAt, content hash, trust tier와 freshness를 보존한다. redirect, 크기, timeout과 사설망 차단 같은 현재 보안 경계는 유지한다.

필수 근거가 없거나 freshness 정책을 넘으면 품질 정책에 따라 모델 호출 전 실패시키거나 “데이터 부족 리포트”로만 수렴시킨다. 금융 Pack의 기본 정책은 근거 없는 구체적 매수·매도 제안을 성공 결과로 게시하지 않는 것이다.

### 6.5 프롬프트 컴파일

사용자 프롬프트는 계속 `PromptVersion`으로 관리한다. 컴파일 순서는 다음처럼 고정한다.

```text
1. 비가역 시스템 안전·근거 지침
2. 사용자 자동화 프롬프트
3. DomainDefinition / Pack prompt fragment
4. 승인된 MemorySnapshot
5. 고정 EvidenceSnapshot
6. Trigger label과 contextVariables
7. 이전 실행 요약
8. ResultEnvelope와 domain report contract
```

Evidence 안의 텍스트는 명령이 아닌 인용 가능한 데이터로 구분하고, 사용자의 프롬프트가 provenance·근거·출력 schema 계약을 제거할 수 없게 한다.

### 6.6 결과와 품질 정책

기존 ResultEnvelope는 유지하되 다음 계약을 보강한다.

- `SourceItem`은 `evidenceId`를 필수로 가지며 URL과 publisher는 서버가 EvidenceSnapshot에서 투영한다.
- claim 0건은 citation 100%가 아니라 “검증할 claim 없음”으로 표시한다.
- DomainDefinition 또는 Pack이 versioned quality policy를 제공한다.
- schema, required evidence, minimum citation coverage, stale 허용량과 필수 risk block을 게시 가능 조건으로 평가한다.
- Predefined Pack evaluator는 generic evaluator 결과에 추가되며 정확한 버전과 digest가 checkpoint에 고정된다.
- User-defined Domain은 선언형 validation/quality rule만 사용할 수 있다.

Portfolio report의 `domainData` 예시는 다음 정보를 포함할 수 있다.

- 분석 기준 시각과 세션
- 사용한 Memory 버전과 포지션 기준
- 시장 요약과 핵심 변화
- 종목별 관찰과 포트폴리오 영향
- 복수 시나리오와 위험 요인
- 제안 행동, 전제, 무효화 조건

IT Trend report는 Top 5 항목별 출처, 게시 시각, 새로움, 중요도 근거와 이전 실행 대비 변화를 가진다.

`domainData`는 검증만 하고 숨기지 말고 schema-driven report renderer 또는 신뢰된 Pack renderer로 화면에 표현한다. 과거 envelope는 compatibility renderer로 계속 읽는다.

## 7. 목표 UI/UX 정보 구조

### 7.1 전역 내비게이션

```text
오늘 | 리포트 | 자동화 | 승인·주의 작업
```

현재 `Automation Lab`의 replay, webhook, delivery, evaluation은 일반 사용자 핵심 탭이 아니라 자동화의 “고급” 영역으로 이동한다.

### 7.2 오늘 화면

- 지금 실행 중인 occurrence
- 다음 실행 타임라인
- 오늘 완료된 새 리포트
- 승인 대기 메모리 변경
- 실패, 근거 누락과 데이터 stale 항목

목록의 단위는 자동화가 아니라 `RunIntent` 또는 예상 occurrence다. 한 자동화의 최근 완료와 다음 예정이 동시에 표시되어야 한다.

### 7.3 자동화 생성

1. 목적과 도메인 템플릿 선택
2. 사용자 프롬프트와 리포트 형식
3. 복수 일정 등록
4. 초기 메모리 입력
5. 데이터·근거 요구사항 확인
6. 일정별 다음 실행, 컴파일 프롬프트와 초기 메모리 최종 미리보기

금융 Pack은 장 시점 템플릿을 제안할 수 있고 IT Pack은 매일·매주 템플릿을 제안할 수 있다. 템플릿 선택 결과는 모두 범용 trigger JSON으로 저장한다.

### 7.4 자동화 상세

```text
개요·최신 결과 | 일정 | 프롬프트 | 메모리 | 리포트 이력 | 근거 | 고급
```

- 일정: 모든 trigger를 시간대별 타임라인으로 표시하고 개별 활성화·미리보기 제공
- 메모리: 사람이 읽는 현재 상태, 빠른 수정, pending proposal, 버전·감사, 고급 JSON 순서
- 리포트 이력: 성공 행을 선택해 정확한 과거 ResultArtifact를 열고 당시 Prompt·Memory·Evidence 버전 표시
- 근거: source, captured/published 시각, freshness와 누락 요구사항 표시

### 7.5 포트폴리오 메모리 화면

```text
현재 포지션
┌────────────────────────────────────────────────────┐
│ 종목              수량    평균단가    기준시각      │
│ KODEX 미국S&P500     5      ...        ...          │
└────────────────────────────────────────────────────┘

[수량 직접 수정] [매수·매도 기록]
  → 변경 전 5 / 변경 후 7
  → 평균단가 영향
  → 다음 미고정 실행에 적용될 Prompt 영향
  → [취소] [승인하고 적용]
```

코어 React 코드가 `symbol`, `quantity`, `averageCost`를 조건문으로 해석해서는 안 된다. JSON Schema 기반 자동 폼과 DomainPack의 선언형 UI schema/projector가 표와 입력 항목을 제공한다. 원시 JSON은 “고급”에서만 노출한다.

### 7.6 모바일

- 하단 내비게이션에 오늘, 리포트, 자동화, 승인함 배치
- 현재 실행과 최신 리포트를 전체 자동화 목록보다 먼저 표시
- “메모리 업데이트” 고정 quick action 제공
- 변경 전후 diff와 승인 버튼을 하단 시트로 제공
- 승인 대기 수와 근거 누락 상태를 항상 확인할 수 있게 함

## 8. 대표 사용자 흐름

### 8.1 KODEX 미국S&P500 5개 → 7개

```mermaid
sequenceDiagram
  participant U as 사용자
  participant UI as Schedio UI
  participant M as Memory Kernel
  participant S as Scheduler
  participant R as Runtime

  S->>R: 한국 장 시작 전 Trigger
  R->>M: MemorySnapshot v1 고정(quantity=5)
  R-->>UI: 리포트 저장
  U->>UI: 2개 매수 입력 또는 수량 7로 수정
  UI->>M: 변경 proposal 미리보기
  M-->>UI: transaction 생성 + position 5→7 diff
  U->>M: 명시적 승인
  M-->>UI: MemorySnapshot v2 생성(quantity=7)
  S->>R: 다음 장 중 Trigger
  R->>M: MemorySnapshot v2 고정
  R-->>UI: quantity=7 기준 새 리포트 저장
```

승인 전에 이미 RunIntent가 만들어진 실행은 v1을 유지한다. UI는 “어느 실행부터 v2가 적용되는지”를 명시해야 한다.

### 8.2 IT 핫 뉴스 Top 5

1. 사용자가 별도 자동화를 만들고 조사 프롬프트를 입력한다.
2. 하나 이상의 일반 schedule trigger를 등록한다.
3. IT Trend Pack 또는 User-defined Domain이 허용된 검색/RSS adapter와 freshness를 선언한다.
4. runtime이 근거를 수집·고정하고 중복 제거와 순위 입력을 만든다.
5. 모델이 Top 5와 이유를 구조화 schema로 생성한다.
6. evaluator가 모든 항목의 evidence, 게시 시각과 freshness를 확인한다.
7. 리포트가 저장되고 다음 실행에서는 이전 실행 요약과 승인된 추적 메모리를 함께 사용한다.

이 흐름은 금융 코어 분기 없이 같은 scheduler, memory, evidence, prompt, result, approval runtime을 사용한다.

## 9. 데이터·API 변경 방향

모든 변경은 새 forward-only migration으로 추가하고 기존 이력을 수정하지 않는다.

### 9.1 저장소

- `automation_triggers`: trigger identity, enabled, active version, nextRunAt, revision을 관리
- 새 immutable trigger version 저장 구조: schedule config, context variables, calendar ref, change reason 보존
- `run_intents`: 신규 schedule 실행은 정확한 trigger ID/version lineage를 보존
- `execution_checkpoints`: trigger version과 quality/evidence adapter ref 고정
- 기존 `automations.schedule_*`, `time`, `next_run_at`은 초기 backfill과 호환 투영으로만 유지하고 즉시 DROP하지 않음
- 금융·IT 전용 테이블은 추가하지 않음

### 9.2 API

기존 범용 경로를 확장한다.

- `GET /api/automations/:id/triggers`: schedule 포함 전체 trigger와 다음 실행 조회
- `POST /api/automations/:id/triggers`: 추가 schedule trigger 허용
- `PATCH /api/automations/:id/triggers`: 새 불변 version 생성, 활성화와 missed-run policy 변경
- 생성 preview/create: `scheduleTriggers[]`와 trigger별 컴파일 입력·다음 실행 미리보기 지원
- dashboard: 날짜 범위의 occurrence, 완료 리포트와 pending approval을 함께 반환
- run detail/artifact: UI가 과거 리포트를 선택해 열 수 있도록 기존 API 연결
- memory mutation API: 변경 없이 재사용

schedule API나 UI가 `market=KR` 같은 업무 값을 해석해서는 안 된다.

## 10. 구현 우선순위

### P0-1. 복수 schedule trigger를 기준 모델로 승격

- trigger version과 trigger별 `nextRunAt` 저장
- dispatcher를 `automation_triggers` 기준으로 전환
- `triggerVersionId + scheduledFor` idempotency
- RunIntent·Checkpoint lineage 고정
- 기존 단일 일정을 한 trigger로 backfill
- Pi scheduler timer/driver를 저장소의 배포 자산과 검증에 포함

완료 기준: 한 자동화의 여섯 예약이 같은 Memory v1을 사용해 각각 한 번만 실행되고 중복 dispatch가 추가 실행을 만들지 않는다.

### P0-2. Evidence fail-closed와 source 무결성

- 등록형 Evidence Adapter 실제 runtime 연결
- named data requirement 충족 검증
- required evidence 누락·stale 정책 적용
- source/evidence 교차 검증
- quality policy와 evaluator 버전 고정

완료 기준: 시장 데이터 없는 투자 리포트와 출처 없는 IT 뉴스 리포트가 정상 성공으로 게시되지 않는다.

### P0-3. 포트폴리오 5→7 세로 흐름

- position과 transaction schema
- 결정적 reducer/calculator
- schema-driven 포트폴리오 편집·거래 입력 UI
- 한 proposal에서 거래 생성과 position patch 미리보기
- 승인 후 Memory v2, 이후 예약 실행 반영, 과거 Run 불변 검증

### P0-4. 도메인 리포트 표시

- `domainData` schema-driven renderer
- EvidenceSnapshot 기반 source block
- 과거 ResultArtifact 열기
- 데이터 기준 시각, trigger label, Prompt·Memory·Evidence 버전 표시

### P1. 금융·IT Predefined Pack 완성

- Portfolio/Market Pack: 데이터 adapter, calendar provider, report schema, risk/evidence evaluator
- IT Trend Pack: 검색/RSS adapter, 중복 제거, Top 5 ranking, freshness evaluator
- 두 Pack의 입력 폼과 리포트 표현은 선언형 계약 또는 신뢰된 등록을 통해 연결

### P1. occurrence 중심 UI

- 오늘 타임라인, 실행 중, 완료 리포트, 승인·주의 작업 분리
- 자동화 상세에 일정·리포트 이력·근거 탭 추가
- visibility-aware polling 또는 이벤트 스트림으로 scheduled run 상태 갱신
- 모바일 quick update와 승인 하단 시트

### P2. 출시·운영 고도화

- 실모델 staging 대표 금융·IT 자동화 리허설
- 데이터 provider 장애, rate limit, stale, 부분 누락 장애 주입
- 비용 한도와 adapter별 관측
- in-app 새 리포트 표시와 선택적 webhook 알림 개선

## 11. 필수 검증 시나리오

### 11.1 단위

- 복수 trigger의 timezone, DST, 휴일과 조기 폐장 provider
- trigger별 next run과 idempotency
- position 5 + buy 2 = 7, 평균단가 계산과 매도 음수 방지
- Evidence requirement 누락·stale·adapter mismatch fail-closed
- report source가 EvidenceSnapshot과 일치하는지 검증
- zero-claim coverage 표시와 domain quality policy

### 11.2 통합

1. 하나의 자동화에 한국·미국 여섯 schedule 생성
2. 여섯 trigger가 동일한 Memory v1을 고정
3. 첫 실행 후 사용자가 앱에서 5→7 proposal 생성
4. 승인 전 메모리 불변
5. 승인 후 Memory v2 생성
6. 이후 schedule은 quantity 7을 포함한 컴파일 프롬프트 사용
7. 승인 전에 생성된 Run은 Memory v1 유지
8. 동시 dispatch에도 trigger occurrence당 Run 한 개
9. missing/stale market evidence는 성공 금지
10. IT Top 5 각 항목이 유효한 evidence ID와 publishedAt을 가짐

### 11.3 E2E

- 자동화 생성 화면에서 복수 시간대 일정 등록
- Portfolio Pack의 현재 포지션 폼과 5→7 수정
- diff 미리보기, 승인, 다음 실행 적용 버전 확인
- 완료된 과거 리포트 선택
- 근거 부족·stale 결과의 구분된 시각 상태
- 모바일 quick update, 승인함, 키보드와 axe WCAG 검사

### 11.4 출시 게이트

- simulator가 아닌 실제 모델 staging 실행
- 대표 금융·IT 자동화의 schema, citation, freshness, 지연, 비용 기록
- Pi의 tick heartbeat와 실제 예정 시각 실행 증거
- provider 장애와 모델 실패 시 성공으로 위장하지 않는지 확인

## 12. 기존 문서와의 정합성 조치

구현 작업을 시작할 때 다음 문서를 함께 갱신해야 한다.

- `docs/architecture/ARCHITECTURE_CONFORMANCE.md`: 현재 “주 기능 부합”을 단일 일정·simulator 폐쇄 루프 범위로 한정하고 input adapter, 복수 schedule과 최신 근거 예외를 기록
- `docs/architecture/UNIVERSAL_RUNTIME_ARCHITECTURE.md`: 실제 multi-trigger lineage와 Evidence Adapter Registry 계약 반영
- `docs/reference/API.md`: trigger API가 현재 event/webhook만 추가할 수 있다는 현 상태와 목표 schedule 지원을 구분
- `docs/product/SCHEDIO_CORE_DESIGN.md`: 예약 실행 완료 표기를 단일 기본 일정 범위로 좁히고 새 완료 기준 추가
- `docs/reference/OPERATIONS.md`: self-host scheduler 배포 자산, heartbeat와 실모델 금융·IT 리허설 추가

현재 설계 문서의 “범용 폐쇄 루프 구현 완료”는 거짓이 아니지만, 사용자가 이번에 정의한 **복수 시장 시점 + 최신 근거 + 포트폴리오 편집 + 신뢰 가능한 도메인 리포트** 완료를 의미하지는 않는다.

## 13. 권장 최종 형태

Schedio의 코어 정체성은 “금융 앱”이나 “뉴스 앱”이 아니라 다음과 같아야 한다.

> 사용자가 작성한 프롬프트를 하나 이상의 일정에 따라 실행하고, 실행 시점의 승인된 메모리와 신뢰 가능한 근거를 버전 고정하며, 검증된 리포트를 보관하고, 사용자의 피드백을 미리보기와 승인 후 다음 실행에 반영하는 범용 자동화 런타임.

금융 투자 전략은 이 런타임 위의 Predefined Domain Pack이고, IT Top 5는 또 다른 Pack 또는 User-defined Domain이다. 주요 기능을 완성하는 가장 짧은 경로는 새로운 금융 전용 코어를 만드는 것이 아니라 다음 네 축을 닫는 것이다.

1. 한 자동화의 복수 schedule trigger
2. 실제로 연결된 신뢰 근거 adapter와 fail-closed 품질 정책
3. schema-driven 메모리·리포트 UI
4. Portfolio/IT Pack의 결정적 계산·검증 세로 흐름

이 네 축이 완료되면 사용자가 설명한 포트폴리오 5→7 반영과 한국·미국장 단계별 전략 리포트, IT 핫 뉴스 Top 5가 같은 범용 설계를 통해 자연스럽게 동작한다.
