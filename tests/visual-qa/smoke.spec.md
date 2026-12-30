# Browser gameplay tests

The Playwright configurations start or reuse the appropriate Vite server. Run development and multiplayer suites separately from the production suite:

```text
npm run test:browser
npm run test:browser:production
npm run test:browser:multiplayer
```

Set `PLAYWRIGHT_BASE_URL` to test another development server. Production uses `http://127.0.0.1:4173` and `playwright.production.config.ts`.

## Automated coverage

- `smoke.spec.ts`: GLB responses and bounds, first-frame rendering, crafting/building, exact save/reload state, automatic active-playtime display, and mobile viewport rendering.
- `gameplay.spec.ts`: wood, stone, and shard gathering; resource regrowth; all eight building primitives and persistence; crafted-gear and three-parry Mist Warden defeat after reload; Wish Forge unlock, sanitized submission, voting, and persistence.
- `production.spec.ts`: service-worker registration and an offline production reload.
- `multiplayer.spec.ts`: two and three real browser contexts, WebRTC peer presence, replicated gathering, late-peer promotion, original-host departure, and shared-state convergence.

Desktop and mobile screenshots are retained under `tests/visual-qa/`. Generated Playwright artifacts are ignored.

## Remaining manual or extended checks

1. Exercise additional turret and multiplayer combat scenarios in the browser; unit tests and both direct/parry browser paths cover the other victory mechanics.
2. Extend multiplayer QA for duplicate actions, prediction convergence, reconnects, and remote avatar lifecycle.
3. Verify human-facing visual quality and accessibility beyond the smoke assertions.
4. Verify Pixal3D asset generation separately when its required clip-vision weights are available.
