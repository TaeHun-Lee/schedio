# Frontend module

- Main surfaces: `components/**`, `app/**` page/API entrypoints, and `lib/client/schedioApi.ts`.
- React UI consumes explicit server contracts and should not bypass route/service boundaries or directly mutate kernel state.
- UI changes require focused component tests and relevant Playwright coverage; include mobile, keyboard, and accessibility checks when the surface is affected.
- Shared domain-neutral presentation helpers include report projection, memory UI schema, and occurrence shell modules in `lib/**`.