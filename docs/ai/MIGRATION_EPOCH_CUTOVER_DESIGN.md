# Schedio migration epoch baseline·cutover 상세 설계

> 상태: 로컬 구현·봉인 완료, DB별 cutover 승인 대기
>
> 감사 기준일: 2026-08-02
>
> 범위: 기존 `0000`~`0029`를 수정하지 않는 fresh baseline, exact legacy adoption, sealed epoch-0001 predecessor, epoch-0002 current forward와 운영 승인 경계

## 1. 목적과 비목표

이 문서는 [Blueprint 구현 원장](../implementation/BLUEPRINT_IMPLEMENTATION_LEDGER.md)에 기록된 fresh D1 `0025` expression-depth 예외를 해소하는 migration epoch 구현과 전환 경계를 정의한다. 현재 파일과 실행 경로를 다시 감사한 결과를 바탕으로 다음만 결정한다.

- 기존 [legacy migration 디렉터리](../../drizzle)를 byte-for-byte 봉인한다.
- 빈 DB는 oversized `0025`를 재생하지 않는 epoch baseline에서 시작한다.
- `0000`~`0029`가 정확히 완료된 DB는 forward-only trigger split으로 같은 epoch에 채택한다.
- empty, exact legacy-complete, partial, unknown을 쓰기 전에 구분하고 partial·unknown은 fail closed한다.
- Drizzle, Wrangler, Vite build, Playwright와 self-host가 같은 manifest와 directory planner를 사용하게 한다.
- epoch-0001 forward `1100`과 `1101`, epoch-0002 forward `1200`이 BP-C01과 BP-C04/E09/E10의 남은 로컬 DB 계약을 닫는다.

이 설계의 로컬 구현은 sealed [epoch-0001 manifest](../../migrations/manifests/epoch-0001.json), current [epoch-0002 manifest](../../migrations/manifests/epoch-0002.json), [epoch-0001 baseline·adopt·forward](../../migrations/epoch-0001), [epoch-0002 forward](../../migrations/epoch-0002), [공통 planner/runner](../../scripts/migration-epoch), [self-host migrator](../../scripts/self-host-migrate.mjs), schema·runtime write 경로와 회귀 test에 반영돼 봉인됐다. epoch-0002는 epoch-0001 manifest raw bytes와 self digest를 predecessor로 검증하고 `1200` 뒤의 69-trigger state만 current로 인정한다. 이는 어떤 실제 DB에도 inspect·plan·apply를 실행했거나 application/scheduler binding을 전환했다는 뜻이 아니다. DB별 inspect 실행, exact plan 승인, apply 승인, binding cutover와 rollback 관찰 기간 뒤 old DB 폐기는 각각 별도 승인 사항이다.

## 2. 현재 상태 재감사

### 2.1 legacy migration 계보

현재 [Drizzle journal](../../drizzle/meta/_journal.json)은 SQLite dialect, journal version 7, index `0`~`29`의 연속 30개 entry를 가진다. SQL 파일도 같은 tag 순서이며 lexicographic filename 정렬과 일치한다.

| 구간 | 현재 역할 | epoch baseline이 보존해야 할 결과 |
|---|---|---|
| `0000` | automation, prompt, legacy memory, run, artifact, update 기본 table·index | 핵심 FK, unique identity와 원래 column affinity |
| `0001` | run provider/model | nullable provider/model |
| `0002` | operation event, 소유권·queue·artifact/raw·attention 확장과 table rebuild | workspace/owner, queue/lease, operation audit와 raw artifact storage |
| `0003` | artifact normalization | `normalization_status` |
| `0004` | 범용 memory kernel, schema/domain/evidence/proposal/event | 업무 도메인 전용 table 없는 범용 저장 구조와 초기 backfill의 fresh 결과 |
| `0005` | trigger, checkpoint, intent, replay, delivery, evaluation | exact runtime lineage와 플랫폼 table/index |
| `0006` | lifecycle job | export/raw purge queue |
| `0007` | feedback·user update/event 연결 | proposal candidate unique identity와 audit link |
| `0008` | immutable schedule trigger version | active pointer, revision, per-trigger due와 8개 guard |
| `0009` | intent/run/checkpoint pinned lineage | schedule INSERT guards와 immutable UPDATE guards |
| `0010` | schedule lineage hardening | `0009`의 네 guard를 더 엄격한 정의로 교체 |
| `0011` | nullable compatibility `next_run_at` | `legacy_next_run_at` 보존과 새 due projection |
| `0012` | evidence quality policy/ref/decision | domain/run/intent/checkpoint/evidence quality lineage와 guard 교체 |
| `0013` | quality policy digest/evaluator | trusted identity backfill과 current INSERT guard |
| `0014` | memory UI와 Pack identity | nullable historical UI, immutable Pack identity |
| `0015`~`0018` | memory UI/schema SQL 방어 계층 | v2~v5 companion trigger가 모두 남는 누적 검증 경계 |
| `0019` | immutable artifact/evidence | artifact content UPDATE와 evidence UPDATE 차단 |
| `0020` | raw output monotonic purge | no-op 또는 terminal purge만 허용 |
| `0021`~`0023` | scheduler heartbeat observation | table/index, immutable UPDATE, shape·NUL INSERT guards |
| `0024` | compiler base/derivation lineage | intent/trigger version column과 compiler identity guards |
| `0025` | compiler v3.1 required fields | 단일 100-predicate trigger; D1 expression-depth 결함 지점 |
| `0026` | declarative publication policy | domain policy와 RunIntent/Run/Checkpoint ref, backfill, immutable update |
| `0027` | compiler v3.1 semantic lineage | source, server variables, pinned IDs와 nullable linkage guard |
| `0028`~`0029` | publication policy persistence parity | UTF-8 byte/NUL/surrogate/pointer와 TEXT storage guard |

`0025`의 `run_intent_compiler_lineage_v31_required_insert`는 `prompt_compiler_version = 'schedio-prompt-compiler-v3.1'` 아래 100개 predicate와 99개 최상위 `OR`를 가진다. D1/workerd의 expression-depth 100에서는 trigger 준비 단계가 실패하고 `d1_migrations`에도 `0025`가 기록되지 않는다. Wrangler는 그 자리에서 중단하므로 `0026` 이후 또는 일반적인 `0030`은 fresh DB에서 실행될 수 없다. Node `DatabaseSync`의 더 큰 기본 한도에서 통과하는 검사는 이 portability 결함의 증거가 아니다.

### 2.2 현재 SQL hash 기준선

아래 SHA-256은 현재 파일의 raw bytes에 대한 감사값이다. 후속 manifest는 이 목록을 그대로 포함하고, 파일명·hash를 `name + NUL + lowercaseHash + LF`로 연결한 ordered digest `6a1f7e65063b11eea1b1854a78461354a2b89ad6a85135da934c48fb1211c238`도 고정한다. 현재 `_journal.json` raw SHA-256은 `d1e768f82574df2cf7202a7c6bd1e584f7f3e70c78fcad84644a60f074e56f1e`이다.

