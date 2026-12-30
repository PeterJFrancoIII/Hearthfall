import { describe, expect, it } from 'vitest';
import { BossEncounter } from '../packages/core-engine/src/combat';
import { createInitialWorld } from '../packages/core-engine/src/world';
import { migrateSave } from '../packages/core-engine/src/save';
import { canCastVote } from '../packages/core-engine/src/wish-forge';

describe('review regressions', () => {
  it('persists a parry victory with zero boss health', () => {
    const encounter = new BossEncounter({ tierTwoGear: false, turret: false });
    encounter.syncFromSave(false, 18, 2);
    encounter.update(0.5, true);
    encounter.update(0.25, true);
    expect(encounter.parry()).toContain('defeated');
    expect(encounter.isDefeated).toBe(true);
    expect(encounter.health).toBe(0);
    const restored = new BossEncounter({ tierTwoGear: false, turret: false });
    restored.syncFromSave(true, encounter.health, encounter.parries);
    expect(restored.isDefeated).toBe(true);
    expect(restored.health).toBe(0);
  });

  it('migrates incomplete legacy saves without losing the player inventory', () => {
    const world = createInitialWorld();
    world.inventory.wood = 42;
    const migrated = migrateSave({ schemaVersion: 0, inventory: world.inventory });
    expect(migrated.schemaVersion).toBe(1);
    expect(migrated.inventory.wood).toBe(42);
    expect(migrated.boss.health).toBe(18);
  });

  it('migrates saves without regrowth metadata without losing gathered state', () => {
    const world = createInitialWorld();
    world.gathered['node-0'] = 1;
    const migrated = migrateSave({ ...world, resourceRegrowth: undefined });
    expect(migrated.gathered['node-0']).toBe(1);
    expect(migrated.resourceRegrowth).toEqual({});
  });

  it('allows a player with earned credits to vote before three hours', () => {
    expect(canCastVote(15 * 60, 1, 1)).toBe(true);
    expect(canCastVote(15 * 60, 0, 1)).toBe(false);
  });
});
