import type { Structure, WorldState } from './types';

export type DecayStage = 'fresh' | 'weathered' | 'ruin' | 'vaulted';

const HEARTH_WARD_RADIUS = 6;
const HEARTH_WARD_GRACE_HOURS = 7 * 24;

export function decayStage(lastMaintainedEpochHr: number, nowEpochHr: number): DecayStage {
  const elapsedHours = Math.max(0, nowEpochHr - lastMaintainedEpochHr);
  if (elapsedHours < 24) return 'fresh';
  if (elapsedHours < 15 * 24) return 'weathered';
  if (elapsedHours < 30 * 24) return 'ruin';
  return 'vaulted';
}

export function applyLazyDecay(world: WorldState, nowEpochHr: number, wardActive = false): { vaulted: number; weathered: number } {
  let vaulted = 0;
  let weathered = 0;
  const retained: Structure[] = [];
  const vaultedIds = new Set(world.vault.map((entry) => entry.id));
  const hearth = world.structures.find((candidate) => candidate.typeId === 'hearth');
  for (const structure of world.structures) {
    const nearHearth = hearth !== undefined
      && Math.hypot(structure.x - hearth.x, structure.z - hearth.z) <= HEARTH_WARD_RADIUS;
    const wardGraceHours = wardActive && structure.typeId !== 'hearth' && nearHearth ? HEARTH_WARD_GRACE_HOURS : 0;
    const stage = decayStage(structure.lastMaintainedEpochHr + wardGraceHours, nowEpochHr);
    if (stage === 'weathered' || stage === 'ruin') weathered += 1;
    if (stage === 'vaulted' && structure.typeId !== 'hearth') {
      if (!vaultedIds.has(structure.id)) {
        world.vault.push({
          id: structure.id,
          typeId: structure.typeId,
          archivedAtEpochHr: nowEpochHr,
          reason: 'decayed',
        });
        vaultedIds.add(structure.id);
        vaulted += 1;
      }
      continue;
    }
    retained.push(structure);
  }
  world.structures = retained;
  return { vaulted, weathered };
}
