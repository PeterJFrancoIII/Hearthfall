import { describe, expect, it } from 'vitest';
import { MovementPhysics } from '../packages/core-engine/src/physics';
import { GameStore } from '../src/game-store';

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

  it('applies boosted walking and running speeds', async () => {
    const physics = await MovementPhysics.create({ speed: 5.625, runSpeed: 10 });
    try {
      const walked = physics.update({ x: 1, z: 0 });
      expect(walked.x).toBeCloseTo(5.625 / 60, 3);
      physics.setPosition({ x: 0, z: 0 });
      const ran = physics.update({ x: 1, z: 0, run: true });
      expect(ran.x).toBeCloseTo(10 / 60, 3);
    } finally {
      physics.dispose();
    }
  }, 10_000);

  it('updates speeds after the physics instance is created', async () => {
    const physics = await MovementPhysics.create();
    try {
      physics.setSpeeds(5.625, 10);
      const walked = physics.update({ x: 1, z: 0 });
      expect(walked.x).toBeCloseTo(5.625 / 60, 3);
      physics.setPosition({ x: 0, z: 0 });
      const ran = physics.update({ x: 1, z: 0, run: true });
      expect(ran.x).toBeCloseTo(10 / 60, 3);
    } finally {
      physics.dispose();
    }
  }, 10_000);

  it('uses the Wayfarer Kit when crafting while physics is initialized', () => {
    const store = new GameStore();
    const speeds: Array<{ speed: number; runSpeed: number }> = [];
    try {
      store.physics = {
        setSpeeds: (speed: number, runSpeed: number) => speeds.push({ speed, runSpeed }),
        dispose: () => undefined,
      } as unknown as MovementPhysics;
      store.craft('wayfarer');
      expect(store.world.inventory.items.wayfarer).toBe(1);
      expect(speeds).toEqual([{ speed: 5.625, runSpeed: 10 }]);
    } finally {
      store.physics?.dispose();
      store.physics = undefined;
      store.dispose();
    }
  });

  it('boosts fallback movement while the Wayfarer Kit is owned', () => {
    const store = new GameStore();
    try {
      store.world.player.x = 0;
      store.world.player.z = 0;
      store.move(1, 0);
      expect(store.world.player.x).toBeCloseTo(4.5 / 60, 6);
      store.world.inventory.items.wayfarer = 1;
      store.world.player.x = 0;
      store.move(1, 0);
      expect(store.world.player.x).toBeCloseTo(5.625 / 60, 6);
      store.world.player.x = 0;
      store.move(1, 0, 1 / 60, true);
      expect(store.world.player.x).toBeCloseTo(10 / 60, 6);
    } finally {
      store.dispose();
    }
  });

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
