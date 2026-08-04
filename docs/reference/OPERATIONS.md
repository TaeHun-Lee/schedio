# Schedio 운영·복구 런북

이 문서는 [코어 제품 설계](../product/SCHEDIO_CORE_DESIGN.md)의 작업 단위 G에 한정해 배포, 관측, 보존, 마이그레이션, 장애 복구 절차를 정의합니다.

## 1. 런타임 설정

필수 운영 비밀:

- `OPENAI_API_KEY`: OpenAI Responses API 경로를 사용할 때 필요합니다. Self-host Codex CLI 경로에서는 아래의 로그인된 Codex 설정으로 대체합니다.
- `SCHEDIO_INTERNAL_SECRET`: 내부 디스패치·consumer·reconcile·retention API 보호용

선택 설정:

- `OPENAI_MODEL`: 자동화 저장 모델을 대신할 운영 모델
- `SCHEDIO_ENVIRONMENT`: `staging` 또는 `production`
- `SCHEDIO_NOTIFICATION_WEBHOOK_URL`: 완료·실패 알림 webhook

Pi에서 OpenAI Responses API 대신 로그인된 Codex CLI를 애플리케이션 Model Gateway로 사용할 때는 다음 값을 같은 Schedio 앱 프로세스에 설정합니다.

- `SCHEDIO_MODEL_GATEWAY=codex_cli`: 새 실행의 immutable model profile을 `codex_cli`로 고정합니다.
- `SCHEDIO_CODEX_CLI_PATH`: 앱 서비스 계정이 실행할 수 있는 `codex` 실행 파일의 절대 경로입니다.
- `SCHEDIO_CODEX_HOME`: 해당 서비스 계정의 로그인된 Codex home 절대 경로입니다. 필수입니다. 첫 실행은 크기 제한·형식 검증한 `auth.json`을 Schedio 전용 `.schedio-auth.json`으로 bootstrap하고, 이후 실행은 배타 `.schedio-auth.lock`을 보유한 동안 이 상태만 격리 home에 복사한 뒤 Codex가 회전한 인증 문서를 같은 디렉터리의 임시 파일에서 원자적으로 교체합니다. 외부 로그인은 원본 `auth.json`만 바꾸므로 실행 중에도 덮어쓰지 않으며, 여러 서비스 프로세스의 동시 writer는 `CODEX_CLI_AUTH_LOCKED`로 fail closed 합니다. 재로그인 자격 증명으로 다시 bootstrap하려면 서비스를 중지하고 `.schedio-auth.json`을 제거한 뒤 서비스를 시작합니다. 비정상 종료로 `.schedio-auth.lock`이 남으면 서비스가 완전히 중지됐음을 확인한 뒤에만 lock을 제거합니다.
- `SCHEDIO_CODEX_MODEL`: CLI에 `--model`로 전달하고 실행 계보에 고정할 exact model입니다.

이 모드는 self-hosted Node runtime에서만 지원합니다. Cloudflare runtime에 `SCHEDIO_MODEL_GATEWAY=codex_cli`를 설정하면 readiness와 실행이 fail closed합니다. 실행기는 `--ephemeral`, exact output schema, read-only sandbox를 사용하고 shell·web search·subagent·MCP·app 도구를 CLI override로 끈 임시 작업 디렉터리에서 실행합니다. 인증 갱신을 보존하기 위해 로그인된 원본 Codex home은 사용하지만 실행을 한 번에 하나로 직렬화합니다. 자식 프로세스 환경은 allowlist 방식으로 만들기 때문에 `SCHEDIO_INTERNAL_SECRET`, `SCHEDIO_EVIDENCE_PROVIDER_CREDENTIALS`, `OPENAI_API_KEY`를 전달하지 않습니다. Codex CLI가 ChatGPT 로그인으로 실행될 때 token별 API 비용은 관측할 수 없으므로 usage는 `not_applicable`/`external_subscription`, token과 estimated micro-USD는 `null`로 기록합니다. 이는 무료라는 뜻이 아니라 외부 구독·quota에 의해 과금·제한된다는 뜻입니다.

Portfolio 2.7의 현재 Yahoo Finance chart provider는 공개 endpoint를 사용하므로 API key가 필요 없습니다. 이전 Portfolio 2.5/2.6 실행의 exact replay 또는 해당 Pack을 명시적으로 실행할 때 사용하는 Twelve Data provider에는 앱의 mode 0600 EnvironmentFile에 다음 JSON binding을 넣습니다. 실제 키는 저장소, 빌드 산출물, 명령 출력, 로그에 복사하지 않습니다.

```bash
SCHEDIO_EVIDENCE_PROVIDER_CREDENTIALS='{"twelve-data-portfolio-v1":"replace-with-runtime-secret"}'
```

저장소의 `deploy/systemd/schedio-runtime.env.example`을 시작점으로 사용할 수 있습니다. `SCHEDIO_SIMULATOR_MODE`는 실제 CLI 실행 환경에서 `disabled`로 두고, 재시작 후 `/api/health/ready`의 `checks.model=codex_cli`와 `checks.evidenceProviders[].configured=true`를 확인합니다.

외부 signed webhook의 secret은 평문으로 저장하지 않고 SHA-256 digest만 D1에 저장합니다. 내부 event endpoint와 lifecycle processor는 `SCHEDIO_INTERNAL_SECRET`으로 보호합니다.

