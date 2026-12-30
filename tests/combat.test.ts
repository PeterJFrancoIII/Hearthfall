import { describe, expect, it } from 'vitest';
import { BossEncounter } from '../packages/core-engine/src/combat';
import { GameStore } from '../src/game-store';
import { BOSS_POSITION } from '../packages/core-engine/src/world';

describe('dual-path boss', () => {
  it('defeats the warden with three well-timed parries', () => {
    const encounter = new BossEncounter({ tierTwoGear: false, turret: false });
    for (let index = 0; index < 3; index += 1) {
      encounter.update(0.5, true);
      encounter.update(0.25, true);
      expect(encounter.parry()).toContain('parry');
      encounter.update(1.3, true);
    }
    expect(encounter.isDefeated).toBe(true);
  });

  it('defeats the warden with tier-two gear', () => {
    const encounter = new BossEncounter({ tierTwoGear: true, turret: false });
    for (let index = 0; index < 9; index += 1) encounter.attack(true);
    expect(encounter.isDefeated).toBe(true);
  });

  it('reports a crafted-gear victory', () => {
    const encounter = new BossEncounter({ tierTwoGear: true, turret: false });
    encounter.syncProgress(false, 2, 0);
    expect(encounter.attack(true)).toContain('defeated');
    expect(encounter.isDefeated).toBe(true);
  });

  it('enables the placed Watch Turret immediately after building', () => {
    const store = new GameStore();
    try {
      store.world.inventory = { wood: 50, stone: 50, shard: 50, items: {} };
      store.world.player.x = 4;
      store.world.player.z = 6;
      store.selectedBuilding = 'watch-turret';
      store.place();
      store.world.player.x = BOSS_POSITION.x;
      store.world.player.z = BOSS_POSITION.z;
      expect(store.world.structures.some((structure) => structure.typeId === 'watch-turret')).toBe(true);
      expect(store.encounter.attack(true)).not.toEqual(['blocked']);
      expect(store.encounter.health).toBeLessThan(18);
    } finally {
      store.dispose();
    }
  });

  it('preserves the active encounter when crafted gear changes', () => {
    const encounter = new BossEncounter({ tierTwoGear: false, turret: false });
    encounter.update(0.5, true);
    encounter.update(0.25, true);
    expect(encounter.telegraphRemaining).toBeCloseTo(0.05);
    encounter.setOptions({ tierTwoGear: true, turret: false });
    encounter.syncProgress(false, encounter.health, encounter.parries);
    expect(encounter.telegraphRemaining).toBeCloseTo(0.05);
    expect(encounter.parry()).toContain('parry');
  });
});
