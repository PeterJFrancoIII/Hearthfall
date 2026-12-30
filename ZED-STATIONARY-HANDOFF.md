# ZED Stationary Agent Handoff — Hearthfall

## Assignment

Continue development of Hearthfall from the playable prototype in:

`D:\Local_LLMs\ASUS G18 Local LLM 12.19.26\App Development\Crowd Sourced Game`

Read `PROJECT-SUMMARY.md`, `README.md`, `AGENTS.md`, `constitution.json`, and the framework specification before changing code. Work in this game directory unless the user explicitly authorizes work on the external Asset Forge installation.

## Current baseline

- The source prototype is implemented; it is not a finished production release.
- Typecheck, **8 test files / 62 Vitest tests**, production build, and **20 Playwright tests** have passed across development, production, and multiplayer suites on the current worktree.
- The GitHub target is `git@github.com:PeterJFrancoIII/Hearthfall.git`. `aa8b0be` is the current `origin/main` baseline. Local `main` contains the verified hearth-ward gameplay commit `a650c6b` and the accompanying handoff update; these local commits have not been pushed. Earlier pushed handoffs include `9bffc4d`, `69c316c`, `c077a98`, `fb13c49`, `c47527b`, `0c73155`, and `b167490`.
- No Tier 3 infrastructure file is changed in the current increments.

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
   - Add another small functional gameplay increment while retaining the passing network regressions.
   - Verify Pixal3D generation when its required clip-vision weights are available; the TRELLIS.2 path is already generated and integrated.
   - Human-reviewed Cloudflare infrastructure and canary rollout work.

## Known issues and constraints

- The terminal wrapper on this Windows workstation has intermittently returned exit code 255, truncated output, or terminated background processes. Prefer bounded commands and capture output to files when necessary. PowerShell profiles may print an unrelated `conda` error; use `cmd.exe /d /s /c` for project commands.
- When an older Vite server already owns port 5173, `npm run dev` selects another port. Playwright reuses the server at its configured URL, so explicitly set `PLAYWRIGHT_BASE_URL` to the new server (for example, `http://127.0.0.1:5174`) or stop the stale server before running browser tests.
- GitHub CLI authentication works, but its OAuth token cannot update `.github/workflows/ci.yml` without `workflow` scope. SSH push authentication works through the repository-local `.git/hearthfall-github` key registered as `Hearthfall development agent`; do not print or commit private keys or tokens.
- Two-context and three-context WebRTC tests pass, including exact single-action deltas, remote avatar lifecycle, late-peer promotion, original-host departure, reconnect convergence, shared-state convergence, dropped action-result retry with the same action ID, timed lazy regrowth and gathering after host promotion, and delayed old-host snapshot rejection. Non-host actions are request-only and host-authoritative; dropped responses time out after five seconds and can be retried with the same action ID. Unit coverage includes duplicates, retries, stale results, host departure, and newest-snapshot handoff.
- The external Asset Forge bridge reported success for the Watch Turret without producing a project GLB. The game's verified native ComfyUI script in `scripts/generate_3d_assets.py` produced five GLB assets in `public/models/`, including the Wayfarer Ally remote-avatar model; see `scripts/3D-ASSET-GENERATION.md`.
- The current renderer is Three.js/WebGL with lazy Rapier physics. The framework's full WebGPU/ECS/Cloudflare vision remains future work.
- Preserve existing tests. Do not weaken or delete a test to make CI pass.

## Engineering rules

- Tier 1: declarative content packs and palette data.
- Tier 2: `packages/core-engine/` and `packages/plugins/`; require typecheck, tests, and production build.
- Tier 3: protected infrastructure and constitution; changes require explicit human review.
- Maintain no-world-wipe behavior, append-only numeric content IDs, exact 20-byte structure records, lazy UTC decay, sanitized player prose, and explicit review for Tier 3 files.
- Keep changes small and focused. Reuse existing dependencies and patterns; avoid speculative abstractions.

## Verified increment and push

