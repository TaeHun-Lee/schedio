# Schedio agent entrypoint

For Schedio implementation, review, diagnosis, or documentation work, read and follow [the project skill](./docs/ai/skills/schedio-engineering/SKILL.md) and [the execution harness](./docs/ai/HARNESS.md).

Keep work bounded to the user's request and its cited documents. Preserve the universal memory kernel, server preview → explicit approval contract, append-only history, pinned execution inputs, and the absence of business-domain branches or tables in core code. Use forward-only migrations. For implementation work, verify the affected slice before expanding the change or its test scope.

The document map and authority order are in [docs/INDEX.md](./docs/INDEX.md). Known implementation exceptions are recorded in [docs/architecture/ARCHITECTURE_CONFORMANCE.md](./docs/architecture/ARCHITECTURE_CONFORMANCE.md).

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

When the user types `/graphify`, use the installed graphify skill or instructions before doing anything else.

Rules:

- For codebase questions, first run `graphify query "<question>"` when graphify-out/graph.json exists. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- Dirty graphify-out/ files are expected after hooks or incremental updates; dirty graph files are not a reason to skip graphify. Only skip graphify if the task is about stale or incorrect graph output, or the user explicitly says not to use it.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).



## Code intelligence routing

- Use Graphify first for repository-wide architecture, subsystem,

  cross-file relationship, documentation, ADR, SQL, and configuration questions.

- Use Serena first for exact symbol definitions, references,

  implementations, refactoring, and code edits.

- Do not call Graphify and Serena for the same question by default.

- When Graphify identifies candidate files or symbols, use Serena only

  to verify the relevant symbols.

- Read raw source only when exact implementation details are required.

- Treat current source code, compiler output, tests, and lint results

  as authoritative.

- After editing, run focused tests and inspect the resulting git diff.