`SCHEDIO_SIMULATOR_MODE=enabled`는 로컬과 격리된 테스트에서만 허용합니다. 운영 또는 스테이징의 실제 모델 리허설에서는 제거합니다. 비밀 값은 저장소, 빌드 산출물, 클라이언트 환경 변수, 로그에 기록하지 않습니다.

## 2. 배포 전 게이트

```bash
npm ci
npm test
npm run test:security
```

통과 조건은 모든 명령의 종료 코드 0, 브라우저 콘솔 오류 0건, axe의 WCAG A/AA 위반 0건, 운영 의존성 취약점 0건입니다. 배포할 Git 커밋과 패키징할 소스가 동일해야 합니다.

## 3. D1 마이그레이션과 롤백

운영 적용 전 쓰기 작업을 중지하고 백업을 생성합니다.

```bash
npx wrangler d1 export site-creator-d1 --remote --config dist/server/wrangler.json --output backups/pre-migration.sql
npm run db:inspect:remote
SCHEDIO_D1_BACKUP_RECORD=backups/pre-migration.json npm run db:plan:remote
SCHEDIO_D1_BACKUP_RECORD=backups/pre-migration.json npm run db:apply:remote -- --approve-plan <exact-plan-digest>
```

`db:inspect:*`와 `db:plan:*`은 `d1_migrations`를 만들지 않는 read-only 단계입니다. 적용은 manifest가 고정한 SQL을 D1 binding의 원자적 `batch`로 실행하며 Wrangler의 원시 마이그레이션 명령에 위임하지 않습니다. partial 또는 unknown 상태는 plan과 apply 모두 zero-write로 중단됩니다. Remote backup record는 아래 exact 계약을 사용합니다. `artifactPath`는 기본적으로 저장소의 `backups/` 아래 canonical absolute path여야 하며, 다른 승인 루트를 쓰려면 `SCHEDIO_D1_BACKUP_DIR`을 명시합니다. plan과 apply는 매번 실제 export 파일을 다시 열어 byte size와 SHA-256을 재계산하고 source/target DB identity와 생성·만료 시각을 확인합니다.

현재 planner authority는 `epoch-0002.json`입니다. 이 manifest는 sealed epoch-0001 manifest raw bytes와 digest, 1000/1001/1100/1101 SQL bytes를 predecessor로 검증합니다. exact epoch-0001-current DB에는 `1200_domain_publication_evaluator_authority.sql`만 계획하고, empty/legacy DB에는 기존 sealed chain 뒤 1200을 계획해 두 경로를 69-trigger `epoch_current`로 수렴시킵니다. 1200은 historical DomainDefinition을 backfill하지 않으므로 기존 row의 evaluator authority NULL은 정상적인 `legacy_unverified` 상태이며, 그 row를 current verified로 변경하는 운영 SQL을 실행하면 안 됩니다. REVIEW-1100-C01과 REVIEW-1101-EVALUATOR-R1은 이 로컬 계약을 ACCEPT했지만 어떤 실제 DB에도 inspect·plan·apply를 수행하거나 승인한 것은 아닙니다.

```json
{
  "contractVersion": "schedio-d1-export-backup-v1",
  "artifactPath": "<absolute-approved-backup-path>/pre-migration.sql",
  "sourceDbIdentifier": "d1:<database-id>:remote",
  "targetDbIdentifier": "d1:<database-id>:remote",
  "sha256": "<64 lowercase hex>",
  "bytes": 1234,
  "createdAt": "<ISO instant>",
  "expiresAt": "<ISO instant>"
}
```

기존 managed D1이 원본 `0025`의 깊은 trigger 표현식을 보유한 경우 Workerd의 schema load 자체가 expression-depth 제한으로 실패할 수 있습니다. 이 상태는 exact legacy adoption 가능 상태라고 주장하지 않고 `unknown`으로 분류해 zero-write로 중단합니다. 해당 D1에는 in-place adopt를 시도하지 않습니다. export를 격리된 high-depth SQLite bridge에서 검증·adopt한 뒤, fresh epoch를 적용한 새 D1에 data-only import하고 FK·핵심 row count·대표 lineage를 검증한 후 별도 승인으로 binding을 전환합니다.

Self-host migration은 서비스가 완전히 멈춘 상태에서 아래 순서를 사용합니다.

```bash
npm run db:backup:self-hosted -- --service-stopped
npm run db:plan:self-hosted
npm run db:apply:self-hosted -- --service-stopped --approve-plan <exact-plan-digest>
npm run db:activate:self-hosted -- --service-stopped --approve-plan <exact-plan-digest>
```

Backup 단계는 WAL checkpoint 후 main/WAL/SHM을 보존하고 별도 candidate copy를 만듭니다. Apply는 원본이 아니라 candidate에만 수행되며, activate는 exact `epoch_current` 검증을 통과한 candidate path를 atomic pointer로 전환합니다. Backup artifact는 self-host state의 `backups/`, candidate와 active pointer는 `candidates/` 내부 canonical real path만 허용합니다. plan/apply/activate는 record의 source/target identity, artifact bytes·hash, initial candidate hash와 만료 시각을 다시 검증합니다. 시작 스크립트도 pointer의 contract·manifest·plan identity와 현재 DB의 exact epoch state를 read-only로 검증한 뒤에만 경로를 채택합니다. 무백업 in-place migration과 실행 중 파일 복사는 지원하지 않습니다.

