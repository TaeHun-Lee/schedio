# Schedio 문서 지도

> 최종 갱신일: 2026-08-03

루트의 문서성 Markdown에는 저장소 설명용 `README.md`와 자동 발견 진입점 `AGENTS.md`만 둔다. 빌드·도구 설정 파일은 각 도구가 요구하는 루트 위치를 유지하고, 설계·계약·구현 판정·운영 및 AI 실행 문서는 `docs/` 아래에서 목적별로 관리한다.

## 문서 구조와 권위

1. 제품 요구사항
   - [코어 제품 설계](./product/SCHEDIO_CORE_DESIGN.md): 제품 목표, 사용자 흐름과 완료 기준
   - [Primary Feature Blueprint](./product/SCHEDIO_PRIMARY_FEATURE_BLUEPRINT.md): 주요 기능 요구사항과 검증 기준
2. 아키텍처
   - [범용 런타임 아키텍처](./architecture/UNIVERSAL_RUNTIME_ARCHITECTURE.md): DomainDefinition, DomainPack, 메모리, 증거와 실행 재현성의 기술 불변조건
   - [아키텍처 정합성](./architecture/ARCHITECTURE_CONFORMANCE.md): 현재 구현의 요약 판정과 알려진 외부 게이트
3. 구현 판정
   - [Blueprint 구현 원장](./implementation/BLUEPRINT_IMPLEMENTATION_LEDGER.md): 55개 canonical ID의 현재 상태와 직접 증거. §§2~7의 각 행만 최신 판정 권위다.
4. 참조와 운영
   - [API 계약](./reference/API.md): 현재 HTTP 경계, route 목록과 UI 기능 커버리지
   - [운영·복구 런북](./reference/OPERATIONS.md): 배포, 마이그레이션, 보존, 장애 대응과 외부 출시 게이트
5. AI 실행 지원
   - [실행 하네스](./ai/HARNESS.md): 작업 모드 선택, 범위 고정, 최소 충분 검증과 확대 조건
   - [Schedio Engineering skill](./ai/skills/schedio-engineering/SKILL.md): 저장소 작업 절차와 불변조건
   - [Migration epoch baseline·cutover](./ai/MIGRATION_EPOCH_CUTOVER_DESIGN.md): 봉인된 manifest/generator가 현재 경로와 본문을 사용하므로 이동하지 않는 migration 생성·전환 계약

메모리·도메인 기술 계약이 제품 문서의 과거 표현과 충돌하면 범용 런타임 아키텍처가 우선한다. 현재 구현 상태는 Blueprint 구현 원장의 canonical 행을 따르며, 실제 DB cutover와 live provider/model·원격 staging/Pi는 운영 런북의 별도 승인 게이트다.

완료된 일회성 감사 프롬프트, 작업 지시문과 검수 일지는 현재 기준 문서·테스트·Git 이력에 흡수한 뒤 별도 파일로 보관하지 않는다.
