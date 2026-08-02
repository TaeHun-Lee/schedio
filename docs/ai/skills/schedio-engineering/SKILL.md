---
name: schedio-engineering
description: Implement, review, diagnose, or document changes in the Schedio repository while preserving its scheduled prompt execution, universal domain memory kernel, preview-and-approval governance, audit lineage, and release gates. Use for Schedio product code, APIs, D1 migrations, DomainDefinition or DomainPack work, feedback and memory flows, execution runtime, UI integration, tests, architecture conformance, and project documentation.
---

# Schedio Engineering

Apply Schedio's product contract and universal runtime invariants through a bounded design -> implementation -> verification loop.

## Establish the task boundary

1. Restate the requested outcome, allowed sources, exclusions, and completion criteria before editing.
2. Treat the user's request and explicitly referenced documents as the complete scope. Do not invent adjacent features or cleanup.
3. Inspect the working tree and preserve unrelated user changes.
4. Read only the references required by the task:
   - Product behavior and completion criteria: [SCHEDIO_CORE_DESIGN.md](../../../product/SCHEDIO_CORE_DESIGN.md)
   - Domain, memory, evidence, result, and runtime invariants: [UNIVERSAL_RUNTIME_ARCHITECTURE.md](../../../architecture/UNIVERSAL_RUNTIME_ARCHITECTURE.md)
   - HTTP contracts and UI coverage: [API.md](../../../reference/API.md)
   - Deployment, migration, retention, and incidents: [OPERATIONS.md](../../../reference/OPERATIONS.md)
   - Current implementation alignment and known exceptions: [ARCHITECTURE_CONFORMANCE.md](../../../architecture/ARCHITECTURE_CONFORMANCE.md)
5. Follow the execution protocol in [HARNESS.md](../../HARNESS.md).

## Preserve architectural invariants

- Keep core code and core D1 tables free of business-domain conditions and dedicated finance, news, technology, portfolio, or similar structures.
- Route domain behavior only through versioned `DomainDefinitionVersion` declarations or registered `DomainPack` capabilities.
- Support Generic, User-defined, and Predefined domains through the same automation runtime, prompt compiler, evidence snapshot, result validator, proposal workflow, events, and snapshots.
- Keep `MemoryRecord.value` domain-owned and `managementState` service-owned.
- Treat schema, domain definition, prompt, proposal, event, checkpoint, evidence, result, and snapshot history as immutable or append-only according to their contracts.
- Preview canonical memory changes on the server and require explicit proposal approval before mutation. Do not reintroduce removed one-request mutation, restore, or synchronous export endpoints.
- Pin prompt, memory, schema, domain, pack, evidence, model, validator, and execution inputs for reproducible runs.
- Make schema changes with a new forward-only migration. Do not edit an applied migration or overwrite historical state.
- Fail closed for missing pinned Domain Packs, invalid schema, ownership failure, stale versions, and unsafe declarative input.

## Run the implementation loop

For each independently verifiable slice:

1. Design: map the requested behavior to types, storage, server API, client/UI, and tests. Identify the invariant and failure cases before editing.
2. Implement: make the smallest complete vertical change. Keep previous stored-data adapters internal and out of HTTP/client contracts.
3. Verify: run the narrowest relevant tests first. Inspect failures and return to design when the contract, not merely syntax, is wrong.
4. Regress: run the preceding slice tests before beginning the next slice.
5. Stop only when the stated completion criteria have direct code or test evidence.

## Select verification proportionally

- Documentation-only: link/path scan, stale-contract search, `git diff --check`.
- Types or pure kernel logic: `npm run typecheck`, `npm run lint`, `npm run test:unit`.
- D1 schema or repository: generate and inspect a forward migration, then run unit and integration tests.
- API, execution, scheduling, feedback, restore, or lifecycle: run integration tests.
- Product UI behavior: run the relevant Playwright scenario; include mobile, keyboard, and accessibility checks when affected.
- Cross-cutting or completion work: run `npm test` and `npm run test:security`.

Do not describe simulator results as live-model or staging release evidence. Follow `docs/reference/OPERATIONS.md` for those gates.

## Hand off clearly

Report the outcome, changed contract surfaces, migrations, verification evidence, and any external gate that remains. Do not mark work complete because a document says so; require current implementation evidence.
