# ZED Stationary Agent Handoff — Hearthfall

## Assignment

Take over continued development of Hearthfall from the playable prototype in:

`D:\Local_LLMs\ASUS G18 Local LLM 12.19.26\App Development\Crowd Sourced Game`

Read `PROJECT-SUMMARY.md`, `README.md`, `AGENTS.md`, `constitution.json`, and the framework specification before changing code. Work in this game directory unless the user explicitly authorizes work on the external Asset Forge installation.

## Current baseline

- The source prototype is implemented; it is not a finished production release.
- The last verified local gate passed: typecheck, **8 test files / 39 tests**, and production build.
- The project was not a Git repository when this handoff was prepared. The initial source upload is being handled separately; use the repository remote and commit history as the source of truth after upload.
- No Tier 3 infrastructure file was changed during the persistence fix or documentation upload.

## First actions for the stationary agent

1. Confirm the checkout is clean and inspect the latest commit.
2. Re-run the local gate:

   ```text
   cmd /c "npm install --no-audit --no-fund"
   cmd /c "npm run typecheck"
   cmd /c "npm test"
   cmd /c "npm run build"
   ```

3. Start the human-test app with `HEARTHFALL-HUMAN-TEST.bat` or `cmd /c "npm run dev"`, then open the Vite URL.
4. Run the browser checklist in `tests/visual-qa/smoke.spec.md`; do not mark visual QA complete without actual browser execution and screenshots.
5. Address the highest-value remaining work in this order:
   - Multiplayer runtime correctness and regression tests.
   - Real Asset Forge Trellis2/Pixal3D GLB generation.
   - Browser/PWA end-to-end verification.
   - Human-reviewed Cloudflare infrastructure and canary rollout work.

## Known issues and constraints

- The terminal wrapper on this Windows workstation has intermittently returned exit code 255, truncated output, or terminated background processes. Prefer bounded commands and capture output to files when necessary. PowerShell profiles may print an unrelated `conda` error; use `cmd.exe /d /s /c` for project commands.
- GitHub CLI previously reported invalid saved credentials for `PeterJFrancoIII`. Do not print or commit tokens. Re-authenticate with `gh auth login --web` if push authentication is still required.
- The project is not claimed to have a working two-peer browser session yet. Network unit tests use mocks; real WebRTC, host migration, reconnects, and avatar lifecycle still need browser QA.
- Asset Forge 2D/PBR artifacts exist, but the 3D bridge is a stub and returns success without a GLB. Do not treat its `ok: true` response as proof of 3D generation.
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
