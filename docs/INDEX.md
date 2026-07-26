# Schedio 문서 지도

> 최종 갱신일: 2026-07-27

루트에는 저장소 설명을 위한 `README.md`와 LLM이 자동으로 발견해야 하는 `AGENTS.md`만 둔다. 설계·계약·운영·AI 작업 문서는 모두 이 디렉터리에서 관리한다.

## 문서 권위와 용도

1. [코어 제품 설계](./SCHEDIO_CORE_DESIGN.md): 제품 목표, 사용자 흐름, 완료 기준을 정의한다.
2. [범용 런타임 아키텍처](./UNIVERSAL_RUNTIME_ARCHITECTURE.md): DomainDefinition, DomainPack, 범용 메모리, 증거, 실행 재현성의 기술 불변조건을 정의한다. 메모리·도메인 기술 계약이 코어 문서의 과거 표현과 충돌하면 이 문서가 우선한다.
3. [API 계약](./API.md): 현재 HTTP 경계, 전체 route 목록과 UI 기능 커버리지를 정의한다.
4. [운영·복구 런북](./OPERATIONS.md): 마이그레이션, 보존, 장애 대응, 외부 출시 게이트를 정의한다.
5. [아키텍처 정합성](./ARCHITECTURE_CONFORMANCE.md): 설계와 현재 구현의 추적 결과 및 알려진 예외를 기록한다.

## LLM 작업 구조

- [실행 하네스](./ai/HARNESS.md): 범위 고정, 세로 분할, 설계 → 구현 → 검증 루프와 완료 판정을 정의한다.
- [Schedio Engineering skill](./ai/skills/schedio-engineering/SKILL.md): 다른 LLM이 이 저장소에서 작업할 때 필요한 최소 절차와 불변조건을 제공한다.
- 루트 `AGENTS.md`: 위 두 문서를 자동 발견시키는 얇은 진입점이다. 상세 계약을 중복하지 않는다.

완료된 일회성 감사 프롬프트, 구현 지시문, 결과 보고서는 기준 문서와 테스트에 반영한 뒤 보관하지 않는다. 새로운 일회성 문서를 만들기보다 정합성 문서의 현재 상태와 코드 테스트를 갱신한다.