적용 후 다음을 확인합니다.

```bash
npx wrangler d1 execute site-creator-d1 --remote --config dist/server/wrangler.json --command "SELECT name FROM d1_migrations ORDER BY id; SELECT COUNT(*) AS automations FROM automations;"
```

`0004`~`0006`은 범용 메모리, 실행 체크포인트·플랫폼 기능, 데이터 수명주기 작업 테이블을 추가합니다. `0007`은 선언형 feedback mapping, proposal feedback/evidence lineage, 결과 candidate unique identity와 `user_update_memory_record_events` 감사 연결을 추가합니다. 이 변경은 역방향 DROP으로 롤백하지 않습니다. 배포 전 D1 export를 새 데이터베이스에 import한 뒤 애플리케이션과 바인딩을 함께 되돌리는 방식으로 롤백합니다.

복구 리허설:

1. 격리된 D1 데이터베이스에 대상 버전 마이그레이션을 먼저 적용한다.
2. 운영 export의 데이터 INSERT를 `automations` → 버전·메모리 → 실행 → 결과·이벤트 → `user_updates` → `user_update_memory_record_events` 순으로 import한다. Wrangler export가 참조 테이블보다 자식 데이터를 먼저 내보낼 수 있으므로 원본 파일을 빈 데이터베이스에 그대로 적용하지 않는다.
3. `PRAGMA foreign_key_check` 결과가 0건인지 확인한다.
4. 자동화, PromptVersion, MemorySnapshot, ExecutionRun, ResultArtifact 건수를 원본과 비교한다.
5. 대표 자동화의 최신 실행과 고정된 프롬프트·메모리 버전을 조회한다.
6. 애플리케이션을 복구 데이터베이스에 연결해 읽기 확인 후에만 바인딩을 전환한다.

로컬 통합 테스트는 별도 복구 D1에 export/import하고 핵심 레코드를 조회해 이 절차를 자동 검증합니다.

Portfolio와 IT Trend integration harness는 공통 `tests/helpers/create-epoch-current-database.mjs`로 empty fixture를 current planner 승인 경로에 태우며, `npm run test:integration:packs`가 두 파일을 표준 integration에 함께 연결합니다. REVIEW-PORTFOLIO-REPLAY과 REVIEW-PACK-EPOCH의 2/2 ACCEPT는 exact Pack/provider/adapter replay와 current epoch fixture의 **로컬 테스트 증거**일 뿐 live provider/model, 원격 staging/Pi 또는 실제 DB cutover 승인으로 사용하지 않습니다.

실제 cutover에서는 대상 DB마다 read-only inspect 실행, backup과 DB identity가 결박된 exact plan, apply, application+scheduler binding 또는 self-host pointer 전환, rollback 관찰 기간 뒤 old DB 폐기를 각각 별도로 승인합니다. 이 문서 동기화에서는 어느 단계도 수행하거나 승인하지 않았습니다.

## 4. 보존·내보내기·삭제

- D1의 구조화 자동화·버전·결과는 사용자가 영구 삭제할 때까지 보존합니다.
- D1/R2 원본 응답은 90일 후 제거합니다.
- 해결된 확인 필요 작업과 운영 이벤트는 180일 후 제거합니다.
- 보관은 자동화를 비활성 상태로 남기며 이력을 삭제하지 않습니다.
- 영구 삭제는 먼저 보관한 뒤 현재 revision과 정확한 자동화 이름을 다시 확인합니다.
- `POST /api/automations/:id/export`는 영속 export job을 만들고, `/internal/data-lifecycle/process` 또는 매분 cron이 R2 artifact를 생성합니다. `GET /api/exports/:id`로 상태를 확인하고 `/api/exports/:id/download`로 받습니다.
- Export schema v4는 proposal의 feedback/evidence lineage와 UserUpdate–MemoryRecordEvent 다대다 연결을 포함합니다.
- R2 삭제 실패는 `data_lifecycle_jobs`의 `r2_delete` tombstone으로 남아 최대 5회 백오프 재시도됩니다.

보존 작업은 매일 UTC 03:00에 실행되며, 필요하면 내부 키로 `POST /internal/retention`을 호출합니다.

## 5. 관측과 경보

인증된 사용자는 `GET /api/operations/metrics`, 준비 상태 확인은 `GET /api/health/ready`를 사용합니다. 관측 항목:

- 성공률과 실패율
- 구조화 복구·검토 필요 비율
- p50·p95 실행 지연
- queued·running·lease 만료 건수
- 재시도 수와 예약 중복 방지 수
- 결과 proposal 생성 성공·부분 실패 수와 pending/conflicted 적체
- 모델 입력·출력 토큰, known 관측만 합산한 추정 비용, 비용 unknown·N/A 건수
- exact adapter 버전별 수집·재사용, 성공·부분·실패, collected p50·p95 지연, freshness·sanitized error와 unobserved snapshot 건수

