# Schedio 아키텍처 정합성

> 기준일: 2026-08-02
>
> 판정 범위: 로컬 코드, D1 스키마·마이그레이션, API, 제품 UI와 저장소의 자동 테스트 증거

## 현재 판정

현재 구현은 범용 메모리 커널 위에서 `trigger별 실행 입력 고정 → 결과 생성 → 피드백 미리보기 → 명시적 승인 → 새 메모리 버전 → 이후 실행 반영` 폐쇄 루프를 제공한다. 이 판정은 로컬에서 검증된 multi-schedule, exact Evidence Adapter/Pack identity, 선언형 UI와 결과 이력 범위에 한정한다. 전체 [Primary Feature Blueprint](../SCHEDIO_PRIMARY_FEATURE_BLUEPRINT.md)의 live provider, 모든 Predefined Pack, 실제 애플리케이션 모델, 원격 staging/Pi 게이트까지 완료했다는 뜻은 아니다.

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
| Portfolio 2.6의 exact provider·adapter·calendar·publication provenance | Portfolio 2.6 Pack/authority, XKRX/XNYS calendar, provider·evaluator 공격 matrix | 로컬 구현·독립 승인, live provider/model·원격 gate 별도 |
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

`주 기능 부합`은 위 표의 구현된 로컬 범위를 뜻한다. 특히 simulator 실행이나 fixture 기반 adapter 결과는 live provider, 실제 모델 또는 출시 환경의 증거로 승격하지 않는다. canonical 현재 상태의 유일한 권위는 [Blueprint 구현 원장](./ai/BLUEPRINT_IMPLEMENTATION_LEDGER.md) §§2~7의 55개 단일 행이며, 아래 과거 REJECT·당시 `부분` 기록은 검수 연대기다.

## 알려진 예외와 외부 게이트

### 레거시와 호환 투영

현재 scheduler의 권위 원천은 `automation_triggers`와 불변 `schedule_trigger_definition_versions`다. 기존 자동화 최상위 schedule 필드는 compatibility-primary trigger를 위한 투영으로만 유지한다. 레거시 저장 행을 Generic record로 읽는 내부 adapter도 이력 보존용이며 현재 HTTP 입력 계약으로 노출하지 않는다.

Evidence requirement도 현재 작성과 레거시 해석을 분리한다. automation create/preview와 DomainDefinition edit·clone·restore-as-new의 현재 입력은 각 requirement에 명시적인 registered `adapterVersion`을 요구하고 exact id/version의 config·trust 계약을 저장 전에 검증한다. Predefined Pack의 current descriptor와 새 Definition은 Pack 선언의 version omission을 current v2 exact ref로 투영하지만 immutable Pack bytes/digest는 바꾸지 않는다. 이미 저장된 version 없는 active definition의 read, 새 run과 replay만 최초 등록 시 고정된 legacy default v1을 사용한다. current mutation은 이 누락을 다시 저장하지 않으며 legacy restore-as-new는 명시적 version 없이는 fail closed한다.

reviewed native/tsx historical digest alias는 exact id/version/source authority가 일치할 때만 원래 ref 그대로 보존한다. canonical digest로 다시 쓰지 않고 forged·미검토 digest는 거절한다. 같은 id/version 구현 교체는 허용하지 않으며 RunIntent·EvidenceSnapshot·ExecutionCheckpoint는 exact implementation digest를 고정한다. 이 BP-E02 판정은 로컬 `6+4+4+1`과 diff fixed-reviewer ACCEPT 범위이며 integration, live provider/model, E2E, build, fresh D1, staging/Pi 또는 추가 provider/Pack 출시를 의미하지 않는다.

### Portfolio 2.6 fixed-reviewer 승인 범위

이전 `C:\Users\dlryt\AppData\Local\Temp\schedio-portfolio-calendar-independent-audit.md`의 REJECT는 source authority loader portability와 provider/adapter identity 세탁 문제를 기록한 역사 증거다. 이후 remediation은 세 loader mode의 source identity를 authority에 결박하고 exact identity일 때만 compatibility translation을 허용하도록 바꿨다. 별도 Temp ACCEPT report는 없으며, 고정 검수 Agent `/root/runtime_audit`가 2026-07-30 현재 소스와 명령을 다시 검사해 ACCEPT했다.

직접 증거는 loader mode별 authority 2/2와 provider 15/15, schedule·rollback 11/11, source mutation/no-env-bypass 21/21 거절, direct evaluator 정상 3/3 `pass`·악성 19/19 `blocked`, core boundary 1/1이다. authority digest `sha256:6a904af61806bc37e491771414fa764edc2b2ae6fe692079c44a3ab16d8eae23`, Portfolio 2.6 contract digest `sha256:ae7b75070bbf1467dc6b3e112f61ef08d23568b59aa5819691f81361378f4ad2`, bundle/Pack digest `sha256:59d09d1c1b8153be138db08140b8d1226492866e507d5091d158cbc7d6c0b05a`가 현재 exact lineage다. 이 승인은 로컬 Portfolio/Market Pack과 versioned calendar provider 구현 범위이며 실제 거래소 network, Model Gateway, staging 또는 출시 완료를 뜻하지 않는다.

### Portfolio replay와 Pack epoch fixed-reviewer 승인 범위

REVIEW-PORTFOLIO-REPLAY는 epoch-current ephemeral fixture에서 Portfolio 2.6의 preview·manual execution·event/webhook/schedule ingress와 same-evidence/refresh replay가 exact Pack/provider/adapter authority를 유지하고 replay compiler source/label이 `replay`/`Replay run`으로 일치함을 ACCEPT했다. REVIEW-PACK-EPOCH는 공통 `createEpochCurrentDatabase` helper가 current epoch planner의 empty 승인 경로로 DB를 `epoch_current`까지 만들고 Portfolio와 IT Trend 두 integration harness가 이를 함께 사용함을 ACCEPT했다.

`package.json`의 표준 `test:integration:packs`는 두 harness를 정확히 함께 연결한다. 이 2/2와 Portfolio replay ACCEPT는 로컬 integration 계약 증거일 뿐 live market/RSS provider, 실제 Model Gateway, staging/Pi 또는 BP-P01/P02의 `EXT`를 승인하지 않으므로 두 canonical 상태는 `부분`이다.

### 표준 unit gate

`npm run test:unit`은 plain Node, strip-types, `tsx + Cloudflare loader`의 세 호환 실행 그룹으로 나뉘며 기존 19개 test 파일을 모두 포함한다. 같은 fixed reviewer가 plain Node 10/10, strip-types 111/111, loader 33/33, 합계 154/154와 fail/skip/cancelled/todo 0을 승인했다. 이는 단위 gate의 권위 증거이며 D1 migration, integration, E2E 또는 외부 release gate를 대신하지 않는다.

### 모델 비용 관측 R2 fixed-reviewer 승인 범위

가격 권위는 2026-07-30에 조회한 공식 OpenAI pricing snapshot `https://developers.openai.com/api/docs/pricing`이며, exact `gpt-4.1-mini` Standard 입력 `$0.40 / 1M tokens`, cached 입력 `$0.10 / 1M tokens`, 출력 `$1.60 / 1M tokens`만 known 요율로 사용한다. 별도 효력일은 출처가 선언하지 않아 `effectiveDate`를 `null`로 유지한다. 새 실행은 canonical digest를 가진 `pricingRef`와 versioned `estimatorRef`를 고정하고, model/service tier/usage/ref 불일치나 부재는 비용 unknown/null로 처리한다. canonical simulator ref, exact estimator ref와 비용 0이 함께 있는 simulator usage만 N/A/0이다.

