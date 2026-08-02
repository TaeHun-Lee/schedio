# Schedio project map and invariants

- Source map:
  - `app/api/**`: Next/Vinext HTTP route handlers, including public APIs and internal scheduler routes.
  - `components/**`: React UI; uses the client API layer rather than reaching server repositories directly.
  - `lib/**`: shared runtime/domain logic plus server services/repositories; important areas include `memoryKernel`, `domainRegistry`, `promptCompiler`, `evidenceFabric`, result/publication validation, scheduling, and `lib/server/**`.
  - `types/**`: shared TypeScript contracts for automation, domain, platform, and schedules.
  - `db/schema.ts`: Drizzle/D1 schema; `drizzle/*.sql` and `migrations/**`: forward-only database history.
  - `worker/**` and `scripts/**`: Cloudflare/self-host runtime and migration/scheduler tooling.
  - `tests/**`: contract, unit, integration, and Playwright/E2E coverage.
- Runtime relationship: API/UI entrypoints -> server services and validation -> universal kernel, registries, evidence/prompt/result components -> repositories/D1 and model/delivery adapters. Domain packs are resolved through the domain registry; core execution stays domain-agnostic.
- Governing documents, in authority order: `docs/product/SCHEDIO_CORE_DESIGN.md`, `docs/architecture/UNIVERSAL_RUNTIME_ARCHITECTURE.md`, `docs/reference/API.md`, `docs/reference/OPERATIONS.md`, `docs/architecture/ARCHITECTURE_CONFORMANCE.md`, with `docs/INDEX.md` as the map and `docs/ai/HARNESS.md` as the execution protocol.
- Preserve: universal memory kernel; server preview followed by explicit proposal approval; append-only history; pinned execution inputs; fail-closed behavior for missing/invalid/stale/unauthorized inputs; forward-only migrations.
- Core code and core D1 tables must not gain business-domain branches or dedicated finance/news/technology/portfolio structures. Domain behavior belongs in versioned DomainDefinition/DomainPack declarations and registered capabilities.
- For repository-wide architecture and module relationships use Graphify first. For exact symbol definitions/references and code edits use Serena; do not duplicate the same question across both tools.
- Read focused memories for stack, commands, conventions, and completion gates: `mem:tech_stack`, `mem:suggested_commands`, `mem:conventions`, `mem:task_completion`.