Adapter 지표는 영속 EvidenceSnapshot coverage만 집계합니다. snapshot 생성 전 실패는 이 집계에 포함하지 않고 아래의 별도 `operation_events`로 관찰합니다. 두 표면을 합쳐도 operation DB 장애 때의 event 유실 가능성과 live fault-injection 미검증이 있으므로 모든 provider 시도의 완전한 telemetry로 해석하지 않습니다.

### snapshot 이전 실행 실패 operation event

`prepare_pinned_execution` 또는 `collect_execution_context`가 RunIntent·ExecutionRun·EvidenceSnapshot 쓰기 전에 실패하면 기존 `operation_events`에 다음 event의 append를 한 번 시도합니다. 이 기능은 기존 `drizzle/0002_orange_riptide.sql` 저장 구조를 사용하며 새 migration은 없습니다.

- `event_type`: `execution_pre_snapshot_failed`
- `outcome`: `failure`
- scope: workspace, owner, automation. 아직 생성되지 않은 run ID는 기록하지 않습니다.
- metadata whitelist: `schedio-pre-snapshot-failure-v1`, stage, trigger type, 안전한 trigger definition/version ID, canonical `scheduledFor`, bounded `errorCode`, `retryable`, 선택적 exact adapter ID/version/requirement ID
- 금지 metadata: 오류 message/details, prompt, runtime/context variables, credentials, source URL, 원문 provider payload

manual, event/webhook, scheduled의 pinned preparation과 unpinned 또는 evidence refresh context collection이 이 경계를 사용합니다. 성공한 경계는 event를 만들지 않고, 실패한 경계는 동일 오류에 대해 append를 한 번 시도합니다. adapter identity는 registry와 같은 ID 80자·version 120자 predicate를 통과한 값만 저장하고 invalid 값은 잘라 저장하지 않고 생략합니다. unsafe error code는 `INTERNAL_ERROR`로 수렴합니다.

operation event 기록이나 그 실패 logger가 실패해도 최초 실행 오류의 객체·code·status·retryable·details를 바꾸지 않습니다. 다만 D1 또는 operation store 자체가 장애이면 event 영속은 보장할 수 없는 best-effort입니다. 이 경우 secret-free `execution_pre_snapshot_observation_write_failed` 구조화 로그로 append 실패를 알리고 원래 실행 오류를 반환합니다.

최근 pre-snapshot failure는 workspace를 한정해 직접 확인합니다. metadata에 없는 문자열이나 원문 오류를 추정해서 로그와 결합하지 않습니다.

### 실행별 hard model cost gate — REVIEW-O03-COST-R2 로컬 ACCEPT

current run은 `model_profile_json`에 `schedio-server-model-cost-limit@1.0.0` identity, 실행당 `50,000` micro-USD 한도, compiled prompt의 UTF-8 byte 수를 보수적 input-token upper bound로 삼은 envelope와 `8,000` output-token 한도를 고정합니다. 서버는 exact pinned pricing의 non-cached input rate와 output rate로 `ceil(inputEnvelope * inputRate + outputEnvelope * outputRate)`를 계산합니다. simulator의 canonical `not_applicable` pricing은 0으로 통과하지만, unknown pricing, legacy/malformed policy, prompt와 다른 envelope, 또는 worst-case 한도 초과는 provider fetch 전에 각각 `MODEL_PRICING_UNKNOWN`, `MODEL_COST_POLICY_UNVERIFIED`, `MODEL_COST_LIMIT_EXCEEDED`로 실패합니다.

차단은 artifact/R2 raw output, result proposal, attention 외 후속 publication, delivery를 만들기 전에 일어나며 기존 `operation_events`에 `model_cost_gate_blocked`를 append하려고 시도합니다. metadata는 contract/status/reason/verification, required policy id·version·digest, max/worst-case micro-USD, input/output envelope와 `modelInvoked=false`만 포함하고 prompt, model output, credential, 임의 오류 text를 포함하지 않습니다. observation write 실패는 secret-free `model_cost_gate_observation_write_failed` 구조화 로그만 남기고 원래 모델 비용 오류를 바꾸지 않습니다.

retry는 같은 compiled prompt와 pinned policy/pricing을 유지하고, replay는 기존 policy/pricing을 유지한 채 새 immutable compiled prompt에 대해서만 envelope를 다시 결박합니다. policy 또는 envelope가 없는 historical profile은 read-only `legacy_unverified`이며 replay/retry 중 current verified profile로 채우지 않습니다. 이 계약은 기존 intent/run/checkpoint `model_profile_json` equality와 immutability guard를 사용하므로 migration은 없습니다.

REVIEW-O03-COST-R2는 manual retry, replay, automatic retry의 historical NULL/legacy가 evidence fetch·provider/model gateway·artifact·proposal·delivery 0으로 끝나고 secret-free observation에 path별 `legacy_unverified` 원인을 보존하는 로컬 service 계약을 ACCEPT했습니다. current under-budget와 concrete current retry/replay의 pinned pricing/policy/envelope 보존도 유지합니다. 이 승인은 pre-snapshot/adapter 관측의 기존 로컬 ACCEPT와 함께 BP-O03의 하위 계약만 닫으며 live fault/rate-limit/stale/partial·success-masking, actual charged cost와 remote staging/Pi는 계속 외부 미검증입니다.

```sql
SELECT automation_id, event_type, outcome, metadata_json, created_at
FROM operation_events
WHERE workspace_id = '<workspace-id>'
  AND event_type = 'execution_pre_snapshot_failed'
ORDER BY created_at DESC
LIMIT 100;
```

