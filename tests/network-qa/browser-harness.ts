import type { PeerMessage, WorldAction } from '../../packages/core-engine/src/network';
import { createAuthoritativeSnapshot } from '../../packages/core-engine/src/network';
import { RESOURCE_REGROWTH_SECONDS } from '../../packages/core-engine/src/rules';

export interface BrowserNetworkControl {
  dropNextActionResult(): void;
  delayState(sourcePeerId: string, wood: number, revision: number, delayMs: number): void;
  retryLastAction(): boolean;
  setWood(wood: number): void;
  setGathered(nodeId: string, amount: number, remainingSeconds?: number): void;
  message(): string;
}

declare global {
  interface Window {
    __hearthfallNetworkQA?: BrowserNetworkControl;
  }
}

export async function installBrowserNetworkControl(): Promise<BrowserNetworkControl> {
  const { game } = await import('../../src/game-store');
  const connection = game.connection;
  const originalSend = connection.send.bind(connection);
  const internals = connection as unknown as { receive: (message: PeerMessage) => void };
  const originalReceive = internals.receive.bind(internals);
  let droppedResults = 0;
  let delayedMessage: PeerMessage | undefined;
  let delayMs = 0;
  let lastAction: WorldAction | undefined;

  connection.send = (message, target) => {
    if (message.type === 'action' && message.payload) lastAction = message.payload as WorldAction;
    if (message.type === 'action-result' && droppedResults > 0) {
      droppedResults -= 1;
      return true;
    }
    return originalSend(message, target);
  };
  internals.receive = (message) => {
    if (message.type === 'state' && delayedMessage?.peerId === message.peerId) {
      const pending = delayedMessage;
      delayedMessage = undefined;
      setTimeout(() => originalReceive(pending), delayMs);
      return;
    }
    originalReceive(message);
  };

  const control: BrowserNetworkControl = {
    dropNextActionResult() {
      droppedResults += 1;
    },
    delayState(sourcePeerId, wood, revision, waitMs) {
      const snapshot = createAuthoritativeSnapshot(game.world, revision);
      snapshot.inventory.wood = wood;
      delayedMessage = { type: 'state', peerId: sourcePeerId, tick: Date.now(), payload: snapshot };
      delayMs = waitMs;
      internals.receive(delayedMessage);
    },
    retryLastAction() {
      if (!lastAction?.actionId) return false;
      return connection.sendAction({ ...lastAction, actionId: lastAction.actionId });
    },
    setWood(wood) {
      game.world.inventory.wood = wood;
      game.emitForDebug();
      if (connection.isHost) connection.broadcastState(game.world);
    },
    setGathered(nodeId, amount, remainingSeconds = 0) {
      game.world.gathered[nodeId] = amount;
      game.world.resourceRegrowth = {
        ...game.world.resourceRegrowth,
        [nodeId]: Date.now() / 1000 - (RESOURCE_REGROWTH_SECONDS - remainingSeconds),
      };
      game.emitForDebug();
      if (connection.isHost) connection.broadcastState(game.world);
    },
    message() {
      return game.message;
    },
  };
  window.__hearthfallNetworkQA = control;
  return control;
}