```text
0000_wakeful_ma_gnuci.sql                                  9783e1d369715496fc735a34fe18fae313524a3f0ace7307885c59393331bf5f
0001_loose_khan.sql                                        7a59b21157ef562d070f5bebdcd3f9f32c42f316a5b59680f5ded1358e872f5e
0002_orange_riptide.sql                                    e2bc96badf29574f2516f09ccd09c50f07b44bb0f04bb799a3dc9df61277f2ae
0003_hesitant_riptide.sql                                  e4518445e5a244534b59dca1bb2359b8cd71d7a55e5a9e16c79da3a3583492a4
0004_high_joystick.sql                                     990ddbef19bacf92a2ce07194fcdde243eaeeb9709452150d7551f9326ba2011
0005_outstanding_otto_octavius.sql                         823d40613d0565cd1aeed2b29da9e86fee2ee90ac5545a7dcef9f07d497b03bb
0006_wonderful_magneto.sql                                 55a2d18f8084105839383a38c688a3d02c1ba8ff649de8debb154df64aa8f33d
0007_charming_blackheart.sql                               d43369ed698e1cb8abae9b8d7dd75e50182bc2b7caf58a7d8117d71c75644d1b
0008_schedule_trigger_versions.sql                         4b9d9820b7a658b9153490cc404feb26e2ffa48e201903a33f5ee052b66448ba
0009_mushy_komodo.sql                                      bf4c81660b09091d59e9aa6e16505ebfd9bb3dc9cc039d0c1af810dd5a56ed39
0010_schedule_dispatch_lineage_hardening.sql               16caa7a1c0ce1ec435e7e3245a9c0eae131e62e1a5864994821be68df5cbbeb6
0011_curious_wrecking_crew.sql                             5d21ede4b5717517b3e54ba6f7e926e749ecb429aee451ce718ae923c4a3c09b
0012_chubby_morgan_stark.sql                               6664e9e38f8f7dbb2f58001fa6dae116a36538e942120d715d20aef7f422da14
0013_steep_dagger.sql                                      0dac54ece0a05d231721035673173e84e1d17d8aea81f3313547a6841330be52
0014_cute_scorpion.sql                                     c2e177386c306d8ad161e54c40a91cc79220eb842b1e1c8deb504f2a944f859e
0015_memory_ui_contract_v2.sql                             81a3a38cf83886ec3f5632386580f6de6c9c5c0a4007b5f080d6044205253aec
0016_memory_ui_contract_v3.sql                             598751c56011c54e49fd6c162d72e08ffa6e0c4ccb417ec29c7a2d5d79c69991
0017_memory_ui_contract_v4.sql                             0c178ecd98f45cc1615312f461e6b1fe5620c2ffc439012afa385df4d2c24374
0018_memory_ui_contract_v5.sql                             d930de0ad4891b0fc2d16175cbef6787c3834131f5ed1183f6e7ff75998eec52
0019_result_artifact_integrity.sql                         f1ef4c87907bd94f6edee7c265b7a26907a5c15d20675100a7fb9106fdc89f91
0020_result_artifact_raw_purge.sql                         06761e6de69090505fe6ec61ad4123aadf511e3072b4330c8484a4fd3e00266b
0021_needy_tomas.sql                                       5549cc69abed0319f712d49e801b7bea6930f378e9c69643919c3441d0a593d4
0022_scheduler_tick_observation_guards.sql                 5ab334069903a02a7cf0dff8733def0f69d5e66e95792761f1b6041228f6b612
0023_scheduler_tick_observation_nul_guards.sql              a096945e67fd007b70c65e64de748ea324a12be7a1fee2a0078055b4116df01b
0024_compiler_input_lineage.sql                            c03cfa41ca8a10d9ce50df39b46ae07bdb5fa2ca8783729f8c244e8b63ad278a
0025_compiler_input_lineage_guards.sql                     b936d7a0231e52503f5a74c43b50330eef0bfbe08f86fe2a956065119cfd0a80
0026_declarative_publication_policy.sql                    f4d828106fcdde3f5cc6aee4b2e9e3240d4451e24586fb9fdda3ddab112f0e7f
0027_compiler_input_semantic_guards.sql                    b8ba622e892fee8bce13062c345ab6ed5075d3ea41ebf8d881442354ba7b9811
0028_declarative_publication_policy_persistence_parity.sql 179929ee5ec3de0fd90f91a2c5b81e0cc6f43c59578ccac878029046b9ba7848
0029_declarative_publication_policy_text_storage.sql       97b3977eedc4605bc4d7f5bf8d3e04b64b7b8565d789ee151022eaf4559e37f6
```

### 2.3 sealed Drizzle snapshot 기준선

아래 SHA-256은 `drizzle/meta/0000_snapshot.json`~`0029_snapshot.json` 현재 raw bytes를 파일명 순으로 직접 계산한 값이다. SQL 기준선과 같은 `name + NUL + lowercaseHash + LF` 연결 규칙의 ordered aggregate digest는 `99ac2df58dd6b26564376937ddcf558a072f3baafb0b0d90534a3dac09eff4e7`이다. 이 목록은 §13의 legacy byte freeze 대상이며, 후속 manifest generator가 읽을 canonical source다. 사람이 값을 다시 옮겨 적거나 Drizzle generate로 이 파일들을 갱신해서는 안 된다.

```text
0000_snapshot.json 0404fc3042b44a3c37ce4bce8049eb73f6a852084040402f5671fecedfb8d14d
0001_snapshot.json 89ed142148094a8d6eb49f971e1b6cfdb591dd30e829d0188a39586fd209694e
0002_snapshot.json 4c763573b31262ecf6ce8240ec843e4b6c24f4d7ffec4d7e650626060aaa29a1
0003_snapshot.json 97b6f841acdff9dd407c143afe49ed732d3fff9d9fecd88a1400ad4c83aa9c02
0004_snapshot.json 3a70a4c170259c91e515d4d2c75bace15eeb02de59da3b43557bbb82d7253159
0005_snapshot.json 4ecad229bb01347083a70535c2c689860c5432b527aef50d51f851398171fb72
0006_snapshot.json f5a29b3919cc6b284662831560c92f67d60c0819eb1785972db31cf406da3820
0007_snapshot.json f3b31d33c1dece5a0de824384bc7081983d0120036028c8aa6f0973024f22956
0008_snapshot.json ec14970d02def4f8273bf27105e7d9c7212366388a9f128f9c11914c0728001e
0009_snapshot.json 940f43937dc9b6f841545e2fe9c8f309b62238ad822f0deebef9ea90b96bf71a
0010_snapshot.json f06830693ee0b503da152a3b29377bcc0665e010689532c8eb51a0d00e034530
0011_snapshot.json 14f896848d26b923cfc56193fe03f3fabe70e36aa4f004c6ef38c9292fa4e779
0012_snapshot.json cba9cc4817d56fa0691893bd82b7beb235c471c40d02d1a462bdafc65496a93f
0013_snapshot.json 7cb91bd816c1035b9dca54e82a4fc8b3e3f970f5aa203e55457ecdca56229546
0014_snapshot.json 1c7a20c818780c09e341e2827c9af51c7bf99a233a8c1dad778fbf1d8dd5905c
0015_snapshot.json 30ec3fb5d536e448117a94d244274cd451a99ba3f5718a6127c705b124333879
0016_snapshot.json 953faaad073f2640eed7c05c66aa6b75abb122b12391b80023e0a5e41acaa289
0017_snapshot.json 3ee7dd36cb5a6037484bfc757a07b4935412de338d6715c4bbf294bc20a05375
0018_snapshot.json 685cad5325c969ce8ffe702dc5adb7b8e762f87e1eaa10c15a8312bd2e669493
0019_snapshot.json 2dca3019c126c312ffd43a1e3f011a9dec88150c34610e8aec46b3e2477baed5
0020_snapshot.json ccc5d2bebfe3950917ff05eb4fef388851e0c95d36e45c1017e4be563ceced53
0021_snapshot.json 3dc9cad5665ba771ac5ff0bf7c99509989a5b3175fd79da2b08cae2a08796e28
0022_snapshot.json 76100474e52cd317cce7d0d380824e5724fc8e80043b0659dbc610eb853dbee7
0023_snapshot.json 72daadf24aefd7b67eb4d204e21fc2571c77d394ec3a8aa6f8290367ca7b4562
0024_snapshot.json 5475b6a43f662ce9dc75d4baa7a5510cac4a3f3b1a5c2ab438b18290a7ac45cd
0025_snapshot.json c8544a560177382788250c583aa51c0a1337e97eb568ef7cdf912a001cfc045c
0026_snapshot.json e5ec0658b413208d6503e6c4df4978c1d014ca9c9b283476358b30b670bb111e
0027_snapshot.json 51bf7315e3afff7fe8a40e6f56b71f64c75da3c1b5b7da6fa76e85c0319fc320
0028_snapshot.json f0ed69c3d132d4ca7ea966891290a404b96761ce997b02f1882ad73da29c53ea
0029_snapshot.json 4a8a4a15323bbc0332f80ba0d7f638e01559411067686c8116d83457eb2b1d66
```

### 2.4 manual trigger inventory

Drizzle snapshot만으로는 manual SQL trigger를 복원하거나 검증할 수 없다. `0029` 완료 시점의 effective trigger는 50개다. manifest에는 각 trigger의 `name`, target table, timing/event, normalized SQL SHA-256과 마지막 정의 source migration을 저장한다.

