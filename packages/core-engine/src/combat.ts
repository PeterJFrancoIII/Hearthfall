export type BossPhase = 'dormant' | 'telegraph' | 'strike' | 'recover' | 'defeated';
export type CombatEvent = 'strike' | 'parry' | 'early' | 'late' | 'blocked' | 'hit' | 'turret' | 'defeated' | 'downed';

export interface EncounterOptions {
  tierTwoGear: boolean;
  turret: boolean;
}

export class BossEncounter {
  phase: BossPhase = 'dormant';
  health = 18;
  parries = 0;
  playerHealth = 100;
  private timer = 0;
  private turretCooldown = 0;
  private options: EncounterOptions;

  constructor(options: EncounterOptions) {
    this.options = options;
  }

  get isDefeated(): boolean {
    return this.phase === 'defeated';
  }

  get telegraphRemaining(): number {
    return this.timer;
  }

  setOptions(options: EncounterOptions): void {
    this.options = { ...options };
  }

  update(dt: number, playerNear: boolean): CombatEvent[] {
    const events: CombatEvent[] = [];
    if (this.isDefeated) return events;
    if (!playerNear && this.phase === 'dormant') return events;
    if (this.phase === 'dormant' && playerNear) {
      this.phase = 'telegraph';
      this.timer = 0.8;
    }
    this.timer -= dt;
    this.turretCooldown -= dt;
    if (this.options.turret && playerNear && this.turretCooldown <= 0 && this.phase !== 'strike') {
      this.turretCooldown = 1.25;
      this.damage(1, events, 'turret');
    }
    if (this.phase === 'telegraph' && this.timer <= 0) {
      this.phase = 'strike';
      this.timer = 0.18;
      events.push('strike');
      if (!this.options.tierTwoGear && !this.options.turret) this.playerHealth = Math.max(0, this.playerHealth - 12);
      if (this.playerHealth <= 0) events.push('downed');
    } else if (this.phase === 'strike' && this.timer <= 0) {
      this.phase = 'recover';
      this.timer = 1;
    } else if (this.phase === 'recover' && this.timer <= 0) {
      this.phase = 'telegraph';
      this.timer = 0.8;
    }
    return events;
  }

  attack(playerNear: boolean): CombatEvent[] {
    if (!playerNear || this.isDefeated) return [];
    if (!this.options.tierTwoGear && !this.options.turret) return ['blocked'];
    const events: CombatEvent[] = [];
    return this.damage(this.options.tierTwoGear ? 2 : 1, events, 'hit');
  }

  parry(): CombatEvent[] {
    if (this.isDefeated || this.phase !== 'telegraph') return this.phase === 'strike' || this.phase === 'recover' ? ['late'] : [];
    if (this.timer > 0.35) return ['early'];
    this.parries += 1;
    this.phase = 'recover';
    this.timer = 1.2;
    if (this.parries >= 3) {
      this.health = 0;
      this.phase = 'defeated';
      return ['parry', 'defeated'];
    }
    return ['parry'];
  }

  syncProgress(defeated: boolean, health: number, parries: number): void {
    this.health = Math.max(0, Math.min(18, health));
    this.parries = Math.max(0, parries);
    if (defeated || this.health === 0) {
      this.health = 0;
      this.phase = 'defeated';
    } else if (this.phase === 'defeated') {
      this.phase = 'dormant';
    }
  }

  syncFromSave(defeated: boolean, health: number, parries: number): void {
    this.phase = 'dormant';
    this.syncProgress(defeated, health, parries);
  }

  private damage(amount: number, events: CombatEvent[], event: CombatEvent): CombatEvent[] {
    this.health = Math.max(0, this.health - amount);
    events.push(event);
    if (this.health === 0) {
      this.phase = 'defeated';
      events.push('defeated');
    }
    return events;
  }
}
