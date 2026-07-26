# Schedio 아키텍처 정합성

> 기준일: 2026-07-27
>
> 판정 범위: 로컬 코드, D1 스키마·마이그레이션, API, 제품 UI, 단위·통합·E2E 테스트

## 현재 판정

Schedio의 주 기능인 `일정 실행 → 고정된 프롬프트·메모리로 결과 생성 → 사용자 피드백 미리보기 → 승인 → 새 메모리 버전 → 다음 실행 반영`은 현재 구현과 테스트가 일치한다. Generic, User-defined, Predefined 세 도메인 제공 형태도 같은 범용 런타임과 저장 구조를 사용한다.

| 설계 불변조건 | 구현 근거 | 판정 |
|---|---|---|
| 예약·수동 실행이 Prompt·Memory·Schema·Domain·Evidence를 고정 | `executionService`, `ExecutionCheckpoint`, D1 통합 테스트 | 부합 |
| 결과와 피드백이 영속 proposal을 거쳐 승인 후 반영 | feedback preview API, Approval Inbox, P0 두 실행 통합·E2E | 부합 |
| Generic 자유형 JSON·문자열 메모리 | `MemoryRecord.value`, Generic reducer/projector, 단위 테스트 | 부합 |
| User-defined 선언형 schema·prompt·report·validation·feedback | `DomainDefinitionVersion`, 안전한 feedback mapping, 통합 테스트 | 부합 |
| Predefined Pack이 동일 계약으로 동작 | DomainRegistry와 portfolio tracker 세로 흐름 | 부합 |
| 관리 상태와 도메인 값 분리 | `managementState`와 `value` 분리 타입·DB 투영 | 부합 |
| schema/domain/memory 이력 비파괴 보존·복원 | version tables, proposal/event/snapshot, 복원 통합 테스트 | 부합 |
| UserUpdate와 복수 MemoryRecordEvent 감사 계보 | 연결 테이블, export schema v4, 통합 테스트 | 부합 |
| 코어에 업무 도메인 분기·전용 테이블 없음 | core/server/schema 대상 도메인 키워드 검사, Pack 격리 | 부합 |
| Replay·Evaluation이 고정 산출물과 영속 proposal을 검사 | replay/evaluation service와 플랫폼 단위·통합 테스트 | 부합 |

## 알려진 예외와 외부 게이트

### 레거시 API 정리

일괄 변경·복원과 동기 export HTTP 경로는 2026-07-27에 제거했다. 현재 UI와 client는 `MemoryRecord`, 영속 preview proposal, 별도 approve, 비동기 export만 사용한다. 이전 D1 저장 행을 범용 record로 읽는 내부 migration adapter는 이력 보존을 위해 유지되지만 현재 API 응답·입력에는 노출하지 않는다. 전체 route/method 목록과 제거 경로 부재는 API 계약 테스트가 검증한다.

### 원격 출시 증거

로컬 simulator, 빌드, D1/R2 통합, 브라우저 E2E와 보안 검사는 통과했다. Codex CLI 0.144.4의 실제 `gpt-5.6-sol` 호출로 Generic 연구, User-defined 설비, Predefined 포트폴리오 세 사례의 사실/추론 분리, 불확실성, 범용 메모리 제안과 금융 안전 경계를 확인했다. 이는 모델 품질 표본 검증이며 애플리케이션 Model Gateway의 원격 end-to-end를 대체하지 않는다. 운영 동등 스테이징의 예약 실행·장애·복원·롤백 리허설은 별도 외부 게이트다.

## 정합성 유지 규칙

- 이 문서는 현재 상태 요약이며 상위 설계를 대체하지 않는다.
- 구현 변경 시 관련 설계 행, API 계약, 테스트 근거를 같은 작업에서 갱신한다.
- 외부 게이트가 해소되면 근거와 함께 이 문서를 갱신한다.
- 정합성 판정은 문구가 아니라 현재 코드와 실행된 검증 결과를 기준으로 한다.
