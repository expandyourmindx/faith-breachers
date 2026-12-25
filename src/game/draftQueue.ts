import type { GameplayConfig } from './gameConfig';

/**
 * Level-ups whose cards have not been picked yet. Early levels come seconds apart, and stopping the game for each
 * is maddening, so after a stop the next one waits. Whatever was earned meanwhile is then picked in one go.
 * That only holds back stops the player did not ask for: `ask` opens the cards at once.
 */
export class DraftQueue {
  public pending = 0;
  /** Seconds of play until the game may stop again. */
  public wait = 0;

  constructor(private readonly cfg: GameplayConfig) {}

  public reset(): void {
    this.pending = 0;
    this.wait = 0;
  }

  /** `hurry`: every upgrade counts now, so nothing waits. */
  public tick(dt: number, hurry: boolean): void {
    this.wait = hurry ? 0 : Math.max(0, this.wait - dt);
  }

  public get ready(): boolean {
    return this.pending > 0 && this.wait <= 0;
  }

  /** The player wants to pick now. False if there is nothing to pick. */
  public ask(): boolean {
    if (this.pending === 0) return false;
    this.wait = 0;
    return true;
  }

  /** The game goes on after a stop. */
  public resumed(): void {
    this.wait = this.cfg.draftGapSec;
  }
}