### 앱 내 새 report 발견·열기

제품 UI는 성공한 dashboard 응답의 정규 `from/to` 범위마다 session seen `artifactId` 집합을 유지합니다. 최초 진입과 이미 방문한 범위로의 재진입을 포함해 active scope가 바뀌는 모든 payload는 현재 보이는 available ID를 해당 범위 집합에 조용히 seed하고 새 report 알림을 만들지 않습니다. 다른 범위를 보는 동안 새로 visible이 된 ID도 복귀 switch payload에서는 알리지 않으며, 이전에 그 범위에서 본 ID는 계속 보존합니다. 같은 scope의 이후 payload에서 처음 보인 available artifact만 Reports 배지와 `aria-live="polite"`로 알립니다. 제거·재정렬·중복은 재알림하지 않고, 같은 건수의 연속 batch도 announcement sequence가 달라 보조기기가 새 문구로 인식합니다. 전역 seen 상한은 정확히 10,000개이며 ID를 퇴출하지 않습니다. 한 번 포화되면 이후 discovery 전체가 fail quiet하고 이미 보존한 scope별 ID는 그대로 남습니다.

“새 보고서 열기”는 automation ID, occurrence identity, run ID, artifact ID를 pending identity로 고정하고 fresh dashboard에서 네 필드가 모두 같은 available occurrence를 다시 확인합니다. run이 첫 page 밖이면 exact run detail을 별도로 읽으며 실패 화면에서 같은 실행 재시도를 제공합니다. artifact는 기본 no-raw로 읽고 응답의 automation/run/artifact ID와 최신 request sequence가 모두 맞아야 표시하고 unread를 지웁니다. artifact 404·일시 오류는 배지를 지우거나 최신 결과로 대체하지 않으며 exact artifact 재시도를 제공합니다. raw는 사용자가 고급 disclosure를 연 경우에만 별도 요청합니다.

이 seen/unread 상태는 브라우저 session 메모리이며 서버나 다른 session에 지속되지 않습니다. 새 API·DB table·migration은 없고, 새로고침·새 탭·다른 기기 사이 unread 동기화를 보장하지 않습니다. 실제 scheduled occurrence가 browser polling 뒤 이 흐름으로 들어오는 E2E와 Pi·원격 staging·물리 기기 증거도 별도입니다.

### report webhook 전달과 복구 제한

Webhook 전달은 publication-eligible artifact에 대해서만 시작합니다. 서버는 outbound 요청 전에 target ID, run ID와 attempt로 만든 idempotency key의 `pending` 행을 기존 `delivery_attempts`에 insert하고, 같은 key의 행을 실제로 만든 호출만 전송합니다. `x-schedio-delivery-id`에는 같은 key를 넣습니다. HTTP 응답 또는 12초 timeout은 `succeeded`, `retrying`, `failed` 중 하나로 투영하며, finalize는 처음 claim한 정확한 row ID·target·run·`pending` 상태·attempt·idempotency key를 모두 확인하는 CAS입니다. 이 경로는 기존 `drizzle/0005_outstanding_otto_octavius.sql` 저장 구조를 사용하며 새 migration은 없습니다.

이 계약은 같은 local target/run/attempt의 동시 전송 경쟁만 억제하며 원격 exactly-once를 보장하지 않습니다.

- claim 뒤 process가 전송 전에 중단되거나 receiver 처리 뒤 finalize 전에 중단되면 `pending` row가 남습니다. 현재 retry worker는 `retrying`만 처리하며 pending lease, timeout reaper, reconcile은 없습니다.
- finalize CAS가 실패하면 로컬 최종 상태를 확정하지 못하지만 이미 발생한 외부 side effect는 취소할 수 없습니다.
- timeout이나 응답 유실은 receiver의 미처리를 뜻하지 않습니다. 후속 attempt는 다른 idempotency key를 사용하므로 receiver가 자체 dedupe를 제공하지 않으면 중복 처리가 가능합니다.
- live webhook endpoint의 성공, 장애, timeout, receiver dedupe와 복구는 아직 검증하지 않았습니다.

운영 중 장시간 `pending`을 발견하면 자동 재전송하지 말고 target/run/attempt와 `x-schedio-delivery-id`를 receiver 기록과 대조합니다. 원격 처리 여부를 확인할 수 없는 상태에서 행을 임의로 `retrying`으로 바꾸면 중복 side effect를 만들 수 있습니다. 현재 제품에는 이 불확실 상태를 안전하게 수렴하는 자동 복구 절차가 없습니다.

초기 경보 기준:

- 15분 실행 실패율 10% 초과
- 15분 `review_required` 비율 5% 초과
- p95 실행 시간이 45초 초과
- 가장 오래된 queued 작업이 2분 초과
- running lease 만료 1건 이상
- 일일 실행 제한 또는 동시 실행 제한 거부가 연속 3회 이상

구조화 로그의 `requestId`, `automationId`, `runId`, `event`, `errorCode`로 영향 범위를 연결합니다. 프롬프트, 원본 결과, 토큰, API 키는 로그에 남기지 않습니다.

## 6. 장애 대응

### 모델 자격 증명·호출 장애

