# Schedio Core MVP

Schedio는 일정에 맞춰 프롬프트와 현재 메모리를 함께 실행하고, 모델 결과를 읽기 쉬운 구조로 보여준 뒤, 사용자가 승인한 상태·메모 변경을 다음 실행에 반영하는 AI 자동화 서비스입니다.

## 구현 범위

- 반복 규칙·시간대·휴일 정책을 포함한 자동화 생성, 수정, 일시 중지, 보관, 내보내기, 영구 삭제
- 생성 전 다음 실행 시각과 최종 컴파일 프롬프트 미리보기
- 불변 PromptVersion, 추가 전용 MemoryEvent, MemorySnapshot 버전과 복원
- 수동·예약·재시도가 공유하는 D1 영속 실행 큐와 worker 처리 경로
- 예약 중복 방지, lease, 타임아웃, 취소, 지수 백오프, 고아 실행 정리
- OpenAI Responses API strict JSON 결과 계약과 명시적 로컬 시뮬레이터
- 원본 크기 임계치에 따른 D1/R2 저장, 구조화 복구 상태와 `review_required`
- 결과 중심 대시보드, 상태·메모 변경 영향 미리보기와 사용자 승인
- 실행 결과 제안의 영속 proposal 자동 생성과 범용 자유형·상태·JSON·선언형 feedback composer
- 모든 제품 변경의 서버 미리보기 → 별도 승인 → MemoryRecordEvent/UserUpdate 감사 계보
- 실행 이력, 오류 복구, 확인 필요 작업, 운영 지표와 준비 상태 API
- 소유권 검사, 공통 오류 계약, 비밀 마스킹, 요청 크기·실행량 제한
- 데이터 보존, 전체 JSON 내보내기, 백업·복구 및 마이그레이션 절차
- Generic·User-defined·Predefined Domain Pack이 공유하는 범용 메모리 커널
- JSON Schema/자유형 메모리, 승인 제안, 충돌 rebase·supersede, 전체 계약 복원
- Evidence Fabric, 안정적인 ResultEnvelope와 citation/freshness 검증
- Replay Lab, Approval Inbox, event/signed-webhook trigger와 delivery 재시도
- golden fixture Evaluation Harness와 비동기 R2 export·삭제 tombstone 작업

결제, 실제 외부 데이터 커넥터, Google Drive OAuth 등 설계 문서 밖의 기능은 포함하지 않습니다.

## 로컬 실행

Node.js 22.13 이상이 필요합니다.

```bash
npm install
npm run build
npm run db:migrate:local
npx wrangler dev --local --port 3000 --config dist/server/wrangler.json --var SCHEDIO_SIMULATOR_MODE:enabled
```

`http://127.0.0.1:3000`에서 확인할 수 있습니다. 시뮬레이터는 위와 같이 명시적으로 켠 로컬 검증에서만 동작하며 실행 이력의 공급자가 `simulator`로 기록됩니다. 실제 모델 성공으로 위장하거나 자격 증명 누락 시 자동으로 폴백하지 않습니다.

실제 모델을 검증하려면 Worker 런타임에 `OPENAI_API_KEY`를 비밀 값으로 주입하거나, self-host Node runtime에 `SCHEDIO_MODEL_GATEWAY=codex_cli`와 로그인된 Codex CLI 경로·home·exact model을 설정하고 `SCHEDIO_SIMULATOR_MODE`를 비활성화합니다. Codex CLI와 evidence provider의 secret-safe 설정은 [운영·복구 런북](docs/reference/OPERATIONS.md)을 따릅니다. Portfolio 2.7의 Yahoo Finance provider는 공개 endpoint를 사용해 API key가 필요 없지만, 이전 2.5/2.6 실행의 exact replay에는 Twelve Data binding이 계속 필요합니다. 선택적으로 `OPENAI_MODEL`, `SCHEDIO_INTERNAL_SECRET`, `SCHEDIO_NOTIFICATION_WEBHOOK_URL`을 설정할 수 있습니다.

## 검증

```bash
npm test
npm run test:security
```

`npm test`는 TypeScript, ESLint, 단위 테스트, 프로덕션 빌드, 로컬 D1/R2 통합 테스트, 데스크톱·모바일 Playwright E2E와 axe 접근성 검사를 순서대로 실행합니다. 실제 모델·원격 스테이징 출시는 별도 자격 증명과 환경에서 [운영·복구 런북](./docs/reference/OPERATIONS.md)의 출시 리허설을 수행해야 합니다.

## 주요 경로

- 문서 지도: [`docs/INDEX.md`](./docs/INDEX.md)
- 제품·완료 기준: [`docs/product/SCHEDIO_CORE_DESIGN.md`](./docs/product/SCHEDIO_CORE_DESIGN.md)
- 주요 기능 Blueprint: [`docs/product/SCHEDIO_PRIMARY_FEATURE_BLUEPRINT.md`](./docs/product/SCHEDIO_PRIMARY_FEATURE_BLUEPRINT.md)
- 범용 런타임과 확장 기능: [`docs/architecture/UNIVERSAL_RUNTIME_ARCHITECTURE.md`](./docs/architecture/UNIVERSAL_RUNTIME_ARCHITECTURE.md)
- API 계약: [`docs/reference/API.md`](./docs/reference/API.md)
- 운영·복구 런북: [`docs/reference/OPERATIONS.md`](./docs/reference/OPERATIONS.md)
- 설계·구현 정합성: [`docs/architecture/ARCHITECTURE_CONFORMANCE.md`](./docs/architecture/ARCHITECTURE_CONFORMANCE.md)
- LLM 작업 하네스: [`docs/ai/HARNESS.md`](./docs/ai/HARNESS.md)
- 프로젝트 skill: [`docs/ai/skills/schedio-engineering/SKILL.md`](./docs/ai/skills/schedio-engineering/SKILL.md)
- 도메인 타입: `types/automation.ts`
- 범용 도메인·메모리 타입: `types/domain.ts`, `types/platform.ts`
- D1 스키마와 현재 epoch migration: `db/schema.ts`, `migrations/manifests/epoch-0001.json`, `migrations/epoch-0001/`
- 봉인된 legacy migration archive: `drizzle/` (`db:apply` 대상으로 직접 사용하지 않음)
- 실행 파이프라인: `lib/server/executionService.ts`
- 메모리 커널·도메인 registry: `lib/memoryKernel.ts`, `lib/domainRegistry.ts`
- Evidence·평가: `lib/evidenceFabric.ts`, `lib/resultEvaluator.ts`
- 데이터·명령 저장소: `lib/server/schedioRepository.ts`
- 모델 게이트웨이: `lib/server/modelGateway.ts`
- UI API 계층: `lib/client/schedioApi.ts`
- 핵심 E2E: `tests/e2e/dashboard.spec.ts`