```text
domain_definition_memory_ui_contract_v2
domain_definition_memory_ui_contract_v3
domain_definition_memory_ui_contract_v4
domain_definition_memory_ui_contract_v5
domain_definition_memory_ui_immutable
domain_definition_memory_ui_required
domain_definition_pack_identity_immutable
domain_definition_publication_policy_immutable
domain_definition_publication_policy_insert_guard
domain_definition_publication_policy_persistence_parity_insert
domain_definition_publication_policy_text_storage_insert
domain_definition_quality_identity_immutable
domain_definition_quality_identity_required
domain_definition_quality_policy_immutable
evidence_snapshot_immutable
evidence_snapshots_quality_immutable
evidence_snapshots_quality_lineage_valid
execution_checkpoint_publication_policy_ref_immutable
execution_checkpoints_no_update
execution_checkpoints_quality_lineage_valid
execution_run_publication_policy_ref_immutable
execution_runs_pinned_inputs_immutable
result_artifact_content_immutable
result_artifact_raw_output_monotonic
run_intent_compiler_lineage_immutable
run_intent_compiler_lineage_v31_required_insert
run_intent_compiler_lineage_v31_semantics_insert
run_intent_compiler_lineage_validate_insert
run_intent_publication_policy_ref_immutable
run_intents_pinned_inputs_immutable
run_intents_quality_inputs_immutable
run_intents_quality_lineage_valid
run_intents_schedule_idempotency_valid
run_intents_schedule_lineage_valid
run_intents_schedule_pins_required
schedule_trigger_compatibility_primary_immutable
schedule_trigger_compatibility_primary_type_insert
schedule_trigger_compiler_lineage_immutable
schedule_trigger_compiler_lineage_validate_insert
schedule_trigger_identity_rejects_cross_trigger_insert
schedule_trigger_identity_rejects_cross_trigger_update
schedule_trigger_identity_requires_active_version_insert
schedule_trigger_identity_requires_active_version_update
schedule_trigger_version_rejects_cross_trigger_pointer
schedule_trigger_versions_no_update
scheduled_checkpoint_requires_intent_lineage
scheduled_execution_run_requires_intent_lineage
scheduler_tick_observations_immutable
scheduler_tick_observations_reject_nul_insert_v3
scheduler_tick_observations_validate_insert_v2
```

Epoch entry에서는 `run_intent_compiler_lineage_v31_required_insert` 한 개를 제거하고 동일 predicate를 나눈 네 companion trigger와 receipt 불변 trigger `schedio_migration_epochs_no_update`, `schedio_migration_epochs_no_delete`를 추가한다. 또한 실제 Workerd/D1 검증에서 16-way `UNION ALL` 제한이 확인된 `run_intent_compiler_lineage_v31_semantics_insert`는 같은 physical trigger 이름·event·오류를 유지하면서 원본 top-level predicate와 nullable linkage 4개씩의 결정적 `CASE` guard로 재작성한다. 이는 trigger 수를 바꾸지 않는 승인된 Workerd 호환 변환이며 원본↔재작성 mutation equivalence로 봉인한다. 따라서 C01/publication 후속 migration 전 inventory 계산은 여전히 `50 - 1 + 4 + 2 = 55`다. 두 receipt trigger와 재작성된 semantics trigger SQL hash는 epoch-entry trigger inventory와 normalized `sqlite_schema` digest에 포함한다.

### 2.5 현재 migration runner와 packaging 구현

- [Drizzle config](../../drizzle.config.ts), [Vite config](../../vite.config.ts)와 [restore rehearsal config](../../tests/wrangler.restore.jsonc)는 모두 current forward인 `migrations/epoch-0002/forward`를 가리키며 봉인된 `drizzle/`이나 epoch-0001을 generation 경로로 사용하지 않는다.
- [Sites build plugin](../../build/sites-vite-plugin.ts)은 `migrations/` 전체를 package한 뒤 manifest와 bootstrap/adopt/forward SQL의 source·packaged hash를 다시 검증한다.
- [D1 CLI](../../scripts/migration-epoch/d1-cli.mjs)는 allowlist된 generated/restore Wrangler config와 `DB` binding만 사용한다. `inspect`, `plan`, exact `--approve-plan` apply, 명시적 local ephemeral-empty migrate를 분리하고 raw `wrangler d1 migrations apply`를 호출하지 않는다.
- [self-host migrator](../../scripts/self-host-migrate.mjs)는 read-only inspect, explicit service-stop, WAL checkpoint와 immutable backup/candidate identity, plan, apply, activation을 분리한다. [self-host startup](../../scripts/self-host-start.mjs)은 pointer가 있으면 exact `epoch_current` candidate만 연다.
- [Playwright](../../playwright.config.ts), IT Trend Playwright와 integration fixture는 raw apply 대신 local ephemeral-empty planner를 사용한다.
- unmodified exact legacy D1의 Workerd schema-load 실패는 성공한 in-place adoption으로 가장하지 않고 `unknown`/zero-transition으로 닫는다.

남은 공백은 구현이 아니라 실제 환경별 실행·운영 승인이다. 각 DB의 inspect/plan/apply, D1 또는 self-host active binding 전환과 old DB 폐기는 아래 §10·§12의 별도 gate를 거쳐야 한다.

## 3. 구현된 epoch 구조

현재 저장소는 다음 구조를 사용한다. 기존 `drizzle/`과 그 journal/snapshot은 위치와 bytes를 유지한다.

```text
drizzle/                                  # legacy-v1 archive; default apply 금지
migrations/
  manifests/
    epoch-0001.json                       # canonical immutable manifest
    epoch-0002.json                       # epoch-0001 bytes/hash를 predecessor로 봉인
  epoch-0001/
    bootstrap/
      1000_epoch_0001_baseline.sql        # empty DB 전용
    adopt-legacy/
      1001_epoch_0001_legacy_split.sql    # exact 0000..0029 전용
    forward/
      1100_prompt_version_governance.sql
      1101_publication_pipeline_lineage.sql
      ...                                 # 이후 모든 공통 forward migration
    meta/
      _journal.json                       # forward generation journal
  epoch-0002/
    forward/
      1200_domain_publication_evaluator_authority.sql
```

파일 번호는 전역에서 충돌하지 않는다. bootstrap과 adopt는 서로 배타적이며 일반 runtime config가 직접 가리키지 않는다. `epoch-0002.json`은 봉인된 epoch-0001 manifest raw-byte SHA-256과 self digest를 predecessor로 고정하고, empty/legacy 경로는 기존 1000/1001/1100/1101 bytes를 그대로 사용한 뒤 1200을 적용한다. 이미 epoch-0001-current인 경로는 1200 한 건만 계획하며 두 경로는 같은 schema/trigger/ledger/receipt current state로 수렴한다.

`1000_epoch_0001_baseline.sql`은 empty DB에 현재 `0029` 결과 schema를 직접 만들되 oversized trigger 대신 split trigger를 처음부터 생성한다. historical backfill SQL을 재생하지 않는다. baseline의 table/index/trigger DDL은 legacy+split의 normalized `sqlite_schema`와 같아야 한다.

`1001_epoch_0001_legacy_split.sql`은 exact legacy-complete DB에서만 required 원본 trigger를 drop하고 네 companion trigger를 만들며, 위에서 승인한 semantics trigger를 같은 이름의 Workerd-safe 결정적 guard로 교체한다. 이 두 trigger 변환과 receipt 구조 외 table data나 다른 schema object는 변경하지 않는다.

두 SQL은 `schedio_migration_epochs` append-only receipt table을 같은 정의로 만들고 source별 entry receipt를 insert한다. 이후 각 forward migration도 같은 transaction에서 receipt 한 행을 append한다. `(epoch_id, branch, phase_index)`가 primary identity이며 receipt에는 다음을 저장한다.

```text
epoch_id                    epoch-0001 (phases 0~2) | epoch-0002 (phase 3/1200)
branch                      fresh | legacy
phase_index                 0(entry) | 1..N(forward prefix)
phase_name                  epoch_entry | exact forward migration name
manifest_digest             canonical manifest payload SHA-256
source_kind                 fresh | legacy-0000-0029
source_schema_digest        empty sentinel | legacy-complete sqlite_schema SHA-256
state_schema_digest         해당 phase 완료 직후 sqlite_schema SHA-256
state_ledger_digest         해당 phase 완료 직후 exact ordered ledger SHA-256
state_contract_hash         manifest가 고정한 해당 state receipt projection SHA-256
previous_contract_hash      phase 0은 null, 그 외에는 직전 state_contract_hash
tool_contract_version       schedio-migration-planner-v1
applied_at                  UTC ISO timestamp
```

`state_contract_hash`는 `applied_at`을 제외한 위 stable field의 canonical JSON SHA-256이다. 한 상태의 receipt hash는 phase 0부터 현재 phase까지의 stable receipt projection 배열 SHA-256이며 manifest `states.*.receiptProjectionSha256`과 대조한다. 이로써 실행 시각이 달라도 허용 상태 hash를 미리 봉인할 수 있다.

Manifest와 receipt가 서로의 digest를 포함하는 순환을 끊기 위해 receipt/state hash를 계산할 때에만 `manifest_digest`를 정확한 토큰 `schedio-manifest-self-v1`로 정규화한다. 이 투영 계약은 `projectionContractVersion`으로 버전 관리하며, manifest payload에는 토큰 정규화된 receipt/state hash가 들어간다. 실제 DB receipt에는 최종 `manifestDigest`를 저장하고 inspector는 먼저 그 실제 값이 최종 digest와 정확히 같은지 확인한 뒤, 토큰 정규화 투영으로 `state_contract_hash`와 receipt chain hash를 검증한다. 따라서 실제 digest 위조와 투영 토큰·hash 위조는 모두 거절된다.

