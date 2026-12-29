# Hearthfall — Project Summary

Hearthfall is a web-first, player-guided survival-crafting prototype based on `00_Developer_Documents/User-Driven Autonomous Game Framework.md`. The current implementation is a playable local prototype, not a completed production game or a finished Cloudflare deployment.

## Playable scope

The prototype includes:

- A Three.js/WebGL-rendered coast and Mist Ruin boss zone.
- WASD/arrow movement, with a lazily loaded Rapier physics module and a fallback movement path.
- Gathering wood, stone, and shards; six craftable items; seven building primitives.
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

The save schema is version 1. Structure records are exactly 20 bytes. Existing numeric content IDs are append-only, worlds are not intentionally wiped, decay is based on UTC epoch hours and evaluated lazily, and player prose is sanitized before local extraction. The save repository now removes its OPFS snapshot during `clear()` so a cleared world cannot be restored from that snapshot.

Tier 3 files (`constitution.json`, `packages/economy/`, `infra/`, and `.github/workflows/`) require explicit human review under the project rules. No Tier 3 file was changed for the summary/handoff upload.

## Asset Forge status

The local Asset Forge bridge is outside this game directory at `D:\Local_LLMs\ASUS G18 Local LLM 12.19.26\LLM-Stack\mcp\asset_forge_mcp.py`. Existing artifacts under `tests/asset-forge-output/` show successful 2D PNG and five-map PBR generation. A direct ComfyUI object-info request returned HTTP 200 and the Trellis2/Pixal3D model files are present.

The 3D path is **not complete**. `_run_3d_inner()` stages an input image and returns `ok: true` with node information, but does not queue a complete generation workflow or collect a GLB. Trellis2 and Pixal3D therefore should not be reported as working 3D generators until actual `.glb` outputs are produced and verified.

## Verified baseline

The following checks were run successfully before this documentation upload:

- `npm install --no-audit --no-fund`: up to date.
- `npm run typecheck`: passed.
- `npm test`: **8 test files, 39 tests passed**.
- `npm run build`: passed; PWA generated 8 precache entries.
- Emitted gzip sizes included main JS **226.01 kB**, lazy physics JS **1,675.00 kB**, and CSS **2.84 kB**. The build emitted a large-chunk warning for the lazy physics module; this is not a test failure.

Browser visual QA, a real two-browser WebRTC session, and a production PWA offline/reload test have not been completed. `dist/` and `node_modules/` are generated and excluded from source control.

## Remaining work

1. Run and automate the browser smoke checklist in `tests/visual-qa/smoke.spec.md`, including desktop/mobile screenshots and save reload.
2. Review and test multiplayer late join, host migration, duplicate actions, prediction convergence, reconnects, and remote avatar removal.
3. Implement a real ComfyUI 3D workflow ending in an exported GLB and verify both engines.
4. Add the planned Cloudflare edge-control, persistent edge storage, TURN credential, and governed CI/canary infrastructure only with the required human review.
5. Keep the production download below the configured 3.5 MB gzip budget and the core renderer below 600 kB gzip.

## GitHub handoff

See `ZED-STATIONARY-HANDOFF.md` for the stationary-agent starting point, environment notes, validation commands, and next actions.
