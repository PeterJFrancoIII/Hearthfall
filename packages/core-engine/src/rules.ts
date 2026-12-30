import { itemById, structureById } from '../../content-packs/content';
import type { ActionResult, ItemId, PlaceInput, ResourceNode, Structure, WorldState } from './types';
import { createResourceNodes, HEARTH_POSITION } from './world';

export const RESOURCE_REGROWTH_SECONDS = 5 * 60;

export function regrowResources(world: WorldState, nodes: readonly ResourceNode[] = createResourceNodes(world.seed), nowSeconds = Date.now() / 1000): boolean {
  world.resourceRegrowth ??= {};
  let changed = false;
  for (const node of nodes) {
    const gathered = world.gathered[node.id] ?? 0;
    if (gathered < node.amount) continue;
    const lastGatheredAt = world.resourceRegrowth[node.id] ?? 0;
    if (nowSeconds - lastGatheredAt < RESOURCE_REGROWTH_SECONDS) continue;
    delete world.gathered[node.id];
    world.resourceRegrowth[node.id] = nowSeconds;
    changed = true;
  }
  return changed;
}

export function canAfford(world: WorldState, cost: { wood: number; stone: number; shard: number }): boolean {
  return world.inventory.wood >= cost.wood && world.inventory.stone >= cost.stone && world.inventory.shard >= cost.shard;
}

function pay(world: WorldState, cost: { wood: number; stone: number; shard: number }): void {
  world.inventory.wood -= cost.wood;
  world.inventory.stone -= cost.stone;
  world.inventory.shard -= cost.shard;
}

export function craftItem(world: WorldState, itemId: ItemId): ActionResult {
  const item = itemById.get(itemId);
  if (!item) return { ok: false, message: 'Unknown item.' };
  if (!canAfford(world, item.cost)) return { ok: false, message: `Need ${item.cost.wood} wood, ${item.cost.stone} stone, ${item.cost.shard} shards.` };
  pay(world, item.cost);
  world.inventory.items[itemId] = (world.inventory.items[itemId] ?? 0) + 1;
  return { ok: true, message: `${item.name} crafted.` };
}

export function canGatherNode(world: WorldState, node: ResourceNode, x: number, z: number): boolean {
  const hasMatchingTool = node.kind === 'wood'
    ? (world.inventory.items.axe ?? 0) > 0
    : node.kind === 'stone'
      ? (world.inventory.items.pickaxe ?? 0) > 0
      : false;
  return Math.hypot(node.x - x, node.z - z) <= (hasMatchingTool ? 4 : 3);
}

export function gatherNode(world: WorldState, node: ResourceNode): ActionResult {
  regrowResources(world, [node]);
  const remaining = world.gathered[node.id] ?? 0;
  if (remaining >= node.amount) return { ok: false, message: 'This node is already gathered.' };
  const hasTool = node.kind === 'wood'
    ? (world.inventory.items.axe ?? 0) > 0
    : node.kind === 'stone'
      ? (world.inventory.items.pickaxe ?? 0) > 0
      : false;
  const amount = Math.min(hasTool ? 2 : 1, node.amount - remaining);
  if (amount <= 0) return { ok: false, message: 'This node is already gathered.' };
  world.inventory[node.kind] += amount;
  world.gathered[node.id] = remaining + amount;
  world.resourceRegrowth ??= {};
  world.resourceRegrowth[node.id] = Date.now() / 1000;
  return { ok: true, message: `+${amount} ${node.kind}` };
}

export function snapPosition(x: number, z: number): { x: number; z: number } {
  return { x: Math.round(x / 2) * 2, z: Math.round(z / 2) * 2 };
}

export function canPlaceStructure(world: WorldState, input: PlaceInput): ActionResult {
  const definition = structureById.get(input.typeId);
  if (!definition) return { ok: false, message: 'Unknown building primitive.' };
  if (!Number.isFinite(input.x) || !Number.isFinite(input.z)) return { ok: false, message: 'Building position must be finite.' };
  if (!canAfford(world, definition.cost)) return { ok: false, message: `Need ${definition.cost.wood} wood, ${definition.cost.stone} stone, ${definition.cost.shard} shards.` };
  const position = snapPosition(input.x, input.z);
  const distanceFromHearth = Math.hypot(position.x - HEARTH_POSITION.x, position.z - HEARTH_POSITION.z);
  if (distanceFromHearth > 14) return { ok: false, message: 'Build within the Hearth Core anchor radius.' };
  if (distanceFromHearth < 2) return { ok: false, message: 'Leave room around the Hearth Core.' };
  if (world.structures.some((structure) => structure.x === position.x && structure.z === position.z)) {
    return { ok: false, message: 'That grid cell is occupied.' };
  }
  return { ok: true, message: 'Ready to build.' };
}

export function placeStructure(world: WorldState, input: PlaceInput, ownerHash = 'local', nowEpochHr = Math.floor(Date.now() / 3_600_000)): ActionResult & { structure?: Structure } {
  const check = canPlaceStructure(world, input);
  if (!check.ok) return check;
  const definition = structureById.get(input.typeId);
  if (!definition) return { ok: false, message: 'Unknown building primitive.' };
  pay(world, definition.cost);
  const position = snapPosition(input.x, input.z);
  const structure: Structure = {
    id: `build-${nowEpochHr}-${world.structures.length}-${position.x}-${position.z}`,
    typeId: input.typeId,
    x: position.x,
    y: 0,
    z: position.z,
    rotation: input.rotation ?? 0,
    hp: 100,
    ownerHash,
    lastMaintainedEpochHr: nowEpochHr,
    flags: 0,
  };
  world.structures.push(structure);
  return { ok: true, message: `${definition.name} placed.`, structure };
}

export function maintainNearbyStructure(world: WorldState, x: number, z: number, nowEpochHr = Math.floor(Date.now() / 3_600_000)): ActionResult {
  const structure = world.structures
    .filter((candidate) => candidate.typeId !== 'hearth')
    .sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0];
  if (!structure || Math.hypot(structure.x - x, structure.z - z) > 3) {
    return { ok: false, message: 'Stand near a structure to maintain it.' };
  }
  structure.lastMaintainedEpochHr = nowEpochHr;
  structure.hp = 100;
  return { ok: true, message: 'Structure maintained. No upkeep tax.' };
}