`schedio_migration_epochs_no_update`와 `schedio_migration_epochs_no_delete`는 receipt UPDATE/DELETE를 각각 거절하며 baseline/adopt transaction에서 table과 함께 설치된다. 두 trigger 자체도 entry manual inventory와 schema digest에 포함한다. 다음 phase와 다음 epoch는 기존 행을 바꾸지 않고 새 row를 append한다. self-host startup은 active pointer가 모든 forward를 끝낸 `epoch_current`의 exact receipt/ledger/schema hash인지 검증한다. D1 애플리케이션 readiness와 binding 전환은 이 검증을 포함하는 별도 DB별 승인 gate다.

## 4. sealed predecessor와 current immutable manifest 계약

`epoch-0001.json`은 고정 contract/projection version, exact branch file 구조, legacy seal, 1000/1001/1100/1101 state·receipt chain과 digest를 담은 sealed predecessor다. current `epoch-0002.json`은 그 파일의 raw-byte SHA-256과 self digest를 `previousEpoch`으로 고정하고, 같은 migration bytes에 1200만 append한 canonical manifest다. planner는 epoch-0002만 current authority로 로드하되 predecessor의 self digest와 raw bytes까지 다시 검증한다. 각 `manifestDigest`는 그 필드 자체를 제외한 payload의 canonical UTF-8 bytes에 대한 SHA-256이며 생성 후 수정하지 않고 변경이 필요하면 다음 epoch를 만든다.

필수 필드의 구조는 다음과 같다. 아래 큰 예시는 sealed epoch-0001 predecessor의 core shape이며, 가독성을 위해 배열 원소를 줄였다. 생성된 manifest의 `legacy.snapshots`에는 §2.3의 30개 name/hash pair가 같은 순서와 전체 64자리 hash로 빠짐없이 들어가야 한다.

```json
{
  "contractVersion": "schedio-migration-manifest-v1",
  "projectionContractVersion": "schedio-migration-receipt-projection-v1",
  "manifestDigestNormalizationToken": "schedio-manifest-self-v1",
  "epochId": "epoch-0001",
  "legacy": {
    "journalSha256": "...",
    "orderedSqlSha256": "...",
    "orderedSnapshotSha256": "99ac2df58dd6b26564376937ddcf558a072f3baafb0b0d90534a3dac09eff4e7",
    "files": [{ "name": "0000_...sql", "bytesSha256": "..." }],
    "snapshots": [{ "name": "0000_snapshot.json", "bytesSha256": "0404fc..." }],
    "ledgerNames": ["0000_...", "...", "0029_..."],
    "prefixSchemaDigests": { "through-0000": "...", "through-0029": "..." }
  },
  "branches": {
    "bootstrap": [{ "name": "1000_...sql", "bytesSha256": "..." }],
    "adoptLegacy": [{ "name": "1001_...sql", "bytesSha256": "..." }],
    "forward": [{ "name": "1100_...sql", "bytesSha256": "..." }]
  },
  "sqliteSchemaDigests": {
    "legacyComplete": "...",
    "epochEntry": "...",
    "afterForward": "..."
  },
  "manualTriggers": [{
    "name": "...",
    "table": "...",
    "timing": "BEFORE",
    "event": "INSERT",
    "normalizedSqlSha256": "...",
    "source": "0029_...sql"
  }],
  "triggerInventories": {
    "legacyComplete": { "count": 50, "sha256": "...", "names": ["..."] },
    "epochEntry": { "count": 55, "sha256": "...", "names": ["..."] },
    "after1100": { "count": 59, "sha256": "...", "names": ["..."] },
    "after1101": { "count": 66, "sha256": "...", "names": ["..."] }
  },
  "allowedLedgers": {
    "fresh": ["1000_...", "1100_...", "1101_..."],
    "legacy": ["0000_...", "...", "0029_...", "1001_...", "1100_...", "1101_..."]
  },
  "states": {
    "fresh": [
      { "name": "epoch_entry", "schemaSha256": "...", "ledgerSha256": "...", "receiptProjectionSha256": "...", "triggerInventorySha256": "..." },
      { "name": "forward_prefix_1", "schemaSha256": "...", "ledgerSha256": "...", "receiptProjectionSha256": "...", "triggerInventorySha256": "..." },
      { "name": "epoch_current", "schemaSha256": "...", "ledgerSha256": "...", "receiptProjectionSha256": "...", "triggerInventorySha256": "..." }
    ],
    "legacy": [
      { "name": "epoch_entry", "schemaSha256": "...", "ledgerSha256": "...", "receiptProjectionSha256": "...", "triggerInventorySha256": "..." },
      { "name": "forward_prefix_1", "schemaSha256": "...", "ledgerSha256": "...", "receiptProjectionSha256": "...", "triggerInventorySha256": "..." },
      { "name": "epoch_current", "schemaSha256": "...", "ledgerSha256": "...", "receiptProjectionSha256": "...", "triggerInventorySha256": "..." }
    ]
  }
}
```

Current epoch-0002는 위 payload를 복사해 수정하는 임의 문서가 아니라 generator가 predecessor bytes에서 결정적으로 연장한 별도 seal이다. 핵심 추가 shape는 다음과 같고 실제 manifest는 기존 branch/source seal 전체도 그대로 포함한다.

```json
{
  "epochId": "epoch-0002",
  "previousEpoch": {
    "epochId": "epoch-0001",
    "manifestDigest": "sha256:6dd66830f9cef9957db6fb661f159a50d6f9e9028d7b9e6bb15227679fcafbd7",
    "manifestBytesSha256": "83cd77798a18d81dd495bbfb67e8d8b22473728e37dd40eb71a32f2eda393739"
  },
  "branches": {
    "forward": [
      { "name": "1100_prompt_version_governance.sql", "bytesSha256": "..." },
      { "name": "1101_publication_pipeline_lineage.sql", "bytesSha256": "..." },
      { "name": "1200_domain_publication_evaluator_authority.sql", "bytesSha256": "..." }
    ]
  },
  "triggerInventories": {
    "after1200": { "count": 69, "sha256": "..." }
  }
}
```

`legacy.snapshots` 30개와 `orderedSnapshotSha256`의 실제 값은 §2.3 기준선을 그대로 사용하는 generated manifest source다. epoch-0001 predecessor는 `sha256:6dd66830f9cef9957db6fb661f159a50d6f9e9028d7b9e6bb15227679fcafbd7`로 self-seal됐고 55→59→66을 포함한다. current epoch-0002는 `sha256:c3856a8d8d54ac00661a866656cef657f33f7c37d3d2759752a3fd087452add1`로 self-seal됐으며 predecessor의 raw-byte digest, 기존 세 receipt projection, epoch-0002 1200 receipt와 fresh/legacy `epoch_current`의 69-trigger schema·ledger·receipt hash를 포함한다. [epoch-0001 generator](../../scripts/migration-epoch/generate-epoch-0001.mjs)와 [epoch-0002 generator](../../scripts/migration-epoch/generate-epoch-0002.mjs)는 기본 `--check`에서 sealed bytes를 재검증하고 같은 epoch overwrite를 거절한다. 실제 DB receipt는 여전히 DB별 apply 승인 전에는 존재하지 않는다.

### 4.1 `sqlite_schema` 정규화

Schema digest는 다음 query 결과를 사용한다.

```sql
SELECT type, name, tbl_name, sql
FROM sqlite_schema
WHERE name NOT LIKE 'sqlite_%'
  AND name NOT IN ('d1_migrations', 'schedio_migration_epochs')
ORDER BY type, name, tbl_name;
```

정규화는 정규식 whitespace 치환으로 구현하지 않는다. SQLite lexical tokenizer를 vendoring해 comment와 token 사이 whitespace만 정규화하고 quoted identifier, string/blob literal과 Unicode code point는 그대로 보존한다. 각 row를 `[type,name,tblName,normalizedSql]` canonical JSON으로 만들고 전체 배열의 UTF-8 bytes를 SHA-256한다. `sql IS NULL`, 중복 object, 알 수 없는 object type은 unknown state다.

`d1_migrations`는 schema hash에서 제외하는 대신 exact ordered ledger로 따로 검증한다. `schedio_migration_epochs`도 receipt 내용과 manifest digest로 별도 검증한다. 이 분리 덕분에 fresh와 legacy branch의 migration 이름은 달라도 application schema는 같은 digest로 수렴할 수 있다.

## 5. adoption 상태 머신

상태 검사는 read-only `inspect` 단계에서 수행한다. self-host inspector는 `d1_migrations`를 만들기 전에 `sqlite_schema`를 읽고, Wrangler inspector는 remote query의 JSON 결과를 동일한 pure classifier에 넣는다. 임의 환경변수로 migration directory를 주입하지 않고 manifest에 등록된 절대 경로만 허용한다.

