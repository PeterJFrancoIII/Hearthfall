# ZED Stationary Agent Handoff — Hearthfall

## Assignment

Continue development of Hearthfall from the playable prototype in:

`D:\Local_LLMs\ASUS G18 Local LLM 12.19.26\App Development\Crowd Sourced Game`

Read `PROJECT-SUMMARY.md`, `README.md`, `AGENTS.md`, `constitution.json`, and the framework specification before changing code. Work in this game directory unless the user explicitly authorizes work on the external Asset Forge installation.

## Current baseline

- The source prototype is implemented; it is not a finished production release.
- Typecheck, **8 test files / 42 Vitest tests**, production build, and **10 Playwright tests** have passed across development, production, and multiplayer suites with resource regrowth.
- The GitHub target is `git@github.com:PeterJFrancoIII/Hearthfall.git`. Commit `29a1220` is pushed to `main`; subsequent regrowth work is committed separately.
- No Tier 3 infrastructure file is changed in the browser-gameplay increment.

## First actions for the stationary agent

1. Inspect the current worktree without resetting intentional changes and review the latest commit.
2. Re-run the local gate:

   ```text
   cmd /c "npm run typecheck"
   cmd /c "npm test"
   cmd /c "npm run build"
   cmd /c "npm run test:browser"
   cmd /c "npm run test:browser:production"
   cmd /c "npm run test:browser:multiplayer"
   ```

   Playwright configurations start and reuse the appropriate Vite development or preview server. Run the three browser commands sequentially on this workstation; its artifact cleanup can race when suites run concurrently.
3. Start the human-test app with `HEARTHFALL-HUMAN-TEST.bat` or `cmd /c "npm run dev"`, then open the Vite URL.
4. Address the highest-value remaining work in this order:
   - Multiplayer late-join, host migration, reconnect, and remote avatar lifecycle coverage.
   - Extend regrowth QA to verify host-authoritative replication and save/reload timing.
   - Verify Pixal3D generation when its required clip-vision weights are available; the TRELLIS.2 path is already generated and integrated.
   - Human-reviewed Cloudflare infrastructure and canary rollout work.

## Known issues and constraints

- The terminal wrapper on this Windows workstation has intermittently returned exit code 255, truncated output, or terminated background processes. Prefer bounded commands and capture output to files when necessary. PowerShell profiles may print an unrelated `conda` error; use `cmd.exe /d /s /c` for project commands.
- GitHub CLI authentication works, but its OAuth token cannot update `.github/workflows/ci.yml` without `workflow` scope. SSH push authentication works through the repository-local `.git/hearthfall-github` key registered as `Hearthfall development agent`; do not print or commit private keys or tokens.
- The two-context WebRTC smoke test now passes, but multiplayer late join, host migration, duplicate actions, prediction convergence, reconnects, and avatar lifecycle still need dedicated browser QA.
- The external Asset Forge bridge remains a stub. The game has its own native ComfyUI script in `scripts/generate_3d_assets.py` and three verified GLB assets in `public/models/`; see `scripts/3D-ASSET-GENERATION.md`.
- The current renderer is Three.js/WebGL with lazy Rapier physics. The framework's full WebGPU/ECS/Cloudflare vision remains future work.
- Preserve existing tests. Do not weaken or delete a test to make CI pass.

## Engineering rules

- Tier 1: declarative content packs and palette data.
- Tier 2: `packages/core-engine/` and `packages/plugins/`; require typecheck, tests, and production build.
- Tier 3: protected infrastructure and constitution; changes require explicit human review.
- Maintain no-world-wipe behavior, append-only numeric content IDs, exact 20-byte structure records, lazy UTC decay, sanitized player prose, and explicit review for Tier 3 files.
- Keep changes small and focused. Reuse existing dependencies and patterns; avoid speculative abstractions.

## Definition of done for the next increment

A proposed change should include focused regression coverage, a passing typecheck/test/build gate, and a clear note about any unverified browser, multiplayer, or asset-generation behavior. Update the summary and this handoff when the project state or next priorities change.
