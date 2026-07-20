# Schedio Core MVP — 첫 번째 구현 단위

Schedio는 실행 결과를 구조화해 보여주고, 사용자의 상태·메모 변경을 다음 프롬프트와 메모리에 반영하는 AI 자동화 서비스입니다. 현재 구현은 `SCHEDIO_CORE_DESIGN.md`의 첫 번째 세로 흐름인 **수동 실행 → 구조화 결과 → 메모리 변경 → 영향 미리보기 → 변경된 메모리로 재실행**에 집중합니다.

## 실행 방법

Node.js 22.13 이상이 필요합니다.

```bash
npm install
npm run dev
```

개발 서버가 시작되면 `http://localhost:3000`에서 확인할 수 있습니다. D1 바인딩이 없는 일반 개발 서버에서는 초기 데이터와 결정론적 시뮬레이터를 폴백으로 사용합니다.

### D1 영속 모드로 로컬 실행

```bash
npm run build
npx wrangler d1 execute site-creator-d1 --local --file=drizzle/0000_wakeful_ma_gnuci.sql --config dist/server/wrangler.json
npx wrangler d1 execute site-creator-d1 --local --file=drizzle/0001_loose_khan.sql --config dist/server/wrangler.json
npx wrangler dev --local --port 3000 --config dist/server/wrangler.json
```

빌드가 새 `dist` 디렉터리를 만들면 로컬 D1 상태도 새로 만들어지므로 위 마이그레이션을 다시 적용해야 합니다.

### 실제 OpenAI 모델 연결

서버 런타임에 `OPENAI_API_KEY`를 비밀 값으로 주입하면 Model Gateway가 OpenAI Responses API를 호출합니다. `OPENAI_MODEL`은 선택 사항이며 기본 모델은 자동화에 저장된 `gpt-5.6-sol`입니다. 비밀 값은 저장소에 커밋하지 마세요. 키가 없으면 동일한 구조화 계약을 따르는 `schedio-deterministic-v1` 시뮬레이터가 사용되고, 실행 이력에 공급자가 명시됩니다.

## 검증 명령

```bash
npm run typecheck
npm run lint
npm run build
npm test
```

## 구현 범위

- 검색어에 따른 오늘 일정 필터링
- 상태별 일정 그룹과 타임라인
- 결론, 변경점, 주요 발견, 추천 행동, 메모리 제안, 출처 순서의 결과 문서
- 결과 항목 상태·메모 변경 전 다음 프롬프트 영향 미리보기
- `UserUpdate`, `MemoryEvent`, `MemorySnapshot` D1 영속화
- 메모리·프롬프트 버전 이력과 과거 메모리 스냅샷 복원
- Prompt Compiler와 실행별 Prompt·Memory 버전 고정
- OpenAI Responses API 구조화 출력 Model Gateway와 런타임 스키마 검증
- 원본 응답과 구조화 `ResultArtifact` 보존
- 모델 호출 실패 기록과 구조화 실패의 `review_required` 복구 결과
- 일정 목록·보조 주간 캘린더의 양방향 선택 동기화
- 새 자동화 모달과 기존 확인 필요 작업 액션
- 키보드 포커스, 모달 포커스 트랩, Escape 닫기
- 데스크톱 2열, 태블릿 가로 스크롤, 모바일 1열 반응형 레이아웃

## 데이터 구조

핵심 도메인 타입은 `types/automation.ts`, D1 스키마는 `db/schema.ts`, 영속 실행 흐름은 `lib/server/workspaceRepository.ts`에 있습니다. `/api/workspace`, `/api/memory-events`, `/api/runs`, `/api/automations/:id/memory/restore`가 첫 구현 단위의 API 경계입니다.

## 아직 구현하지 않은 범위

- 예약 실행 디스패처, 작업 큐, 재시도 정책과 실제 알림
- 자동화 생성 폼의 기본 프롬프트·초기 메모리 입력 및 D1 저장
- 프롬프트 새 버전 생성·복원 UI
- 실제 검색/외부 데이터 수집 커넥터
- 인증, 멀티테넌시, 결제, 실제 Google Drive OAuth
- `OPENAI_API_KEY`가 필요한 실제 모델 호출의 배포 환경 검증