검토 연대기는 이전 REJECT를 보존한다. 최초 REJECT는 exact provider/model의 usage 부재 누락과 evaluation의 누락 비용 0 대체·unknown 평균 문제를 지적했다. R1은 operations known-only 합계와 unknown/N/A 건수, evaluation의 nullable 비용·known-only 평균·nullable drift를 구현했지만 ref·숫자 없는 status-only N/A를 허용해 다시 REJECT됐다. R2는 projection과 historical aggregate에 같은 fail-closed canonical 분류를 적용했고 focused evaluation/model-pricing 7/7, typecheck, targeted lint 통과 후 fixed-reviewer ACCEPT를 받았다.

이 ACCEPT는 로컬 모델 비용 관측 하위 단위에만 적용된다. BP-O02의 실제 모델 금융·IT staging은 외부 미검증이다. BP-O03의 Adapter observability 로컬 하위 단위는 아래 별도 R2 ACCEPT 범위이고, hard cost limit은 아래 REVIEW-O03-COST-R2 ACCEPT 범위를 따른다. live provider/model fault와 remote 검증은 여전히 미완료이므로 외부 gate와 전체 Blueprint 상태를 승격하지 않는다.

### 실행별 hard model cost limit REVIEW-O03-COST-R2 승인 범위

서버 소유 `schedio-server-model-cost-limit@1.0.0`은 실행당 `50,000` micro-USD, compiled prompt의 UTF-8 byte upper bound, 최대 output `8,000` token과 worst-case non-cached pricing 공식을 canonical digest로 결박한다. current `ModelProfileRef`는 exact `pricingRef`, `costPolicyRef`, per-request `costEnvelope`를 기존 `model_profile_json`에 함께 고정하고 intent→run→checkpoint equality와 immutable update guard를 그대로 사용한다. 따라서 schema/migration과 sealed epoch-0001/epoch-0002 자산 변경은 없다.

`processExecutionRun`과 `executeModel`의 defense-in-depth gate는 exact pinned known pricing으로 worst-case 비용을 결정적으로 계산한다. unknown pricing, legacy/forged policy, prompt-envelope mismatch와 한도 초과는 external provider fetch 및 artifact/R2 raw, proposal, publication/delivery 전에 non-retryable 실패로 닫힌다. manual retry, replay와 automatic retry는 source Run·Checkpoint의 model profile이 둘 다 존재하고 exact 동일한지를 enqueue·replay scenario write·evidence refresh 전에 별도로 검증한다. NULL 또는 legacy profile은 current runtime profile로 합성하지 않고 source run에 safe `retryPath`와 `legacy_unverified` 원인의 `model_cost_gate_blocked` append를 시도한 뒤 downstream 0으로 종료한다. observation DB 오류는 원래 실패를 바꾸지 않으며, current retry는 같은 policy/pricing/envelope를 유지하고 replay는 policy/pricing을 유지한 채 새 compiled prompt envelope만 재결박한다.

focused cost-policy/pricing과 service test는 under-budget/simulator 양성, unknown/over-limit/forged/legacy 음성, current retry/replay policy 보존을 검사한다. service 음성은 세 retry path의 source NULL/legacy에서 evidence fetch·provider/model gateway·artifact·proposal·delivery 0, path별 secret-free `legacy_unverified` observation을 고정한다. REVIEW-O03-COST-R2는 이 로컬 계약을 ACCEPT했지만 실제 Model Gateway 호출, live fault/rate-limit/stale/partial·success-masking, actual charged cost, remote staging/Pi 또는 전체 BP-O03 완료 증거는 아니므로 canonical 상태는 `외부 미검증`이다.

### Adapter observability R2 fixed-reviewer 승인 범위

서버는 EvidenceSnapshot coverage에 exact adapterRef의 id·version·implementationDigest, requirement ID와 input authority를 기록하고 caller/adapter 출력의 telemetry 주입을 제거한다. `collected`는 monotonic duration과 attempt 1을 가지며 outcome·freshness·sanitized error counts를 서버가 파생한다. `same_evidence`는 source snapshot ID가 있는 `reused`, attempt 0, duration null이라 새 시도나 latency로 계산하지 않고 `refresh_evidence`는 새 collected observation을 만든다. operations는 영속 snapshot만 exact ref별로 집계하며 legacy·malformed coverage를 unobserved로 분리하고, Today UI는 collected/reused·outcome·latency·freshness·error와 unobserved snapshot을 표시한다. 기존 coverage JSON을 사용해 SQL migration은 없다.

검토 연대기는 이전 판정을 보존한다. 최초 REJECT B1~B5는 malformed/null stored observation의 허용·crash, handler top-level telemetry의 `EvidenceItem`·fingerprint 영속, unsafe `errorCode` URL·secret 노출, typecheck 실패, adapter test의 표준 unit 등록 누락이었다. R1은 B1~B5를 수정했지만 observation identity parser가 URL형 identifier와 공백 version을 허용하고 정상 100자 version을 거절해 identity REJECT를 받았다. R2는 shared evidence identity predicates를 사용하도록 정렬했고 focused adapter 9/9, 이전 API·platform·mobile·execution-reliability 영향 검사, typecheck와 targeted lint 통과 후 fixed-reviewer ACCEPT를 받았다.

이 R2 ACCEPT는 BP-O03의 snapshot 기반 로컬 adapter 관측 하위 단위에 적용됐다. 당시 failure-before-snapshot append-only observation event는 미완료였고 아래 별도 R1에서 승인됐다. live provider fault/rate-limit/stale/partial injection, hard cost limit의 live 검증, remote staging과 Pi는 미완료이며 BP-O03 전체와 전체 Blueprint 상태는 승격하지 않는다.

### Pre-snapshot failure observation R1 fixed-reviewer 승인 범위

기존 `operation_events`와 `recordOperation`을 재사용해 migration 없이 `execution_pre_snapshot_failed` failure event를 추가한다. `preparePinnedExecution`은 manual, event/webhook, scheduled의 pinned preparation을 RunIntent·Run·EvidenceSnapshot 쓰기 전에 감싸고, `insertQueuedRun`은 pinned evidence를 재사용하지 않는 unpinned/refresh `collectExecutionContext`를 run/snapshot INSERT 전에 감싼다.

metadata는 contract version, 두 stage, trigger type, safe trigger identity, canonical scheduledFor, bounded error code·retryable과 shared 80/120 predicate를 통과한 exact adapter/version/requirement identity만 허용한다. message/details, prompt, variables, credentials, source URL과 임의 payload는 저장하지 않는다. EvidenceFabric는 같은 오류 객체에 identity를 private WeakMap으로 결박하고, wrapper는 실패당 append를 한 번 시도하며 성공에는 event를 만들지 않는다. operation append나 sync/async failure logger가 실패해도 최초 오류 객체와 code/status/retryable/details를 보존한다.

