# Hearthfall

A small, playable, web-first survival sandbox based on `User-Driven Autonomous Game Framework.md`.

## Run locally

From this directory on Windows:

```powershell
cmd /c "npm install"
cmd /c "npm run dev"
```

Open the URL printed by Vite (normally `http://localhost:5173`). Use `cmd /c` because this machine has PowerShell script execution disabled.

## Controls

- **WASD / arrow keys:** move; hold **Shift** to run.
- **E:** gather the nearest resource node; a crafted matching axe or pickaxe extends gathering reach.
- **C:** craft tools, gear, a turret, ward, or traversal kit.
- **B:** open the building palette; choose a primitive, then click **Place selected** or press **Enter**.
- **F / Q:** strike or parry near the Mist Warden in the western mist ruins.
- **V:** Wish Forge (unlocks after 15 minutes of active play).
- **H:** field guide. **Escape:** close a panel.

## Verify

```powershell
cmd /c "npm run typecheck"
cmd /c "npm test"
cmd /c "npm run build"
```

The production PWA is written to `dist/`. The current bundle is below the 3.5 MB gzipped Day-1 ceiling.

## Current scope

The playable slice includes a sunlit coast and mist-ruin boss zone, gathering, six craftable items, eight building primitives, persistent local saves, lazy three-stage decay and blueprint vaulting, host/join WebRTC shard setup, dual-path boss combat, and local Wish Forge scoring/voting.

The full Cloudflare D1/R2/Vectorize economy, WebGPU renderer, ECS/physics integration, and autonomous CI pipeline remain infrastructure work rather than claims of completed production systems. Host migration now preserves authoritative shared state through deterministic peer handoff.

## Architecture

- `packages/core-engine/src/`: deterministic rules, saves, combat, networking, and rendering.
- `packages/content-packs/`: Zod-validated JSON content and palettes.
- `packages/plugins/`: frozen mechanic hook boundary.
- `src/`: browser game store, HUD, and PWA entry point.
- `tests/`: unit and regression coverage.
- `constitution.json` / `AGENTS.md`: ownership tiers, invariants, and agent circuit breakers.

See `AGENTS.md` for the Tier 1/2/3 change boundaries. Tier 3 infrastructure changes require human review.