1. 준비 상태와 실패 코드(`MODEL_CREDENTIALS_MISSING`, `MODEL_TIMEOUT`, `MODEL_RATE_LIMITED`, `MODEL_TOKEN_LIMIT`, `MODEL_REFUSED`)를 확인합니다.
2. 키의 존재와 만료, 모델 라우팅을 비밀 관리 화면에서 확인합니다. 값을 로그에 출력하지 않습니다.
3. 재시도 가능한 오류는 확인 필요 작업의 다시 실행을 사용합니다.
4. 복구 후 대표 자동화를 한 번 실행해 구조화 결과, 원본 참조, 토큰·지연 메타데이터를 확인합니다.

### worker 중단·큐 적체

1. queued 수, 가장 오래된 queued 시각, running lease를 확인합니다.
2. worker 복구 후 `POST /internal/executions/reconcile`로 고아 실행을 명확한 실패 상태로 수렴시킵니다.
3. `POST /internal/executions/consume`으로 처리 재개 후 중복 실행이 없는지 idempotency 지표와 이력을 확인합니다.

### 구조화 실패

1. `normalizationStatus`가 `repaired`인지 `review_required`인지 확인합니다.
2. 승인된 사용자만 원본 상세를 명시적으로 엽니다.
3. 복구 불가 결과는 원본 검토 또는 무시로 처리하고, 기본 프롬프트 변경은 새 PromptVersion으로만 반영합니다.

### proposal 적체·충돌

1. Approval Inbox에서 `source`, `runId`, `resultItemId`, 기준 Memory/Schema 버전과 만료 시각을 확인합니다.
2. 실행 중 기준 버전이 바뀐 `conflicted` proposal은 자동 승인하지 않고 현재 버전으로 rebase하거나 supersede합니다.
3. `result_proposals_partially_persisted` 또는 `result_proposals_persist_failed` operation event가 증가하면 결과 실행 상태와 분리해 adapter/reducer 검증 오류를 조사합니다. 원문 feedback은 로그에 출력하지 않습니다.

### D1 장애 또는 잘못된 배포

1. 쓰기를 중지하고 현재 배포 버전과 마이그레이션 목록을 기록합니다.
2. 추가 컬럼 변경은 검증된 rollback SQL, 구조 변경은 사전 export 복구를 선택합니다.
3. 격리 데이터베이스에서 복구 검증 후 바인딩을 전환합니다.
4. readiness, 대표 자동화 조회, 수동 실행, 예약 중복 방지 순서로 서비스를 재개합니다.

## 7. 스테이징 출시 리허설

다음 항목 모두에 실행 ID, 시각, 결과, 지연, 토큰, 비용을 기록해야 합니다.

1. 운영과 같은 D1/R2 바인딩에 전진 마이그레이션과 복구 import를 수행한다.
2. `SCHEDIO_SIMULATOR_MODE` 없이 실제 OpenAI 키로 briefing·report·checklist 대표 자동화를 실행한다.
3. strict 구조화 성공률 95% 이상, 복구 포함 게시 가능률 99% 이상을 확인한다.
4. 지연·거절·잘못된 JSON 장애를 주입하고 실패·`review_required`·복구 행동을 확인한다.
5. 동일 예약을 동시에 두 번 디스패치해 실행이 하나만 생기는지 확인한다.
6. worker 중단 뒤 lease 만료와 reconcile 수렴, retry의 `parentRunId`를 확인한다.
7. 데스크톱·모바일 핵심 흐름과 접근성 검사를 실행한다.
8. 현재 버전 배포, 직전 버전 롤백, 데이터 복구 후 readiness와 대표 실행을 확인한다.

실제 자격 증명이나 원격 스테이징이 없는 로컬 검증은 이 출시 리허설을 대체하지 않습니다.

### 7.1 Primary Feature 실모델·live source 리허설

일반적인 briefing·report·checklist 성공만으로 Primary Feature를 승인하지 않습니다. 아래 두 대표 자동화는 `SCHEDIO_SIMULATOR_MODE`를 제거한 애플리케이션 Model Gateway와 실제 source adapter를 사용하고, 각 실행의 automation/trigger/version/run/checkpoint/artifact ID를 보존해야 합니다.