최초 fixed-reviewer REJECT의 두 blocker는 safe evidence identity 경계가 shared 80자 ID/120자 version predicate와 exact 정렬되지 않은 점과, observation write failure callback이 실패할 때 원래 실행 오류를 대체할 수 있던 점이었다. R1은 shared predicate와 이중 오류 격리를 적용했고 관련 53/53, typecheck, targeted lint와 diff check 통과 후 로컬 단위를 ACCEPT했다.

이 exact-once는 로컬 observed boundary에서 실패당 한 번의 append 시도를 보장하는 계약이다. operation DB 자체가 장애면 event 영속은 best-effort이며 안전한 write-failure 로그만 남기고 원래 실행 오류를 유지한다. live provider/model fault·rate-limit·stale·partial·success-masking 주입, hard cost limit의 live 검증, remote staging과 Pi는 미검증이므로 BP-O03은 `외부 미검증`이다.

### BP-U10 occurrence polling fixed-reviewer 승인 범위

로컬 occurrence dashboard는 visible 상태에서 15초 polling을 수행하고 실제 실패를 30초, 60초, 120초까지 bounded backoff한다. `applied`는 15초로 초기화하고 stale request의 `superseded`는 backoff에 neutral하다. hidden 상태에는 timer가 없고 visibility 복귀와 online recovery는 backoff를 초기화한 immediate refresh를 요청하되 진행 중 요청 뒤 한 번으로 coalesce한다. singleflight, stop 후 무재예약과 latest-request gate의 stale 응답 차단도 유지한다.

background non-auth 실패는 마지막 성공 dashboard를 보존하고 retrying 상태를 표시하지만 401/403 auth 실패는 fail closed한다. adapter metrics의 실패·stale 결과는 occurrence dashboard 적용과 격리된다. fixed reviewer는 관련 31/31, typecheck와 targeted lint 통과 후 BP-U10 로컬 하위 단위를 ACCEPT했다. 저장 계약이나 SQL migration 변경은 없다.

실제 scheduled occurrence의 UI 상태 전이를 검증하는 E2E는 실행하지 않았고 live scheduler/Pi와 외부 gate도 이 승인 범위가 아니다. 이 BP-U10 승인 시점에는 BP-U02와 BP-O05가 `부분`이었고, BP-O05만 아래 R2에서 별도 로컬 승인됐다. BP-U02, 외부 gate와 전체 Blueprint 상태는 승격하지 않는다.

### BP-U08 failed-run exact evidence fixed-reviewer 승인 범위

성공 결과의 source block은 서버가 고정 EvidenceSnapshot에서 투영한 source·publisher·publishedAt을 기존 artifact renderer로 표시한다. 새 `GET /api/runs/:id/evidence`는 같은 소유권 경계에서 요청한 exact run의 Checkpoint, 선택적 RunIntent, EvidenceSnapshot, DomainDefinitionVersion, Pack과 quality-policy를 재검증하고 artifact 존재 여부와 무관하게 반환한다. 성공 응답은 private no-store이고, evidence 계보가 전혀 없으면 404, incomplete·swapped·forged lineage이면 409로 fail closed하며 다른 run의 근거로 대체하지 않는다.

제품 근거 탭은 run-keyed 요청과 stale 응답 차단을 사용하고 loading, not-found, integrity-error, transient error/retry를 구분한다. verified payload는 source·publisher·published/captured time·freshness·fetch status, requirement별 missing·failed·stale·unknown·adapter-mismatch, exact adapter와 snapshot/checkpoint/intent/domain/pack/policy identity를 표시한다. fixed reviewer는 focused 9/9 + 12/12 + 2/2, typecheck와 targeted lint 통과 후 BP-U08 로컬 evidence read/UI 계약을 ACCEPT했다. 저장 구조를 바꾸지 않아 SQL migration은 없다.

이 승인은 simulator/source-contract의 로컬 범위다. 실제 integration/E2E, fresh D1, live provider/model, remote staging/Pi를 승인하지 않았고 이 승인 시점에는 migration epoch도 아직 구현되지 않았다. 당시 BP-U07과 BP-O05는 `부분`이었고 아래의 별도 fixed-review 뒤 각각 로컬 범위만 승인됐다. BP-U02의 `부분` 상태, 전체 Blueprint·외부 gate는 승격하지 않는다.

### BP-U07 historical page-2 exact artifact fixed-reviewer 승인 범위

workspace의 첫 20개 run과 전역 Reports 진입에 이어 owned `GET /api/automations/:id/runs`가 전체 이력으로 이어지는 keyset page를 제공한다. 정렬은 `createdAt DESC, id DESC`, limit은 기본 20과 canonical decimal 1~50이며 malformed·empty·duplicate cursor/limit은 400으로 거절한다. 서버가 발급하는 opaque `run1.` v1 cursor는 `(createdAt,id)` composite boundary라 duplicate timestamp와 concurrent newer insert에도 안정적이고 source run/artifact 삭제 뒤에도 유효하다. strict canonical ISO legacy cursor는 timestamp-only라 같은 시각 sibling을 건너뛸 수 있는 읽기 호환 한계가 있으며 서버는 v1만 새로 발급한다.

page는 artifact 본문이나 raw 없이 선택적 `artifactId` marker만 반환한다. UI는 opaque cursor, singleflight와 stale/unmount/automation guard, ID dedupe, repeated-cursor 차단과 retry 상태를 유지한다. page-2 성공 행을 선택하면 exact run의 artifact만 조회하고 404·오류를 최신 결과로 대체하지 않는다. raw는 사용자가 고급 disclosure를 연 뒤 별도 요청하며, verified provenance는 당시 data time, trigger, Prompt·Memory·Evidence, Domain/Pack/report-schema를 표시한다.

fixed reviewer는 관련 40/40과 adversarial cursor/history matrix, typecheck, targeted lint, core boundary와 diff check를 확인해 BP-U07 로컬 report-history 단위를 ACCEPT했다. SQL migration은 없다. 실제 browser E2E, integration, fresh D1, live provider/model, remote staging/Pi는 실행·승인하지 않았고 이 시점에는 migration epoch도 아직 구현되지 않았다. 당시 BP-O05 `부분`은 아래 R2에서 별도 승격됐지만 BP-U02는 `부분`을 유지한다.

### Webhook pre-send claim fixed-reviewer 승인 범위

기존 `delivery_attempts`와 unique idempotency index를 재사용해 같은 target/run/attempt의 `pending` row를 outbound fetch 전에 claim한다. 실제 insert 승자만 webhook을 보내며 `x-schedio-delivery-id`도 같은 key를 사용한다. finalization은 그 row의 ID, target, run, `pending` 상태, attempt와 idempotency key를 모두 확인하는 CAS다. 저장 구조 변경이나 SQL migration은 없다. fixed reviewer는 동시 경쟁·기존 상태 중복 억제·HTTP/timeout 상태·source ordering·exact CAS와 기존 영향을 합친 15/15, typecheck, targeted lint와 diff check 통과 후 이 로컬 하위 단위를 ACCEPT했다.

