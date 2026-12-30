import { createInitialWorld, createResourceNodes, BOSS_POSITION } from '../packages/core-engine/src/world';
import { canGatherNode, gatherNode, placeStructure, craftItem, maintainNearbyStructure, regrowResources, snapPosition, RESOURCE_REGROWTH_SECONDS } from '../packages/core-engine/src/rules';
import { applyNewerSnapshot } from '../packages/core-engine/src/network';
import type { AuthoritativeSnapshot, WorldAction, WorldActionResult } from '../packages/core-engine/src/network';

import type { ItemId, PlaceInput, ResourceNode, WorldState } from '../packages/core-engine/src/types';
import type { MovementPhysics } from '../packages/core-engine/src/physics';
import { BossEncounter } from '../packages/core-engine/src/combat';
import { SaveRepository, requestPersistentStorage } from '../packages/core-engine/src/save';
import { applyLazyDecay } from '../packages/core-engine/src/decay';
import { canCastVote, createProposal, quadraticVoteCost, sanitizePlayerInput } from '../packages/core-engine/src/wish-forge';
import type { Proposal } from '../packages/core-engine/src/wish-forge';
import { items, structures } from '../packages/content-packs/content';
import { ShardConnection, createPeerId } from '../packages/core-engine/src/network';

export type Panel = 'craft' | 'build' | 'wish' | 'help' | null;
export type Listener = () => void;

const WALK_SPEED = 4.5;
const RUN_SPEED = 8;
const WAYFARER_SPEED_MULTIPLIER = 1.25;

function movementSpeeds(world: WorldState): { speed: number; runSpeed: number } {
  const multiplier = (world.inventory.items.wayfarer ?? 0) > 0 ? WAYFARER_SPEED_MULTIPLIER : 1;
  return { speed: WALK_SPEED * multiplier, runSpeed: RUN_SPEED * multiplier };
}

export class GameStore {
  world: WorldState = createInitialWorld();
  selectedItem: ItemId | null = null;
  selectedBuilding: PlaceInput['typeId'] = 'wall';
  panel: Panel = null;
  message = 'Welcome to Hearthfall. Gather, craft, and make this coast your home.';
  connectedPeers = 0;
  roomCode = '';
  connection = new ShardConnection();
  peerId = createPeerId();
  nodes: ResourceNode[] = createResourceNodes();
  encounter = new BossEncounter({ tierTwoGear: false, turret: false });
  proposals: Proposal[] = [];
  wishDraft = '';
  voteAmount = 1;

  private readonly repository = new SaveRepository();
  private readonly listeners = new Set<Listener>();