Current manifest의 forward 파일을 순서대로 `F1..FN`이라 한다. epoch-0002의 sealed 목록은 `F1=1100`, `F2=1101`, `F3=1200`, 즉 `N=3`이며 F1·F2 bytes는 epoch-0001 predecessor와 exact 동일하다. branch `b`별 entry ledger는 `L_fresh(0)=[1000]`, `L_legacy(0)=[0000..0029,1001]`이고, `L_b(n)=L_b(0)+[F1..Fn]`이다. `R_b(n)`은 entry부터 phase `n`까지의 stable receipt projection 배열이다. Manifest generator는 모든 `b,n`에 대해 다음 네 값을 고정한다.

```text
S(n)       normalized sqlite_schema SHA-256
G(n)       exact manual trigger inventory SHA-256
LHash_b(n) canonical ordered ledger L_b(n) SHA-256
RHash_b(n) canonical stable receipt projection R_b(n) SHA-256
```

`S(n)`과 `G(n)`은 두 branch가 같아야 하지만 ledger와 receipt는 source branch가 다르므로 `LHash_b(n)`, `RHash_b(n)`은 branch별 값이다. 상태 판정은 네 hash를 모두 exact 비교하며 하나라도 빠지거나 다른 조합은 허용하지 않는다.

| 상태 | 판정 조건 | 허용 행동 |
|---|---|---|
| `empty` | application object가 0개이고 migration ledger가 없거나 빈 `d1_migrations`만 존재하며 unknown object/trigger가 없음 | explicit fresh approval 후 bootstrap → entry hash 검증 → common forward |
| `exact_legacy_complete` | ledger가 `0000`~`0029` exact ordered list이고 legacy SQL/journal hash, `legacyComplete` schema hash, 50-trigger inventory, FK check가 모두 일치하며 epoch receipt가 없음 | backup 승인 후 adopt-legacy split → entry hash 검증 → common forward |
| `epoch_entry(b)` | ledger가 정확히 `L_b(0)`, receipt가 정확히 `R_b(0)`, schema가 `S(0)`, trigger inventory가 `G(0)`이며 `G(0)`의 count가 55 | 오직 `F1` transaction 허용 |
| `forward_prefix(b,n)` | `1 <= n < N`이고 ledger/receipt/schema/trigger가 정확히 `LHash_b(n)`/`RHash_b(n)`/`S(n)`/`G(n)` | 오직 `F(n+1)` transaction 허용 |
| `partial` | ledger가 manifest의 정확한 legacy prefix이면서 해당 prefix schema hash와 inventory가 일치하되 `0029`까지 완료되지 않음. 대표적으로 `0000`~`0024` 뒤 `0025` 실패 | 자동 migration 금지. write freeze, export, 새 empty DB bootstrap, 승인된 data-only import로 복구 |
| `unknown` | non-prefix ledger, 누락·중복·순서 변경, SQL/schema/trigger hash mismatch, unknown object, ledger와 schema 불일치, receipt 불일치, 알려진 DB에 extra migration이 존재 | 모든 migration·application write 금지. DBA 조사와 별도 사용자 결정 필요 |
| `epoch_current(b)` | `n=N`이고 ledger/receipt/schema/trigger가 정확히 `LHash_b(N)`/`RHash_b(N)`/`S(N)`/`G(N)` | migration 없음; application readiness 허용 |

분류 query가 실패하거나 hash를 계산할 수 없어도 `unknown`이다. partial을 “이어 적용”하거나 `d1_migrations`에 가짜 완료 row를 넣지 않는다. `0000`~`0024` DB에 split `0025`만 수동 적용해 legacy-complete로 가장하는 것도 금지한다.

Inspector는 plan JSON에 DB identifier, branch, 최초 state, manifest digest, backup digest, row-count summary와 `[before state hashes, migration byte hash, after state hashes]` ordered transition 전부를 넣고 plan digest를 발급한다. `apply`는 `--approve-plan <digest>`가 없으면 zero-write로 중단한다.

각 bootstrap/adopt/forward unit은 **schema SQL 전체 + `d1_migrations` ledger INSERT 1개 + `schedio_migration_epochs` receipt INSERT 1개**를 하나의 DB transaction으로 실행한다. self-host는 `BEGIN IMMEDIATE`/commit을, D1 adapter는 동일한 원자성을 보장하는 D1 batch를 사용한다. raw `wrangler d1 migrations apply`처럼 ledger commit 경계를 planner가 보장하거나 검증할 수 없는 executor는 cutover apply에 사용할 수 없다. transaction 직전 inspector 결과는 approved plan의 exact `before` 네 hash와 같아야 하고, commit 직후 재검사는 exact `after` 네 hash로 수렴해야 다음 unit을 시작한다.

Crash가 transaction commit 전이면 DDL·ledger·receipt가 모두 이전 prefix로 rollback되고, commit 후 응답 전에 발생하면 셋 모두 다음 prefix로 남는다. 재시작한 `inspect`는 따라서 `epoch_entry`, `forward_prefix(n)` 또는 `epoch_current` 중 하나로만 분류된다. `apply --resume --approve-plan <digest>`는 현재 상태가 승인 plan의 exact ordered prefix이고 DB/manifest/backup identity가 그대로일 때 그 다음 unit부터 재개한다. 아니면 suffix plan을 새로 만들고 다시 승인해야 한다. ledger만 있거나 receipt만 있거나 schema가 예상 phase와 다른 half-state는 `unknown`이며 repair write도 하지 않는다. `epoch_current` 이름은 `n=N`, 즉 모든 forward가 끝난 경우에만 사용한다.

## 6. legacy-complete forward trigger split

`1001_epoch_0001_legacy_split.sql`은 원본 `run_intent_compiler_lineage_v31_required_insert`를 drop하고 다음 네 trigger를 만든다.

```text
run_intent_compiler_lineage_v31_required_insert_p01
run_intent_compiler_lineage_v31_required_insert_p02
run_intent_compiler_lineage_v31_required_insert_p03
run_intent_compiler_lineage_v31_required_insert_p04
```

구현은 원본 top-level predicate를 bounded SQL tokenizer로 추출해 원래 순서의 `P001`~`P100`으로 고정하고 25개씩 나눈다. 표현식을 완화하지 않으며 각 trigger는 같은 `prompt_compiler_version` gate와 같은 `RAISE(ABORT, 'run intent compiler v3.1 required lineage is invalid')`를 사용한다.

JSON root가 malformed일 때 companion trigger 실행 순서에 의존하지 않도록 각 part는 공통 structural precondition을 bounded `CASE`로 먼저 검사한다. 이 precondition은 invalid 입력을 같은 abort code로 수렴시키며 valid 입력의 predicate 집합을 바꾸지 않아야 한다. SQL AST equivalence test와 predicate별 mutation matrix가 이 조건을 증명하지 못하면 cutover를 승인하지 않는다.

Migration은 기존 50-trigger inventory와 정확히 대조한 뒤에만 실행한다. 적용 후에는 원본 이름이 없고 네 part와 receipt UPDATE/DELETE 거절 trigger 두 개가 존재하며, 나머지 49개 trigger의 normalized SQL hash가 불변이어야 한다. 따라서 entry inventory는 정확히 55개다. receipt table·두 guard·receipt 한 행 외 business table/index/data row count 변화는 0이어야 한다.

## 7. fresh baseline

Baseline은 현재 [Drizzle schema](../../db/schema.ts)의 table/index graph만 복사하는 파일이 아니다. 다음을 모두 포함해야 한다.

- `0029`까지의 최종 table, column affinity/default/FK/index 정의
- `0010`·`0012`에서 교체된 최신 schedule/run/checkpoint guard만 포함한 effective definition
- 누적되는 memory UI v2~v5, artifact/evidence, scheduler, compiler, publication manual trigger
- 원본 `0025` 대신 검증된 네 split trigger
- append-only `schedio_migration_epochs` receipt table/guard
- empty DB에 의미 없는 historical backfill은 제외하되 fresh chain 최종 default와 동일한 초기 의미

Baseline은 `CREATE ... IF NOT EXISTS`로 unknown schema를 조용히 채택하지 않는다. 반드시 empty state에서만 실행하며 object가 하나라도 예상과 다르면 planner가 먼저 거절한다. 적용 직후 `PRAGMA foreign_key_check = 0`, `PRAGMA quick_check = 'ok'`, exact object/trigger inventory와 `epochEntry` digest를 확인한다.

## 8. 공통 forward migration 구현 계약

### 8.1 `1100_prompt_version_governance.sql` — BP-C01

