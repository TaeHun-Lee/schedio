# Schedio conventions

- Use strict TypeScript/ESM and the `@/*` root alias; keep shared contracts in `types/**`.
- Keep layers explicit: routes handle HTTP concerns, server services handle orchestration/authorization/idempotency, repositories handle persistence, and shared `lib/**` modules implement domain-neutral runtime rules.
- Model domain behavior declaratively through versioned DomainDefinition/DomainPack registrations. Do not add product-domain conditionals or domain-specific core tables.
- Memory data ownership: `MemoryRecord.value` is domain-owned; management state is service-owned. Preserve schema/domain/prompt/proposal/event/checkpoint/evidence/result/snapshot lineage as immutable or append-only where specified.
- Preview canonical memory changes on the server and require explicit proposal approval before mutation; preserve pinned prompt/memory/schema/domain/pack/evidence/model/validator/execution inputs.
- Prefer Serena symbolic tools for exact symbol reads/edits/refactors. Use Graphify for broad architecture/module questions. Avoid loading whole source files when a symbol overview or targeted read is sufficient.
- For migrations, add a new forward-only migration and preserve applied migration history. Keep compatibility adapters internal rather than widening public HTTP/client contracts.
- Preserve unrelated working-tree changes; scope edits to the requested vertical slice and verify before expanding.