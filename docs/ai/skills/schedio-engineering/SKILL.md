---
name: schedio-engineering
description: Guide Schedio implementation, review, diagnosis, and contract documentation with the project authority map, architectural safeguards, and proportional verification. Use when work can affect product behavior, APIs, D1 schema or migrations, execution and scheduling, memory/evidence/result flows, DomainDefinition or DomainPack behavior, product UI, operations, or architecture conformance; do not invoke for routine Git operations or unrelated repository housekeeping.
---

# Schedio Engineering

Use this skill to find the applicable Schedio contract and protect the few invariants that must survive every product change. Use [HARNESS.md](../../HARNESS.md) as the single authority for task modes, implementation flow, and verification scope.

## Establish authority and scope

1. Inspect the worktree and preserve unrelated changes.
2. Classify the request using the task modes in the harness before taking action.
3. Start from [docs/INDEX.md](../../../INDEX.md), then read only the product, architecture, API, operations, or conformance documents needed for the requested outcome.
4. Treat current source, compiler output, and directly relevant tests as implementation evidence. A status document alone does not prove completion.
5. Do not add adjacent features, cleanup, deployment, or external operations unless the user placed them in scope.

## Preserve the stable architecture

- Keep core code and core D1 tables free of business-domain branches and dedicated domain tables. Put domain behavior in versioned `DomainDefinitionVersion` data or registered `DomainPack` capabilities.
- Keep Generic, User-defined, and Predefined domains on the shared runtime. Treat declarative user input as data; only trusted registered capabilities may execute code.
- Keep canonical memory changes server-previewed and explicitly approved. Preserve immutable or append-only prompt, proposal, event, checkpoint, evidence, result, and snapshot history according to their contracts.
- Pin execution inputs needed for reproducibility and fail closed on missing, stale, invalid, or unauthorized inputs rather than substituting current or generic values.
- Add schema changes through new forward-only migrations; never rewrite an applied migration or sealed migration artifact.
- Keep simulator, fixture, and local test evidence distinct from live-model, provider, remote staging, Pi, or release evidence.

## Execute and report

- Follow the harness only for the selected task mode. Touch and verify affected surfaces, not every possible layer.
- For implementation, make the smallest complete change that satisfies the stated behavior and failure cases.
- Report the result, changed contract surfaces, focused verification, and any remaining external gate. State explicitly whether commit, push, deployment, or external mutation occurred.