- `2e0a861`: Wayfarer Kit grants 25% walking/running speed in physics and fallback movement.
- `0b4d892`: shard host handoff preserves authoritative shared state; deterministic and real three-browser regressions pass.
- `1c6b9d8`: native TRELLIS.2 Watch Turret GLB, appended building/save ID, renderer integration, immediate combat activation, and persistence coverage.
- `639d2ec`: request-only host-authoritative actions, action IDs/retries/results, exact multiplayer browser assertions, and newest-snapshot host handoff. Verified with **57 Vitest tests**, **12 Playwright tests**, typecheck, and production build.
- `1107c68`: Wayfarer Ally 2D concept and TRELLIS.2 GLB, remote-avatar 3D rendering with sprite fallback, and model lifecycle browser assertions. Full gate passed: typecheck, **57 Vitest tests**, **12 Playwright tests**, and production build.
- `8c18e04`: crafted matching tools extend gathering reach from 3 to 4 world units for local and remote host-authoritative gathering, with a new browser regression. Full gate passed: typecheck, **58 Vitest tests**, **13 Playwright tests**, and production build.
- `e0df50c`: verified gathering handoff.
- `ae9a066`: a placed Watch Turret defeats the Mist Warden in normal browser play and persists after reload; remote attack results now synchronize authoritative boss/player health before snapshots. Full gate passed: typecheck, **59 Vitest tests**, **14 Playwright tests**, and production build.
- `b167490`: debug resource regrowth now emits changes and awaits persistence, with a browser regression proving the exhausted node stays regrown after reload. Full gate passed: typecheck, **59 Vitest tests**, **14 Playwright tests**, and production build.
- `0c73155`: exhausted regrowth-due nodes remain selectable for gathering; a real-store multiplayer regression verifies non-host gathering, authoritative propagation, and timestamp preservation through host promotion. Full gate passed: typecheck, **60 Vitest tests**, **14 Playwright tests**, and production build.
- `c47527b`: added a real two-context WebRTC browser regression where a placed Watch Turret defeats the Mist Warden through host-authoritative multiplayer and both peers retain the turret and matching victory state.
- `fb13c49`: reconnects now await the previous room teardown and clear Trystero's persisted app identity before joining again, preventing stale room/identity state from breaking rejoin. Added a real two-browser regression proving a guest leave/rejoin preserves exact shared state with one elected host. Full gate passed: typecheck, **60 Vitest tests**, **16 Playwright tests** (11 development, 1 production, 4 multiplayer), and production build.
- `c077a98`: ignores a delayed snapshot from a departed old host after promotion without applying duplicate state or changing the authoritative world. Verified with typecheck, **61 Vitest tests**, **16 Playwright tests**, and production build.
- `69c316c`: added QA-only browser network controls and real two-context WebRTC regressions proving a dropped action result can be retried with the same action ID without duplicate gathering, and a delayed snapshot from a departed host cannot roll back promoted state. Full gate passed: typecheck, **61 Vitest tests**, **18 Playwright tests** (11 development, 1 production, 6 multiplayer), and production build.
- `9bffc4d`: added a real two-context WebRTC regression covering the production lazy-regrowth tick after host promotion, followed by gathering the regrown node through the promoted browser. Full gate passed: typecheck, **61 Vitest tests**, **19 Playwright tests** (11 development, 1 production, 7 multiplayer), and production build.
- `a650c6b`: limited Hearth Ward grace to non-Hearth structures within six world units of the Hearth Core; distant structures age normally and warded blueprints still vault after the grace period. Added unit and browser save/reload regressions. Full gate passed: typecheck, **62 Vitest tests**, **20 Playwright tests** (12 development, 1 production, 7 multiplayer), and production build.
- Final production gzip: **2,224.43 kB / 2,224,425 bytes total** and **251.83 kB / 251,831 bytes initial renderer**, within the 3,500/600 kB budgets. PWA precache contains 13 entries.
- Push with:

  ```text
  git -c core.sshCommand='ssh -i .git/hearthfall-github -o IdentitiesOnly=yes' push origin main:main
  ```

## Definition of done for the next increment

A proposed change should include focused regression coverage, a passing typecheck/test/build gate, and a clear note about any unverified browser, multiplayer, or asset-generation behavior. Update the summary and this handoff when the project state or next priorities change.
