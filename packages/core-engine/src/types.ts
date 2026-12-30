export const BUILDING_TYPES = [
  'floor',
  'wall',
  'doorway',
  'roof',
  'pillar',
  'stair',
  'hearth',
  'watch-turret',
] as const;

export type BuildingType = (typeof BUILDING_TYPES)[number];
export type ResourceId = 'wood' | 'stone' | 'shard';
export type ItemId = 'axe' | 'pickaxe' | 'blade' | 'turret' | 'ward' | 'wayfarer';

export interface Inventory {
  wood: number;
  stone: number;
  shard: number;
  items: Partial<Record<ItemId, number>>;
}

export interface PlayerState {
  x: number;
  z: number;
  health: number;
  maxHealth: number;
  activePlaySeconds: number;
  voiceCredits: number;
}

export interface Structure {
  id: string;
  typeId: BuildingType;
  x: number;
  y: number;
  z: number;
  rotation: number;
  hp: number;
  ownerHash: string;
  lastMaintainedEpochHr: number;
  flags: number;
}

export interface VaultEntry {
  id: string;
  typeId: BuildingType;
  archivedAtEpochHr: number;
  reason: 'decayed';
}

export interface BossProgress {
  defeated: boolean;
  health: number;
  parries: number;
}

export interface WorldState {
  schemaVersion: 1;
  seed: number;
  player: PlayerState;
  inventory: Inventory;
  structures: Structure[];
  vault: VaultEntry[];
  boss: BossProgress;
  gathered: Record<string, number>;
  resourceRegrowth?: Record<string, number>;
}

export interface ResourceNode {
  id: string;
  kind: ResourceId;
  x: number;
  z: number;
  amount: number;
}

export interface PlaceInput {
  typeId: BuildingType;
  x: number;
  z: number;
  rotation?: number;
}

export interface ActionResult {
  ok: boolean;
  message: string;
}
