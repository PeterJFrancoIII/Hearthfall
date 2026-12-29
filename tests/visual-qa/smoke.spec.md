# Browser smoke-test checklist

Run `npm run dev`, then in a WebGL2-capable browser:

1. Confirm the canvas has `data-first-frame-rendered="true"` and the scene is visible.
2. Move with WASD and gather a nearby node with E; verify the inventory changes.
3. Open Craft with C, craft the Timber Axe, and verify its cost is deducted.
4. Open Build with B, select a wall, close the panel, and press B to place it.
5. Reload and confirm the inventory and structure persist.
6. Open Wish Forge with V before 15 minutes and verify the locked state; advance active playtime and verify submission.
7. Travel to the Mist Warden, test both crafted-gear and three-parry victory paths, reload, and confirm the boss stays defeated.
8. Open two browser contexts, enter the same shard code, and verify peer connection/status without local inventory overwrites.

Capture desktop and mobile-portrait screenshots for visual QA. Automated Playwright browser execution was not available in the current terminal session.