이 승인은 local pre-send 경쟁에서 같은 attempt의 side effect를 하나로 제한하는 계약이다. claim 뒤 중단 또는 receiver 처리 뒤 finalize 실패로 남은 `pending`을 회수하는 lease·reaper·reconcile은 없고, timeout은 원격 미처리를 증명하지 않는다. 다음 attempt는 다른 idempotency key이므로 remote exactly-once도 보장하지 않으며 live webhook fault/recovery는 검증하지 않았다. 이 시점에는 in-app discovery가 남아 BP-O05가 `부분`이었고, 아래 R2가 로컬 API/UI/TEST 범위만 별도 승인했다. webhook 한계와 전체 Blueprint·release gate nonclaim은 유지한다.

### BP-O05 in-app report discovery R2 fixed-reviewer 승인 범위

최초 O05 review의 세 REJECT는 previous-only session dedupe가 사라졌다 돌아온 artifact를 재알림할 수 있던 점, exact artifact identity를 검증하기 전에 unread를 지울 수 있던 점, 같은 count의 연속 batch가 동일한 `aria-live` text를 만들던 점이었다. R1은 session seen 보존, 기본 no-raw artifact 응답의 automation/run/artifact와 request-sequence 검증 뒤 unread 제거, monotonic announcement sequence로 이 세 항목을 수정했다.

정식 R1 재감사는 그 뒤 새로 확인한 세 blocker를 REJECT했다. single seen 집합을 scope switch마다 clear/reseed해 이미 방문한 scope의 기억을 잃는 문제, fresh occurrence와 artifact ID까지 포함하는 automation/occurrence/run/artifact 4-ID chain 누락, 첫 page 밖 run의 exact `runDetail` 실패에 inline retry가 없는 문제였다. R2는 range별 seen `Map`을 두고 모든 scope switch에서 현재 visible artifact를 무음 seed하되 이전 scope별 ID를 보존한다. 다른 scope에 있는 동안 새로 visible이 된 ID도 복귀 switch payload에서는 알리지 않는다. 전역 10,000개 상한은 ID를 퇴출하지 않고, 한 번 포화되면 보존된 ID를 유지한 채 discovery 전체를 fail quiet한다. 또한 fresh 4-ID occurrence 재검증, exact artifact 성공 뒤 unread 제거, page 밖 run detail과 artifact의 명시적 retry·latest fallback 차단을 완결했다.

앞 절의 webhook pre-send claim·exact CAS를 포함해 fixed reviewer는 최초 REJECT의 R1 수정과 정식 R1 재감사 blocker를 닫은 R2, report/history/mobile/delivery 영향 66/66, typecheck, targeted lint와 diff check를 확인하고 canonical BP-O05 로컬 API/UI/TEST를 `충족`으로 승인했다. 새 API·table·migration은 없다. session persistence, 실제 scheduled browser E2E, live webhook, remote exactly-once, orphan pending 복구, Pi·remote staging·물리 기기는 승인하지 않았고 이 시점에는 migration epoch도 아직 구현되지 않았다. 이 BP-O05 판정 자체는 BP-U02와 다른 항목, 전체 Blueprint·release gate를 승격하지 않았고 BP-U02는 아래 R1에서 별도 승인됐다.

### BP-U02 occurrence shell R1 fixed-reviewer 승인 범위

최초 fixed-reviewer REJECT의 B1은 non-expected pre-run/no-run occurrence가 명시적인 실행 없음으로 고정되지 않아 unrelated latest run과 그 artifact/evidence/raw를 가져오거나 표시할 수 있던 점이었다. B2는 Today와 Reports가 range·적용 occurrence를 충분히 분리하지 않아 switch/loading/failure 동안 이전 범위가 남고, Reports 복원·Today day transition·polling target이 어긋나며 O05 observe가 stale/cross-range payload를 볼 수 있던 점이었다.

R1은 run 없는 non-expected occurrence를 explicit `none`으로 투영하고 result/evidence를 명시적 empty 상태로 먼저 렌더해 unrelated latest run/artifact/evidence/raw fetch·표시를 0으로 만든다. expected occurrence와 proposal/memory 진입의 기존 default는 유지한다. Today와 Reports는 독립 range를 보존하며 switch 즉시 이전 occurrence를 숨기고 loading/failure에도 되살리지 않는다. Reports는 선택 range를 복원하고 Today는 viewer local-day 전환을 다시 계산하며 polling은 active range를 사용한다. latest request, active requested range, response payload range를 O05 discovery observe와 dashboard commit보다 먼저 검증해 stale/cross-range 적용을 차단한다.

fixed reviewer는 원 B1/B2와 관련 영향을 합친 53/53 + component 2/2 + contract 14/14, typecheck, targeted lint와 diff check를 확인해 canonical BP-U02를 로컬 T/API/UI/TEST `충족`으로 승인했다. 새 API·table·migration은 없다. 실제 browser E2E, integration, build, fresh D1, 실제 scheduler/Pi, remote staging과 live provider/model은 실행·승인하지 않았고 이 승인 시점에는 migration epoch도 아직 구현되지 않았다. 앞 절의 U02 `부분` 문구는 각 독립 승인 당시의 연대기이며 이 R1이 O05·U10 등 다른 항목의 승인 범위나 nonclaim을 넓히지 않는다.

### BP-C04/E10 historical publication-policy restore R1 fixed-reviewer 승인 범위

최초 구현은 historical policy가 없을 때 저장 digest/evaluator identity 존재를 truthiness로 판정해 빈 문자열을 부재로 오인하고 legacy default를 허용할 수 있어 REJECT됐다. R1은 policy·digest·evaluator의 raw `null`/`undefined`만 부재로 취급한다. exact custom policy는 재계산 digest/evaluator와 저장 identity가 모두 일치해야 하고 설치된 exact Domain Pack publication pipeline도 restore preview 전에 검증한다. 세 값이 모두 실제 nullish인 진짜 legacy 행만 default compatibility read를 사용하며, 빈 문자열·공백·한쪽만 있는 identity·그 밖의 partial/mismatch는 write 이전에 fail closed한다.

이 변경은 preview → 영속 pending proposal → 명시적 승인 → append-only event/snapshot 흐름을 유지하며 API endpoint/schema, table, migration 또는 core 업무 도메인 분기를 추가하지 않았다. fixed reviewer는 5/5 + 3/3 + 10/10 + 22/22, typecheck, targeted lint와 diff check를 확인해 restore 하위 단위를 ACCEPT했다.

이 restore R1 승인 시점에는 current DB guard와 fresh epoch가 없어 BP-C04/E10이 `부분`이었다. `1101_publication_pipeline_lineage.sql`은 structured pipeline ref와 current validator/policy/Pack/DomainDefinition의 canonical TEXT, materialized Run·EvidenceSnapshot·Checkpoint parent parity를 고정하지만 caller가 evaluator ref와 identity를 함께 재계산하는 공격에는 독립 authority가 없었다. `epoch-0002/1200_domain_publication_evaluator_authority.sql`은 installed Pack registry에서 서버가 만든 exact nullable evaluator authority를 immutable DomainDefinitionVersion에 저장하고 current RunIntent evaluator ref를 그 authority와 비교한다. historical authority NULL은 backfill 없이 `legacy_unverified`로만 읽는다. REVIEW-1101-EVALUATOR-R1은 reviewer probe와 epoch-0002 manifest·baseline·prior-current planner 수렴을 ACCEPT했으므로 BP-C04/E09/E10의 현재 canonical 상태는 `충족`이다. live provider/model EXT와 실제 DB별 cutover는 이 판정에 포함하지 않는다.

