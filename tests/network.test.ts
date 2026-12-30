import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MessageAction, PeerJoinContext, PeerLeaveContext, Room, RoomError } from 'trystero';
import { joinRoom } from 'trystero';
import {
  HostElection,
  ShardConnection,
  applyNewerSnapshot,
  createAuthoritativeSnapshot,
  decodePeerMessage,
  mergeAuthoritativeSnapshot,
  selectHost,
} from '../packages/core-engine/src/network';
import type { AuthoritativeSnapshot, PeerMessage, WorldAction } from '../packages/core-engine/src/network';
import { createInitialWorld, createResourceNodes } from '../packages/core-engine/src/world';
import { gatherNode, RESOURCE_REGROWTH_SECONDS } from '../packages/core-engine/src/rules';
import { GameStore } from '../src/game-store';

vi.mock('trystero', () => ({ clearUserIdentity: vi.fn().mockResolvedValue(undefined), joinRoom: vi.fn() }));

type MessageHandler = (data: unknown, context: { peerId: string }) => void;
type SentMessage = { message: PeerMessage; target?: string };

class MockRoom {
  static rooms = new Set<MockRoom>();

  readonly ready = Promise.resolve();
  readonly sent: SentMessage[] = [];
  readonly dropFor = new Set<string>();
  readonly peers: Record<string, { peerId: string }> = {};
  world = createInitialWorld();
  revision = 0;
  private messageHandler: MessageHandler | undefined;
  private joinHandler: ((context: PeerJoinContext) => void) | undefined;
  private leaveHandler: ((context: PeerLeaveContext) => void) | undefined;
  private errorHandler: ((error: RoomError) => void) | undefined;

  constructor(readonly selfId: string) {
    MockRoom.rooms.add(this);
  }

  makeAction(): MessageAction {
    return {
      send: async (data, options) => {
        const message = data as unknown as PeerMessage;
        const target = typeof options?.target === 'string' ? options.target : undefined;
        this.sent.push({ message, target });
        const targets = target ? [target] : [...MockRoom.rooms].map((room) => room.selfId);
        for (const peerId of targets) {
          for (const room of MockRoom.rooms) {
            if (room !== this && room.selfId === peerId && !this.dropFor.has(peerId)) room.receive(message, this.selfId);
          }
        }
      },
      onMessage: (handler) => {
        this.messageHandler = handler as MessageHandler;
        return () => undefined;
      },
      onReceiveProgress: () => () => undefined,
      onReceive: () => () => undefined,
    };
  }

  getSelf = async () => ({ peerId: this.selfId });
  getPeers = () => this.peers;
  leave = async () => {
    MockRoom.rooms.delete(this);
    for (const room of MockRoom.rooms) room.leavePeer(this.selfId);
  };

  onPeerJoin(handler: (context: PeerJoinContext) => void): () => void {
    this.joinHandler = handler;
    return () => undefined;
  }

  onPeerLeave(handler: (context: PeerLeaveContext) => void): () => void {
    this.leaveHandler = handler;
    return () => undefined;
  }

  onError(handler: (error: RoomError) => void): () => void {
    this.errorHandler = handler;
    return () => undefined;
  }

  receive(message: PeerMessage, peerId: string): void {

    this.messageHandler?.(message, { peerId });
  }

  join(peerId: string): void {

    this.peers[peerId] = { peerId };
    this.joinHandler?.({ peerId, userId: peerId, roles: [] });
  }

  leavePeer(peerId: string): void {

    delete this.peers[peerId];
    this.leaveHandler?.({ peerId, userId: peerId });
  }

  receiveAuthoritative(message: PeerMessage): void {
    if (message.type !== 'state') return;
    const result = applyNewerSnapshot(this.world, message.payload as AuthoritativeSnapshot, this.revision);
    this.world = result.world;
    this.revision = result.revision;
  }

  applyAction(message: PeerMessage): void {
    if (message.type !== 'action') return;
    const action = message.payload as WorldAction;
    const node = createResourceNodes().find((candidate) => candidate.id === action.nodeId);
    if (action.kind === 'gather' && node) gatherNode(this.world, node);
  }

  fail(error: RoomError): void {
    this.errorHandler?.(error);
  }
}