1. Portfolio 자동화
   - 일반 회귀에는 한국 장 시작 전·장중·마감 전과 미국 장 시작 전·장중·마감 전의 여섯 schedule을 서로 다른 trigger로 등록합니다. 미국 정규장 개장 30분 후 점검은 Portfolio 2.7의 `us-open-plus-30` template을 복사해 `10:00 America/New_York`, `holidayPolicy=skip`, exact XNYS calendarRef가 유지되는지 별도로 확인합니다.
   - 초기 승인된 MemorySnapshot에 수량 5인 position을 저장하고, 여섯 occurrence가 같은 고정 memory version을 사용해 중복 없이 실행되는지 확인합니다.
   - provider의 보유 종목 universe는 prompt 본문이 아니라 pinned MemorySnapshot의 `position` record에서만 계산합니다. 따라서 보유 종목·수량·평균단가·시장·통화를 position record로 넣습니다. prompt에 계좌 표를 붙여넣는 것만으로는 보유 종목 quote가 수집되지 않습니다.
   - 실행 가능한 계좌/주문 판단에는 세 개의 pinned `constraint` record도 필요합니다. value를 각각 `{ "kind": "cash_balance", "currency": "USD", "amount": 2029.90 }`, `{ "kind": "cash_balance", "currency": "KRW", "amount": 4000000 }`, `{ "kind": "cash_reserve_minimum", "currency": "USD", "amount": 2000 }` 형태로 저장합니다. 같은 kind/currency가 서로 다른 값으로 중복되거나 하나라도 없으면 account authority를 불완전하게 보고 actionable publication을 차단합니다. `note`나 prompt 안의 숫자는 주문 gate의 현금·reserve 권한으로 사용하지 않습니다.
   - 앱에서 `buy 2` 변경을 preview한 뒤 명시적으로 승인하고, 이미 queued인 occurrence는 수량 5를 유지하며 승인 후 생성된 occurrence부터 수량 7을 사용하는지 확인합니다.
   - Portfolio 2.7은 position 종목에 더해 SPY, QQQ, DIA, IWM, SOXX, SMH, VIX, DXY, US10Y, USD/KRW와 비교 후보 VTI, VXUS, DGRO, QUAL, XLV, XLU를 Yahoo Finance chart endpoint에서 고정 수집합니다. 지표 mapping은 VIX=`^VIX`, DXY=`DX-Y.NYB`, US10Y=`^TNX`, USD/KRW=`KRW=X`로 authority에 고정됩니다. API key나 credit는 필요 없지만 endpoint는 공식 주문 시세가 아니며 지연될 수 있습니다. 요청 하나라도 실패하거나 응답의 symbol·timestamp·가격 필드가 유효하지 않으면 일부 값만으로 보고서를 성공시키지 않고 전체 시장 snapshot을 fail closed합니다.
   - Fed·BLS·CNBC·MarketWatch의 네 current news feed는 모두 required evidence입니다. 네트워크 차단, 비정상 응답, malformed·stale·future-dated RSS 또는 시장 quote 하나의 실패도 `data_insufficient`로 끝나는지 확인합니다.
   - live market/news/calendar evidence의 adapter id·version·implementation digest, publisher, publishedAt/capturedAt, freshness와 source projection이 exact checkpoint/artifact에 일치해야 합니다. 이전 실행의 `executiveSummary`는 Portfolio 2.7 모델 prompt에서 제거되며, 가격·시황은 현재 pinned evidence에서만 나와야 합니다. report evaluator는 position 수량·평균단가·상태, 현금·reserve, 계좌 합계/비중, ranking/strategy/order의 symbol-evidence 결박, limit price 상한, order/action evidence 일치, TOSS 미연결 상태를 모두 검증합니다.
   - TOSS 현재가와 실제 적용환율을 직접 수집하는 provider는 없습니다. report의 `tossPriceAvailable=false`, 지연 가능성, TOSS 호가창 지정가 재확인 문구가 유지되어야 하며 Schedio 결과로 주문을 자동 전송하지 않습니다.
   - market evidence가 missing·failed·stale·unknown이거나 adapter/source/claim 연결이 위조된 음성 사례는 `succeeded` 또는 delivery 가능 결과가 아니라 `data_insufficient`, `review_required` 또는 `blocked`로 끝나야 합니다.
   - XNYS calendar authority의 현재 데이터 범위는 2026~2028입니다. 2029년 occurrence를 만들기 전에 새 exact calendar version과 Pack/template ref를 전진 추가합니다.

2. IT Trend 자동화
   - daily 또는 weekly schedule에서 trusted live feed를 수집하고 exactly five Top 5 항목의 publisher·publishedAt·sourceRef·contentHash와 순위를 artifact에서 확인합니다.
   - 같은 입력 snapshot의 재실행은 결정적 순서와 동일한 source identity를 유지하고, 이전 exact artifact와의 신규성·중요도·변화 비교를 구조화해서 표시해야 합니다.
   - source 누락, 일부 feed 실패, stale item, publisher/time/hash 위조와 모델의 임의 URL은 정상 게시로 위장되지 않아야 하며, 성공 item과 실패 관측은 서로 덮어쓰지 않아야 합니다.

각 사례는 실행 시각, trigger label·scheduledFor, Prompt/Memory/Domain/Pack/Evidence/compiler/publication policy 계보, 모델명, token usage, 비용, 지연, publication outcome과 실패 code를 하나의 증거 묶음으로 기록합니다. 합격 표에는 desktop/mobile에서 exact historical artifact를 다시 연 결과와 scheduler heartbeat도 연결합니다. API 키, 내부 secret, 원문 prompt·raw model output은 증거 문서나 로그에 복사하지 않습니다. 이 표와 원격 D1/R2 export·복구, provider fault injection, Pi 장시간 heartbeat가 모두 첨부되기 전에는 BP-O02~O04, BP-O06, BP-P01/P02 또는 전체 Blueprint를 완료로 승격하지 않습니다.

## 8. self-host scheduler timer와 heartbeat

저장소의 `scripts/self-host-scheduler-tick.mjs`는 한 번의 tick만 수행하는 systemd용 driver입니다. `SCHEDIO_BASE_URL`과 `SCHEDIO_INTERNAL_SECRET`을 반드시 명시하며, bounded timeout 안에 `POST /internal/scheduler/tick`을 `x-schedio-internal-key`로 호출합니다. 출력은 secret이나 원격 오류 본문을 포함하지 않는 구조화 JSON이고 실패 시 종료 코드는 0이 아닙니다. 같은 unit은 systemd가 직렬화하며 driver의 exclusive `/run/schedio/scheduler-tick.lock`도 겹친 호출을 거절합니다.