### BP-E12 schema-driven domainData renderer R1 fixed-reviewer 승인 범위

최초 구현은 selected run의 exact no-raw artifact가 제공하는 `domainData`와 pinned `reportSchema`를 함께 렌더링했지만 malformed schema의 `title: 42`가 throw해 fallback까지 도달하지 못해 REJECT됐다. R1은 schema/ref graph를 bounded shape 검사와 예외 경계 안에서 해석한다. malformed·unsupported graph는 no-throw `invalid_fallback`과 warning을 가진 제한된 generic 보기로 전환하고, valid local refs는 schema-driven label·순서를 그대로 보존한다.

UI는 같은 selected run의 `ready` artifact payload 안에 있는 data/schema만 원자적으로 사용한다. cross-run, current envelope 무결성 불일치와 non-ready 상태에는 stale/current/latest 결과로 fallback하지 않는다. true legacy envelope는 현재 schema로 재검증하지 않고 bounded `legacy_unverified` generic 보기로 표시한다. XSS-safe text, depth/node/collection/text bounds, mobile single-column과 keyboard-focusable region도 검증 범위다.

fixed reviewer는 26-case adversarial matrix + focused 53/53 + core/API 10/10, typecheck, targeted lint와 diff check를 확인해 canonical BP-E12의 로컬 T/API/UI/TEST를 `충족`으로 승인했다. 새 API 계약, DB table, migration, core 업무 도메인 분기 또는 BP-U04 변경은 없다. integration·browser E2E·build·fresh D1·live provider/model·Pi·remote staging·physical device는 nonclaim이며 BP-U07/U08/O05를 포함한 다른 상태와 과거 연대기는 변경하지 않는다.

### BP-U04 automation detail·schedule preview R2 fixed-reviewer 승인 범위

상세 화면은 overview를 결과에 병합한 `개요·최신 결과 → 일정 → 프롬프트 → 메모리 → 리포트·실행 이력 → 근거 → 고급` 일곱 탭을 정확한 순서로 제공한다. 일정은 next-run timeline과 owner/workspace read-only preview를 거쳐 같은 server-normalized draft를 명시적으로 저장하며 edit·late response를 무효화한다. 메모리는 human current·quick action, pending proposal, audit, raw JSON, Domain Studio 순서를 사용한다.

연대기를 보존한다. 최초 U04 audit blocker를 닫은 구현 뒤 R1 review는 preview/save 계산 경계 drift와 동시 max-20 race를 REJECT했다. R1은 current-time projection, canonical draft digest, operation/enabled와 update trigger ID/revision guard를 write 전에 검증하고, schedule count 조건부 INSERT와 exact trigger/active-version에 결박된 version INSERT를 같은 batch에 두었다. R1 재검토는 guarded 경로가 legacy ownership claim write를 간접 수행할 수 있어 다시 REJECT했고, R2는 guard validation 전 ownership을 SELECT-only 경계로 분리해 unowned·malformed·stale 요청을 zero-write로 닫았다. UI는 stale/conflict에서 preview 무효화와 local/parent refresh를 제공하고 no-op 저장을 만들지 않는다.

fixed reviewer는 R2 영향 92/92 + component 6 + compiler 14, typecheck, targeted lint와 diff check를 확인해 canonical BP-U04의 로컬 T/API/UI/TEST를 `충족`으로 승인했다. guard는 서명되거나 위조 불가능한 승인 토큰이 아니며 guard 없는 direct API 호환은 유지된다. 새 DB table, migration, core 업무 도메인 분기는 없다. full integration·browser E2E·build·fresh D1·real Cloudflare·live/Pi/remote/physical gate와 다른 canonical 상태·연대기는 변경하지 않는다.

### BP-E08 citation denominator integrity fixed-reviewer 승인 범위

결과 summary는 citation을 `measured`, `not_applicable`, `legacy_numeric`으로 구분하고 coverage를 nullable로 유지한다. claim 0건은 `not_applicable`·`null`·0/0이며 UI는 “검증할 claim 없음”으로 표시한다. Evaluation fixture JSON은 state, coverage, claim count와 cited claim count를 함께 보존하고 aggregate는 유효한 `measured` 관측만 평균 분모에 포함한다. measured/N/A/legacy/invalid 관측 건수를 명시적으로 반환하며 measured 관측이 없으면 aggregate citation coverage와 baseline drift는 `null`이다. 과거의 state 없는 bounded numeric과 malformed observation은 현재 측정값에 섞지 않는다.

current summary read adapter는 legal state, finite `[0,1]` coverage, nonnegative integer counts, cited≤claim과 measured ratio를 검증한다. `not_applicable`은 정확한 null·0/0만 허용하며 malformed current summary는 usable current 수치로 표시하지 않는다. bounded historical numeric만 `legacy_numeric`으로 읽고 UI는 “claim 수 미보존”을 명시해 가짜 0/0을 만들지 않는다. current result schema와 direct integrity 경계는 duplicate claim ID를 거절하고, stale 목록은 cited 또는 selected evidence만 포함해 사용되지 않은 stale snapshot item을 제외한다. exact source projection은 유지된다.

fixed reviewer는 focused pure 23/23, component 7/7, filtered platform/publication 2/2, typecheck, targeted lint와 diff check를 확인해 canonical BP-E08의 로컬 T/API/UI/TEST를 `충족`으로 승인했다. 전체 unit, integration, browser E2E, build, fresh D1과 live provider/model/Pi·remote staging은 실행·승인하지 않았다. 이 승인은 minimum-claim 게시 규칙이나 stale 일괄 차단을 추가하지 않고 BP-E07의 cited source와 pinned allowed-stale policy 결박을 완료로 보지 않는다. DB table·migration·core 업무 도메인 분기와 다른 canonical 상태는 변경하지 않는다.

### BP-S07 strict scheduler control-plane fixed-reviewer ACCEPT

Cloudflare scheduled handler와 self-host tick endpoint는 같은 `observedSchedulerTick` 및 canonical `dispatchDueAutomations` runtime을 사용한다. 공용 internal endpoint의 localhost 개발 호환성은 바꾸지 않고 tick·heartbeat만 설정된 secret과 raw header의 exact match를 요구하도록 격리했으며 비교 전에 trim하지 않는다. self-host driver는 요청한 canonical `scheduledAt`, 고정 runtime/driver identity, success outcome과 양쪽의 동일한 bounded counts가 응답 observation에 결속될 때만 성공한다.

tick당 append-only observation 시도는 하나다. 실행 오류 뒤 draft 생성·시각 검증·observation write 중 어느 오류가 겹쳐도 원 실행 오류를 보존하고 bounded code만 secret-free 구조화 로그에 남기며, 성공 실행의 관측 경계가 실패하면 호출도 실패한다. 최초 fixed review의 trim 동등성·clock rollback error masking REJECT를 R1에서 닫았고 기존 0021~0023 저장소를 재사용해 migration은 추가하지 않았다. fixed reviewer는 scheduler 16/16, occurrence idempotency 5/5, typecheck, targeted lint와 diff check를 확인해 BP-S07의 로컬 T/API/TEST를 `충족`으로 승인했다. 실제 Pi 설치·활성화·장시간 wall-clock heartbeat·실제 예정 occurrence·원격 D1/R2는 BP-O04 외부 미검증이며 S07 로컬 자산 완료와 혼동하지 않는다.

