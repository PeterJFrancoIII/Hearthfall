import type { Inventory, ResourceNode, ResourceId, WorldState } from './types';

export const WORLD_LIMIT = 30;
export const HEARTH_POSITION = { x: 0, z: 0 } as const;
export const BOSS_POSITION = { x: -18, z: -17 } as const;
export const INITIAL_HEALTH = 100;

export function createInventory(): Inventory {
  return { wood: 8, stone: 5, shard: 2, items: {} };
}

export function createInitialWorld(seed = 0x48ea47): WorldState {
  return {
    schemaVersion: 1,
    seed,
    player: {
      x: 0,
      z: 5,
      health: INITIAL_HEALTH,
      maxHealth: INITIAL_HEALTH,
      activePlaySeconds: 0,
      voiceCredits: 0,
    },
    inventory: createInventory(),
    structures: [
      {
        id: 'hearth-origin',
        typeId: 'hearth',
        x: 0,
        y: 0,
        z: 0,
        rotation: 0,
        hp: 100,
        ownerHash: '0',
        lastMaintainedEpochHr: Math.floor(Date.now() / 3_600_000),
        flags: 1,
      },
    ],
    vault: [],
    boss: { defeated: false, health: 18, parries: 0 },
    gathered: {},
    resourceRegrowth: {},
  };
}

function random(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value = (value * 1_664_525 + 1_013_904_223) >>> 0;
    return value / 4_294_967_296;
  };
}

export function createResourceNodes(seed = 0x48ea47): ResourceNode[] {
  const rand = random(seed);
  const nodes: ResourceNode[] = [];
  const kinds: ResourceId[] = ['wood', 'wood', 'wood', 'stone', 'stone', 'shard'];
  for (let index = 0; index < 30; index += 1) {
    const angle = rand() * Math.PI * 2;
    const radius = 7 + rand() * 20;
    const x = Math.round(Math.cos(angle) * radius);
    const z = Math.round(Math.sin(angle) * radius);
    if (Math.abs(x) < 3 && Math.abs(z) < 3) continue;
    const kind = kinds[index % kinds.length] ?? 'wood';
    nodes.push({
      id: `node-${index}`,
      kind,
      x,
      z,
      amount: kind === 'shard' ? 2 : 4,
    });
  }
  return nodes;
}

export function clampPlayerPosition(world: WorldState): void {
  world.player.x = Math.max(-WORLD_LIMIT, Math.min(WORLD_LIMIT, world.player.x));
  world.player.z = Math.max(-WORLD_LIMIT, Math.min(WORLD_LIMIT, world.player.z));
}
