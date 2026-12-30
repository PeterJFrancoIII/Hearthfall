import { addComponent, addEntity, createWorld, onGet, onSet, observe, query, removeEntity, setComponent } from 'bitecs';
import type { EntityId, World as EcsWorld } from 'bitecs';
import RAPIER from '@dimforge/rapier3d-compat';
import type { Collider, KinematicCharacterController, RigidBody, World as RapierWorld } from '@dimforge/rapier3d-compat';
import { WORLD_LIMIT } from './world';

interface MovementData {
  x: number;
  z: number;
}

interface MovementComponent {
  x: number[];
  z: number[];
}

function createMovementComponent(): MovementComponent {
  return { x: [], z: [] };
}

export interface MovementInput {
  x: number;
  z: number;
  run?: boolean;
}

export interface PhysicsPosition {
  x: number;
  z: number;
}

export interface MovementPhysicsOptions {
  position?: PhysicsPosition;
  speed?: number;
  runSpeed?: number;
  obstacles?: readonly PhysicsPosition[];
}

export class MovementPhysics {
  private readonly ecs: EcsWorld;
  private readonly entity: EntityId;
  private readonly physics: RapierWorld;
  private readonly controller: KinematicCharacterController;
  private readonly playerBody: RigidBody;
  private readonly playerCollider: Collider;
  private speed: number;
  private runSpeed: number;
  private readonly positionComponent: MovementComponent;
  private readonly velocityComponent: MovementComponent;
  private disposed = false;

