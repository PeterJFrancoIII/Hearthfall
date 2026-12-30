# Hearthfall — Project Summary

Hearthfall is a web-first, player-guided survival-crafting prototype based on `00_Developer_Documents/User-Driven Autonomous Game Framework.md`. The current implementation is a playable local prototype, not a completed production game or a finished Cloudflare deployment.

## Playable scope

The prototype includes:

- A Three.js/WebGL-rendered coast and Mist Ruin boss zone with generated Wayfarer, Wayfarer Ally, Mist Warden, Hearth Core, and Watch Turret GLBs.
- WASD/arrow movement, with a lazily loaded Rapier physics module and a fallback movement path. The Wayfarer Kit grants a persistent 25% movement boost.
- Gathering wood, stone, and shards with five-minute lazy resource regrowth, including verified debug-regrowth save/reload persistence; crafted matching tools extend gathering reach; six craftable items; eight building primitives.
- Snap-grid building anchored to a Hearth Core, structure maintenance, lazy three-stage decay, and blueprint vaulting.
- Persistent local saves using OPFS, IndexedDB, and localStorage fallbacks.
- A dual-path Mist Warden encounter: crafted gear, carried or placed turret, or three timed parries.
- A Trystero host/join prototype with peer presence, positions, exactly-once host-authoritative actions, retryable action results, snapshots, deterministic host election, authoritative state preservation through host handoff, and explicit room teardown/identity reset across reconnects. Real-browser regressions cover gathering, host migration, reconnect convergence, placed-turret boss victory, dropped action-result retry with the same action ID, and delayed old-host snapshot rejection.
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

The save schema is version 1. Structure records are exactly 20 bytes. Existing numeric content IDs are append-only, worlds are not intentionally wiped, decay is based on UTC epoch hours and evaluated lazily, and player prose is sanitized before local extraction. A crafted Hearth Ward grants a seven-day grace period only to non-Hearth structures within six world units of the Hearth Core; distant structures continue to age normally. The save repository removes its OPFS snapshot during `clear()` so a cleared world cannot be restored from that snapshot.

Tier 3 files (`constitution.json`, `packages/economy/`, `infra/`, and `.github/workflows/`) require explicit human review under the project rules. No Tier 3 file is changed in this increment.

## Asset generation status

The local Asset Forge bridge is outside this game directory at `D:\Local_LLMs\ASUS G18 Local LLM 12.19.26\LLM-Stack\mcp\asset_forge_mcp.py`. Existing artifacts under `tests/asset-forge-output/` show successful 2D PNG and five-map PBR generation. A direct ComfyUI object-info request returned HTTP 200.

The external Asset Forge bridge remains a separate integration. The game includes a native ComfyUI generation script at `scripts/generate_3d_assets.py` and five generated GLB assets in `public/models/`. The renderer loads those assets with `GLTFLoader`, normalizes and aligns them, and supplies fallbacks when loading fails. See `scripts/3D-ASSET-GENERATION.md` for generation and verification details. Pixal3D remains unverified because its required clip-vision weights are unavailable.

## Verified baseline

The following checks were run successfully in the current worktree:

- `npm run typecheck`: passed, including Playwright configuration and tests.
- `npm test`: **8 test files, 62 tests passed** (Playwright is excluded through `vitest.config.ts`).
- `npm run build`: passed; PWA generated 13 precache entries. The build retains Vite's large-chunk warning for the lazy physics module.
- Development Playwright: **12 tests passed**, covering five GLB assets, first-frame rendering, Wayfarer traversal, tool-assisted gathering reach, resource gathering/regrowth with save/reload verification, all eight building primitives, hearth-ward proximity and persistence, crafted-gear and placed-turret boss victories, three-parry victory, Wish Forge submit/vote, and mobile rendering.
- Production Playwright: **1 test passed**, including a service-worker-controlled offline reload.
- Multiplayer Playwright: **7 tests passed** in real browser contexts, including exact single-action deltas, remote 3D avatar lifecycle, three-peer gathering, late-peer promotion, original-host departure, reconnect convergence with one elected host, shared-state convergence, a placed Watch Turret defeating the Mist Warden through host-authoritative multiplayer, dropped action-result retry with the same action ID, timed lazy regrowth and gathering after host promotion, and delayed old-host snapshot rejection. Store-level regressions also cover host-authoritative turret victory, duplicate actions, dropped results, stale results, and lazy regrowth through non-host gathering and host promotion.

The production budget check measures every file in `dist/` using Node's gzip implementation. The latest verified build is **2,224.43 kB gzip (2,224,425 bytes)** against the **3,500 kB** budget, with a **251.83 kB gzip (251,831 bytes)** initial renderer subset against the **600 kB** budget. These measurements are reproducible with `npm run budget:production` after a build.

`dist/`, `node_modules/`, `test-results/`, and Playwright reports are generated and excluded from source control.

## Remaining work

1. Add another small functional gameplay increment while retaining the passing network regressions.
2. Verify Pixal3D generation when its required clip-vision weights are available; retain the working TRELLIS.2 path.
3. Add the planned Cloudflare edge-control, persistent edge storage, TURN credential, and governed CI/canary infrastructure only with the required human review.
4. Keep the production download below the configured 3.5 MB gzip budget and the core renderer below 600 kB gzip.

## GitHub handoff

The verified hearth-ward gameplay increment is committed locally as `a650c6b` (Limit hearth ward decay to nearby structures). The accompanying handoff update is also local and has not been pushed. Recent pushed commits include `9bffc4d` (real-browser regrowth through host handoff), `69c316c` (dropped-action retry and delayed snapshot coverage), `c077a98` (delayed old-host snapshot regression), and earlier verified gameplay handoffs through `fb13c49`. Private keys and tokens are not committed. See `ZED-STATIONARY-HANDOFF.md` for the push command and current baseline.

See `ZED-STATIONARY-HANDOFF.md` for the stationary-agent starting point, environment notes, validation commands, and next actions.
