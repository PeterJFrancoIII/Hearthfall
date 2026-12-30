import { z } from 'zod';
import itemsJson from './items.json';
import structuresJson from './structures.json';
import palettesJson from './palettes.json';
import type { BuildingType, ItemId, ResourceId } from '../core-engine/src/types';

const resourceSchema = z.object({
  wood: z.number().int().nonnegative(),
  stone: z.number().int().nonnegative(),
  shard: z.number().int().nonnegative(),
});

const itemSchema = z.object({
  id: z.enum(['axe', 'pickaxe', 'blade', 'turret', 'ward', 'wayfarer']),
  name: z.string().min(1),
  description: z.string().min(1),
  tier: z.number().int().min(1).max(3),
  cost: resourceSchema,
});

const structureSchema = z.object({
  id: z.enum(['floor', 'wall', 'doorway', 'roof', 'pillar', 'stair', 'hearth', 'watch-turret']),
  name: z.string().min(1),
  primitive: z.number().int().min(0).max(7),
  cost: resourceSchema,
});

const paletteSchema = z.record(z.string(), z.array(z.string().regex(/^#[0-9a-f]{6}$/i)).length(16));

export const items = z.array(itemSchema).parse(itemsJson);
export const structures = z.array(structureSchema).parse(structuresJson);
export const palettes = paletteSchema.parse(palettesJson);

export const itemById = new Map(items.map((item) => [item.id, item]));
export const structureById = new Map(structures.map((structure) => [structure.id, structure]));

export type ContentItem = (typeof items)[number];
export type ContentStructure = (typeof structures)[number];

export function isItemId(value: string): value is ItemId {
  return itemById.has(value as ItemId);
}

export function isBuildingType(value: string): value is BuildingType {
  return structureById.has(value as BuildingType);
}

export function isResourceId(value: string): value is ResourceId {
  return value === 'wood' || value === 'stone' || value === 'shard';
}
