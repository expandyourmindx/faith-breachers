import type { GameplayConfig } from './gameConfig';

export type TitleId = 'cross' | 'charge' | 'exit';

export interface TitleDef {
  /** One entry per line. All lines are set to the same width, so a longer line gets smaller letters. */
  lines: string[];
  /** Used instead where `lines` would not fit between the walls. */
  narrow?: string[];
  /** Height of the first line's letters, and how far away it stands, both in meters. */
  sizeKey: keyof GameplayConfig;
  distKey: keyof GameplayConfig;
}

/** Every line of text that stands in the world. Sizes and times are sliders: Run Tuning panel, World Titles. */
export const TITLES: Record<TitleId, TitleDef> = {
  // Leaving the breach, under the Obelisk
  cross: { lines: ['EXTRACT WITH THE RELIC'], narrow: ['EXTRACT WITH', 'THE RELIC'], sizeKey: 'titleCrossSize', distKey: 'titleCrossDist' },
  // Walking up to the awake Obelisk
  charge: { lines: ['CHARGE THE RELIC', 'SUMMON THE HORDE OF GOD'], sizeKey: 'titleChargeSize', distKey: 'titleChargeDist' },
  // The relic is in hand: toward the exit
  exit: { lines: ['GET OUT'], sizeKey: 'titleExitSize', distKey: 'titleExitDist' },
};
export const TITLE_IDS = Object.keys(TITLES) as TitleId[];
