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
import type { PeerMessage } from '../packages/core-engine/src/network';
import { createInitialWorld } from '../packages/core-engine/src/world';

vi.mock('trystero', () => ({ joinRoom: vi.fn() }));

type MessageHandler = (data: unknown, context: { peerId: string }) => void;
type SentMessage = { message: PeerMessage; target?: string };

class MockRoom {
  readonly ready = Promise.resolve();
  readonly sent: SentMessage[] = [];
  readonly peers: Record<string, { peerId: string }> = {};
  private messageHandler: MessageHandler | undefined;
  private joinHandler: ((context: PeerJoinContext) => void) | undefined;
  private leaveHandler: ((context: PeerLeaveContext) => void) | undefined;
  private errorHandler: ((error: RoomError) => void) | undefined;

  constructor(readonly selfId: string) {}

  makeAction(): MessageAction {
    return {
      send: async (data, options) => {
        this.sent.push({ message: data as unknown as PeerMessage, target: typeof options?.target === 'string' ? options.target : undefined });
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
  leave = async () => undefined;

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

  fail(error: RoomError): void {
    this.errorHandler?.(error);
  }
}

async function connect(selfId: string): Promise<{ connection: ShardConnection; room: MockRoom; messages: PeerMessage[] }> {
  const room = new MockRoom(selfId);
  vi.mocked(joinRoom).mockReturnValueOnce(room as unknown as Room);
  const connection = new ShardConnection();
  const messages: PeerMessage[] = [];
  await connection.connect('ROOM', selfId, (message) => messages.push(message));
  return { connection, room, messages };
}

function stateMessage(peerId: string, revision: number, wood: number): PeerMessage {
  const world = createInitialWorld();
  world.inventory.wood = wood;
  return { type: 'state', peerId, tick: revision, payload: createAuthoritativeSnapshot(world, revision) };
}

beforeEach(() => {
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
