import './style.css';
import { GameRenderer } from '../packages/core-engine/src/renderer';
import { game } from './game-store';
import { updateHud, updateMovement } from './ui';
import { snapPosition } from '../packages/core-engine/src/rules';

const canvas = document.querySelector<HTMLCanvasElement>('#game-canvas');
if (!canvas) throw new Error('Missing game canvas.');

const renderer = new GameRenderer(canvas);
renderer.onFrame = (delta) => {
  updateMovement(delta);
  game.tick(performance.now());
  renderer.setWorld(game.world);
  renderer.setRemoteAvatars(game.remoteAvatars);
  renderer.setBossTelegraph(game.encounter.phase === 'telegraph');
  const buildPosition = snapPosition(game.world.player.x, game.world.player.z);
  renderer.setBuildPreview(buildPosition, game.panel === 'build');
};

renderer.onReady = () => {
  document.body.classList.add('ready');
};

void game.start().then(() => {
  renderer.setWorld(game.world);
  updateHud();
}).catch((error: unknown) => {
  game.message = `Save recovery failed: ${error instanceof Error ? error.message : 'unknown error'}`;
  game.openPanel(null);
  updateHud();
});

game.subscribe(() => {
  renderer.setWorld(game.world);
  renderer.setRemoteAvatars(game.remoteAvatars);
  updateHud();
});

window.addEventListener('beforeunload', () => {
  void game.persist();
  game.dispose();
  renderer.dispose();
});
