/**
 * The clock. Each row says what the horde is like at that minute; between rows it blends.
 * Edited in the Timeline table (Run Tuning panel) and saved with the rest of the gameplay config.
 */
export interface TimelineRow {
  minute: number;
  /** Most walkers alive at once. */
  alive: number;
  /** Walkers per second during a push. */
  rate: number;
  /** Seconds between two pushes. */
  breather: number;
  /** Share of the groups made of Quicks and Toughs. The rest are Hosts. */
  quick: number;
  tough: number;
  /** Most wheels at once. */
  wheels: number;
  /** Walkers only: wheels always take the same number of shots. */
  health: number;
  damage: number;
}

export const TIMELINE_COLUMNS: ReadonlyArray<{ key: keyof TimelineRow; label: string; step: number }> = [
  { key: 'minute', label: 'Minute', step: 0.5 },
  { key: 'alive', label: 'Max alive', step: 5 },
  { key: 'rate', label: 'Per second', step: 0.25 },
  { key: 'breather', label: 'Breather (s)', step: 1 },
  { key: 'quick', label: 'Quick share', step: 0.05 },
  { key: 'tough', label: 'Tough share', step: 0.05 },
  { key: 'wheels', label: 'Wheels', step: 1 },
  { key: 'health', label: 'Health ×', step: 0.1 },
  { key: 'damage', label: 'Damage ×', step: 0.05 },
];

/** Hosts alone, then Quicks, then the wheel, then Toughs. Holding on until 10 minutes; overwhelming by 12. */
export const DEFAULT_TIMELINE: TimelineRow[] = [
  { minute: 0, alive: 35, rate: 1.6, breather: 10, quick: 0, tough: 0, wheels: 0, health: 1, damage: 1 },
  { minute: 1.5, alive: 55, rate: 2.2, breather: 10, quick: 0, tough: 0, wheels: 0, health: 1, damage: 1 },
  { minute: 3, alive: 80, rate: 3, breather: 10, quick: 0.2, tough: 0, wheels: 1, health: 1, damage: 1.05 },
  { minute: 5, alive: 120, rate: 4.25, breather: 9, quick: 0.2, tough: 0, wheels: 1, health: 1, damage: 1.1 },
  { minute: 7, alive: 170, rate: 6, breather: 8, quick: 0.2, tough: 0.2, wheels: 2, health: 1, damage: 1.2 },
  { minute: 10, alive: 270, rate: 9, breather: 5, quick: 0.2, tough: 0.35, wheels: 2, health: 1.1, damage: 1.35 },
  { minute: 12, alive: 420, rate: 16, breather: 0, quick: 0.25, tough: 0.4, wheels: 2, health: 1.8, damage: 1.6 },
  { minute: 15, alive: 500, rate: 24, breather: 0, quick: 0.25, tough: 0.5, wheels: 2, health: 3, damage: 2.2 },
];

export const cloneTimeline = (rows: readonly TimelineRow[]): TimelineRow[] => rows.map((r) => ({ ...r }));

/** Writes the blend at `minute` into `out`. Rows must be in order of time. The last row holds for good. */
export function sampleTimeline(rows: readonly TimelineRow[], minute: number, out: TimelineRow): TimelineRow {
  if (rows.length === 0) return out;
  let i = 0;
  while (i < rows.length - 1 && rows[i + 1].minute <= minute) i++;
  const a = rows[i];
  const b = rows[Math.min(i + 1, rows.length - 1)];
  const span = b.minute - a.minute;
  const k = span > 0 ? Math.max(0, Math.min(1, (minute - a.minute) / span)) : 0;
  out.minute = minute;
  out.alive = Math.round(a.alive + (b.alive - a.alive) * k);
  out.rate = a.rate + (b.rate - a.rate) * k;
  out.breather = a.breather + (b.breather - a.breather) * k;
  out.quick = a.quick + (b.quick - a.quick) * k;
  out.tough = a.tough + (b.tough - a.tough) * k;
  out.wheels = a.wheels; // arrives on the minute, not a bit at a time
  out.health = a.health + (b.health - a.health) * k;
  out.damage = a.damage + (b.damage - a.damage) * k;
  return out;
}
