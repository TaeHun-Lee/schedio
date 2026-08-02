# Commands used in Schedio

- Development: `npm run dev`; production-like local run: `npm run build` then `npm run start`; self-hosted runtime: `npm run start:self-hosted`.
- Verification: `npm run typecheck`, `npm run lint`, `npm run test:unit`, `npm run test:integration`, `npm run test:e2e`, `npm test`, `npm run test:security`.
- Focused runtime check: `npm run test:scheduler`.
- Database: `npm run db:generate`; inspect/plan/apply/migrate local or remote via the corresponding `db:*:local`/`db:*:remote` scripts; self-hosted inspect/backup/plan/apply/activate via `db:*:self-hosted`.
- Repository checks: PowerShell `git status --short`, `git diff --check`; use `rg`/PowerShell search for text when Graphify is not the appropriate route.
- Graphify: `graphify query "<question>"` for existing graph context; run `graphify update .` after code changes to refresh `graphify-out/`.
- Serena onboarding maintenance: from the project root run `serena memories check` to validate memory references.