`1100` 도입 전에는 application CAS와 restore-as-new만 새 PromptVersion을 만들고 DB의 직접 UPDATE/DELETE와 legacy creator UPDATE가 남아 있었다. 현재 `1100`은 `prompt_versions_no_update`와 exact approved erasure authorization 기반 DELETE guard를 설치하고, [legacy claim](../../lib/server/schedioRepository.ts)은 PromptVersion creator를 더 이상 UPDATE하지 않는다. [permanent delete](../../lib/server/dataLifecycle.ts)는 server preview guard와 exact owner/workspace/revision/name digest를 확인한 뒤 authorization 생성·감사·삭제·1회 소비·automation 삭제를 한 D1 batch에 묶는다.

구현된 계약은 다음과 같다.

1. Cutover preflight에서 `created_by_id='legacy'` prompt 수와 소유자를 보고한다. 자동 owner 추정은 금지한다. 0건이 아니면 사용자가 명시적으로 승인한 owner mapping을 별도 adoption data step에서 먼저 적용하고 그 결과를 audit receipt로 남긴다.
2. 새 migration 이후 `prompt_versions`의 모든 UPDATE를 거절한다. runtime `claimLegacyRows`는 prompt를 더 이상 UPDATE하지 않도록 같은 배포 단위에서 제거한다.
3. 일반 DELETE도 거절한다. 사용자 승인 permanent erasure만 통과시키기 위해 `automation_erasure_authorizations` append-only table을 만든다. authorization은 exact automation/owner/workspace/revision, confirmation-name digest, 승인 actor/time과 1회 state를 보존한다.
4. PromptVersion DELETE trigger는 같은 automation의 유효한 `approved` authorization이 있을 때만 허용한다. lifecycle transaction은 authorization을 `consumed`로 한 번 전이시키고 기존 operation event를 남긴다. authorization 위조를 HTTP에서 만들 수 없도록 서버 preview·archive·name·revision 확인과 ownership 검사를 유지한다.
5. authorization UPDATE는 `approved → consumed` 한 번만, DELETE는 전부 거절한다. 실패한 batch는 authorization 소비와 data delete를 함께 rollback해야 한다.

이 방식은 보존 기간 중 history 불변성과 명시적 사용자 erasure를 구분한다. “permanent delete에서도 PromptVersion을 영구 보존한다”는 대안은 개인정보·제품 의미를 바꾸므로 권고안 대신 선택하려면 별도 사용자 승인이 필요하다. SQLite trigger만으로 최종 사용자 의사를 증명할 수 없으므로 DB permit와 서버 승인 계약을 둘 다 테스트해야 한다.

Migration acceptance에는 direct UPDATE 거절, permit 없는 DELETE 거절, stale/타 소유자 permit 거절, 정확한 erasure transaction 성공, 평상시 edit/restore-as-new append, 기존 queued run의 prompt ID·compiled bytes 불변이 포함된다.

`1100` trigger delta는 다음 네 개로 고정한다.

```text
prompt_versions_no_update
prompt_versions_delete_requires_erasure_authorization
automation_erasure_authorizations_state_transition_only
automation_erasure_authorizations_no_delete
```

`after1100` inventory는 entry 55개에 위 네 개를 더한 59개다. manifest는 이름뿐 아니라 전체 normalized SQL hash 목록과 aggregate inventory hash를 별도 phase로 봉인한다.

### 8.2 `1101_publication_pipeline_lineage.sql` — BP-C04/E09/E10

legacy `0026`까지만 놓고 보면 publication policy ref를 RunIntent/Run/Checkpoint에 추가하고 UPDATE를 막지만, current v2 pipeline의 `result_validator_version`, policy ref와 Pack ref를 네 실행 표면에서 서로 결박하지 않으며 EvidenceSnapshot에는 publication policy ref가 없다.

구현된 `1101`은 historical row를 덮어쓰지 않고 nullable column을 추가한다.

```text
run_intents.publication_pipeline_ref_json
execution_runs.publication_pipeline_ref_json
execution_checkpoints.publication_pipeline_ref_json
evidence_snapshots.publication_policy_ref_json
evidence_snapshots.publication_pipeline_ref_json
```

`publication_pipeline_ref_json`은 다음 exact 구조를 가진다.

```json
{
  "contractVersion": "schedio-publication-pipeline-ref-v1",
  "identity": "schedio-publication-pipeline-v2:{...}",
  "genericEvaluatorRef": { "id": "...", "version": "...", "implementationDigest": "sha256:..." },
  "declarativePolicyRef": { "domainDefinitionVersionId": "...", "domainDefinitionVersion": 1, "contractVersion": "1.0", "policyVersion": "...", "policyDigest": "sha256:...", "evaluatorVersion": "..." },
  "packRef": { "id": "...", "version": "...", "contractVersion": "1.0", "implementationDigest": "sha256:..." },
  "packEvaluatorRef": null
}
```

Predefined Pack evaluator가 있으면 `packEvaluatorRef`에 id/version/digest와 같은 exact `packRef`를 넣는다. trusted registry가 계산한 구조만 application에서 생성하지만, D1 guard도 다음 parity를 강제한다.

- current `schedio-publication-pipeline-v2:` intent는 policy/pipeline ref와 exact TEXT JSON storage를 모두 요구한다.
- policy ref는 intent가 가리킨 exact DomainDefinitionVersion의 id/version/policy digest/evaluator/version과 일치한다.
- pipeline의 policy ref는 별도 policy ref와 같고, pack ref는 intent `pack_ref_json`과 DomainDefinitionVersion의 네 Pack identity와 같다.
- generic evaluator ref는 현재 고정 ref와 같고 pack evaluator ref는 `null`이거나 자기 안의 pack ref가 exact pack과 같다.
- `identity`는 canonical pipeline payload와 같고 기존 `result_validator_version`과 byte-for-byte 같다.
- materialized Run은 intent가 있으면 intent policy/pipeline과 같고, manual/replay도 exact DomainDefinitionVersion·Pack columns와 일치해야 한다.
- EvidenceSnapshot의 두 ref는 parent Run과 같아야 한다.
- Checkpoint의 policy/pipeline, existing `result_validator_version`, Pack ref는 parent Run 및 intent가 있으면 intent와 모두 같아야 한다.
- 새 column UPDATE는 거절한다. EvidenceSnapshot은 기존 whole-row immutable guard도 유지한다.

기존 row는 새 column이 `NULL`인 historical lineage로 남기며 backfill하지 않는다. 새 current v2 INSERT만 exact ref를 요구한다. current application read가 historical `NULL`을 verified current로 승격하지 않도록 compatibility adapter도 같은 구현 단위에서 수정해야 한다.

이 migration은 application insert 순서 `ExecutionRun → EvidenceSnapshot → ExecutionCheckpoint`를 전제로 각 INSERT 시 이미 존재하는 parent만 조회한다. Checkpoint가 아직 없는 Run/Evidence guard에서 미래 row를 조회해서는 안 된다. 최종 Checkpoint guard가 전체 네 표면을 닫는다.

`1101` trigger delta는 다음 일곱 개로 고정한다. EvidenceSnapshot은 기존 whole-row immutable trigger가 UPDATE를 이미 거절하므로 별도 UPDATE trigger를 중복 추가하지 않는다.

```text
run_intent_publication_pipeline_ref_immutable
run_intent_publication_pipeline_insert_guard
execution_run_publication_pipeline_ref_immutable
execution_run_publication_pipeline_insert_guard
evidence_snapshot_publication_pipeline_insert_guard
execution_checkpoint_publication_pipeline_ref_immutable
execution_checkpoint_publication_pipeline_insert_guard
```

`after1101` inventory는 `after1100` 59개에 위 일곱 개를 더한 66개다. `epochEntry(55)`, `after1100(59)`, `after1101(66)`은 서로 다른 단계별 manifest inventory이며, 1100/1101 trigger를 entry 수에 미리 섞지 않는다.

### 8.3 `1200_domain_publication_evaluator_authority.sql` — fixed evaluator authority

`1101` 단독 상태에서는 caller가 `packEvaluatorRef`와 pipeline identity를 함께 다시 계산하면 evaluator 유무·id/version/digest의 독립 authority가 없었다. `1200`은 `domain_definition_versions.publication_evaluator_authority_json` 한 column을 추가한다. current DomainDefinition write는 installed trusted Pack registry에서 다음 exact 객체를 서버가 만들며, evaluator가 없는 Pack도 authority 객체는 존재하고 그 내부 ref만 `null`이다.

```json
{
  "contractVersion": "schedio-domain-publication-evaluator-authority-v1",
  "packRef": { "id": "...", "version": "...", "contractVersion": "1.0", "implementationDigest": "sha256:..." },
  "packEvaluatorRef": null
}
```

