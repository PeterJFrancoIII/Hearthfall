import './style.css';
import { GameRenderer } from '../packages/core-engine/src/renderer';
import { game } from './game-store';
import { updateHud, updateMovement } from './ui';
import { RESOURCE_REGROWTH_SECONDS, regrowResources, snapPosition } from '../packages/core-engine/src/rules';
import type { ResourceNode, WorldState } from '../packages/core-engine/src/types';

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

declare global {
  interface Window {
    __hearthfallDebug: {
      player: () => { x: number; z: number; activePlaySeconds: number };
      nearestNode: () => ResourceNode | undefined;
      resourceNodes: () => ResourceNode[];
      combat: () => {
        phase: string;
        telegraphRemaining: number;
      };
      remoteAvatarCount: () => number;
      remoteAvatarModelCount: () => number;
      peerId: () => string;
      hostId: () => string;
      isHost: () => boolean;
      moveTo: (position: { x: number; z: number }) => void;
      modelBounds: () => Readonly<Record<string, readonly number[] | undefined>>;
      advancePlaytime: (seconds: number) => void;
      persist: () => Promise<void>;
      regrow: (nodeId: string, nowSeconds?: number) => Promise<boolean>;
      snapshot: () => WorldState;
    };
  }
}

if (new URLSearchParams(window.location.search).has('debug')) {
  window.__hearthfallDebug = {
    player: () => ({ x: game.world.player.x, z: game.world.player.z, activePlaySeconds: game.world.player.activePlaySeconds }),
    nearestNode: () => game.nearestNode(),
    resourceNodes: () => game.nodes.map((node) => ({ ...node })),
    combat: () => ({ phase: game.encounter.phase, telegraphRemaining: game.encounter.telegraphRemaining }),
    remoteAvatarCount: () => game.remoteAvatars.size,
    remoteAvatarModelCount: () => renderer.remoteAvatarModelCount(),
    peerId: () => game.connection.peerId,
    hostId: () => game.connection.hostId,
    isHost: () => game.connection.isHost,
    moveTo: (position) => {
      game.world.player.x = position.x;
      game.world.player.z = position.z;
      game.physics?.setPosition(position);
      game.emitForDebug();
    },
    modelBounds: () => renderer.getModelBounds(),
    advancePlaytime: (seconds: number) => {
      game.world.player.activePlaySeconds += seconds;
      game.emitForDebug();
    },
    persist: () => game.persist(),
    regrow: async (nodeId, nowSeconds = Date.now() / 1000) => {
      const node = game.nodes.find((candidate) => candidate.id === nodeId);
      if (!node) return false;
      game.world.gathered[nodeId] = node.amount;
      game.world.resourceRegrowth ??= {};
      game.world.resourceRegrowth[nodeId] = nowSeconds - RESOURCE_REGROWTH_SECONDS;
      const changed = regrowResources(game.world, game.nodes, nowSeconds);
      game.emitForDebug();
      if (changed) await game.persist();
      return changed;
    },
    snapshot: () => structuredClone(game.world),
  };
}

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
