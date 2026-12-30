import { describe, expect, it, vi } from 'vitest';
import { decodeStructureRecord, encodeStructureRecord, migrateSave, SaveRepository } from '../packages/core-engine/src/save';
import { createInitialWorld } from '../packages/core-engine/src/world';

describe('persistent save format', () => {
  it('uses an exact 20-byte structure record', () => {
    const world = createInitialWorld();
    const structure = world.structures[0];
    expect(structure).toBeDefined();
    if (!structure) return;
    const encoded = encodeStructureRecord(structure);
    expect(encoded.byteLength).toBe(20);
    const decoded = decodeStructureRecord(encoded);
    expect(decoded.typeId).toBe(structure.typeId);
    expect(decoded.x).toBe(structure.x);
    expect(decoded.z).toBe(structure.z);
    expect(decoded.lastMaintainedEpochHr).toBe(structure.lastMaintainedEpochHr);
  });

  it('appends a Watch Turret type without changing existing structure IDs', () => {
    const world = createInitialWorld();
    const structure = { ...world.structures[0]!, id: 'turret-test', typeId: 'watch-turret' as const };
    const encoded = encodeStructureRecord(structure);
    expect(encoded.byteLength).toBe(20);
    expect(new DataView(encoded.buffer).getUint16(6, true)).toBe(8);
    expect(decodeStructureRecord(encoded).typeId).toBe('watch-turret');
    expect(encodeStructureRecord(world.structures[0]!)[6]).toBe(7);
  });

  it('rejects unsupported future schemas instead of destroying saves', () => {
    const world = createInitialWorld();
    expect(() => migrateSave({ ...world, schemaVersion: 2 })).toThrow('Unsupported save schema');
  });

  it('migrates a missing schema version without wiping the world', () => {
    const world = createInitialWorld();
    const legacy = { ...world, schemaVersion: undefined };
    const migrated = migrateSave(legacy);
    expect(migrated.schemaVersion).toBe(1);
    expect(migrated.structures).toHaveLength(1);
  });

  it('loads a valid OPFS snapshot without requiring IndexedDB', async () => {
    const world = createInitialWorld();
    world.inventory.wood = 42;
    const getFile = vi.fn().mockResolvedValue({ text: async () => JSON.stringify(world) });
    const getFileHandle = vi.fn().mockResolvedValue({ getFile });
    vi.stubGlobal('navigator', { storage: { getDirectory: async () => ({ getFileHandle }) } });
    vi.stubGlobal('indexedDB', undefined);
    vi.stubGlobal('localStorage', undefined);
    try {
      const loaded = await new SaveRepository().load();
      expect(loaded.inventory.wood).toBe(42);
      expect(getFileHandle).toHaveBeenCalledWith('hearthfall-world-v1.json');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('clears OPFS snapshots so a reset world cannot be restored', async () => {
    const removeEntry = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { storage: { getDirectory: async () => ({ removeEntry }) } });
    vi.stubGlobal('indexedDB', undefined);
    vi.stubGlobal('localStorage', { removeItem: vi.fn() });
    try {
      await new SaveRepository().clear();
      expect(removeEntry).toHaveBeenCalledWith('hearthfall-world-v1.json');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('preserves malformed local saves before starting a fresh world', async () => {
    const setItem = vi.fn();
    vi.stubGlobal('indexedDB', undefined);
    vi.stubGlobal('navigator', undefined);
    vi.stubGlobal('localStorage', { getItem: () => '{not-json', setItem });
    try {
      const loaded = await new SaveRepository().load();
      expect(loaded.inventory).toEqual(createInitialWorld().inventory);
      expect(setItem).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
