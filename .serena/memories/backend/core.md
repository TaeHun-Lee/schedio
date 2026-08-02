# Backend/runtime module

- Main surfaces: `app/api/**`, `app/internal/**`, `lib/server/**`, `lib/**` runtime modules, `db/schema.ts`, `worker/**`, and `scripts/**`.
- Routes delegate to validation, auth, server services, repositories, and universal runtime modules; preserve preview/approval, lineage, pinning, and append-only contracts.
- Domain packs and evidence/calendar providers are registered capabilities resolved through registries and trusted authorities; core services remain domain-agnostic.
- Persistence changes require forward-only migrations and matching tests/inspection.