  private lastFrame = 0;
  private lastSaveAt = 0;
  private lastNetworkAt = 0;
  private lastRegrowthAt = 0;
  private lastVoiceCreditHour = 0;
  private lastWorldRevision = 0;
  private started = false;
  physics: MovementPhysics | undefined;
  private physicsReady = false;
  remoteAvatars = new Map<string, { x: number; z: number }>();

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }

  emitForDebug(): void {
    this.emit();
  }

  refreshEncounterForTest(): void {
    this.refreshEncounter();
  }

  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    this.lastFrame = performance.now();
    this.world = await this.repository.load();
    this.lastVoiceCreditHour = Math.floor(this.world.player.activePlaySeconds / (3 * 60 * 60));
    await requestPersistentStorage();
    this.refreshEncounter();
    this.encounter.playerHealth = this.world.player.health;
    this.loadProposals();
    this.connection.onStatus = (status) => {
      this.connectedPeers = status.peerCount;
      this.emit();
    };
    void this.initializePhysics();
    this.emit();
  }

  private async initializePhysics(): Promise<void> {
    try {
      const { MovementPhysics } = await import('../packages/core-engine/src/physics');
      this.physics = await MovementPhysics.create({
        position: { x: this.world.player.x, z: this.world.player.z },
        ...movementSpeeds(this.world),
      });
      this.syncMovementSpeeds();
      this.physicsReady = true;
    } catch {
      this.physicsReady = false;
    }
  }

  tick(now: number): void {
    const delta = Math.min((now - this.lastFrame) / 1000, 0.05);
    this.lastFrame = now;
    if (!this.started || this.panel !== null) return;
    const previousPlaySeconds = this.world.player.activePlaySeconds;
    this.world.player.activePlaySeconds += delta;
    if (Math.floor(previousPlaySeconds) !== Math.floor(this.world.player.activePlaySeconds)) this.emit();
    const earnedHour = Math.floor(this.world.player.activePlaySeconds / (3 * 60 * 60));
    if (earnedHour > this.lastVoiceCreditHour) {
      this.world.player.voiceCredits += (earnedHour - this.lastVoiceCreditHour) * 5;
      this.lastVoiceCreditHour = earnedHour;
      this.message = 'Verified shard playtime awarded Voice Credits.';
    }
    const nearBoss = Math.hypot(this.world.player.x - BOSS_POSITION.x, this.world.player.z - BOSS_POSITION.z) < 5;
    const events = this.encounter.update(delta, nearBoss && !this.world.boss.defeated);
    this.world.player.health = this.encounter.playerHealth;
    for (const event of events) this.handleCombatEvent(event);
    if (events.length > 0) this.emit();
    if (now - this.lastRegrowthAt > 1000) {
      this.lastRegrowthAt = now;
      if (!this.connection.connected || this.connection.isHost) {
        if (regrowResources(this.world, this.nodes)) {
          this.emit();
          void this.persist();
        }
      }
    }
    if (now - this.lastSaveAt > 5000) {
      this.lastSaveAt = now;
      void this.persist();
    }
    if (now - this.lastNetworkAt > 250 && this.connection.connected) {
      this.lastNetworkAt = now;
      this.connection.broadcastPosition({ x: this.world.player.x, z: this.world.player.z });
      this.connection.broadcastState(this.world);
    }
  }

  move(dx: number, dz: number, delta = 1 / 60, run = false): void {
    if (this.physicsReady && this.physics) {
      const position = this.physics.update({ x: dx, z: dz, run }, delta);
      this.world.player.x = position.x;
      this.world.player.z = position.z;
    } else {
      const speeds = movementSpeeds(this.world);
      const speed = run ? speeds.runSpeed : speeds.speed;
      this.world.player.x = Math.max(-30, Math.min(30, this.world.player.x + dx * speed * delta));
      this.world.player.z = Math.max(-30, Math.min(30, this.world.player.z + dz * speed * delta));
    }
    this.emit();
  }

  nearestNode(): ResourceNode | undefined {
    return this.nodes
      .filter((node) => {
        const gathered = this.world.gathered[node.id] ?? 0;
        const regrowthDue = gathered >= node.amount
          && Date.now() / 1000 - (this.world.resourceRegrowth?.[node.id] ?? 0) >= RESOURCE_REGROWTH_SECONDS;
        return gathered < node.amount || regrowthDue;
      })
      .sort((a, b) => Math.hypot(a.x - this.world.player.x, a.z - this.world.player.z) - Math.hypot(b.x - this.world.player.x, b.z - this.world.player.z))[0];
  }

  gather(): void {
    const node = this.nearestNode();
    if (!node) return;
    if (!canGatherNode(this.world, node, this.world.player.x, this.world.player.z)) {
      this.message = 'Move closer to a resource node to gather.';
      this.emit();
      return;
    }
    const action: WorldAction = { kind: 'gather', nodeId: node.id, x: this.world.player.x, z: this.world.player.z };
    if (!this.requestAction(action, 'Gather requested. Waiting for the shard host.')) return;
    const result = gatherNode(this.world, node);
    this.message = result.message;
    this.emit();
    void this.persist();
  }

  private requestAction(action: WorldAction, waitingMessage: string): boolean {
    if (!this.connection.connected || this.connection.peerCount === 0 || this.connection.isHost) return true;
    this.message = waitingMessage;
    this.emit();
    if (!this.connection.sendAction(action)) {
      this.message = 'Shard host unavailable. Reopen the shard to retry this action.';
      this.emit();
    }
    return false;
  }

  private syncMovementSpeeds(): void {
    if (!this.physics) return;
    const { speed, runSpeed } = movementSpeeds(this.world);
    this.physics.setSpeeds(speed, runSpeed);
  }

  craft(itemId: ItemId): void {
    const action: WorldAction = { kind: 'craft', itemId, x: this.world.player.x, z: this.world.player.z };
    if (!this.requestAction(action, 'Craft requested. Waiting for the shard host.')) return;
    const result = craftItem(this.world, itemId);
    this.message = result.message;
    if (result.ok && itemId === 'wayfarer') this.syncMovementSpeeds();
    this.refreshEncounter();
    this.emit();
    void this.persist();
  }

  place(): void {
    if (this.panel === 'build') {
      this.panel = null;
    }
    const input: PlaceInput = {
      typeId: this.selectedBuilding,
      ...snapPosition(this.world.player.x, this.world.player.z),
    };
    const action: WorldAction = { kind: 'place', typeId: input.typeId, x: input.x, z: input.z };
    if (!this.requestAction(action, 'Building requested. Waiting for the shard host.')) return;
    const result = placeStructure(this.world, input);
    this.message = result.message;
    if (result.ok) this.refreshEncounter();
    this.emit();
    void this.persist();
  }

  maintain(): void {
    const action: WorldAction = { kind: 'maintain', x: this.world.player.x, z: this.world.player.z };
    if (!this.requestAction(action, 'Maintenance requested. Waiting for the shard host.')) return;
    const result = maintainNearbyStructure(this.world, this.world.player.x, this.world.player.z);
    this.message = result.message;
    if (result.ok) this.refreshEncounter();
    this.emit();
    void this.persist();
  }

  attack(): void {
    if (!this.requestAction({ kind: 'attack', x: this.world.player.x, z: this.world.player.z }, 'Strike requested. Waiting for the shard host.')) return;
    const nearBoss = Math.hypot(this.world.player.x - BOSS_POSITION.x, this.world.player.z - BOSS_POSITION.z) < 5;
    if (!nearBoss) {
      this.message = 'The Mist Warden waits in the purple ruins to the west.';
      this.emit();
      return;
    }
    const events = this.encounter.attack(true);
    for (const event of events) this.handleCombatEvent(event);
    this.emit();
  }

  parry(): void {
    if (!this.requestAction({ kind: 'parry', x: this.world.player.x, z: this.world.player.z }, 'Parry requested. Waiting for the shard host.')) return;
    const nearBoss = Math.hypot(this.world.player.x - BOSS_POSITION.x, this.world.player.z - BOSS_POSITION.z) < 5;
    if (!nearBoss) {
      this.message = 'Find the Mist Warden in the ruins to test your timing.';
      this.emit();
      return;
    }
    const events = this.encounter.parry();
    for (const event of events) this.handleCombatEvent(event);
    this.emit();
  }

  private handleCombatEvent(event: string): void {
    if (event === 'downed') {
      this.world.player.health = this.world.player.maxHealth;
      this.encounter.playerHealth = this.world.player.maxHealth;
      this.message = 'The coast heals you. No inventory lost — try crafted gear or perfect parries.';
    } else if (event === 'blocked') {
      this.message = 'Craft a Shard Blade or Watch Turret, or parry inside the glowing window.';
    } else if (event === 'early') {
      this.message = 'Too early. Wait for the strike window to close.';
    } else if (event === 'late') {
      this.message = 'Too late. Watch the telegraph and parry again.';
    } else if (event === 'parry') {
      this.message = `Perfect parry! ${this.encounter.parries}/3 for the skill path.`;
    } else if (event === 'defeated') {
      this.world.boss.defeated = true;
      this.world.boss.parries = this.encounter.parries;
      this.world.inventory.shard += 4;
      this.message = 'Mist Warden defeated. +4 shards. The world persists.';
    }
    this.world.boss.defeated = this.encounter.isDefeated;
    this.world.boss.health = this.encounter.health;
    this.world.boss.parries = this.encounter.parries;
  }

  private refreshEncounter(): void {
    const playerHealth = this.encounter.playerHealth;
    this.encounter.setOptions({
      tierTwoGear: (this.world.inventory.items.blade ?? 0) > 0,
      turret: (this.world.inventory.items.turret ?? 0) > 0 || this.world.structures.some((structure) => structure.typeId === 'watch-turret' && structure.hp > 0),
    });
    this.encounter.syncProgress(this.world.boss.defeated, this.world.boss.health, this.world.boss.parries);
    this.encounter.playerHealth = playerHealth;
  }

  openPanel(panel: Panel): void {
    this.panel = panel;
    this.emit();
  }

  selectBuilding(typeId: PlaceInput['typeId']): void {
    this.selectedBuilding = typeId;
    this.panel = 'build';
    this.message = `Selected ${structures.find((item) => item.id === typeId)?.name}. Choose Place or press Enter.`;
    this.emit();
  }

  selectItem(itemId: ItemId): void {
    this.selectedItem = itemId;
    this.emit();
  }

  submitWish(): void {
    const sanitized = sanitizePlayerInput(this.wishDraft);
    if (!sanitized.text) {
      this.message = 'Write a few words before forging a wish.';
      this.emit();
      return;
    }
    if (sanitized.injectionDetected) this.message = sanitized.warnings.join('. ');
    if (this.world.player.activePlaySeconds < 15 * 60) {
      this.message = 'The Wish Forge unlocks after 15 minutes of active play.';
      this.emit();
      return;
    }
    this.proposals.unshift(createProposal(sanitized.text));
    this.world.player.voiceCredits += 1;
    this.wishDraft = '';
    this.saveProposals();
    this.message = 'Wish forged locally. It is queued for deterministic triage.';
    this.emit();
  }

  vote(id: string): void {
    const proposal = this.proposals.find((candidate) => candidate.id === id);
    if (!proposal) return;
    if (this.world.player.activePlaySeconds < 15 * 60) {
      this.message = 'The Wish Forge unlocks after 15 minutes of active play.';
      this.emit();
      return;
    }
    const cost = quadraticVoteCost(this.voteAmount);
    if (!canCastVote(this.world.player.activePlaySeconds, this.world.player.voiceCredits, this.voteAmount)) {
      this.message = this.world.player.voiceCredits < cost
        ? `Need ${cost} Voice Credits. Earn them through active shards.`
        : 'The Wish Forge unlocks after 15 minutes of active play.';
      this.emit();
      return;
    }
    this.world.player.voiceCredits -= cost;
    proposal.votes += this.voteAmount;
    proposal.demand += this.voteAmount;
    this.saveProposals();
    this.emit();
  }

  private loadProposals(): void {
    try {
      const raw = localStorage.getItem('hearthfall.wishes.v1');
      if (raw) this.proposals = JSON.parse(raw) as Proposal[];
    } catch {
      this.proposals = [];
    }
  }

  private saveProposals(): void {
    localStorage.setItem('hearthfall.wishes.v1', JSON.stringify(this.proposals));
  }

  async persist(): Promise<void> {
    this.world.player.health = this.encounter.playerHealth;
    this.world.boss.defeated = this.encounter.isDefeated;
    this.world.boss.health = this.encounter.health;
    this.world.boss.parries = this.encounter.parries;
    const structureCount = this.world.structures.length;
    const vaultCount = this.world.vault.length;
    applyLazyDecay(this.world, Math.floor(Date.now() / 3_600_000), (this.world.inventory.items.ward ?? 0) > 0);
    await this.repository.save(this.world);
    if (structureCount !== this.world.structures.length || vaultCount !== this.world.vault.length) this.emit();
  }

  async hostOrJoin(code: string): Promise<void> {
    this.remoteAvatars.clear();
    this.lastWorldRevision = 0;
    this.message = 'Opening a decentralized shard…';
    this.emit();
    this.roomCode = code.trim().toUpperCase();
    if (!this.roomCode) {
      this.message = 'Enter a shard code first.';
      this.emit();
      return;
    }
    try {
      this.connection.onStatus = (status) => {
        this.connectedPeers = status.peerCount;
        if (!status.connected) this.remoteAvatars.clear();
        if (status.connected && status.isHost && status.peerCount > 0) {
          this.connection.broadcastState(this.world);
        }
        this.emit();
      };
      this.connection.onPeerLeave = (peerId) => {
        this.remoteAvatars.delete(peerId);
        this.emit();
      };
      await this.connection.connect(this.roomCode, this.peerId, (message) => {
        if (message.type === 'state' && message.payload) {
          const snapshot = message.payload as AuthoritativeSnapshot;
          const merged = applyNewerSnapshot(this.world, snapshot, this.lastWorldRevision);
          if (merged.revision !== this.lastWorldRevision) {
            this.lastWorldRevision = merged.revision;
            this.world = merged.world;
            this.syncMovementSpeeds();
            this.refreshEncounter();
            this.encounter.playerHealth = this.world.player.health;
            this.emit();
          }
        } else if (message.type === 'position' && message.payload) {
          const position = message.payload as { x: number; z: number };
          this.remoteAvatars.set(message.peerId, position);
          this.emit();
        } else if (message.type === 'action' && message.payload && this.connection.isHost) {
          const action = message.payload as WorldAction;
          const result = this.applyRemoteAction(action, message.peerId);
          if (action.actionId) {
            this.connection.sendActionResult(action.actionId, result.ok, result.message, message.peerId);
          }
          this.connection.broadcastState(this.world);
        } else if (message.type === 'action-result' && message.payload) {
          const result = message.payload as WorldActionResult;
          this.message = result.message;
          this.emit();
        }
      });
      this.peerId = this.connection.peerId;
      if (this.connection.isHost) this.connection.broadcastState(this.world);
      this.message = `Shard ${this.roomCode} opened. Share the code with up to 7 friends.`;
      this.emit();
    } catch (error) {
      this.message = `Could not open shard: ${error instanceof Error ? error.message : 'network unavailable'}`;
      this.emit();
    }
  }

  private applyRemoteAction(action: WorldAction, actorId: string): WorldActionResult {
    const actorPosition = this.remoteAvatars.get(actorId) ?? { x: action.x, z: action.z };
    let result: WorldActionResult = { actionId: action.actionId ?? '', ok: false, message: 'Action could not be applied.' };
    if (action.kind === 'gather' && action.nodeId) {
      const node = this.nodes.find((candidate) => candidate.id === action.nodeId);
      if (node && canGatherNode(this.world, node, actorPosition.x, actorPosition.z)) {
        result = { ...gatherNode(this.world, node), actionId: action.actionId ?? '' };
        this.message = result.message;
      } else {
        result.message = 'Move closer to the requested resource node.';
      }
    } else if (action.kind === 'craft' && action.itemId) {
      result = { ...craftItem(this.world, action.itemId), actionId: action.actionId ?? '' };
      this.message = result.message;
      if (result.ok && action.itemId === 'wayfarer') this.syncMovementSpeeds();
    } else if (action.kind === 'place' && action.typeId) {
      if (Math.hypot(action.x - actorPosition.x, action.z - actorPosition.z) <= 3) {
        result = { ...placeStructure(this.world, { typeId: action.typeId, x: action.x, z: action.z, rotation: action.rotation }, actorId), actionId: action.actionId ?? '' };
        this.message = result.message;
      } else {
        result.message = 'Move closer to the requested building position.';
      }
    } else if (action.kind === 'maintain') {
      result = { ...maintainNearbyStructure(this.world, actorPosition.x, actorPosition.z), actionId: action.actionId ?? '' };
      this.message = result.message;
    } else if (action.kind === 'attack' || action.kind === 'parry') {
      const nearBoss = Math.hypot(actorPosition.x - BOSS_POSITION.x, actorPosition.z - BOSS_POSITION.z) < 5;
      if (!nearBoss) {
        result.message = 'Move near the Mist Warden to use this action.';
      } else {
        const events = action.kind === 'attack' ? this.encounter.attack(true) : this.encounter.parry();
        for (const event of events) this.handleCombatEvent(event);
        this.world.player.health = this.encounter.playerHealth;
        this.world.boss.defeated = this.encounter.isDefeated;
        this.world.boss.health = this.encounter.health;
        this.world.boss.parries = this.encounter.parries;
        result.ok = events.some((event) => event === 'hit' || event === 'parry' || event === 'defeated');
        result.message = this.message;
      }
    }
    this.refreshEncounter();
    this.encounter.playerHealth = this.world.player.health;
    this.emit();
    void this.persist();
    return result;
  }

  dispose(): void {
    this.connection.leave();
    this.physics?.dispose();
    this.physics = undefined;
    this.physicsReady = false;
    this.listeners.clear();
  }

  leaveShard(): void {
    this.lastWorldRevision = 0;
    this.connection.leave();
    this.connection.onStatus = undefined;
    this.connection.onPeerLeave = undefined;
    this.remoteAvatars.clear();
    this.connectedPeers = 0;
    this.message = 'Left shard. Your local world is saved.';
    this.emit();
  }

  availableItems = items;
  availableStructures = structures;
}

export const game = new GameStore();