async function connect(selfId: string, existing: Array<{ room: MockRoom }> = []): Promise<{ connection: ShardConnection; room: MockRoom; messages: PeerMessage[] }> {
  const room = new MockRoom(selfId);
  for (const peer of existing) {
    room.peers[peer.room.selfId] = { peerId: peer.room.selfId };
    peer.room.peers[room.selfId] = { peerId: room.selfId };
  }
  vi.mocked(joinRoom).mockReturnValueOnce(room as unknown as Room);
  const connection = new ShardConnection();
  const messages: PeerMessage[] = [];
  await connection.connect('ROOM', selfId, (message) => {
    messages.push(message);
    room.receiveAuthoritative(message);
    room.applyAction(message);
  });
  for (const peer of existing) {
    room.join(peer.room.selfId);
    peer.room.join(room.selfId);
  }
  await Promise.resolve();
  await Promise.resolve();
  return { connection, room, messages };
}

async function connectGame(selfId: string, existing: Array<{ store: GameStore; room: MockRoom }> = []): Promise<{ store: GameStore; room: MockRoom }> {
  const store = new GameStore();
  vi.spyOn(store, 'persist').mockImplementation(async () => undefined);
  store.peerId = selfId;
  const room = new MockRoom(selfId);
  for (const peer of existing) {
    room.peers[peer.room.selfId] = { peerId: peer.room.selfId };
    peer.room.peers[room.selfId] = { peerId: room.selfId };
  }
  vi.mocked(joinRoom).mockReturnValueOnce(room as unknown as Room);
  await store.hostOrJoin('ROOM');
  for (const peer of existing) {
    room.join(peer.room.selfId);
    peer.room.join(room.selfId);
  }
  await Promise.resolve();
  await Promise.resolve();
  return { store, room };
}

function stateMessage(peerId: string, revision: number, wood: number): PeerMessage {
  const world = createInitialWorld();
  world.inventory.wood = wood;
  return { type: 'state', peerId, tick: revision, payload: createAuthoritativeSnapshot(world, revision) };
}

beforeEach(() => {
  MockRoom.rooms.clear();
  vi.mocked(joinRoom).mockReset();
});

