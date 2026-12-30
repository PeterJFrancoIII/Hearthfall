import { joinRoom } from 'trystero';
import type { DataPayload, MessageAction, Room } from 'trystero';
import { z } from 'zod';
import type { BuildingType, ItemId, WorldState } from './types';

export interface PeerMessage {
  type: 'state' | 'position' | 'action' | 'hello' | 'welcome' | 'host';
  peerId: string;
  tick: number;
  payload?: unknown;
}

export interface AvatarPosition {
  x: number;
  z: number;
}

export interface WorldAction {
  kind: 'gather' | 'craft' | 'place' | 'maintain' | 'attack' | 'parry';
  nodeId?: string;
  itemId?: ItemId;
  typeId?: BuildingType;
  x: number;
  z: number;
  rotation?: number;
}

export type AuthoritativeSnapshot = Pick<WorldState, 'inventory' | 'structures' | 'vault' | 'boss' | 'gathered' | 'resourceRegrowth'> & {
  revision: number;
};

export interface ShardStatus {
  connected: boolean;
  peerCount: number;
  hostId: string;
  isHost: boolean;
}


const itemIds = ['axe', 'pickaxe', 'blade', 'turret', 'ward', 'wayfarer'] as const;
const buildingIds = ['floor', 'wall', 'doorway', 'roof', 'pillar', 'stair', 'hearth', 'watch-turret'] as const;
const coordinate = z.number().finite().min(-30).max(30);
const resourceSchema = z.object({
  wood: z.number().int().nonnegative(),
  stone: z.number().int().nonnegative(),
  shard: z.number().int().nonnegative(),
});
const inventorySchema = resourceSchema.extend({
  items: z.record(z.string(), z.number().int().nonnegative()),
});
const structureSchema = z.object({
  id: z.string().min(1),
  typeId: z.enum(buildingIds),
  x: z.number().finite(),
  y: z.number().finite(),
  z: z.number().finite(),
  rotation: z.number().int().min(0).max(3),
  hp: z.number().nonnegative(),
  ownerHash: z.string(),
  lastMaintainedEpochHr: z.number().int().nonnegative(),
  flags: z.number().int().nonnegative(),
});
const vaultSchema = z.object({
  id: z.string().min(1),
  typeId: z.enum(buildingIds),
  archivedAtEpochHr: z.number().int().nonnegative(),
  reason: z.literal('decayed'),
});
const snapshotSchema = z.object({
  revision: z.number().int().nonnegative(),
  inventory: inventorySchema,
  structures: z.array(structureSchema).max(10_000),
  vault: z.array(vaultSchema).max(10_000),
  boss: z.object({
    defeated: z.boolean(),
    health: z.number().min(0).max(18),
    parries: z.number().int().nonnegative(),
  }),
  gathered: z.record(z.string(), z.number().int().nonnegative()),
  resourceRegrowth: z.record(z.string(), z.number().nonnegative()).optional().catch({}),
});
const presenceSchema = z.object({
  hostId: z.string().min(1),
  peers: z.array(z.string().min(1)).max(8),
});
const positionSchema = z.object({ x: coordinate, z: coordinate });
const actionSchema = z.object({
  kind: z.enum(['gather', 'craft', 'place', 'maintain', 'attack', 'parry']),
  nodeId: z.string().min(1).optional(),
  itemId: z.enum(itemIds).optional(),
  typeId: z.enum(buildingIds).optional(),
  x: coordinate,
  z: coordinate,
  rotation: z.number().int().min(0).max(3).optional(),
});
const envelopeSchema = z.object({
  type: z.enum(['state', 'position', 'action', 'hello', 'welcome', 'host']),
  peerId: z.string().min(1),
  tick: z.number().finite().nonnegative(),
  payload: z.any().optional(),
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function decodeJson(data: unknown): unknown {
  if (typeof data === 'string') {
    try {
      return JSON.parse(data) as unknown;
    } catch {
      return null;
    }
  }
  if (data instanceof ArrayBuffer) return decodeJson(new TextDecoder().decode(data));
  if (ArrayBuffer.isView(data)) return decodeJson(new TextDecoder().decode(data));
  return data;
}

export function decodePeerMessage(data: unknown, senderId: string): PeerMessage | null {
  const decoded = decodeJson(data);
  if (!isRecord(decoded)) return null;
  const envelope = envelopeSchema.safeParse(decoded);
  if (!envelope.success || !senderId) return null;
  let payload: unknown;
  if (envelope.data.payload !== undefined) {
    let schema: z.ZodType;
    if (envelope.data.type === 'state') schema = snapshotSchema;
    else if (envelope.data.type === 'position') schema = positionSchema;
    else if (envelope.data.type === 'action') schema = actionSchema;
    else schema = presenceSchema;
    const result = schema.safeParse(envelope.data.payload);
    if (!result.success) return null;
    payload = result.data;
  }
  return { ...envelope.data, peerId: senderId, payload };
}

export function selectHost(peerIds: Iterable<string>): string {
  const ids = [...new Set(peerIds)].sort();
  return ids[0] ?? '';
}

export class HostElection {
  private readonly peers = new Set<string>();

  constructor(private readonly selfId: string) {
    if (selfId) this.peers.add(selfId);
  }

  get hostId(): string {
    return selectHost(this.peers) || this.selfId;
  }

  get peerIds(): string[] {
    return [...this.peers].sort();
  }

  observe(peerIds: Iterable<string>): boolean {
    const previous = this.hostId;
    for (const peerId of peerIds) if (peerId) this.peers.add(peerId);
    return previous !== this.hostId;
  }

  replace(peerIds: Iterable<string>): boolean {
    const previous = this.hostId;
    this.peers.clear();
    if (this.selfId) this.peers.add(this.selfId);
    for (const peerId of peerIds) if (peerId) this.peers.add(peerId);
    return previous !== this.hostId;
  }

  remove(peerId: string): boolean {
    const previous = this.hostId;
    this.peers.delete(peerId);
    return previous !== this.hostId;
  }
}

export function createAuthoritativeSnapshot(world: WorldState, revision: number): AuthoritativeSnapshot {
  return {
    revision,
    inventory: { ...world.inventory, items: { ...world.inventory.items } },
    structures: world.structures.map((structure) => ({ ...structure })),
    vault: world.vault.map((entry) => ({ ...entry })),
    boss: { ...world.boss },
    gathered: { ...world.gathered },
    resourceRegrowth: world.resourceRegrowth ? { ...world.resourceRegrowth } : undefined,
  };
}

export function mergeAuthoritativeSnapshot(world: WorldState, snapshot: AuthoritativeSnapshot): WorldState {
  return {
    ...world,
    inventory: { ...snapshot.inventory, items: { ...snapshot.inventory.items } },
    structures: snapshot.structures.map((structure) => ({ ...structure })),
    vault: snapshot.vault.map((entry) => ({ ...entry })),
    boss: { ...snapshot.boss },
    gathered: { ...snapshot.gathered },
    resourceRegrowth: snapshot.resourceRegrowth
      ? { ...snapshot.resourceRegrowth }
      : world.resourceRegrowth ? { ...world.resourceRegrowth } : undefined,
  };
}

export function applyNewerSnapshot(
  world: WorldState,
  snapshot: AuthoritativeSnapshot,
  currentRevision: number,
): { world: WorldState; revision: number } {
  if (snapshot.revision <= currentRevision) return { world, revision: currentRevision };
  return { world: mergeAuthoritativeSnapshot(world, snapshot), revision: snapshot.revision };
}

export class ShardConnection {
  private room: Room | undefined;
  private action: MessageAction | undefined;
  private handlers = new Set<(message: PeerMessage) => void>();
  private readonly departedPeers = new Set<string>();
  private election: HostElection;
  private revision = 0;

  private lastStateSender = '';
  private lastStateRevision = -1;
  private lastWorld: WorldState | undefined;
  private lastSnapshot: AuthoritativeSnapshot | undefined;
  private authoritativeHostId = '';
  private awaitingHostState = false;
  private handoffHostId = '';
  private pendingMessages: PeerMessage[] = [];

  peerId = '';
  connected = false;
  onStatus: ((status: ShardStatus) => void) | undefined;
  onPeerLeave: ((peerId: string) => void) | undefined;

  constructor() {
    this.election = new HostElection('');
  }

  get hostId(): string {
    return this.election.hostId;
  }

  get isHost(): boolean {
    return this.connected && this.peerId !== '' && this.peerId === this.hostId;
  }

  get peerCount(): number {
    if (!this.connected) return 0;
    if (!this.room) return Math.max(0, this.election.peerIds.length - 1);
    try {
      return Object.keys(this.room.getPeers()).filter((peerId) => !this.departedPeers.has(peerId)).length;
    } catch {
      return Math.max(0, this.election.peerIds.length - 1);
    }
  }

  async connect(roomId: string, peerId: string, onMessage: (message: PeerMessage) => void): Promise<void> {
    this.leave();

    this.peerId = peerId;
    this.election = new HostElection(peerId);
    this.handlers.add(onMessage);
    const room = joinRoom({
      appId: 'hearthfall-shard-v1',
      password: roomId,
      maxUsers: 8,
      rtcConfig: {
        iceServers: [
          { urls: 'stun:stun.cloudflare.com:3478' },
          { urls: 'turn:turn.cloudflare.com:3478', username: 'guest', credential: 'guest' },
        ],
      },
    }, roomId);
    this.room = room;
    this.action = room.makeAction('message');
    this.action.onMessage((data, context) => {
      if (this.room !== room) return;
      const message = decodePeerMessage(data, context.peerId);
      if (!message) return;
      if (this.connected) this.receive(message);
      else this.pendingMessages.push(message);
    });
    room.onPeerJoin(({ peerId: joinedPeerId }) => {
      if (this.room !== room) return;
      this.departedPeers.delete(joinedPeerId);
      const previousHost = this.hostId;
      const wasHost = previousHost === this.peerId;
      if (wasHost) this.sendLatestState(joinedPeerId);
      this.syncPeers([joinedPeerId, ...this.election.peerIds]);
      this.sendHello(joinedPeerId);
      this.handleHostChange(previousHost);
      if (this.isHost && !wasHost) this.sendLatestState(joinedPeerId);
      this.emitStatus();
    });
    room.onPeerLeave(({ peerId: leftPeerId }) => {
      if (this.room !== room) return;
      this.departedPeers.add(leftPeerId);
      const previousHost = this.hostId;
      this.syncPeers(this.election.peerIds);
      this.election.remove(leftPeerId);
      this.departedPeers.add(leftPeerId);
      this.handleHostChange(previousHost);
      this.onPeerLeave?.(leftPeerId);
      this.emitStatus();
    });
    room.onError((error) => {
      if (this.room !== room) return;
      this.connected = false;
      console.error('Shard connection error:', error.message);
      this.emitStatus();
    });
    try {
      await room.ready;
      const self = await room.getSelf();
      if (this.room !== room) return;
      const previousHost = this.hostId;
      let establishedHostId = '';
      try {
        establishedHostId = selectHost(Object.keys(room.getPeers()));
      } catch {
        establishedHostId = '';
      }
      this.peerId = self.peerId;
      this.election = new HostElection(self.peerId);
      this.connected = true;
      this.syncPeers();
      if (this.isHost && establishedHostId && establishedHostId !== this.peerId) {
        this.authoritativeHostId = establishedHostId;
        this.handoffHostId = establishedHostId;
        this.awaitingHostState = true;
      }
      this.sendHello();
      this.handleHostChange(previousHost);
      this.emitStatus();
      const pendingMessages = this.pendingMessages;
      this.pendingMessages = [];
      for (const message of pendingMessages) this.receive(message);
    } catch (error) {
      if (this.room === room) this.leave();
      throw error;
    }
  }

  private receive(message: PeerMessage): void {
    if (message.peerId === this.peerId || this.departedPeers.has(message.peerId)) return;
    const previousHost = this.hostId;
    const wasAwaitingHostState = this.awaitingHostState;
    const handoffHostId = this.handoffHostId;
    if (message.type !== 'position' && message.type !== 'action') {
      this.election.observe([message.peerId]);
    }
    let accepted = true;
    let deliveredMessage = message;
    if (message.type === 'state') {
      const result = snapshotSchema.safeParse(message.payload);
      if (!result.success) {
        accepted = false;
      } else {
        const snapshot = result.data;
        const isHandoffState = this.isHost && wasAwaitingHostState
          && message.peerId !== this.peerId && (!handoffHostId || message.peerId === handoffHostId);
        if (message.peerId !== this.hostId && !isHandoffState) {
          this.revision = Math.max(this.revision, snapshot.revision);
          accepted = false;
        } else if (this.lastStateSender === message.peerId && snapshot.revision <= this.lastStateRevision) {
          accepted = false;
        } else {
          const revision = Math.max(this.revision + 1, snapshot.revision);
          const normalized = { ...snapshot, revision };
          this.revision = revision;
          this.awaitingHostState = false;
          this.handoffHostId = '';
          this.authoritativeHostId = message.peerId;
          this.lastStateSender = message.peerId;
          this.lastStateRevision = snapshot.revision;
          this.lastSnapshot = normalized;
          if (this.lastWorld) this.lastWorld = mergeAuthoritativeSnapshot(this.lastWorld, normalized);
          deliveredMessage = { ...message, payload: normalized };
        }
      }
    } else if (message.type !== 'position' && message.type !== 'action') {
      const result = presenceSchema.safeParse(message.payload);
      if (!result.success) return;
      this.syncPeers([...result.data.peers, message.peerId, ...this.election.peerIds]);
    }
    this.handleHostChange(previousHost);
    if (accepted && message.type === 'hello' && message.peerId !== this.peerId) {
      if (this.isHost && !this.awaitingHostState) {
        this.sendLatestState(message.peerId);
      } else if (message.peerId === this.hostId && (this.lastSnapshot || this.lastWorld)) {
        this.sendLatestState(message.peerId, true);
      }
    }
    if (!accepted) return;
    for (const handler of this.handlers) handler(deliveredMessage);
    if (accepted && wasAwaitingHostState && this.isHost && message.type === 'state') {
      this.broadcastSnapshot(this.lastSnapshot ?? deliveredMessage.payload as AuthoritativeSnapshot);
    }
  }

  private syncPeers(peerIds?: Iterable<string>): void {
    if (!this.room || !this.connected) return;
    let peers: Set<string>;
    if (peerIds) {
      peers = new Set();
      for (const peerId of peerIds) {
        if (peerId && !this.departedPeers.has(peerId)) peers.add(peerId);
      }
    } else {
      try {
        const roomPeers = Object.keys(this.room.getPeers());
        for (const peerId of roomPeers) this.departedPeers.delete(peerId);
        peers = new Set(roomPeers.filter((peerId) => !this.departedPeers.has(peerId)));
      } catch {
        peers = new Set(this.election.peerIds);
        for (const peerId of this.departedPeers) peers.delete(peerId);
      }
    }
    this.election.replace(peers);
  }

  private handleHostChange(previousHost: string): void {
    if (previousHost === this.hostId || !this.connected) return;
    const cachedSnapshot = this.lastSnapshot;
    const hasCachedAuthority = cachedSnapshot && this.authoritativeHostId && this.authoritativeHostId !== this.peerId;
    if (this.authoritativeHostId !== previousHost) this.lastSnapshot = undefined;
    this.lastStateSender = '';
    this.lastStateRevision = -1;
    const announcement: PeerMessage = {
      type: 'host',
      peerId: this.peerId,
      tick: Date.now(),
      payload: { hostId: this.hostId, peers: this.election.peerIds },
    };
    this.send(announcement);
    if (!this.isHost) {
      this.awaitingHostState = false;
      this.handoffHostId = '';
      this.authoritativeHostId = this.hostId;
      if (this.hostId && !this.departedPeers.has(this.hostId)) this.sendHello(this.hostId);
    } else if (previousHost && previousHost !== this.peerId && !this.departedPeers.has(previousHost)) {
      this.authoritativeHostId = previousHost;
      this.handoffHostId = previousHost;
      this.awaitingHostState = true;
      this.sendHello(previousHost);
    } else if (hasCachedAuthority || this.peerCount === 0) {
      this.awaitingHostState = false;
      this.handoffHostId = '';
      this.authoritativeHostId = this.peerId;
      const snapshot = cachedSnapshot
        ?? (this.lastWorld ? createAuthoritativeSnapshot(this.lastWorld, this.revision) : undefined);
      if (snapshot) this.publishSnapshot(snapshot, undefined, true);
    } else {
      this.authoritativeHostId = '';
      this.handoffHostId = '';
      this.awaitingHostState = true;
      this.sendHello();
    }
    this.emitStatus();
  }

  private sendLatestState(target: string, formerHost = false): void {
    if ((!this.isHost && !formerHost) || (this.isHost && this.awaitingHostState)) return;
    if (this.lastSnapshot) {
      this.sendState(this.lastSnapshot, target);
    } else if (this.lastWorld) {
      if (formerHost && !this.isHost) this.sendState(createAuthoritativeSnapshot(this.lastWorld, this.revision), target);
      else this.broadcastState(this.lastWorld, target);
    }
  }

  private sendHello(target?: string): void {
    this.send({
      type: 'hello',
      peerId: this.peerId,
      tick: Date.now(),
      payload: { hostId: this.hostId, peers: this.election.peerIds },
    }, target);
  }

  private sendState(snapshot: AuthoritativeSnapshot, target?: string): void {
    this.send({
      type: 'state',
      peerId: this.peerId,
      tick: Date.now(),
      payload: snapshot,
    }, target);
  }

  send(message: PeerMessage, target?: string): void {
    if (!this.action) return;
    void this.action.send(message as unknown as DataPayload, target ? { target } : undefined);
  }

  broadcastPosition(position: AvatarPosition): void {
    if (this.peerCount === 0) return;
    this.send({
      type: 'position',
      peerId: this.peerId,
      tick: Date.now(),
      payload: position,
    });
  }

  broadcastState(world: WorldState, target?: string): void {
    this.lastWorld = world;
    if (!this.isHost) return;
    if (this.awaitingHostState) {
      if (this.handoffHostId && !this.departedPeers.has(this.handoffHostId) && this.election.peerIds.includes(this.handoffHostId)) return;
      this.awaitingHostState = false;
      this.handoffHostId = '';
      this.authoritativeHostId = this.peerId;
    }
    this.authoritativeHostId = this.peerId;
    if (this.peerCount === 0 && !target) return;
    this.broadcastSnapshot(createAuthoritativeSnapshot(world, this.revision), target);
  }

  private broadcastSnapshot(snapshot: AuthoritativeSnapshot, target?: string): void {
    this.publishSnapshot(snapshot, target, false);
  }

  private publishSnapshot(snapshot: AuthoritativeSnapshot, target: string | undefined, notify: boolean): void {
    if (!this.isHost || this.awaitingHostState || (this.peerCount === 0 && !target && !notify)) return;
    if (!notify && this.lastSnapshot && this.authoritativeHostId !== this.peerId) {
      snapshot = this.lastSnapshot;
    }
    const revision = Math.max(snapshot.revision, this.revision) + 1;
    this.revision = revision;
    this.awaitingHostState = false;
    this.handoffHostId = '';
    this.authoritativeHostId = this.peerId;
    this.lastSnapshot = { ...snapshot, revision };
    this.lastStateSender = this.peerId;
    this.lastStateRevision = revision;
    if (this.lastWorld) this.lastWorld = mergeAuthoritativeSnapshot(this.lastWorld, this.lastSnapshot);
    this.sendState(this.lastSnapshot, target);
    if (notify) {
      for (const handler of this.handlers) {
        handler({ type: 'state', peerId: this.peerId, tick: Date.now(), payload: this.lastSnapshot });
      }
    }
  }

  sendAction(action: WorldAction): void {
    if (this.connected && this.peerCount > 0 && this.hostId && this.peerId !== this.hostId) {
      this.send({ type: 'action', peerId: this.peerId, tick: Date.now(), payload: action }, this.hostId);
    }
  }

  private emitStatus(): void {
    this.onStatus?.({
      connected: this.connected,
      peerCount: this.peerCount,
      hostId: this.hostId,
      isHost: this.isHost,
    });
  }

  leave(): void {
    const room = this.room;
    this.room = undefined;
    this.action = undefined;
    this.handlers.clear();
    this.connected = false;
    this.peerId = '';

    this.election = new HostElection('');
    this.departedPeers.clear();

    this.lastWorld = undefined;
    this.lastSnapshot = undefined;
    this.authoritativeHostId = '';
    this.awaitingHostState = false;
    this.handoffHostId = '';
    this.pendingMessages = [];
    this.lastStateSender = '';
    this.lastStateRevision = -1;
    this.revision = 0;
    if (room) void room.leave();
    this.emitStatus();
  }
}

export function createPeerId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `peer-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