INSERT guard는 canonical exact shape와 DomainDefinition의 네 Pack column parity를 요구하고 authority UPDATE를 거절한다. current RunIntent INSERT는 authority object가 없는 DomainDefinition을 신뢰하지 않으며 pipeline의 nullable evaluator ref를 authority와 exact 비교한다. 따라서 no-evaluator Pack의 evaluator 추가와 evaluator Pack의 null/id/version/digest/packRef mismatch는 INSERT 전에 닫힌다. migration은 기존 DomainDefinition row를 backfill하지 않으므로 authority `NULL`은 `legacy_unverified` read-only 상태로 남고 current verified로 승격되지 않는다.

1200은 세 trigger를 추가해 `after1200` inventory를 69개로 만든다. epoch-0001 manifest와 1000/1001/1100/1101 raw bytes는 변경하지 않는다.

REVIEW-1101-EVALUATOR-R1은 current DomainDefinition의 concrete/null evaluator authority, historical NULL의 `legacy_unverified` 보존과 current promotion 거절, fresh·legacy·exact epoch-0001-current가 같은 epoch-0002/1200 state로 수렴하는 planner·manifest 계약을 ACCEPT했다. 이 로컬 판정은 어떤 대상 DB에도 1200을 적용했다는 증거가 아니다.

## 9. Drizzle·Wrangler·self-host directory 선택

하나의 `migrationPlanner`가 pure classifier와 manifest verifier를 제공하고 다음 adapter만 분리한다.

| 표면 | 구현 결정 |
|---|---|
| Drizzle generation | `drizzle.config.ts`의 `out`은 현재 next epoch인 `migrations/epoch-0002/forward`다. legacy `drizzle/`나 봉인된 epoch-0001에는 generate하지 않는다. |
| Vite/Cloudflare runtime | generated Wrangler config의 `migrations_dir`는 공통 `forward`만 가리킨다. bootstrap/adopt는 runtime build가 암묵 적용하지 않는다. |
| Build packaging | Sites plugin은 manifest, bootstrap, adopt, forward를 정해진 상대 경로로 복사하고 각 packaged hash를 source manifest와 다시 비교한다. |
| Wrangler local/remote | `db:inspect`, `db:plan`은 Wrangler binding/query를 쓰되 `db:apply`는 raw migrations apply에 위임하지 않는다. manifest SQL statement, ledger INSERT와 receipt INSERT를 한 D1 atomic batch로 실행하는 planner executor를 사용하고 매 unit 뒤 exact prefix를 재검사한다. 임의 path 인수는 받지 않는다. 단, unmodified exact legacy는 원본 oversized trigger 때문에 Workerd가 schema-load 자체를 거절하므로 managed D1 in-place adopt를 지원 대상으로 주장하지 않고 inspection error에서 zero-write `unknown`으로 닫는다. |
| self-host | planner adapter가 read-only inspect 전에 `d1_migrations`를 생성하지 않는다. stopped SQLite file의 backup·WAL checkpoint 후 candidate copy에 plan/apply하고 exact `epoch_current` file만 explicit `activate`가 pointer로 전환한다. 원본 path는 rollback용으로 보존한다. |
| Playwright/integration | raw `wrangler d1 migrations apply`를 호출하지 않고 ephemeral-empty 승인 flag가 있는 planner를 사용한다. tests의 restore config도 epoch forward directory와 planner를 사용한다. |

표준 package gate는 다음 의미로 분리한다.

```text
db:inspect:<local|remote|self-host>   # 항상 read-only
db:plan:<...>                        # read-only plan + digest
db:apply:<...> --approve-plan HASH   # backup 확인과 재검사 후에만 write
db:migrate:<...>                     # plan/apply wrapper; interactive production approval 생략 금지
```

Self-host startup은 active pointer가 있으면 기대 manifest의 exact `epoch_current`를 재검증하고 아니면 시작을 거절한다. D1 production binding은 runner가 자동 전환하지 않으며 별도 binding cutover 승인 대상으로 남는다. CI와 local test의 새 ephemeral DB만 명시적 `--ephemeral-empty-approved`로 fresh approval을 자동화할 수 있다.

## 10. Backup, cutover와 rollback

### 10.1 공통 사전 조건

1. 배포 commit, manifest digest, DB identifier와 현재 binding을 기록한다.
2. automation write, scheduler, queue consumer와 lifecycle worker를 maintenance mode로 전환하고 in-flight write를 drain한다.
3. inspector plan을 다시 계산하고 사용자에게 state, source/target digest, migration 목록과 row-count summary를 제시한다.
4. 사용자가 architecture plan이 아니라 **그 DB의 exact plan digest**를 승인한다.

### 10.2 D1 권고 절차

In-place 적용보다 blue/green을 기본으로 한다.

1. 기존 remote D1을 export하고 export SHA-256, byte size, 생성 시각과 source DB ID를 기록한다. R2 object ref inventory도 별도로 보존한다.
2. export를 격리 DB에 복원해 source schema/data/FK/count를 확인한다. Wrangler export의 SQL을 baseline DB에 통째로 재생하지 않는다.
3. empty source는 새 DB에 baseline+forward를 적용한다. unmodified exact legacy D1은 Workerd expression-depth 100에서 schema-load 전에 실패하므로 managed D1 binding에 in-place adopt하지 않는다. verified export를 offline high-depth SQLite copy에서 adopt하고 원본 business schema/data/count/hash 불변을 확인한 뒤 새 ephemeral D1로 import하여 actual D1에서 exact `epoch_entry`를 재검사하고 F1/F2/F3를 적용하거나, 새 empty DB에 baseline+forward를 적용한 뒤 승인된 data-only importer로 이관한다.
4. partial source도 새 empty DB에 baseline+forward를 적용하고, 승인된 data-only importer가 FK topological order로 data를 이관한다. unknown은 자동 importer도 금지한다. exact legacy의 Workerd inspector schema-load 오류 역시 자동 repair 대상이 아니며 zero-write fail closed한다.
5. `foreign_key_check`, `quick_check`, schema/trigger/receipt/ledger hash, 핵심 table count와 representative pinned run을 검증한다.
6. read-only smoke 후 별도 binding 전환 승인을 받고 application과 scheduler binding을 함께 새 DB로 바꾼다.

Rollback은 reverse/drop migration이 아니다. 오류 시 write를 다시 중지하고 이전 application commit과 이전 DB binding으로 함께 되돌린다. 새 DB는 조사용으로 격리하며 자동 병합하지 않는다. 이전 DB 삭제는 관찰 기간 종료 후 별도 승인 사항이다.

### 10.3 self-host 권고 절차

서비스를 완전히 중지하고 WAL checkpoint 후 SQLite main/WAL/SHM 상태를 일관되게 backup한다. backup SHA-256과 file size를 기록한 뒤 원본이 아닌 high-depth SQLite copy에 adopt plan을 적용한다. business schema/data/count/hash 불변과 새 epoch hashes를 확인한 검증된 copy로 `SCHEDIO_SQLITE_PATH`를 원자 전환하고 실패하면 기존 path로 복귀한다. 실행 중 file copy나 같은 file에 대한 무백업 in-place migration은 금지한다.

## 11. 테스트와 acceptance matrix

### 11.1 Manifest·상태 분류

- 30개 legacy SQL, 30개 snapshot과 journal raw hash가 이 문서의 감사 기준선과 일치하고 snapshot ordered aggregate를 독립 재계산하면 `99ac2df58dd6b26564376937ddcf558a072f3baafb0b0d90534a3dac09eff4e7`이다.
- manifest canonicalization, self-digest 제외 규칙, packaged copy hash와 manual trigger SQL hash를 검증한다.
- empty, exact legacy-complete, exact `0000`~`0024` partial, 다른 exact legacy prefix partial, 양 branch의 exact `epoch_entry`, 모든 ordered `forward_prefix(n)`, `epoch_current`, non-prefix ledger, forged ledger, unknown table/index/trigger, missing/extra trigger, schema SQL drift, receipt mismatch fixture를 모두 분류한다.
- partial/unknown의 plan/apply는 DB row, schema object와 `d1_migrations`를 한 건도 쓰지 않는다.
- receipt UPDATE/DELETE 직접 시도는 두 guard가 거절하고, 두 guard를 누락·변조한 fixture는 schema와 manual inventory hash mismatch로 `unknown`이 되며 apply는 zero-write다.
- 각 known state에서 schema/ledger/receipt/trigger hash 중 하나씩만 변조한 matrix와 ledger-only, receipt-only, 예상보다 앞서거나 뒤처진 receipt fixture는 모두 `unknown`으로 분류되고 재개·repair write가 0건이다.
- inspect 뒤 DB가 바뀌면 stale plan digest로 apply가 거절된다.

### 11.2 Baseline·split equivalence

