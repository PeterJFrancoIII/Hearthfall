import { describe, expect, it } from 'vitest';
import { createInitialWorld } from '../packages/core-engine/src/world';
import { craftItem, gatherNode, placeStructure } from '../packages/core-engine/src/rules';
import type { ResourceNode } from '../packages/core-engine/src/types';

describe('survival rules', () => {
  it('gathers resources once per node amount', () => {
    const world = createInitialWorld();
    const node: ResourceNode = { id: 'tree-1', kind: 'wood', x: 2, z: 2, amount: 2 };
    expect(gatherNode(world, node).ok).toBe(true);
    expect(gatherNode(world, node).ok).toBe(true);
    expect(gatherNode(world, node).ok).toBe(false);
    expect(world.inventory.wood).toBe(10);
  });

  it('does not grant more resources than a node contains', () => {
    const world = createInitialWorld();
    world.inventory.items.axe = 1;
    const node: ResourceNode = { id: 'tree-short', kind: 'wood', x: 2, z: 2, amount: 3 };
    expect(gatherNode(world, node).ok).toBe(true);
    expect(gatherNode(world, node).ok).toBe(true);
    expect(gatherNode(world, node).ok).toBe(false);
    expect(world.inventory.wood).toBe(11);
    expect(world.gathered[node.id]).toBe(3);
  });

  it('crafts an axe and spends its exact cost', () => {
    const world = createInitialWorld();
    const result = craftItem(world, 'axe');
    expect(result.ok).toBe(true);
    expect(world.inventory.items.axe).toBe(1);
    expect(world.inventory.wood).toBe(4);
    expect(world.inventory.stone).toBe(5);
  });

  it('places a structure only inside the hearth anchor', () => {
    const world = createInitialWorld();
    const result = placeStructure(world, { typeId: 'wall', x: 2, z: 2 }, 'owner', 100);
    expect(result.ok).toBe(true);
    expect(world.structures).toHaveLength(2);
    expect(world.structures[1]?.lastMaintainedEpochHr).toBe(100);
    const outside = placeStructure(world, { typeId: 'wall', x: 20, z: 20 });
    expect(outside.ok).toBe(false);
  });
});
