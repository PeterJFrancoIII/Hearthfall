import { describe, expect, it } from 'vitest';
import { applyLazyDecay, decayStage } from '../packages/core-engine/src/decay';
import { createInitialWorld } from '../packages/core-engine/src/world';

describe('lazy no-wipe decay', () => {
  it('weathers, becomes a ruin, then vaults after thirty days', () => {
    expect(decayStage(0, 23)).toBe('fresh');
    expect(decayStage(0, 24)).toBe('weathered');
    expect(decayStage(0, 15 * 24)).toBe('ruin');
    expect(decayStage(0, 30 * 24)).toBe('vaulted');
  });

  it('archives a decayed blueprint while preserving the hearth', () => {
    const world = createInitialWorld();
    world.structures.push({ ...world.structures[0]!, id: 'old-wall', typeId: 'wall', x: 2, z: 2, lastMaintainedEpochHr: 0 });
    const result = applyLazyDecay(world, 30 * 24);
    expect(result.vaulted).toBe(1);
    expect(world.vault).toHaveLength(1);
    expect(world.structures.some((structure) => structure.typeId === 'hearth')).toBe(true);
    expect(world.structures.some((structure) => structure.id === 'old-wall')).toBe(false);
  });

  it('does not duplicate vault records when decay is applied repeatedly', () => {
    const world = createInitialWorld();
    world.structures.push({ ...world.structures[0]!, id: 'old-wall', typeId: 'wall', x: 2, z: 2, lastMaintainedEpochHr: 0 });
    applyLazyDecay(world, 30 * 24);
    world.structures.push({ ...world.structures[0]!, id: 'old-wall', typeId: 'wall', x: 2, z: 2, lastMaintainedEpochHr: 0 });
    const result = applyLazyDecay(world, 30 * 24);
    expect(result.vaulted).toBe(0);
    expect(world.vault).toHaveLength(1);
  });
});
