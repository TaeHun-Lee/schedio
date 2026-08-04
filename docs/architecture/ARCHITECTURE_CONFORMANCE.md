# Schedio 아키텍처 정합성

> 기준일: 2026-08-02
>
> 판정 범위: 로컬 코드, D1 스키마·마이그레이션, API, 제품 UI와 저장소의 자동 테스트 증거

## 현재 판정

현재 구현은 범용 메모리 커널 위에서 `trigger별 실행 입력 고정 → 결과 생성 → 피드백 미리보기 → 명시적 승인 → 새 메모리 버전 → 이후 실행 반영` 폐쇄 루프를 제공한다. 이 판정은 로컬에서 검증된 multi-schedule, exact Evidence Adapter/Pack identity, 선언형 UI와 결과 이력 범위에 한정한다. 전체 [Primary Feature Blueprint](../product/SCHEDIO_PRIMARY_FEATURE_BLUEPRINT.md)의 live provider, 모든 Predefined Pack, 실제 애플리케이션 모델, 원격 staging/Pi 게이트까지 완료했다는 뜻은 아니다.

| 설계 불변조건 | 현재 권위 증거 | 판정 범위 |
|---|---|---|
| schedule/event/webhook trigger와 trigger별 불변 version | `platformRepository`, trigger API, schedule 단위·통합 시나리오 | 로컬 부합 |
| 각 due occurrence의 trigger version·context·idempotency와 Prompt·Memory·Domain·Evidence 고정 | `RunIntent`, `ExecutionCheckpoint`, dispatcher/consume 통합 시나리오 | 로컬 부합 |
| Prompt Compiler v3.1 exact input·bytes 계보 | first/final server safety와 정확한 8 blocks, USER/DOMAIN quote, bounded canonical DATA_JSON·adapter identity, preview base→runtime resolved fingerprint/derivation과 pinned compiled bytes·IDs·context | BP-E06 로컬 T/API/TEST fixed-reviewer ACCEPT; legacy v2/v3 compatibility·replay override와 외부 gate 별도 |
| occurrence 중심 Today/Reports와 선택 실행의 fail-closed 표시 | bounded dashboard range, `occurrenceShell`, `TodayOccurrencePanel`, dashboard/detail UI 검증 | BP-U02 로컬 T/API/UI/TEST 부합 |
| 정확한 전역 제품 IA와 자동화별 고급 기능 격리 | `오늘 \| 리포트 \| 자동화 \| 승인·주의 작업`, stable product IDs, keyboard 이동과 상세 `고급`의 replay/webhook/delivery/evaluation | BP-U01 로컬 UI/TEST fixed-reviewer ACCEPT; 실제 browser 상호작용은 별도 |
| 모바일 current-first shell과 승인·메모리 접근 | fixed bottom nav, current/next/latest/signal, badge, persistent quick memory, accessible diff/approve bottom sheet, safe-area·44px·overflow 계약 | BP-U09 로컬 코드+정적 UI/TEST fixed-reviewer ACCEPT; browser axe·rendered placement·overflow·physical device 별도 |
| 자동화 상세 7개 영역과 schedule preview→explicit save | exact tab order, next-run timeline, owner read-only normalized preview/guard, atomic max-20 save와 human-first memory order | BP-U04 로컬 T/API/UI/TEST R2 fixed-reviewer ACCEPT; 외부 gate 별도 |
| 자동화 생성 6단계와 Pack schedule template | 목적·domain template → prompt·report → 복수 일정 → 초기 memory → data/evidence → trigger별 next run·compiled prompt·초기 MemorySnapshot의 실제 DOM 순서, optional template의 bounded digest·freeze·detached descriptor와 generic schedule copy | BP-U03 로컬 T/API/UI/TEST fixed-reviewer ACCEPT; template digest는 discovery-only, browser·외부 gate 별도 |
| Evidence Adapter를 id·version·implementationDigest로 해석하고 품질 정책·결정을 고정 | current authoring의 explicit version/config/trust validation, Predefined exact materialization, immutable legacy-default resolution, `EvidenceAdapterRegistry`와 execution 경계 | BP-E02 로컬 T/API/TEST fixed-reviewer ACCEPT; 외부 gate 별도 |
| publication policy 복원과 current exact Pack pipeline DB 결속 | epoch-0001 `1101`의 intent→run→evidence→checkpoint policy/pipeline/Pack/validator guard와 epoch-0002 `1200`의 server-owned nullable Pack evaluator authority | BP-C04/E09/E10 로컬 T/DB/API/TEST `충족`; historical authority NULL은 `legacy_unverified`, live provider/model과 DB별 cutover 별도 |
| migration epoch와 PromptVersion DB governance | sealed legacy 30 SQL/snapshot+journal, sealed epoch-0001 predecessor, epoch-0002 fresh/legacy/prior-current convergence, four-hash planner와 epoch `1100` one-use erasure | BP-C01 로컬 T/DB/API/UI/TEST `충족`; 실제 DB inspect/plan/apply·binding·old DB 폐기 별도 승인 |
| 결과와 피드백이 영속 proposal을 거쳐 승인 후 반영 | feedback preview API, Approval Inbox, 통합·E2E 시나리오 | 로컬 부합 |
| Generic/User-defined/Predefined가 같은 범용 저장·승인 계약 사용 | `DomainDefinitionVersion`, exact `DomainPackRef`, declarative renderer | 구현된 세로 흐름에 한해 부합 |
| schema/domain/memory 이력 비파괴 보존·복원 | version tables, proposal/event/snapshot과 exact historical restore | 로컬 부합 |
| UserUpdate와 복수 MemoryRecordEvent 감사 계보 | 연결 테이블과 export 계약 | 로컬 부합 |
| 코어에 업무 도메인 분기·전용 테이블 없음 | core/server/schema allowlist 기반 회귀 검사, Pack 격리 | 부합 |
| Portfolio 2.7의 미국장 개장+30분 계약과 2.6 이하 불변 계보 | holdings+benchmark/macro+VTI/VXUS/DGRO/QUAL/XLV/XLU exact provider, 네 required news feed, 8-section Report Schema, 이전 결과 요약 비노출, pinned position/account constraint와 가격·계좌·주문·reserve·nested evidence gate, XNYS 10:00 template와 2.6 provider·calendar·evaluator 공격 matrix | 로컬 구현·집중 테스트; live symbol entitlement/provider/news/model, 사용자가 입력한 Memory 사실의 외부 진위, TOSS·원격 gate 별도 |
| IT Trend의 trusted RSS·결정적 Top 5·publisher/provenance 결속 | `it-trend@1.0.0`, fixed HTTPS feed catalog, item별 실제 publisher, candidate/Evidence/domainData/source exact evaluator와 generic report projection | BP-P02 로컬 T/API/UI/TEST R1 fixed-reviewer ACCEPT; live RSS/model·partial-feed O03·integration/E2E·staging/Pi 때문에 canonical `부분` |
| 모델 가격·비용 관측과 실행별 hard limit의 versioned identity | pinned `pricingRef`/`estimatorRef`, known-only 합계, pinned 50,000 micro-USD policy·prompt/output envelope, retry/replay source-profile preflight와 pre-provider fail-closed gate | 비용 관측 R2 + REVIEW-O03-COST-R2 ACCEPT; live actual charge/fault·remote staging 별도 |
| Evidence adapter의 서버 소유 exact 관측과 재사용 구분 | versioned snapshot observation, exact adapterRef/requirement, collected/reused metrics·Today UI와 pre-snapshot `operation_events` failure | snapshot R2 + pre-snapshot R1 로컬 fixed-reviewer ACCEPT, live fault·remote staging 별도 |
| occurrence dashboard의 visibility-aware 상태 갱신 | 15초 visible polling, bounded backoff, recovery coalescing, stale/singleflight/background 오류 경계 | BP-U10 로컬 fixed-reviewer ACCEPT, scheduled UI E2E·live scheduler 별도 |
| 결과 source·provenance와 선택한 과거 artifact의 정확한 조회 | 첫 20개·Reports, opaque composite run pagination, marker-only page와 page-2 exact artifact/provenance 조회 | BP-U07 로컬 fixed-reviewer ACCEPT, browser E2E·integration·fresh D1·live 외부 gate 별도 |
| model source의 pinned EvidenceSnapshot provenance 서버 투영 | model `id/evidenceId/title`, server-only URL·publisher·publishedAt 등 projection, duplicate·unknown·unavailable·claim-source·forged 거절, projection→publication→persist 순서와 current/legacy UI | BP-E07 로컬 T/API/UI/TEST fixed-reviewer ACCEPT; stale policy BP-E09, publisher 진위 E03/provider, 직접 DB tamper·외부 gate 별도 |
| claim 없는 결과와 citation 평가 분모의 명시적 구분 | measured-only 평균, N/A·legacy·invalid 별도 건수, nullable aggregate/drift, strict current summary와 visibly legacy numeric, duplicate claim ID 거절 및 cited/selected stale | BP-E08 로컬 T/API/UI/TEST fixed-reviewer ACCEPT; minimum-claim·blanket stale reject·E07 policy 결박·외부 gate 별도 |
| 선택 실행의 `domainData`와 pinned Report Schema 표시 | exact no-raw artifact의 atomic data/schema, schema-driven renderer, legacy unverified 및 malformed-schema bounded fallback | BP-E12 로컬 T/API/UI/TEST R1 fixed-reviewer ACCEPT; integration/E2E·fresh D1·외부 gate 별도 |
| artifact 없는 failed run의 exact evidence 조회·표시 | owned `GET /api/runs/:id/evidence`, run-keyed lineage 검증, requirement/item renderer와 404/409 fail-closed | BP-U08 로컬 fixed-reviewer ACCEPT, simulator/source-contract 범위; integration/E2E·live 외부 gate 별도 |
| 새 report 발견·exact open과 webhook pre-send claim | scope별 session seen map, automation/occurrence/run/artifact 4-ID chain, page 밖 exact retry, no-raw artifact와 exact delivery CAS | BP-O05 로컬 API/UI/TEST R2 fixed-reviewer ACCEPT; 외부·지속성 nonclaim 별도 |