describe('authoritative shard networking', () => {
  it('elects one host and promotes the next peer deterministically', () => {
    const election = new HostElection('peer-b');
    expect(election.hostId).toBe('peer-b');
    election.observe(['peer-a', 'peer-c']);
    expect(election.hostId).toBe('peer-a');
    expect(election.remove('peer-a')).toBe(true);
    expect(election.hostId).toBe('peer-b');
    expect(selectHost(['z', 'a', 'z'])).toBe('a');
  });

  it('validates a message and trusts the transport sender identity', () => {
    const message = decodePeerMessage({
      type: 'position',
      peerId: 'claimed-peer',
      tick: 1,
      payload: { x: 4, z: -3 },
    }, 'actual-peer');
    expect(message?.peerId).toBe('actual-peer');
    expect(message?.payload).toEqual({ x: 4, z: -3 });
    expect(decodePeerMessage({ type: 'position', peerId: 'p', tick: 1, payload: { x: 100, z: 0 } }, 'actual-peer')).toBeNull();
    expect(decodePeerMessage('not json', 'actual-peer')).toBeNull();
  });

  it('accepts an authoritative snapshot with sparse item records', () => {
    const world = createInitialWorld();
    world.inventory.items.axe = 1;
    const snapshot = createAuthoritativeSnapshot(world, 1);
    expect(decodePeerMessage({
      type: 'state',
      peerId: 'sender',
      tick: 1,
      payload: snapshot,
    }, 'host')?.payload).toEqual(snapshot);
  });

  it('ignores stale snapshots without replacing the current world', () => {
    const local = createInitialWorld();
    const snapshot = createAuthoritativeSnapshot(local, 2);
    const result = applyNewerSnapshot(local, snapshot, 2);
    expect(result.revision).toBe(2);
    expect(result.world).toBe(local);
  });

  it('applies a newer snapshot and retains the local player state', () => {
    const local = createInitialWorld();
    local.player.x = 12;
    const host = createInitialWorld();
    host.inventory.wood = 42;
    const snapshot = createAuthoritativeSnapshot(host, 3);
    const result = applyNewerSnapshot(local, snapshot, 2);
    expect(result.revision).toBe(3);
    expect(result.world.inventory.wood).toBe(42);
    expect(result.world.player).toEqual(local.player);
  });

  it('merges shared progression without replacing the local player state', () => {
    const local = createInitialWorld();
    local.player.x = 12;
    local.player.activePlaySeconds = 500;
    const host = createInitialWorld();
    host.inventory.wood = 99;
    host.boss.defeated = true;
    host.boss.health = 0;
    const snapshot = createAuthoritativeSnapshot(host, 4);
    const merged = mergeAuthoritativeSnapshot(local, snapshot);
    expect(merged.inventory.wood).toBe(99);
    expect(merged.boss.defeated).toBe(true);
    expect(merged.player).toEqual(local.player);
    expect(merged).not.toBe(local);
  });

  it('sends the latest cached state to a late-joining peer without advancing its revision', async () => {
    const { connection, room } = await connect('peer-a');
    room.join('peer-c');
    const world = createInitialWorld();
    world.inventory.wood = 42;
    connection.broadcastState(world);
    expect(room.sent.at(-1)?.message.payload).toMatchObject({ revision: 1 });

    room.join('peer-b');
    const response = room.sent.findLast((entry) => entry.target === 'peer-b' && entry.message.type === 'state');
    expect(response?.message.payload).toMatchObject({ revision: 1 });
    expect(room.sent.filter((entry) => entry.message.type === 'state')).toHaveLength(2);
  });

  it('accepts only the current host and rejects stale snapshots', async () => {
    const { connection, room, messages } = await connect('peer-b');
    room.join('peer-a');
    room.receive(stateMessage('peer-c', 2, 20), 'peer-c');
    expect(messages).toHaveLength(0);

    room.receive(stateMessage('peer-a', 3, 30), 'peer-a');
    expect(messages).toHaveLength(1);
    expect(messages[0]?.payload).toMatchObject({ revision: 3 });

    room.receive(stateMessage('peer-a', 3, 99), 'peer-a');
    expect(messages).toHaveLength(1);
    expect(connection.isHost).toBe(false);
  });

  it('promotes the next peer and publishes a newer handoff snapshot', async () => {
    const { connection, room, messages } = await connect('peer-a');
    room.join('peer-b');
    room.join('peer-c');
    expect(connection.isHost).toBe(true);

    const world = createInitialWorld();
    world.inventory.wood = 77;
    connection.broadcastState(world);
    expect(room.sent.at(-1)?.message.payload).toMatchObject({ revision: 1 });

    room.leavePeer('peer-a');
    expect(connection.isHost).toBe(false);
    expect(messages.findLast((message) => message.type === 'state')).toBeUndefined();
  });

  it('publishes a newer snapshot when the local peer becomes host', async () => {
    const { connection, room, messages } = await connect('peer-b');
    room.join('peer-a');
    expect(connection.isHost).toBe(false);
    room.receive(stateMessage('peer-a', 4, 40), 'peer-a');

    room.leavePeer('peer-a');
    expect(connection.isHost).toBe(true);
    expect(messages.findLast((message) => message.type === 'state')?.payload).toMatchObject({ revision: 5 });
    expect(room.sent.at(-1)?.message.payload).toMatchObject({ revision: 5 });
  });

  it('keeps authoritative state when a late smaller-id peer is promoted', async () => {
    const first = await connect('peer-b');
    const second = await connect('peer-c', [first]);
    const authoritative = createInitialWorld();
    authoritative.inventory.wood = 9;
    authoritative.gathered.node = 3;
    first.connection.broadcastState(authoritative);
    second.connection.broadcastState(createInitialWorld());

    const smaller = await connect('peer-a', [first, second]);

    const handoff = smaller.messages.findLast((message) => message.type === 'state');
    expect(handoff?.payload).toMatchObject({ inventory: { wood: 9 }, gathered: { node: 3 } });
    expect(smaller.connection.isHost).toBe(true);
    expect(first.connection.isHost).toBe(false);
    expect(second.connection.isHost).toBe(false);
    expect(smaller.room.sent.filter((entry) => entry.message.type === 'state').at(-1)?.message.payload)
      .toMatchObject({ inventory: { wood: 9 }, gathered: { node: 3 } });
    for (const peer of [first, second, smaller]) {
      expect(peer.room.world.inventory.wood).toBe(9);
      expect(peer.room.world.gathered.node).toBe(3);
    }
    const authoritativeWorld = createInitialWorld();
    authoritativeWorld.inventory.wood = 9;
    authoritativeWorld.gathered.node = 3;
    smaller.connection.broadcastState(authoritativeWorld);
    for (const peer of [first, second, smaller]) {
      expect(peer.room.world.inventory.wood).toBe(9);
      expect(peer.room.world.gathered.node).toBe(3);
    }
  });

  it('promotes after original host departure and routes a gather action', async () => {
    const first = await connect('peer-a');
    const second = await connect('peer-b', [first]);
    const third = await connect('peer-c', [first, second]);
    expect(first.connection.isHost).toBe(true);
    expect(second.connection.isHost).toBe(false);
    expect(third.connection.isHost).toBe(false);

    first.connection.broadcastState(createInitialWorld());
    const node = createResourceNodes().find((candidate) => candidate.kind === 'wood');
    if (!node) throw new Error('Missing wood node.');
    second.room.world.player.x = node.x;
    second.room.world.player.z = node.z;
    gatherNode(second.room.world, node);
    const action: Parameters<ShardConnection['sendAction']>[0] = { kind: 'gather', nodeId: node.id, x: node.x, z: node.z };
    second.connection.sendAction(action);
    first.connection.broadcastState(first.room.world);
    expect(third.room.sent.some((entry) => entry.message.type === 'action')).toBe(false);
    expect(second.room.sent.some((entry) => entry.message.type === 'action' && entry.target === 'peer-a')).toBe(true);
    for (const peer of [first, second, third]) {
      expect(peer.room.world.inventory.wood).toBe(9);
      expect(peer.room.world.gathered[node.id]).toBe(1);
    }

    first.room.leave();
    expect(second.connection.isHost).toBe(true);
    expect(third.connection.isHost).toBe(false);
    expect(second.messages.findLast((message) => message.type === 'state')?.payload).toMatchObject({ inventory: { wood: 9 } });
    expect(third.messages.findLast((message) => message.type === 'state')?.payload).toMatchObject({ inventory: { wood: 9 } });
    for (const peer of [second, third]) {
      expect(peer.room.world.inventory.wood).toBe(9);
      expect(peer.room.world.gathered[node.id]).toBe(1);
      expect(peer.connection.peerCount).toBe(1);
    }
  });

  it('converges all shared state through gathering, late-peer promotion, and original-host departure', async () => {
    const established = await connect('peer-b');
    const gatherer = await connect('peer-c', [established]);
    expect(established.connection.isHost).toBe(true);
    expect(gatherer.connection.isHost).toBe(false);

    const node = createResourceNodes().find((candidate) => candidate.kind === 'wood');
    if (!node) throw new Error('Missing wood node.');
    gatherer.room.world.player.x = node.x;
    gatherer.room.world.player.z = node.z;
    gatherer.connection.sendAction({ kind: 'gather', nodeId: node.id, x: node.x, z: node.z });
    const authoritative = established.room.world;
    authoritative.structures.push({
      id: 'shared-wall', typeId: 'wall', x: 1, y: 0, z: 1, rotation: 0, hp: 100,
      ownerHash: 'peer-b', lastMaintainedEpochHr: 1, flags: 0,
    });
    authoritative.vault.push({ id: 'shared-vault', typeId: 'floor', archivedAtEpochHr: 2, reason: 'decayed' });
    authoritative.boss = { defeated: true, health: 0, parries: 3 };
    authoritative.resourceRegrowth = { [node.id]: 123 };
    established.connection.broadcastState(authoritative);

    for (const peer of [established, gatherer]) {
      expect(peer.room.world.inventory.wood).toBe(9);
      expect(peer.room.world.gathered[node.id]).toBe(1);
    }

    const late = await connect('peer-a', [established, gatherer]);
    expect(late.connection.isHost).toBe(true);
    expect(established.connection.isHost).toBe(false);
    expect(gatherer.connection.isHost).toBe(false);

    for (const peer of [established, gatherer, late]) {
      expect(peer.room.world.inventory.wood).toBe(9);
      expect(peer.room.world.gathered[node.id]).toBe(1);
    }

    await established.room.leave();
    expect(late.connection.isHost).toBe(true);
    expect(gatherer.connection.isHost).toBe(false);

    const expected = {
      inventory: authoritative.inventory,
      structures: authoritative.structures,
      vault: authoritative.vault,
      boss: authoritative.boss,
      gathered: authoritative.gathered,
      resourceRegrowth: authoritative.resourceRegrowth,
    };
    for (const peer of [late, gatherer]) {
      const { inventory, structures, vault, boss, gathered, resourceRegrowth } = peer.room.world;
      expect({ inventory, structures, vault, boss, gathered, resourceRegrowth }).toEqual(expected);
      expect(inventory.wood).toBe(9);
    }
  });

  it('applies a duplicate non-host gather exactly once through the real store', async () => {
    const peers: Array<{ store: GameStore; room: MockRoom }> = [];
    try {
      const host = await connectGame('peer-a');
      peers.push(host);
      const guest = await connectGame('peer-b', [host]);
      peers.push(guest);
      expect(host.store.connection.isHost).toBe(true);
      expect(guest.store.connection.isHost).toBe(false);
      const node = guest.store.nodes.find((candidate) => candidate.kind === 'wood');
      if (!node) throw new Error('Missing wood node.');
      guest.store.world.player.x = node.x;
      guest.store.world.player.z = node.z;
      guest.store.gather();
      const sent = guest.room.sent.find((entry) => entry.message.type === 'action');
      if (!sent) throw new Error('The gather action was not sent.');
      expect(host.store.world.inventory.wood).toBe(9);
      expect(host.store.world.gathered[node.id]).toBe(1);
      host.room.receive(sent.message, 'peer-b');
      expect(host.store.world.inventory.wood).toBe(9);
      expect(host.store.world.gathered[node.id]).toBe(1);
      expect(guest.store.world.inventory.wood).toBe(9);
      expect(guest.store.world.gathered[node.id]).toBe(1);
    } finally {
      for (const peer of peers) peer.store.dispose();
    }
  });

  it('preserves lazy regrowth through a non-host gather and host promotion', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_700_000_000_000);
    const peers: Array<{ store: GameStore; room: MockRoom }> = [];
    try {
      const host = await connectGame('peer-a');
      peers.push(host);
      const guest = await connectGame('peer-b', [host]);
      peers.push(guest);
      const node = guest.store.nodes.find((candidate) => candidate.kind === 'wood');
      if (!node) throw new Error('Missing wood node.');
      const gatheredAt = Date.now() / 1000 - RESOURCE_REGROWTH_SECONDS;
      for (const peer of [host, guest]) {
        peer.store.world.gathered[node.id] = node.amount;
        peer.store.world.resourceRegrowth = { ...peer.store.world.resourceRegrowth, [node.id]: gatheredAt };
      }
      guest.store.world.player.x = node.x;
      guest.store.world.player.z = node.z;

      guest.store.gather();
      const sent = guest.room.sent.find((entry) => entry.message.type === 'action');
      if (!sent) throw new Error('The regrown gather action was not sent.');
      expect(host.store.world.inventory.wood).toBe(9);
      expect(host.store.world.gathered[node.id]).toBe(1);
      expect(guest.store.world.inventory.wood).toBe(9);
      expect(guest.store.world.gathered[node.id]).toBe(1);
      const regrownAt = host.store.world.resourceRegrowth?.[node.id];
      expect(regrownAt).toBe(Date.now() / 1000);
      expect(guest.store.world.resourceRegrowth?.[node.id]).toBe(regrownAt);

      await host.store.connection.leave();
      expect(guest.store.connection.isHost).toBe(true);
      expect(guest.store.world.inventory.wood).toBe(9);
      expect(guest.store.world.gathered[node.id]).toBe(1);
      expect(guest.store.world.resourceRegrowth?.[node.id]).toBe(regrownAt);
    } finally {
      for (const peer of peers) peer.store.dispose();
      vi.useRealTimers();
    }
  });

  it('applies a duplicate non-host craft exactly once and returns its result', async () => {
    const peers: Array<{ store: GameStore; room: MockRoom }> = [];
    try {
      const host = await connectGame('peer-a');
      peers.push(host);
      const guest = await connectGame('peer-b', [host]);
      peers.push(guest);
      guest.store.world.inventory = { wood: 8, stone: 5, shard: 2, items: {} };
      guest.store.craft('axe');
      const sent = guest.room.sent.find((entry) => entry.message.type === 'action');
      if (!sent) throw new Error('The craft action was not sent.');
      expect(host.store.world.inventory.items.axe).toBe(1);
      expect(host.store.world.inventory.wood).toBe(4);
      await Promise.resolve();

      expect(guest.store.message).toBe('Timber Axe crafted.');
      host.room.receive(sent.message, 'peer-b');
      expect(host.store.world.inventory.items.axe).toBe(1);
      expect(host.store.world.inventory.wood).toBe(4);
      expect(guest.store.world.inventory.items.axe).toBe(1);
      expect(guest.store.world.inventory.wood).toBe(4);
    } finally {
      for (const peer of peers) peer.store.dispose();
    }
  });

  it('places one non-host wall with identical convergent state', async () => {
    const peers: Array<{ store: GameStore; room: MockRoom }> = [];
    try {
      const host = await connectGame('peer-a');
      peers.push(host);
      const guest = await connectGame('peer-b', [host]);
      peers.push(guest);
      guest.store.world.inventory = { wood: 8, stone: 5, shard: 2, items: {} };
      guest.store.world.player.x = 4;
      guest.store.world.player.z = 6;
      guest.store.selectedBuilding = 'wall';
      guest.store.place();
      const sent = guest.room.sent.find((entry) => entry.message.type === 'action');
      if (!sent) throw new Error('The placement action was not sent.');
      host.room.receive(sent.message, 'peer-b');
      const expected = {
        structures: host.store.world.structures,
        inventory: host.store.world.inventory,
      };
      expect(host.store.world.structures).toHaveLength(2);
      expect(host.store.world.inventory.wood).toBe(5);
      for (const peer of [host, guest]) {
        expect(peer.store.world.structures).toEqual(expected.structures);
        expect(peer.store.world.inventory).toEqual(expected.inventory);
      }
      expect(guest.store.world.structures[1]?.ownerHash).toBe('peer-b');
    } finally {
      for (const peer of peers) peer.store.dispose();
    }
  });

  it('rejects an unacknowledged action when the host departs', async () => {
    const peers: Array<{ store: GameStore; room: MockRoom }> = [];
    try {
      const host = await connectGame('peer-a');
      peers.push(host);
      const guest = await connectGame('peer-b', [host]);
      peers.push(guest);
      host.room.dropFor.add('peer-b');
      guest.store.world.player.x = guest.store.nodes.find((node) => node.kind === 'wood')?.x ?? 0;
      guest.store.world.player.z = guest.store.nodes.find((node) => node.kind === 'wood')?.z ?? 0;
      guest.store.gather();
      expect(guest.store.world.inventory.wood).toBe(8);
      await host.store.connection.leave();
      await Promise.resolve();
      await Promise.resolve();

      expect(guest.store.message).toBe('Shard host changed. Action rejected; retry.');
      expect(guest.store.world.inventory.wood).toBe(8);
    } finally {
      for (const peer of peers) peer.store.dispose();
    }
  });

  it('applies a remote turret victory once and replicates it', async () => {
    const peers: Array<{ store: GameStore; room: MockRoom }> = [];
    try {
      const host = await connectGame('peer-a');
      peers.push(host);
      const guest = await connectGame('peer-b', [host]);
      peers.push(guest);
      host.store.world.structures.push({
        id: 'shared-turret', typeId: 'watch-turret', x: 4, y: 0, z: 4, rotation: 0, hp: 100,
        ownerHash: 'peer-a', lastMaintainedEpochHr: 1, flags: 0,
      });
      host.store.refreshEncounterForTest();
      host.store.world.boss = { defeated: false, health: 1, parries: 0 };
      host.store.refreshEncounterForTest();
      const action: WorldAction = { kind: 'attack', x: -18, z: -17 };
      guest.store.world.player.x = action.x;
      guest.store.world.player.z = action.z;
      guest.store.attack();
      const sent = guest.room.sent.find((entry) => entry.message.type === 'action');
      if (!sent) throw new Error('The attack action was not sent.');
      expect(host.store.world.boss.defeated).toBe(true);
      host.room.receive(sent.message, 'peer-b');
      expect(host.store.world.boss.defeated).toBe(true);
      for (const peer of [host, guest]) expect(peer.store.world.boss.defeated).toBe(true);
    } finally {
      for (const peer of peers) peer.store.dispose();
    }
  });

  it('rejects a dropped action and ignores an earlier result after a same-id retry', async () => {
    vi.useFakeTimers();
    try {
      const first = await connect('peer-a');
      const second = await connect('peer-b', [first]);
      const action: WorldAction = { actionId: 'shared-action', kind: 'gather', nodeId: 'node', x: 0, z: 0 };
      second.connection.sendAction(action);
      vi.advanceTimersByTime(5_000);
      expect(second.messages.at(-1)).toMatchObject({ type: 'action-result', payload: { actionId: 'shared-action', ok: false, message: 'Shard host did not respond. Action rejected; retry.' } });

      second.connection.sendAction(action);
      const retry = second.room.sent.findLast((entry) => entry.message.type === 'action');
      expect(retry?.message.payload).toMatchObject({ actionId: 'shared-action' });
      second.room.receive({
        type: 'action-result', peerId: 'peer-a', tick: 1,
        payload: { actionId: 'shared-action', attempt: 1, ok: false, message: 'Earlier attempt failed.' },
      }, 'peer-a');
      expect(second.messages.at(-1)?.payload).toMatchObject({ message: 'Shard host did not respond. Action rejected; retry.' });

      second.room.receive({
        type: 'action-result', peerId: 'peer-a', tick: 2,
        payload: { actionId: 'shared-action', attempt: 2, ok: true, message: 'Gathered.' },
      }, 'peer-a');
      expect(second.messages.at(-1)?.payload).toMatchObject({ ok: true, message: 'Gathered.' });
      vi.advanceTimersByTime(5_000);
      expect(second.messages.filter((message) => message.type === 'action-result')).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('publishes the newest accepted snapshot when host changes precede the next broadcast', async () => {
    const peers: Array<{ store: GameStore; room: MockRoom }> = [];
    try {
      const host = await connectGame('peer-a');
      peers.push(host);
      const guest = await connectGame('peer-b', [host]);
      peers.push(guest);
      host.store.world.inventory.wood = 40;
      host.store.connection.broadcastState(host.store.world);
      guest.store.world.player.x = 12;
      guest.store.world.player.z = 8;
      await host.store.connection.leave();
      expect(guest.store.connection.isHost).toBe(true);
      expect(guest.store.world.inventory.wood).toBe(40);
      expect(guest.store.world.player).toMatchObject({ x: 12, z: 8 });
    } finally {
      for (const peer of peers) peer.store.dispose();
    }
  });

  it('ignores a delayed snapshot from the departed old host after promotion', async () => {
    const first = await connect('peer-a');
    const second = await connect('peer-b', [first]);
    const authoritative = createInitialWorld();
    authoritative.inventory.wood = 40;
    first.connection.broadcastState(authoritative);
    expect(second.room.world.inventory.wood).toBe(40);

    await first.room.leave();
    expect(second.connection.isHost).toBe(true);
    const promoted = second.messages.findLast((message) => message.type === 'state');
    expect(promoted?.payload).toMatchObject({ inventory: { wood: 40 } });
    const stateMessageCount = second.messages.filter((message) => message.type === 'state').length;

    second.room.receive(stateMessage('peer-a', 1, 3), 'peer-a');
    expect(second.room.world.inventory.wood).toBe(40);
    expect(second.messages.filter((message) => message.type === 'state')).toHaveLength(stateMessageCount);
  });

  it('ignores messages from departed peers and clears cached state on reconnection', async () => {
    const { connection, room, messages } = await connect('peer-a');
    room.join('peer-b');
    room.leavePeer('peer-b');
    room.receive(stateMessage('peer-b', 4, 40), 'peer-b');
    expect(messages).toHaveLength(0);

    connection.leave();
    const reconnected = await connect('peer-b');
    reconnected.room.receive(stateMessage('peer-a', 1, 1), 'peer-a');
    expect(reconnected.messages).toHaveLength(1);
    expect(reconnected.messages[0]?.payload).toMatchObject({ revision: 1 });
  });
});