### BP-U01/U09 전역 IA·모바일 shell fixed-reviewer 승인 범위

전역 제품 내비게이션은 정확한 `오늘 → 리포트 → 자동화 → 승인·주의 작업` 표시명과 stable 내부 ID를 사용하고 ArrowLeft/Right·Home·End keyboard 이동을 보존한다. replay, webhook/event trigger, delivery와 evaluation은 자동화 상세의 `고급`에만 있다. 모바일은 같은 네 영역을 safe-area fixed bottom nav로 표시하고 current/next/latest/signal, approval/attention·new-report badge, persistent quick memory action과 accessible proposal/approval bottom sheet를 제공한다. focus trap·Escape·background inert·return focus, 최소 44px target과 overflow containment도 정적 계약에 포함된다.

fixed reviewer는 focused mobile contract 16/16, targeted lint와 diff check를 확인해 BP-U01 로컬 UI/TEST와 BP-U09 로컬 코드+정적 UI/TEST를 `충족`으로 승인했다. 실제 browser E2E는 재실행하지 않았으므로 axe, rendered fixed placement·horizontal overflow·focus loop·touch target, physical device, integration, build, fresh D1, staging, Pi와 live 환경은 nonclaim이다. API 계약, DB·migration, core 업무 분기와 다른 canonical 상태는 변경하지 않았다.

### BP-P02 trusted IT Trend Pack R1 fixed-reviewer 로컬 승인 범위

최초 로컬 후보는 고정 HTTPS feed catalog와 bounded RSS adapter, canonical URL·mirror dedupe, 결정적 Top 5, freshness, 이전 exact Pack artifact 비교와 declarative report/UI를 제공하고 IT unit 9/9를 통과했다. fixed reviewer는 성공 EvidenceItem의 publisher를 Pack 식별자로 덮어쓴 문제와 evaluator가 candidate·report publisher/publishedAt을 EvidenceItem에 결속하지 않아 domainData/source가 갈라질 수 있던 문제를 REJECT했다.

R1은 성공 item마다 fixed catalog의 실제 feed publisher를 보존하며 caller 변수·RSS author를 권위로 사용하지 않는다. adapter trust는 exact `adapterRef`·`trustTier`에 남는다. evaluator는 candidate/Evidence/domainData/source의 publisher·publishedAt·contentHash·sourceRef를 exact 결속하고 위조를 차단한다. fixed reviewer는 multi-feed와 source projection·위조 matrix를 포함한 IT unit 10/10, typecheck, targeted lint와 diff check를 확인해 로컬 T/API/UI/TEST를 ACCEPT했다. DB·migration·core 업무 분기는 없다.

BP-P02는 EXT를 포함하므로 canonical `부분`을 유지한다. 로컬 forced partial-feed는 성공 Top 5와 failed-feed item을 함께 보존하고 observation `partial`, quality/publication `data_insufficient`로 끝나는 계약까지 승인됐다. live RSS, 실제 애플리케이션 Model Gateway, live fault/rate-limit/stale/partial·success-masking 주입, integration·browser E2E, remote staging·Pi는 실행·승인하지 않았다.

### BP-E07 server-owned source provenance fixed-reviewer 승인 범위

current model source는 `id`, exact `evidenceId`, 표시 `title`만 제출한다. 서버는 run에 고정된 EvidenceSnapshot item에서 URL·publisher·publishedAt·capturedAt·freshness·fetch status·trust·source/ref·requirement·content hash를 투영한다. duplicate source/evidence ID, unknown·unavailable evidence, claim-source 누락과 허용되지 않거나 pinned 값과 다른 provenance는 artifact 저장 전에 fail closed한다.

실행 순서는 source projection→동일 structured result의 trusted publication evaluation→artifact persistence다. projection 실패는 structured source persistence를 막고, publication `blocked`는 결정과 projection을 가진 `review_required` artifact로 persist될 수 있지만 `succeeded` 또는 정상 게시로 취급되지 않는다. current envelope UI는 verified source와 evidence ID를 표시하고, historical 1.0/versionless source는 row rewrite나 current snapshot 재검증 없이 `legacy_unverified`로만 읽어 “과거 source · 미검증”을 명시한다. fixed reviewer는 focused 17/17과 duplicate source ID·duplicate selected evidenceId 직접 probe 2개를 확인해 BP-E07 로컬 T/API/UI/TEST를 `충족`으로 승인했다. ordering과 current/legacy historical read는 static source inspection으로 확인했다. DB·migration·core 업무 분기는 없다.

이 승인은 stale 허용·threshold를 정하지 않으며 해당 policy 결박은 BP-E09다. publisher 문자열의 실제 세계 진위는 BP-E03/provider·adapter 권위이고, 서비스 경계를 우회한 privileged direct DB INSERT·tamper도 범위 밖이다. live provider/model, integration·browser E2E, fresh D1, remote staging·Pi는 실행·승인하지 않았다.

### BP-U03 6단계 생성·Pack schedule template fixed-reviewer 승인 범위

생성 UI의 실제 DOM·legend·rail은 `목적·도메인 템플릿 → 프롬프트·리포트 → 복수 일정 → 초기 메모리 → 데이터·근거 확인 → 최종 미리보기`의 여섯 단계를 같은 순서로 제공한다. 마지막 단계는 서버가 정규화한 trigger별 next run·compiled prompt·실행 변수, data/evidence/publication 계약과 초기 MemorySnapshot을 함께 표시한다. 저장은 기존 compiler preview freshness, normalized input fingerprint와 서버 재컴파일 parity를 그대로 사용하며 편집은 이전 preview를 무효화한다.

optional `DomainPackDescriptor.scheduleTemplates`는 생성 suggestion metadata다. registry는 1~12개 template과 각 1~20개 generic `ScheduleTriggerInput`, bounded id/version·exact JSON shape·중복·time/timezone·context를 검증하고 canonical `templateDigest`를 계산해 깊게 frozen한 내부 snapshot과 detached public descriptor를 제공한다. Portfolio와 IT Pack이 자기 template을 선언하며 core/UI에는 Pack ID나 업무 의미 분기가 없다. UI는 선택 결과를 `structuredClone`한 generic schedule draft로만 적용하고 편집·추가·삭제 시 template 선택과 preview를 무효화한다. template ID/version/digest는 save/runtime 권위나 trusted Pack implementation digest에 들어가지 않는다.

fixed reviewer는 focused 3/3 + 기존 compiler-preview 5/5, worker typecheck, targeted lint와 diff check를 확인해 canonical BP-U03의 로컬 T/API/UI/TEST를 `충족`으로 승인했다. 새 endpoint, DB table, migration, trusted authority 재발급은 없다. `/api/domain-packs`의 optional field는 하위 호환 discovery 확장이다. browser E2E·axe·실제 keyboard/mobile interaction, integration·build·full test·fresh D1·live provider/model/scheduler·staging·Pi는 실행·승인하지 않았고 다른 canonical 상태·전체 Blueprint·release gate는 변경하지 않는다.

### BP-E06 Prompt Compiler v3.1 exact contract fixed-reviewer 승인 범위

