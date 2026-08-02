# Schedio stack

- Node.js >=22.13.0; npm with committed `package-lock.json`; ESM (`"type": "module"`).
- TypeScript 5.9.3, strict mode, no emit, bundler module resolution, JSX React 19 transform; `@/*` maps to the repository root.
- Next 16.2.12 with Vinext 0.0.50/Vite 8.1.5; React/React DOM 19.2.8.
- Cloudflare runtime: Wrangler 4.114.0, Cloudflare Vite plugin, Workers types; D1 persistence via Drizzle ORM 0.45.2.
- UI/tooling: Tailwind CSS 4.2.1, ESLint 9.39.4, Playwright 1.62.x, axe-core Playwright integration.
- Keep dependency versions/pins aligned with `package.json` and lockfile; do not introduce a second package manager or runtime assumption.