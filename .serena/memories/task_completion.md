# Schedio completion gates

- Documentation-only: validate links/paths and stale-contract references, then run `git diff --check`.
- Kernel, validator, type, or pure logic changes: run focused tests plus `npm run typecheck`, `npm run lint`, and relevant unit tests.
- D1 schema/repository/migration changes: inspect the new forward migration and run relevant unit/integration coverage; never rewrite an applied migration.
- API, scheduling, execution, feedback, restore, lifecycle, or persistence changes: run focused integration tests, including ownership/stale/idempotency/error paths where applicable.
- UI changes: run the relevant Playwright scenario and include mobile, keyboard, and accessibility checks when affected.
- Cross-cutting completion: run `npm test` and `npm run test:security`; treat failures as unresolved rather than claiming completion.
- After code edits, run `graphify update .` and inspect the resulting `git diff`; Graphify output may be dirty by design.
- Do not present simulator/mock results as live-model or staging-release evidence.