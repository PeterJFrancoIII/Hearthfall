import { BUILDING_TYPES } from './types';
import type { BuildingType, Structure, WorldState } from './types';
import { createInitialWorld } from './world';

export const SAVE_SCHEMA_VERSION = 1 as const;
const LOCAL_KEY = 'hearthfall.world.v1';
const DB_NAME = 'hearthfall';
const STORE_NAME = 'world';
const OPFS_FILE_NAME = 'hearthfall-world-v1.json';

const TYPE_IDS = new Map<string, number>(BUILDING_TYPES.map((type, index) => [type, index + 1]));
const ID_TYPES = new Map<number, BuildingType>(BUILDING_TYPES.map((type, index) => [index + 1, type]));

export function ownerHashToUint32(ownerHash: string): number {
  let hash = 2166136261;
  for (let index = 0; index < ownerHash.length; index += 1) {
    hash ^= ownerHash.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function encodeStructureRecord(structure: Structure): Uint8Array {
  const buffer = new ArrayBuffer(20);
  const view = new DataView(buffer);
  view.setInt16(0, structure.x, true);
  view.setInt16(2, structure.y, true);
  view.setInt16(4, structure.z, true);
  view.setUint16(6, TYPE_IDS.get(structure.typeId) ?? 0, true);
  view.setUint8(8, ((structure.rotation % 4) + 4) % 4);
  view.setUint16(9, Math.max(0, Math.min(65535, structure.hp)), true);
  view.setUint32(11, ownerHashToUint32(structure.ownerHash), true);
  view.setUint32(15, Math.max(0, structure.lastMaintainedEpochHr), true);
  view.setUint8(19, structure.flags);
  return new Uint8Array(buffer);
}

export function decodeStructureRecord(record: Uint8Array, id = 'decoded'): Structure {
  if (record.byteLength !== 20) throw new Error('A structure record must be exactly 20 bytes.');
  const view = new DataView(record.buffer, record.byteOffset, record.byteLength);
  const typeId = ID_TYPES.get(view.getUint16(6, true));
  if (!typeId) throw new Error('Unknown structure type id.');
  return {
    id,
    typeId,
    x: view.getInt16(0, true),
    y: view.getInt16(2, true),
    z: view.getInt16(4, true),
    rotation: view.getUint8(8),
    hp: view.getUint16(9, true),
    ownerHash: String(view.getUint32(11, true)),
    lastMaintainedEpochHr: view.getUint32(15, true),
    flags: view.getUint8(19),
  };
}

export function migrateSave(input: unknown): WorldState {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Save is not an object.');
  const candidate = input as Record<string, unknown>;
  const version = candidate.schemaVersion ?? 0;
  if (version !== 0 && version !== SAVE_SCHEMA_VERSION) {
    throw new Error(`Unsupported save schema ${String(version)}; newest supported schema is ${SAVE_SCHEMA_VERSION}.`);
  }
  if (version === SAVE_SCHEMA_VERSION && (!isRecord(candidate.player) || !isRecord(candidate.inventory) || !Array.isArray(candidate.structures) || !isRecord(candidate.boss))) {
    throw new Error('Save is missing required world fields.');
  }
  const base = createInitialWorld();
  const player = isRecord(candidate.player) ? candidate.player : {};
  const inventory = isRecord(candidate.inventory) ? candidate.inventory : {};
  const boss = isRecord(candidate.boss) ? candidate.boss : {};
  const vault = Array.isArray(candidate.vault) ? candidate.vault : [];
  const gathered = isRecord(candidate.gathered) ? candidate.gathered : {};
  const resourceRegrowth = isRecord(candidate.resourceRegrowth) ? candidate.resourceRegrowth : {};
  const items = isRecord(inventory.items) ? inventory.items : {};
  const structures = Array.isArray(candidate.structures) ? candidate.structures : base.structures;
  return {
    ...base,
    schemaVersion: SAVE_SCHEMA_VERSION,
    seed: typeof candidate.seed === 'number' && Number.isFinite(candidate.seed) ? candidate.seed : base.seed,
    player: { ...base.player, ...player },
    inventory: { ...base.inventory, ...inventory, items: { ...base.inventory.items, ...items } },
    boss: { ...base.boss, ...boss },
    vault,
    gathered,
    resourceRegrowth,
    structures,
  } as WorldState;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function readIndexedDb(): Promise<WorldState | null> {
  const database = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const request = database.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get('world');
      request.onsuccess = () => {
        try {
          resolve(request.result ? migrateSave(request.result) : null);
        } catch (error) {
          reject(error);
        }
      };
      request.onerror = () => reject(request.error);
    });
  } finally {
    database.close();
  }
}