- 실제 Wrangler/workerd expression-depth 100 환경에서 empty baseline과 모든 common forward migration이 적용된다.
- high-depth reference DB의 legacy+split과 fresh baseline이 같은 normalized epoch-entry schema hash와 55-trigger inventory를 가진다.
- original `0025`의 P001~P100 각각을 단독 위반하는 100개 mutation, partial/malformed JSON, valid current v3.1, historical v2/v3 행에서 original reference와 split의 accept/reject가 같다.
- split은 required 원본 trigger 한 개를 네 part로 바꾸고 semantics trigger 한 개를 같은 이름·event·오류의 Workerd-safe guard로 재작성하며 receipt table·두 guard·entry receipt를 추가하는 것 외 business table/index/기존 48개 trigger SQL, row count와 data hash를 바꾸지 않는다.
- semantics 원본의 16개 top-level predicate와 16개 nullable linkage path를 정규화 비교하고, nullable path별 mutation·대표 semantic mutation·malformed current·historical v3 fixture에서 원본과 재작성의 accept/reject가 같다.
- `PRAGMA foreign_key_check`는 0건이고 `quick_check`는 `ok`다.
- actual Workerd/D1에서는 fresh baseline+F1+F2+F3(1200)을 검증한다. legacy 경로는 offline high-depth copy에서 adopt와 business data/hash 불변을 검증한 뒤 그 exact `epoch_entry`를 Workerd/D1로 열어 F1/F2/F3와 current state hash를 검증한다. unmodified legacy를 Workerd에 직접 열어 in-place adopt가 성공했다고 주장하지 않는다.

### 11.3 Crash·resume 원자성

- bootstrap, adopt, `F1`, `F2`, `F3/1200` 각각에 대해 schema statement 전·중, ledger INSERT 전·후, receipt INSERT 전·후, commit 직전·직후와 응답 전 crash fault를 주입한다.
- commit 전 fault는 직전 exact state, commit 후 fault는 바로 다음 exact state로만 재분류되며 schema/ledger/receipt half-state가 관찰되지 않는다.
- `epoch_entry`와 각 `forward_prefix(n)`에서 중단한 뒤 같은 approved transition plan의 exact prefix로 `--resume`하면 다음 unit 한 번만 실행되고 최종 `epoch_current`로 수렴한다.
- DB identity, manifest, backup, plan expiry 또는 네 state hash가 바뀐 resume는 zero-write로 거절된다. 이미 완료된 migration/receipt를 중복 INSERT하거나 `epoch_current`에서 forward를 다시 실행하지 않는다.

### 11.4 Runner·packaging

- Drizzle generate가 legacy `drizzle/`을 변경하지 않고 forward directory에만 새 migration을 만든다.
- build artifact의 manifest/SQL hash와 source가 같고 generated Wrangler config가 legacy directory를 가리키지 않는다.
- local, remote dry-plan, self-host adapter가 같은 fixture를 같은 state/plan digest로 분류한다.
- Playwright, integration, restore rehearsal과 package migration scripts가 planner를 우회하는 raw apply command를 포함하지 않는다.

### 11.5 C01·C04/E09/E10

- PromptVersion direct UPDATE, 무허가 DELETE, stale·cross-owner erasure authorization은 DB에서 거절된다.
- 정상 prompt edit/restore는 새 version만 만들며 과거 row와 이미 pinned run은 불변이다.
- legacy creator mapping은 승인된 exact mapping만 허용하고 guard 설치 뒤 runtime claim UPDATE가 없다.
- current v2 publication row는 policy/pipeline/pack/validator의 intent→run→evidence→checkpoint mismatch를 각 방향으로 거절한다.
- current exact insert와 historical `NULL` compatibility read를 구분하고 historical row를 backfill하지 않는다.
- EvidenceSnapshot policy/pipeline ref 누락이나 parent Run mismatch는 current insert에서 거절된다.
- current DomainDefinition은 installed Pack에서 서버가 만든 exact nullable evaluator authority를 요구하고, current RunIntent는 pipeline evaluator와 그 authority를 exact 비교한다. historical authority NULL은 `legacy_unverified`로만 읽으며 current verified로 promotion하지 않는다.

### 11.6 운영 복구

- export checksum과 restore rehearsal, source/target 핵심 count, representative immutable lineage를 비교한다.
- 적용 실패, post-apply 검증 실패, binding smoke 실패마다 이전 DB/app binding으로 복귀한다.
- scheduler가 old/new DB 양쪽에 동시에 write하지 않음을 확인한다.
- remote D1, self-host copy와 ephemeral CI의 세 경로에서 같은 manifest epoch receipt를 얻는다.

## 12. 구현 상태와 명시적 승인 gate

로컬 구현 단계는 현재 닫혀 있다.

1. **Manifest tooling·baseline/split**: canonical normalization/receipt, legacy SQL·snapshot·journal seal, fresh/adopt convergence와 100-predicate split이 구현돼 있다.
2. **Runner·packaging 전환**: Drizzle/Vite/build/D1 CLI/self-host/Playwright·integration이 current epoch-0002 manifest와 planner 경로를 사용하며 raw legacy apply 우회가 없다.
3. **C01 lifecycle**: append-only PromptVersion과 exact one-use erasure authorization, server preview/ownership/revision/name guard가 구현돼 있다.
4. **C04/E09/E10 lineage**: application이 structured publication pipeline ref와 installed-Pack-derived nullable evaluator authority를 만들고 `1101`이 intent→run→evidence→checkpoint parity를, `1200`이 DomainDefinition/current intent evaluator authority를 강제한다.

다음은 구현 완료와 별개인 DB별 운영 gate이며 하나의 승인으로 합치지 않는다.

5. **DB별 inspect 승인**: 대상 DB identifier와 binding을 고정한 read-only inspect 실행과 결과 공유를 승인한다.
6. **DB별 plan 승인**: exact backup identity, target DB, transition 목록과 만료가 포함된 plan digest를 승인한다.
7. **DB별 apply 승인**: maintenance window에서 승인된 target/clone에 exact `--approve-plan`으로 apply한다.
8. **Binding cutover 승인**: migration/integration/E2E·readiness·representative data 검증 후 application과 scheduler binding 또는 self-host pointer를 별도로 전환한다.
9. **Old DB 폐기 승인**: rollback 관찰 기간이 끝난 뒤에만 이전 DB/path를 폐기한다.

단계 1~4의 로컬 구현 판정은 단계 5~9의 실제 DB 접근·변경 권한이 아니다. empty production DB도 자동 bootstrap하지 않는다. partial·unknown은 사용자가 “계속”을 선택해도 legacy migration replay를 허용하지 않고 export→fresh baseline import 또는 별도 DBA 복구 설계로 되돌린다.

## 13. 완료 판정

### 13.1 로컬 구현 판정

현재 저장소는 다음 계약을 직접 가진다.

- 기존 `0000`~`0029` SQL, `0000_snapshot.json`~`0029_snapshot.json`과 journal bytes가 canonical manifest에 봉인돼 있다.
- fresh baseline은 original `0025`를 재생하지 않고 split trigger를 직접 만들며 exact legacy adoption 및 exact epoch-0001-current predecessor와 1200 뒤 같은 application schema/69-trigger hash로 수렴한다.
- partial·unknown 분류와 stale/forged/expired plan은 zero-write fail closed하고, schema+ledger+receipt는 SQLite transaction 또는 D1 atomic batch 한 단위로 적용된다.
- C01과 C04/E09/E10 forward migration은 historical row를 backfill/overwrite하지 않고 새 current write만 강화한다. historical evaluator authority NULL은 `legacy_unverified`다.
- Drizzle, Vite/build, D1, self-host, integration과 Playwright 경로는 sealed epoch-0001 predecessor를 검증하는 같은 epoch-0002 manifest를 사용하도록 연결돼 있다.

REVIEW-1100-C01과 REVIEW-1101-EVALUATOR-R1은 이 로컬 계약을 ACCEPT했으므로 BP-C01/C04/E09/E10의 저장소 내부 T/DB/API/TEST 판정은 닫힌다. REVIEW-PACK-EPOCH이 승인한 Portfolio/IT harness 2/2와 표준 integration 연결도 local fixture가 current planner를 통과한다는 증거일 뿐 실제 DB에 적용됐거나 live provider/model·staging/Pi가 출시됐다는 판정은 아니다.

### 13.2 실제 cutover 완료 판정

각 대상 DB에 대해 §12의 inspect, plan, apply와 binding cutover가 각각 승인·기록되고 backup restore/binding rollback rehearsal과 관찰 기간이 끝난 뒤 old DB 폐기 여부까지 별도로 결정돼야 실제 cutover가 완료된다. 그 전에는 clean remote integration/E2E, staging 또는 release gate 완료를 주장하지 않는다.

이번 canonical 동기화와 그 근거가 된 fixed review는 어떤 실제 D1·self-host DB에도 inspect, plan, apply, application/scheduler binding 또는 self-host pointer 전환, old DB 폐기를 수행하거나 승인하지 않았다.
