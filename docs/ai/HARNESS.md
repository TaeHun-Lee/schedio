# Schedio LLM 작업 하네스

> 목적: 다른 LLM이 범위를 넓히거나 설계 계약을 추측하지 않고, 검증 가능한 세로 흐름으로 Schedio를 변경하게 한다.

## 1. 입력 계약

작업 지시는 아래 정보를 명시한다. 빠진 정보가 저장 구조나 제품 행동을 materially 바꾸지 않으면 저장소 근거로 합리적으로 결정하고, 범위를 바꾸는 선택만 사용자에게 묻는다.

```text
목표:
허용된 기준 문서:
포함 범위:
제외 범위:
완료 기준:
필수 검증:
산출물:
```

“관련해서 좋아 보이는 작업”은 포함 범위가 아니다. 기준 문서와 완료 기준에 없는 기능, 리팩터링, 문서, 배포, 외부 연동을 임의로 추가하지 않는다.

## 2. 시작 게이트

1. `git status --short`로 기존 변경을 확인하고 사용자 변경을 보존한다.
2. [문서 지도](../INDEX.md)에 따라 필요한 계약만 읽는다.
3. 요청을 독립적으로 검증 가능한 세로 작업으로 분할한다.
4. 각 작업에 설계 불변조건, 변경 표면, 실패 사례, 검증 명령을 연결한다.
5. 제품 코드 변경 전 현재 테스트 또는 재현 절차로 기준선을 확보한다.

## 3. 반복 루프

각 세로 작업마다 다음 순서를 반복한다.

```text
DESIGN
  요구사항 → 타입 → 저장소 → 서버 API → UI/클라이언트 → 테스트 추적
  불변조건과 stale/ownership/idempotency/복구 실패 사례 정의

IMPLEMENT
  가장 작은 완결 변경
  새 D1 변경은 forward-only migration 생성
  legacy 동작은 compatibility 경계 밖으로 확산 금지

VERIFY
  좁은 테스트 → 통합 테스트 → 영향받은 E2E
  실패 원인이 계약이면 DESIGN으로 복귀
  이전 세로 작업 회귀 포함

ACCEPT
  완료 기준별 직접 근거 기록
  근거가 없으면 pending으로 유지
```

한 단계의 타입만 추가하거나 UI만 그린 상태는 세로 작업 완료가 아니다. 타입, 저장, API, 사용 흐름, 감사·복구, 테스트 중 요구사항에 해당하는 표면을 함께 닫는다.

## 4. Schedio 전용 거부 조건

다음 변경은 설계 위반으로 거부한다.

- core/server/DB schema의 업무 도메인 이름 조건문 또는 전용 테이블
- User-defined Domain에서 임의 서버 코드나 표현식 실행
- 승인 전 MemoryRecord·MemorySnapshot·활성 schema/domain version 변경
- 과거 migration, event, snapshot, result, checkpoint 덮어쓰기
- 누락된 pinned pack을 Generic으로 조용히 대체
- 소유권·same-origin·입력 크기·schema 검증 우회
- 실행 중 고정한 prompt/memory/schema/domain/evidence를 최신 값으로 재조회해 교체
- simulator 결과를 실모델 또는 원격 출시 통과로 표기

## 5. 검증 매트릭스

| 변경 표면 | 최소 검증 |
|---|---|
| 문서·하네스 | 링크·경로 검색, stale 계약 검색, skill validator, `git diff --check` |
| 타입·kernel·validator | typecheck, lint, unit |
| D1 schema·repository·migration | migration inspection, unit, integration |
| API·scheduler·execution·feedback·restore | integration과 ownership/stale/idempotency 음성 사례 |
| 제품 UI | 관련 Playwright, mobile viewport, keyboard, axe |
| 횡단 완료 작업 | `npm test`, `npm run test:security` |

## 6. 완료 보고 계약

최종 보고에는 다음만 포함한다.

- 완료된 사용자 결과
- 변경된 계약 표면과 migration
- 완료 기준별 검증 결과
- 남은 호환 예외 또는 외부 게이트
- 커밋·배포 여부

작업 중 만든 일회성 분석·프롬프트 문서는 완료 후 상위 설계, 정합성 문서, 테스트로 흡수하고 삭제한다.