`주 기능 부합`은 위 표의 구현된 로컬 범위를 뜻한다. 특히 simulator 실행이나 fixture 기반 adapter 결과는 live provider, 실제 모델 또는 출시 환경의 증거로 승격하지 않는다. canonical 현재 상태의 유일한 권위는 [Blueprint 구현 원장](../implementation/BLUEPRINT_IMPLEMENTATION_LEDGER.md) §§2~7의 55개 단일 행이다. 완료된 과거 검수 일지는 현재 계약을 중복하므로 문서에서 제거하고 Git 이력으로만 보존한다.

## 알려진 예외와 외부 게이트

### 아직 완료로 간주하지 않는 범위

- 애플리케이션 Model Gateway를 통한 대표 자동화의 실제 모델 end-to-end 품질·지연·비용 평가
- live market/news/calendar 등 실제 Evidence provider/model의 fault/rate-limit/stale/partial·success-masking·네트워크 정책과 hard cost limit remote 검증
- blueprint의 나머지 Predefined Pack과 실제 외부 실행·주문 같은 명시적 비지원 기능
- 외부 wall-clock/Pi timer·heartbeat와 원격 D1/R2 staging 배포·복구·롤백 리허설
- live webhook 전달·timeout·receiver dedupe와 orphan pending/finalize 복구, 실제 scheduled browser E2E·session-persistent unread
- 대상별 epoch inspect/plan/apply, clean remote integration·E2E와 binding cutover·rollback rehearsal, 관찰 기간 뒤 old DB 폐기 결정

애플리케이션 밖에서 수동으로 실행한 Codex CLI 표본이나 로컬 simulator는 진단 자료일 수 있지만 애플리케이션 Gateway와 원격 출시 경로의 권위 증거가 아니다. Self-host Node runtime의 pinned `codex_cli` Model Gateway를 통과한 실행은 exact model profile, schema, usage 상태와 실행 계보가 보존될 때만 실제 모델 경로의 후보 증거가 되며, live evidence·원격 저장소·scheduler 등 나머지 출시 gate를 대신하지 않는다.

## 정합성 유지 규칙

- 이 문서는 현재 상태 요약이며 [설계 원문](../product/SCHEDIO_PRIMARY_FEATURE_BLUEPRINT.md)과 [범용 런타임 아키텍처](./UNIVERSAL_RUNTIME_ARCHITECTURE.md)를 대체하지 않는다.
- 구현 변경은 관련 설계, [API 계약](../reference/API.md), 직접 테스트 증거를 같은 작업에서 갱신한다.
- 외부 게이트가 해소되기 전에는 로컬 구현 성공을 출시 완료로 표시하지 않는다.
- 정합성 판정은 문구가 아니라 현재 코드와 실행된 검증 증거를 기준으로 한다.
