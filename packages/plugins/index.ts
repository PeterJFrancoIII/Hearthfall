export interface PluginHooks {
  onHit?: (target: string, damage: number) => void;
  onParry?: (windowMs: number) => void;
  onBuildPlace?: (typeId: string, x: number, z: number) => void;
  onDecayTick?: (nowEpochHr: number) => void;
}

export interface GamePlugin {
  id: string;
  activate(hooks: PluginHooks): void | (() => void);
}

export const plugins: GamePlugin[] = [];