`schedio-prompt-compiler-v3.1`은 safety/provenance → PromptVersion → Domain/Pack → Memory DATA → Evidence DATA → Trigger DATA → previous-run DATA → ResultEnvelope/report의 정확한 8-block 순서를 사용한다. 첫 block과 마지막 report/reminder는 source evidenceId, 서버 provenance, citation·schema·risk/publication 규칙을 사용자·domain·DATA가 제거하거나 대체하지 못하게 한다. 사용자·output·domain 줄은 `USER>`·`OUTPUT>`·`DOMAIN>`으로 quote하고 나머지 payload는 명령이 아닌 canonical `DATA_JSON`으로 격리한다. Evidence DATA는 exact adapter id/version/implementationDigest와 provenance 상태를 포함한다.

serializer는 getter를 실행하지 않고 safe JSON graph만 detached snapshot으로 받아 Unicode code-point key order의 결정적 bytes를 만든다. accessor, unsafe graph·property, symbol, non-JSON, cycle, invalid Unicode와 depth/node/item/key/string/byte budget 위반은 fail closed한다. create preview의 unavailable placeholder를 가진 base contract/fingerprint는 runtime에서 exact Prompt·Memory·Evidence·trigger IDs, scheduledFor·label·context와 previous artifact를 가진 resolved contract/fingerprint 및 derivation으로 이어진다. compiled bytes, compiler identity와 이 lineage는 RunIntent/Run/Checkpoint에 고정되고 consume 전에 재검증된다.

fixed reviewer는 focused compiler 14/14 + preview 계약 5/5와 scoped diff check를 확인해 canonical BP-E06의 로컬 T/API/TEST를 `충족`으로 승인했다. legacy v2/v3 저장 bytes의 compatibility read/replay와 별도 replay override JSON은 current v3.1 exact input·8-block·resolved derivation 보증이 아니다. 새 endpoint, DB table, migration과 core 업무 분기는 없다. integration·build·browser E2E·fresh D1·live provider/model·staging·Pi는 실행·승인하지 않았고 다른 canonical 상태·전체 Blueprint·release gate는 변경하지 않는다.

### BP-C07 immutable artifact provenance R2 fixed-reviewer 승인 범위

exact artifact read는 selected run의 checkpoint와 trigger definition/version·scheduledFor·label·context, PromptVersion, MemorySnapshot, EvidenceSnapshot, compiler base/resolved/derivation fingerprint·identity와 publication pipeline/policy/decision을 다시 결속한다. current lineage의 checkpoint/run/trigger/compiler/compiled bytes 불일치와 partial 또는 all-absent compiler lineage는 409로 fail closed하며 다른 최신 artifact로 대체하지 않는다. all-absent compiler 호환은 `legacy_unverified` artifact에서만 허용되고 `verified`와 `compilerLineage unavailable`은 공존할 수 없다.

success와 data-insufficient artifact는 같은 bounded provenance panel을 사용한다. replay는 execution source와 compiler trigger label을 모두 `replay` 의미로 맞춘다. fixed reviewer는 API/history 21/21, compiler/UI 23/23, result 17/17, canonical compiler-lineage integration 1/1, v2/v3 current-reject·legacy-allow probe, typecheck·lint·diff를 확인해 BP-C07을 `충족`으로 승인했다. privileged direct INSERT/DELETE, 실제 fresh D1과 외부 gate는 별도이며 이 C07 승인 시점에는 migration epoch가 아직 구현되지 않았다.

### BP-E05 fail-closed publication R1 fixed-reviewer 승인 범위

generic schema/citation/선언형 risk evaluator 뒤 exact trusted Pack evaluator가 실행되며 더 약한 결과로 낮출 수 없다. IT Trend는 다른 feed로 Top 5를 채워도 실패 feed item을 버리지 않고 observation `partial`, quality/publication `data_insufficient`로 보존한다. execution과 delivery는 persisted run `status=succeeded`와 exact stored `publicationDecision.outcome=pass`가 모두 맞을 때만 proposal·delivery side effect를 허용한다. decision이 없거나 unknown인 legacy summary, review-required, blocked와 data-insufficient는 fail closed한다.

fixed reviewer는 forced partial-feed direct probe와 E05 focused 47/47, core boundary, typecheck·lint·diff를 확인해 로컬 T/API/TEST를 승인했다. canonical BP-E05는 실제 live provider/model negative staging을 요구하는 EXT가 남아 `부분`이다.

### BP-E03 EvidenceItem provenance R1 fixed-reviewer 승인 범위

기존 built-in v1 registration, output schema, handler와 실행 의미는 수정하지 않았다. 대신 registration이 immutable reviewed source authority와 loader-independent published canonical implementation digest, 검토된 historical compatible whole-digest alias를 가진다. handler·config validator·dependency별 native/tsx source digest와 whole implementation identity가 authority에 맞아야 등록되며, 새 exact ref는 두 loader에서 같은 canonical digest를 발급한다. 과거 native alias가 RunIntent/checkpoint에 고정돼 있으면 compatible authority를 검증한 뒤 그 exact ref를 새 값으로 바꾸지 않고 EvidenceItem·coverage에 그대로 보존한다. 위조 digest, 미검토 source mutation과 authority 변경은 fail closed한다. 검토되지 않은 제3 loader serialization은 새 신뢰 alias가 아니라 등록 실패다.

current `runtime_variables@...-v2`와 `public_http@...-v2`는 `publisher`와 `publishedAt`을 항상 명시하되 값이 없으면 `null`을 쓴다. runtime variable의 null은 publication metadata N/A이고 public HTTP의 null은 원 발행 metadata unavailable이다. `sourceType`을 artifact/source projection까지 보존하고 UI가 “해당 없음”과 “정보 없음”을 구분하므로 임의의 `user/runtime` 또는 URL hostname을 publisher로 만들지 않는다. 설정으로 제공된 HTTP publisher와 유효한 원본 `Last-Modified`, Portfolio provider와 IT RSS fixed catalog의 실제 publisher·publishedAt은 그대로 보존한다. successful item은 exact adapter ref, requirement query, sourceRef, capturedAt, contentHash, trust tier, freshness와 fetch status를 가지고, current failed/missing item은 bounded stable errorCode가 필수다.

HTTP v2는 기존 credential·임의 port·literal private IPv4/IPv6·manual redirect·12초 timeout 경계를 유지한다. 응답 body는 `Response.text()`로 먼저 전부 할당하지 않고 byte-counted stream으로 읽으며 content-length가 없거나 부정확해도 256 KiB를 넘는 chunk에서 reader를 즉시 cancel하고 명시적 failure item으로 수렴한다. 저장은 기존 EvidenceSnapshot JSON과 immutable RunIntent/Checkpoint equality를 사용한다. current authoring은 v2 exact version을 고정하지만 version이 없는 기존 active definition은 최초 legacy default v1로 계속 해석하고, same-evidence replay는 snapshot bytes와 exact historical ref를 보존한다. 새 DB table·migration이나 core 업무 도메인 분기는 없다.

최초 감사에서 synthetic publisher, nullable publication 의미 부재, body 전체 선할당과 loader별 `Function#toString` digest drift가 확인됐다. R1은 v2 provenance·streaming 계약과 reviewed canonical/alias authority를 함께 적용했다. fixed reviewer는 native provenance 6/6, tsx provenance 6/6, narrow platform+result 39/39, typecheck, targeted lint와 diff check를 확인해 canonical BP-E03의 로컬 T/API/UI/TEST를 `충족`으로 ACCEPT했다.

