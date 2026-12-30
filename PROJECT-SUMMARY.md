# Hearthfall — Project Summary

Hearthfall is a web-first, player-guided survival-crafting prototype based on `00_Developer_Documents/User-Driven Autonomous Game Framework.md`. The current implementation is a playable local prototype, not a completed production game or a finished Cloudflare deployment.

## Playable scope

The prototype includes:

- A Three.js/WebGL-rendered coast and Mist Ruin boss zone with generated Wayfarer, Mist Warden, and Hearth Core GLBs.
- WASD/arrow movement, with a lazily loaded Rapier physics module and a fallback movement path.
- Gathering wood, stone, and shards with five-minute lazy resource regrowth; six craftable items; seven building primitives.
- Snap-grid building anchored to a Hearth Core, structure maintenance, lazy three-stage decay, and blueprint vaulting.
- Persistent local saves using OPFS, IndexedDB, and localStorage fallbacks.
- A dual-path Mist Warden encounter: crafted gear/turret or three timed parries.
- A Trystero host/join prototype with peer presence, positions, actions, snapshots, and deterministic host election.
- A local Wish Forge with sanitized player prose, deterministic feature extraction/scoring, and quadratic voting.
- A PWA manifest and generated service worker through `vite-plugin-pwa`.

## Run and play

From this directory on Windows:

```text
cmd /c "npm install"
cmd /c "npm run dev"
```

Open the Vite URL, normally `http://localhost:5173`. A double-click launcher is also provided as `HEARTHFALL-HUMAN-TEST.bat`.

Controls: **WASD/arrows** move, **Shift** runs, **E** gathers, **C** crafts, **B** builds, **F/Q** strike/parry, **V** opens Wish Forge, **H** opens help, and **Escape** closes a panel.

## Architecture

| Path | Responsibility |
| --- | --- |
| `src/` | Browser entry point, game store, HUD, input, and PWA wiring |
| `packages/core-engine/src/` | Rules, world state, combat, saves, networking, physics, renderer, and Wish Forge logic |
| `packages/content-packs/` | Zod-validated item, structure, and palette data |
| `packages/plugins/` | Minimal plugin-hook boundary |
| `tests/` | Vitest unit/regression coverage and visual/asset QA artifacts |
| `00_Developer_Documents/` | Architectural framework specification |
| `constitution.json`, `AGENTS.md`, `CODEOWNERS` | Project invariants and ownership boundaries |

## Persistence and invariants

The save schema is version 1. Structure records are exactly 20 bytes. Existing numeric content IDs are append-only, worlds are not intentionally wiped, decay is based on UTC epoch hours and evaluated lazily, and player prose is sanitized before local extraction. The save repository removes its OPFS snapshot during `clear()` so a cleared world cannot be restored from that snapshot.

Tier 3 files (`constitution.json`, `packages/economy/`, `infra/`, and `.github/workflows/`) require explicit human review under the project rules. No Tier 3 file is changed in this increment.

## Asset generation status

The local Asset Forge bridge is outside this game directory at `D:\Local_LLMs\ASUS G18 Local LLM 12.19.26\LLM-Stack\mcp\asset_forge_mcp.py`. Existing artifacts under `tests/asset-forge-output/` show successful 2D PNG and five-map PBR generation. A direct ComfyUI object-info request returned HTTP 200.

The external Asset Forge bridge remains a separate integration. The game includes a native ComfyUI generation script at `scripts/generate_3d_assets.py` and three generated GLB assets in `public/models/`. The renderer loads those assets with `GLTFLoader`, normalizes and aligns them, and supplies fallbacks when loading fails. See `scripts/3D-ASSET-GENERATION.md` for generation and verification details. Pixal3D remains unverified because its required clip-vision weights are unavailable.

## Verified baseline

The following checks were run successfully in the current worktree:

- `npm run typecheck`: passed, including Playwright configuration and tests.
- `npm test`: **8 test files, 42 tests passed** (Playwright is excluded through `vitest.config.ts`).
- `npm run build`: passed; PWA generated 11 precache entries. The build retains Vite's large-chunk warning for the lazy physics module.
- `npm run test:browser`: **8 tests passed**, covering GLB loading, first-frame rendering, resource gathering/regrowth, all seven building primitives, persistence, both boss victory paths, Wish Forge submit/vote, and mobile rendering.
- `npm run test:browser:production`: **1 test passed**, including a service-worker-controlled offline reload.
- `npm run test:browser:multiplayer -- --output=test-results/multiplayer-final --workers=1`: **1 test passed** in two real browser contexts; peer presence, replicated gathering, and departure were observed.

The production budget check measures every file in `dist/` using Node's gzip implementation. The latest verified build is **2,056.56 kB gzip (2,056,563 bytes)** against the **3,500 kB** budget, with a **249.66 kB gzip (249,658 bytes)** initial renderer subset against the **600 kB** budget. These measurements are reproducible with `npm run budget:production` after a build.

`dist/`, `node_modules/`, `test-results/`, and Playwright reports are generated and excluded from source control.

## Remaining work

1. Extend multiplayer coverage for late join, host migration, duplicate actions, prediction convergence, reconnects, and remote avatar lifecycle.
2. Verify Pixal3D generation when its required clip-vision weights are available; retain the working TRELLIS.2 path.
3. Add the planned Cloudflare edge-control, persistent edge storage, TURN credential, and governed CI/canary infrastructure only with the required human review.
4. Keep the production download below the configured 3.5 MB gzip budget and the core renderer below 600 kB gzip.

## GitHub handoff

The browser gameplay and production QA increment was pushed to `main` as `29a1220`. A repository-local Ed25519 SSH key under `.git/` was registered with GitHub for pushes; private keys and tokens are not committed. The regrowth increment is prepared separately.

See `ZED-STATIONARY-HANDOFF.md` for the stationary-agent starting point, environment notes, validation commands, and next actions.
