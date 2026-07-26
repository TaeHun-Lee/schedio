# Schedio 운영·복구 런북

이 문서는 [코어 제품 설계](./SCHEDIO_CORE_DESIGN.md)의 작업 단위 G에 한정해 배포, 관측, 보존, 마이그레이션, 장애 복구 절차를 정의합니다.

## 1. 런타임 설정

필수 운영 비밀:

- `OPENAI_API_KEY`: OpenAI Responses API 호출용
- `SCHEDIO_INTERNAL_SECRET`: 내부 디스패치·consumer·reconcile·retention API 보호용

선택 설정:

- `OPENAI_MODEL`: 자동화 저장 모델을 대신할 운영 모델
- `SCHEDIO_ENVIRONMENT`: `staging` 또는 `production`
- `SCHEDIO_NOTIFICATION_WEBHOOK_URL`: 완료·실패 알림 webhook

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
npx wrangler d1 migrations apply site-creator-d1 --remote --config dist/server/wrangler.json
```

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

## 4. 보존·내보내기·삭제

- D1의 구조화 자동화·버전·결과는 사용자가 영구 삭제할 때까지 보존합니다.
- D1/R2 원본 응답은 90일 후 제거합니다.
- 해결된 확인 필요 작업과 운영 이벤트는 180일 후 제거합니다.
- 보관은 자동화를 비활성 상태로 남기며 이력을 삭제하지 않습니다.
- 영구 삭제는 먼저 보관한 뒤 현재 revision과 정확한 자동화 이름을 다시 확인합니다.
- `POST /api/automations/:id/export`는 영속 export job을 만들고, `/internal/data-lifecycle/process` 또는 매분 cron이 R2 artifact를 생성합니다. `GET /api/exports/:id`로 상태를 확인하고 `/api/exports/:id/download`로 받습니다.
- `GET /api/automations/:id/export`는 소규모 데이터와 하위 호환을 위한 즉시 JSON 경로입니다.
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
- 모델 입력·출력 토큰과 추정 비용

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