이 승인은 DNS resolution/rebinding 차단, 검토되지 않은 제3 loader source serialization, live provider/model, integration·browser E2E·build, fresh D1, remote staging·Pi 또는 publisher 문자열의 실제 세계 진위를 보증하지 않는다. 제3 loader는 미검토 variant로 fail closed한다. 실제 publisher 권위는 trusted provider/Pack 경계와 외부 검증 대상이며 BP-E02와 다른 canonical 상태·전체 Blueprint·release gate는 변경하지 않는다.

### BP-C01 PromptVersion application CAS R1 fixed-reviewer 승인 범위

PromptVersion append는 exact owner/workspace/revision/active prompt와 exact prior row가 맞을 때만 vNext를 INSERT한다. active pointer·revision 변경은 삽입된 exact vNext/previous identity에, 감사 INSERT는 변경된 active pointer/revision에 조건부로 묶인다. 같은 owner의 precheck 이후 stale/race에서 세 batch 변화는 `0/0/0`이고 API는 `VERSION_CONFLICT` 409를 반환하므로 고아 버전 없이 같은 vNext 재시도가 가능하다. 다른 owner/workspace의 API 요청은 batch 전에 ownership 검사에서 `AUTOMATION_NOT_FOUND` 404로 끝난다. 별도 direct SQL guard probe의 cross-owner 입력도 `0/0/0`이지만 이것은 cross-owner API가 409라는 뜻이 아니다. 성공은 exact previous/current/audit를 만든다.

UI history는 historical instruction과 outputInstruction, changeReason, creator와 timestamp를 읽을 수 있으며 restore-as-new 계약을 유지한다. 새 intent는 생성 시점의 active prompt를 고정하고 이미 queued인 intent는 저장된 과거 prompt ID·compiled bytes로 materialize한다. fixed reviewer는 focused 5/5, typecheck, targeted lint와 diff check를 확인해 이 no-migration application 하위 단위를 ACCEPT했다.

이 application R1 승인 시점에는 DB-level immutability가 없어 BP-C01이 `부분`이었다. 현재 epoch `1100_prompt_version_governance.sql`은 모든 PromptVersion UPDATE와 무허가 DELETE를 거절하고 exact owner/workspace/revision/name digest의 approved erasure authorization만 DELETE를 통과시킨다. authorization은 append-only이고 한 번만 consumed로 전이하며, permanent lifecycle은 server preview guard 뒤 authorization·operation event·history delete·consume·automation delete를 한 D1 batch에 묶는다. runtime legacy claim은 PromptVersion creator를 더 이상 UPDATE하지 않는다. governance/erasure/CAS test 계약으로 DB·lifecycle 경계가 닫혀 현재 BP-C01은 로컬 `충족`이다.

### migration epoch-0001 봉인·epoch-0002 current와 실제 cutover 경계

legacy `drizzle/0000`~`0029`와 snapshot/journal은 byte-for-byte archive로 남아 있다. `migrations/epoch-0001`은 original oversized `0025`를 재생하지 않는 fresh baseline, exact legacy-complete adopt split, `1100` PromptVersion governance와 `1101` publication pipeline lineage를 제공하며 manifest가 55→59→66과 raw bytes를 봉인한다. current `epoch-0002` manifest는 sealed predecessor manifest의 raw-byte SHA-256과 self digest를 고정하고 `1200_domain_publication_evaluator_authority.sql`을 append한다. empty/legacy와 exact epoch-0001-current가 `forward_prefix_2 → epoch_current`, trigger 69개의 같은 schema·trigger·ledger·receipt state로 수렴한다.

공통 planner/inspector/executor는 empty, exact legacy, exact epoch-0001-current, partial, unknown과 approved prefix를 구분한다. partial·unknown·stale/forged/expired plan은 zero-write이며 schema+ledger+receipt를 SQLite transaction 또는 D1 binding `batch` 한 번으로 적용한다. D1 CLI는 raw migrations apply를 사용하지 않고 exact backup/DB/manifest/plan identity를 요구한다. self-host는 service-stop·WAL backup·candidate apply·exact `epoch_current` activate를 분리하며 startup은 검증된 pointer만 연다. Drizzle/Vite/restore config는 epoch-0002 forward로, build/package/Playwright/integration은 current manifest planner로 정렬돼 있다. 상세 계약과 승인 순서는 [Migration epoch baseline·cutover 설계](./ai/MIGRATION_EPOCH_CUTOVER_DESIGN.md)에 있다.

이것은 REVIEW-1100-C01·REVIEW-1101-EVALUATOR-R1·REVIEW-PACK-EPOCH이 승인한 로컬 구현 정합성 판정이지 실제 환경 cutover 증거가 아니다. 대상 DB마다 read-only inspect 실행, backup이 결박된 exact plan, apply, application+scheduler binding 또는 self-host pointer 전환, rollback 관찰 기간 뒤 old DB 폐기를 각각 별도로 승인해야 한다. 이번 문서 작업은 어느 DB에도 이를 실행하거나 승인하지 않았다.

현재 canonical 분포는 총 55개 중 `충족` 46, `부분` 4, `외부 미검증` 4, `비목표 유지` 1이다. `부분`은 BP-E05/E11/P01/P02, `외부 미검증`은 BP-O02/O03/O04/O06이며 위 local ACCEPT들은 이 external gate를 승격하지 않는다.

### 아직 완료로 간주하지 않는 범위

- 애플리케이션 Model Gateway를 통한 대표 자동화의 실제 모델 end-to-end 품질·지연·비용 평가
- live market/news/calendar 등 실제 Evidence provider/model의 fault/rate-limit/stale/partial·success-masking·네트워크 정책과 hard cost limit remote 검증
- blueprint의 나머지 Predefined Pack과 실제 외부 실행·주문 같은 명시적 비지원 기능
- 외부 wall-clock/Pi timer·heartbeat와 원격 D1/R2 staging 배포·복구·롤백 리허설
- live webhook 전달·timeout·receiver dedupe와 orphan pending/finalize 복구, 실제 scheduled browser E2E·session-persistent unread
- 대상별 epoch inspect/plan/apply, clean remote integration·E2E와 binding cutover·rollback rehearsal, 관찰 기간 뒤 old DB 폐기 결정

Codex CLI의 모델 표본이나 로컬 simulator는 진단 자료일 수 있지만 애플리케이션 Gateway와 원격 출시 경로의 권위 증거가 아니다.

## 정합성 유지 규칙

- 이 문서는 현재 상태 요약이며 [설계 원문](../SCHEDIO_PRIMARY_FEATURE_BLUEPRINT.md)과 [범용 런타임 아키텍처](./UNIVERSAL_RUNTIME_ARCHITECTURE.md)를 대체하지 않는다.
- 구현 변경은 관련 설계, [API 계약](./API.md), 직접 테스트 증거를 같은 작업에서 갱신한다.
- 외부 게이트가 해소되기 전에는 로컬 구현 성공을 출시 완료로 표시하지 않는다.
- 정합성 판정은 문구가 아니라 현재 코드와 실행된 검증 증거를 기준으로 한다.