  private constructor(options: MovementPhysicsOptions) {
    this.ecs = createWorld();
    const positionComponent = createMovementComponent();
    const velocityComponent = createMovementComponent();
    this.positionComponent = positionComponent;
    this.velocityComponent = velocityComponent;
    observe(this.ecs, onSet(positionComponent), (entity, data: MovementData) => {
      positionComponent.x[entity] = data.x;
      positionComponent.z[entity] = data.z;
    });
    observe(this.ecs, onSet(velocityComponent), (entity, data: MovementData) => {
      velocityComponent.x[entity] = data.x;
      velocityComponent.z[entity] = data.z;
    });
    observe(this.ecs, onGet(positionComponent), (entity) => ({
      x: positionComponent.x[entity] ?? 0,
      z: positionComponent.z[entity] ?? 0,
    }));
    observe(this.ecs, onGet(velocityComponent), (entity) => ({
      x: velocityComponent.x[entity] ?? 0,
      z: velocityComponent.z[entity] ?? 0,
    }));
    this.entity = addEntity(this.ecs);
    addComponent(this.ecs, this.entity, positionComponent);
    addComponent(this.ecs, this.entity, velocityComponent);
    setComponent(this.ecs, this.entity, positionComponent, { x: options.position?.x ?? 0, z: options.position?.z ?? 0 });
    setComponent(this.ecs, this.entity, velocityComponent, { x: 0, z: 0 });

    this.physics = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.physics.timestep = 1 / 60;
    this.playerBody = this.physics.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(options.position?.x ?? 0, 0.5, options.position?.z ?? 0));
    this.playerCollider = this.physics.createCollider(RAPIER.ColliderDesc.capsule(0.35, 0.3), this.playerBody);
    this.controller = this.physics.createCharacterController(0.01);
    this.controller.enableAutostep(0.35, 0.2, true);
    this.controller.enableSnapToGround(0.4);
    this.speed = options.speed ?? 4.5;
    this.runSpeed = options.runSpeed ?? 8;
    this.addObstacles(options.obstacles ?? []);
    this.syncComponents();
  }

  static async create(options: MovementPhysicsOptions = {}): Promise<MovementPhysics> {
    await RAPIER.init();
    const instance = new MovementPhysics(options);
    instance.update({ x: 0, z: 0 });
    return instance;
  }

  private addObstacles(obstacles: readonly PhysicsPosition[]): void {
    this.physics.createCollider(RAPIER.ColliderDesc.cuboid(40, 0.1, 40).setTranslation(0, -0.1, 0));
    for (const obstacle of obstacles) {
      const body = this.physics.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(obstacle.x, 0.75, obstacle.z));
      this.physics.createCollider(RAPIER.ColliderDesc.cuboid(0.75, 0.75, 0.75), body);
    }
    const wall = (x: number, z: number, halfX: number, halfZ: number): void => {
      const body = this.physics.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(x, 1, z));
      this.physics.createCollider(RAPIER.ColliderDesc.cuboid(halfX, 1, halfZ), body);
    };
    wall(0, -WORLD_LIMIT - 0.5, WORLD_LIMIT + 0.5, 0.5);
    wall(0, WORLD_LIMIT + 0.5, WORLD_LIMIT + 0.5, 0.5);
    wall(-WORLD_LIMIT - 0.5, 0, 0.5, WORLD_LIMIT + 0.5);
    wall(WORLD_LIMIT + 0.5, 0, 0.5, WORLD_LIMIT + 0.5);
  }

  update(input: MovementInput, delta = 1 / 60): PhysicsPosition {
    if (this.disposed) return this.position;
    const dt = Number.isFinite(delta) ? Math.max(1 / 240, Math.min(delta, 0.05)) : 1 / 60;
    const inputX = Number.isFinite(input.x) ? input.x : 0;
    const inputZ = Number.isFinite(input.z) ? input.z : 0;
    const length = Math.hypot(inputX, inputZ);
    const speed = input.run ? this.runSpeed : this.speed;
    const scale = length > 0 ? speed / length : 0;
    const desiredX = inputX * scale;
    const desiredZ = inputZ * scale;
    this.controller.computeColliderMovement(this.playerCollider, { x: desiredX * dt, y: 0, z: desiredZ * dt });
    const movement = this.controller.computedMovement();
    const translation = this.playerBody.translation();
    this.playerBody.setNextKinematicTranslation({ x: translation.x + movement.x, y: translation.y, z: translation.z + movement.z });
    this.physics.timestep = dt;
    this.physics.step();
    const next = this.playerBody.translation();
    this.writeComponents(next.x, next.z, movement.x / dt, movement.z / dt);
    return this.position;
  }

  setSpeeds(speed: number, runSpeed: number): void {
    if (this.disposed) return;
    this.speed = speed;
    this.runSpeed = runSpeed;
  }

  setPosition(position: PhysicsPosition): void {
    if (this.disposed) return;
    const requestedX = Number.isFinite(position.x) ? position.x : 0;
    const requestedZ = Number.isFinite(position.z) ? position.z : 0;
    const x = Math.max(-WORLD_LIMIT + 0.5, Math.min(WORLD_LIMIT - 0.5, requestedX));
    const z = Math.max(-WORLD_LIMIT + 0.5, Math.min(WORLD_LIMIT - 0.5, requestedZ));
    this.playerBody.setTranslation({ x, y: 0.5, z }, true);
    this.physics.propagateModifiedBodyPositionsToColliders();
    this.writeComponents(x, z, 0, 0);
  }

  get position(): PhysicsPosition {
    const positions = query(this.ecs, [this.positionComponent]);
    if (positions[0] !== this.entity) return { x: 0, z: 0 };
    return {
      x: this.positionComponent.x[this.entity] ?? 0,
      z: this.positionComponent.z[this.entity] ?? 0,
    };
  }

  private syncComponents(): void {
    const translation = this.playerBody.translation();
    this.writeComponents(translation.x, translation.z, 0, 0);
  }

  private writeComponents(x: number, z: number, velocityX: number, velocityZ: number): void {
    setComponent(this.ecs, this.entity, this.positionComponent, { x, z });
    setComponent(this.ecs, this.entity, this.velocityComponent, { x: velocityX, z: velocityZ });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    removeEntity(this.ecs, this.entity);
    this.physics.free();
  }
}
