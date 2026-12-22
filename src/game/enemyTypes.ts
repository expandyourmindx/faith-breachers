import { GameplayConfig, NumericKey } from './gameConfig';

export type HostTypeId = 'host' | 'tough' | 'quick';

/**
 * Walking enemies. All of them use the robed model and the same behaviour, and differ only by this table.
 * To add one: a row here, and its `<id>Health`, `<id>Speed`, `<id>Damage` and `<id>Xp` keys and sliders in gameConfig.ts.
 */
export interface HostTypeDef {
  id: HostTypeId;
  name: string;
  /** Scale across and up. */
  width: number;
  height: number;
  /** Body radius in meters. */
  radius: number;
  tint: [r: number, g: number, b: number];
  health: NumericKey;
  speed: NumericKey;
  damage: NumericKey;
  xp: NumericKey;
}

export const HOST_TYPES: readonly HostTypeDef[] = [
  { id: 'host', name: 'Host', width: 1, height: 1, radius: 0.62, tint: [1, 1, 1], health: 'hostHealth', speed: 'hostSpeed', damage: 'hostDamage', xp: 'hostXp' },
  { id: 'tough', name: 'Tough', width: 1.75, height: 1.4, radius: 1.05, tint: [0.62, 0.56, 0.52], health: 'toughHealth', speed: 'toughSpeed', damage: 'toughDamage', xp: 'toughXp' },
  { id: 'quick', name: 'Quick', width: 0.68, height: 0.9, radius: 0.45, tint: [1.2, 1.17, 1.1], health: 'quickHealth', speed: 'quickSpeed', damage: 'quickDamage', xp: 'quickXp' },
];

export const hostTypeIndex = (id: HostTypeId): number => HOST_TYPES.findIndex((t) => t.id === id);

/**
 * Damage from everyone touching a player at once: the hardest hitter counts in full, each further one adds a
 * share of it, up to a limit. One Host stings, a crowd kills.
 */
export function contactDamage(cfg: GameplayConfig, strongest: number, touching: number): number {
  return strongest * Math.min(cfg.contactCrowdMax, 1 + (touching - 1) * cfg.contactCrowdBonus);
}