async function readOpfsSnapshot(): Promise<WorldState | null> {
  if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) return null;
  try {
    const root = await navigator.storage.getDirectory();
    const handle = await root.getFileHandle(OPFS_FILE_NAME);
    const file = await handle.getFile();
    return migrateSave(JSON.parse(await file.text()) as unknown);
  } catch {
    return null;
  }
}

async function writeIndexedDb(world: WorldState): Promise<void> {
  const database = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite');
      transaction.objectStore(STORE_NAME).put(world, 'world');
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}

export class SaveRepository {
  async load(): Promise<WorldState> {
    const opfs = await readOpfsSnapshot();
    if (opfs) return opfs;
    if (typeof indexedDB !== 'undefined') {
      try {
        const saved = await readIndexedDb();
        if (saved) return saved;
      } catch {
        // IndexedDB can be unavailable in private browsing; localStorage remains a durable fallback.
      }
    }
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(LOCAL_KEY);
      if (raw) {
        try {
          return migrateSave(JSON.parse(raw));
        } catch (error) {
          this.preserveMalformedSave(raw, error);
        }
      }
    }
    return createInitialWorld();
  }

  private preserveMalformedSave(raw: string, error: unknown): void {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(`${LOCAL_KEY}.corrupt-${Date.now()}`, raw);
      console.warn('Preserved an unreadable save before starting a fresh world.', error);
    } catch {
      // A full localStorage quota must not prevent play.
    }
  }

  async save(world: WorldState): Promise<void> {
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(LOCAL_KEY, JSON.stringify(world));
      } catch {
        // IndexedDB and OPFS can still retain the save when localStorage is full.
      }
    }
    if (typeof indexedDB !== 'undefined') {
      try {
        await writeIndexedDb(world);
      } catch {
        // The localStorage copy is still available after a quota or privacy failure.
      }
    }
    await this.writeOpfsSnapshot(world);
  }

  private async writeOpfsSnapshot(world: WorldState): Promise<void> {
    if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) return;
    try {
      const root = await navigator.storage.getDirectory();
      const handle = await root.getFileHandle(OPFS_FILE_NAME, { create: true });
      const file = await handle.createWritable();
      await file.write(JSON.stringify(world));
      await file.close();
    } catch {
      // OPFS is an additional snapshot, not the canonical save required for play.
    }
  }

  async clear(): Promise<void> {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(LOCAL_KEY);
    if (typeof navigator !== 'undefined' && navigator.storage?.getDirectory) {
      try {
        const root = await navigator.storage.getDirectory();
        await root.removeEntry(OPFS_FILE_NAME);
      } catch {
        // OPFS is optional and may not contain a snapshot.
      }
    }
    if (typeof indexedDB !== 'undefined') {
      try {
        const database = await openDatabase();
        await new Promise<void>((resolve, reject) => {
          const transaction = database.transaction(STORE_NAME, 'readwrite');
          transaction.objectStore(STORE_NAME).delete('world');
          transaction.oncomplete = () => resolve();
          transaction.onerror = () => reject(transaction.error);
        });
        database.close();
      } catch {
        // Clearing is best-effort when storage is blocked.
      }
    }
  }
}

export async function requestPersistentStorage(): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
    try {
      await navigator.storage.persist();
    } catch {
      // Persistence permission is optional.
    }
  }
}
