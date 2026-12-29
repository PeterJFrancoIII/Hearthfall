# Hearthfall agent guide

Work only inside `App Development/Crowd Sourced Game`.

## Ownership

- **Tier 1 — declarative content:** `packages/content-packs/` and palette JSON. Validate schemas, preserve balance, and keep human-authored pixel-art coherence.
- **Tier 2 — mechanics/engine:** `packages/core-engine/` and `packages/plugins/`. Require typecheck, unit tests, and production build.
- **Tier 3 — protected infrastructure:** `constitution.json`, `packages/economy/`, `infra/`, and `.github/workflows/`. Changes require explicit human review.

## Invariants

1. No world wipes. Existing numeric content IDs are append-only.
2. Every functional upgrade remains earnable through play.
3. Structures use 20-byte versioned records and lazy, UTC-based decay.
4. Player prose is sanitized before extraction; extraction has no tools, secrets, or network access.
5. Never weaken or delete an existing test to make CI pass.
6. Keep production download below 3.5 MB gzipped and core renderer below 600 kB gzipped.
7. Agent circuit breakers: 40 tool calls, 25-minute jobs, 3 failures per proposal, $3 Tier-1 / $8 Tier-2 / $150 monthly ceilings.

## Commands

Use `cmd /c "npm ..."` on Windows because PowerShell script execution is disabled.

- `npm run dev`
- `npm test`
- `npm run build`

## Local validation

The editor’s language service indexes the incomplete `node_modules` tree. The root `tsconfig.json` excludes dependencies from the project build; if an editor still reports `node_modules/bitecs/tsconfig.json: No inputs were found`, ignore that package-local diagnostic and run `npm install` followed by `npm run typecheck` in a working terminal.