설치 예시는 다음과 같습니다. `/opt/schedio/current`, `schedio` user/group, URL과 secret은 배포 환경에 맞게 바꾸고 EnvironmentFile은 mode `0600`으로 유지합니다.

```bash
sudo install -d -o schedio -g schedio /opt/schedio/current
sudo install -d -m 0750 /etc/schedio
sudo install -m 0600 deploy/systemd/schedio-scheduler.env.example /etc/schedio/scheduler.env
sudo install -m 0644 deploy/systemd/schedio-scheduler.service /etc/systemd/system/
sudo install -m 0644 deploy/systemd/schedio-scheduler.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now schedio-scheduler.timer
```

timer는 매 wall-clock minute에 실행되고 `Persistent=true`이므로 기기가 꺼져 있던 동안의 모든 minute을 재생하지 않고 재기동 뒤 한 번 catch-up합니다. 그 한 번의 tick에서 각 schedule trigger의 선언된 `skip`, `run_once`, `catch_up` missed-run policy가 canonical due occurrence를 결정합니다.

상태와 로그는 secret을 출력하지 않고 다음 순서로 확인합니다.

```bash
systemctl status schedio-scheduler.timer
systemctl list-timers schedio-scheduler.timer
journalctl -u schedio-scheduler.service --since "15 minutes ago"
set -a; . /etc/schedio/scheduler.env; set +a
curl --fail-with-body \
  -H "x-schedio-internal-key: $SCHEDIO_INTERNAL_SECRET" \
  "$SCHEDIO_BASE_URL/internal/scheduler/heartbeat"
```

Self-host tick time is checked before dispatch or observation against the receiving server clock. The accepted window is 120 seconds in the past through 30 seconds in the future; values outside it, or non-canonical UTC ISO strings, fail with `SCHEDULER_TICK_SCHEDULED_AT_SKEW`/`SCHEDULER_TICK_SCHEDULED_AT_INVALID` and create no heartbeat row. Cloudflare `ScheduledController.scheduledTime` uses a separate trusted-runtime boundary so a legitimate delayed platform event is not treated as caller JSON.

Tick and heartbeat are scheduler control-plane endpoints: they require a configured `SCHEDIO_INTERNAL_SECRET` even on localhost and never inherit the general internal API's local-development bypass. A successful one-shot driver response must echo the exact canonical `scheduledAt`, `self_host_internal` runtime, `self-host-systemd-v1` driver identity, and the same four bounded counts in both the response and persisted observation. Any mismatch fails closed as `SCHEDULER_TICK_RESPONSE_INVALID`.

The observed boundary attempts one append-only observation for each tick. If scheduling fails and writing its failure observation also fails, the original scheduling error remains authoritative; the service emits only bounded outcome/error codes in `scheduler_tick_observation_write_failed` and never logs either raw error text or the internal secret. If scheduling succeeds but its observation cannot be written, the tick request fails so systemd and the heartbeat check expose the loss of operational evidence.

`SCHEDIO_BASE_URL` may use plaintext HTTP only for canonical `localhost`, `[::1]`, or four-component `127.0.0.0/8` loopback hosts. Every other host requires HTTPS; URL credentials, fragments, numeric/abbreviated alternate loopback spellings, and redirects are rejected. The driver uses `redirect: error`, so `x-schedio-internal-key` is never forwarded to a redirect destination.

Scheduler tick observations have bounded retention because the every-minute history would otherwise grow indefinitely. The daily/manual `runRetentionSweep` deletes only observations whose `completed_at` is older than 30 days and returns `purgedSchedulerTickObservations`; retained rows are never updated. Operators may set `SCHEDIO_SCHEDULER_OBSERVATION_RETENTION_DAYS`, clamped to 7..365 days (invalid values use 30), before invoking the retention endpoint; increasing the value increases D1 storage, while lowering it irreversibly removes older heartbeat history without changing the latest retained observation. This local retention behavior is not BP-O04 Pi evidence.

heartbeat 응답은 `missing`, `fresh`, `stale`, `failed`를 구분하고 latest tick의 정확한 `id`, `scheduledAt`, `completedAt`, `outcome`, bounded count/error code를 반환합니다. `SCHEDIO_SCHEDULER_FRESHNESS_SECONDS`는 60~86400초로 제한되고 기본값은 180초입니다. 응답이 `missing`이면 0021 migration과 timer 활성화를, `stale`이면 timer/clock/network/lock을, `failed`이면 latest bounded error code와 service log를 확인합니다. GET은 internal key 인증과 `private, no-store` 응답 경계를 유지하며 fresh만 HTTP 200, 나머지는 503입니다.

이 절의 로컬 migration·driver·systemd 자산과 focused test 통과는 BP-S07의 저장소 계약 증거일 뿐입니다. 실제 Pi에 배포해 장시간 heartbeat와 예정 occurrence를 관찰한 기록은 별도 BP-O04 외부 gate이며 여기서 통과했다고 간주하지 않습니다.
