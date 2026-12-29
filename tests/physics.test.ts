import { describe, expect, it } from 'vitest';
import { MovementPhysics } from '../packages/core-engine/src/physics';

describe('ECS and Rapier movement', () => {
  it('normalizes diagonal movement and keeps the player inside world bounds', async () => {
    const physics = await MovementPhysics.create({ position: { x: 0, z: 0 } });
    try {
      const start = physics.position;
      const diagonal = physics.update({ x: 1, z: 1 });
      expect(Math.hypot(diagonal.x - start.x, diagonal.z - start.z)).toBeCloseTo(4.5 / 60, 3);
      physics.setPosition({ x: 100, z: -100 });
      expect(physics.position.x).toBeLessThanOrEqual(29.5);
      expect(physics.position.z).toBeGreaterThanOrEqual(-29.5);
    } finally {
      physics.dispose();
    }
  }, 10_000);

  it('retains the requested position through the ECS component observers', async () => {
    const physics = await MovementPhysics.create({ position: { x: 2, z: 3 } });
    try {
      expect(physics.position).toEqual({ x: 2, z: 3 });
    } finally {
      physics.dispose();
    }
  }, 10_000);

  it('collides with a fixed obstacle instead of passing through it', async () => {
    const physics = await MovementPhysics.create({ position: { x: 0, z: 0 }, obstacles: [{ x: 0, z: 1 }] });
    try {
      for (let index = 0; index < 30; index += 1) physics.update({ x: 0, z: 1 });
      expect(physics.position.z).toBeLessThan(0.5);
    } finally {
      physics.dispose();
    }
  }, 10_000);
});
