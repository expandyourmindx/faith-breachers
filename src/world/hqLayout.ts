/*
 * The Order's HQ, the Reliquary, as data. Everything is in the Reliquary's own space: +x to the right looking
 * at the breach, +z towards it, the breach at z = 0 and the nave behind it. The nave keeps its own hand-built
 * geometry (stairs, vault, windows); every other room, wall, door and window comes from these lists.
 */

/** The nave's lower floor, which every new room shares. */
export const HQ_FLOOR = -3.6;

export interface HqRoom {
  id: string;
  name: string;
  /** Bounds to the middle of its walls, so doorways count as part of a room. */
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  floor: number;
  /** Meters from floor to ceiling, or null under open sky. */
  ceiling: number | null;
  /** Built by hand in `reliquary.ts`: only its bounds are used here. */
  custom?: boolean;
}

export interface HqOpening {
  /** Middle of the opening, in meters from the wall's start. */
  at: number;
  width: number;
  /** Above the floor. */
  sill: number;
  height: number;
  /** Pointed top. */
  arch?: boolean;
  /** Walkable: leaves a gap in the wall's collider. */
  door?: boolean;
}

export interface HqWall {
  /** Straight along x or z, through the middle of the wall. */
  from: readonly [number, number];
  to: readonly [number, number];
  thickness: number;
  /** Top, above `HQ_FLOOR`. */
  top: number;
  openings?: readonly HqOpening[];
}

const door = (at: number, width: number, height: number, arch = true): HqOpening => ({ at, width, sill: 0, height, arch, door: true });
const pane = (at: number, width: number, sill: number, height: number): HqOpening => ({ at, width, sill, height, arch: true });

export const HQ_ROOMS: readonly HqRoom[] = [
  { id: 'nave', name: 'Breach Hall', x0: -14.5, x1: 14.5, z0: -35.3, z1: 0, floor: HQ_FLOOR, ceiling: null, custom: true },
  { id: 'muster', name: 'Muster Hall', x0: -28, x1: 28, z0: -58, z1: -34.4, floor: HQ_FLOOR, ceiling: 12 },
  { id: 'war', name: 'War Room', x0: -46, x1: -28, z0: -58, z1: -34.4, floor: HQ_FLOOR, ceiling: 8 },
  { id: 'armory', name: 'Armory', x0: 28, x1: 46, z0: -58, z1: -34.4, floor: HQ_FLOOR, ceiling: 8 },
  { id: 'cell1', name: 'Cell I', x0: -28, x1: -17, z0: -67, z1: -58, floor: HQ_FLOOR, ceiling: 5 },
  { id: 'cell2', name: 'Cell II', x0: -17, x1: -6, z0: -67, z1: -58, floor: HQ_FLOOR, ceiling: 5 },
  { id: 'cell3', name: 'Cell III', x0: 6, x1: 17, z0: -67, z1: -58, floor: HQ_FLOOR, ceiling: 5 },
  { id: 'cell4', name: 'Cell IV', x0: 17, x1: 28, z0: -67, z1: -58, floor: HQ_FLOOR, ceiling: 5 },
  { id: 'sanctumHall', name: 'Sanctum Approach', x0: -6, x1: 6, z0: -67, z1: -58, floor: HQ_FLOOR, ceiling: 9 },
  { id: 'sanctum', name: 'Sanctum', x0: -12, x1: 12, z0: -86, z1: -67, floor: HQ_FLOOR, ceiling: 20 },
  // Open battlements along the nave, out in the Order's world. Their stone is drawn by `Elsewhere`
  { id: 'terraceL', name: 'West Terrace', x0: -31, x1: -14.5, z0: -34.4, z1: -1.5, floor: HQ_FLOOR, ceiling: null },
  { id: 'terraceR', name: 'East Terrace', x0: 14.5, x1: 31, z0: -34.4, z1: -1.5, floor: HQ_FLOOR, ceiling: null },
];

const THICK = 1.2;
const LOW_TOP = 13;

export const HQ_WALLS: readonly HqWall[] = [
  // The line behind the nave: the terraces on one side, the muster hall, war room and armory on the other.
  // A door out onto each terrace
  { from: [-46, -34.4], to: [-14.5, -34.4], thickness: 1.8, top: LOW_TOP, openings: [pane(8.5, 2.4, 2.5, 4), door(24.5, 3, 4.5)] },
  { from: [-14.5, -34.4], to: [14.5, -34.4], thickness: 1.8, top: 35, openings: [door(14.5, 6, 9)] },
  { from: [14.5, -34.4], to: [46, -34.4], thickness: 1.8, top: LOW_TOP, openings: [door(7, 3, 4.5), pane(23, 2.4, 2.5, 4)] },
  // War room and armory: outer walls with windows, inner walls with a door to the muster hall
  { from: [-46, -58], to: [-46, -34.4], thickness: THICK, top: LOW_TOP, openings: [pane(5, 2.2, 2.5, 3.6), pane(11.8, 2.2, 2.5, 3.6), pane(18.6, 2.2, 2.5, 3.6)] },
  { from: [46, -58], to: [46, -34.4], thickness: THICK, top: LOW_TOP, openings: [pane(5, 2.2, 2.5, 3.6), pane(11.8, 2.2, 2.5, 3.6), pane(18.6, 2.2, 2.5, 3.6)] },
  { from: [-28, -58], to: [-28, -34.4], thickness: THICK, top: LOW_TOP, openings: [door(11.8, 3, 4.5)] },
  { from: [28, -58], to: [28, -34.4], thickness: THICK, top: LOW_TOP, openings: [door(11.8, 3, 4.5)] },
  // Behind the muster hall: windows out of the war room and armory, a door to each cell, the way to the sanctum
  {
    from: [-46, -58], to: [46, -58], thickness: THICK, top: LOW_TOP,
    openings: [pane(9, 2.2, 2.5, 3.6), door(23.5, 2.4, 3.6), door(34.5, 2.4, 3.6), door(46, 6, 7.5), door(57.5, 2.4, 3.6), door(68.5, 2.4, 3.6), pane(83, 2.2, 2.5, 3.6)],
  },
  // The cells: walls between them, and a small window out of each
  { from: [-28, -67], to: [-28, -58], thickness: THICK, top: 6 },
  { from: [-17, -67], to: [-17, -58], thickness: THICK, top: 6 },
  { from: [-6, -67], to: [-6, -58], thickness: THICK, top: 10 },
  { from: [6, -67], to: [6, -58], thickness: THICK, top: 10 },
  { from: [17, -67], to: [17, -58], thickness: THICK, top: 6 },
  { from: [28, -67], to: [28, -58], thickness: THICK, top: 6 },
  { from: [-28, -67], to: [-12, -67], thickness: THICK, top: 6, openings: [pane(5.5, 1.4, 1.6, 2.2), pane(13.5, 1.4, 1.6, 2.2)] },
  { from: [12, -67], to: [28, -67], thickness: THICK, top: 6, openings: [pane(2.5, 1.4, 1.6, 2.2), pane(10.5, 1.4, 1.6, 2.2)] },
  // The sanctum: tall and lit from both sides, a great window behind the altar
  { from: [-12, -67], to: [12, -67], thickness: THICK, top: 21, openings: [door(12, 8, 8)] },
  { from: [-12, -86], to: [-12, -67], thickness: THICK, top: 21, openings: [pane(4.5, 2.4, 3, 10), pane(9.5, 2.4, 3, 10), pane(14.5, 2.4, 3, 10)] },
  { from: [12, -86], to: [12, -67], thickness: THICK, top: 21, openings: [pane(4.5, 2.4, 3, 10), pane(9.5, 2.4, 3, 10), pane(14.5, 2.4, 3, 10)] },
  { from: [-12, -86], to: [12, -86], thickness: THICK, top: 21, openings: [pane(12, 4.5, 4, 11)] },
  // Terrace ends, so nobody walks around to the breach from outside
  { from: [-31, -1.5], to: [-14.5, -1.5], thickness: THICK, top: 5 },
  { from: [14.5, -1.5], to: [31, -1.5], thickness: THICK, top: 5 },
];

/** Parapets along the terraces' outer edge: a collider only, `Elsewhere` draws the battlements. */
export const HQ_PARAPETS: readonly HqWall[] = [
  { from: [-31, -34.4], to: [-31, -1.5], thickness: THICK, top: 1.2 },
  { from: [31, -34.4], to: [31, -1.5], thickness: THICK, top: 1.2 },
];

/**
 * Each player's cell: where they wake up, facing their relic shelf. Only the first has a shelf for now;
 * co-op fills the rest. `shelfX` is the face of the wall the shelf stands against, `shelfZ` its middle.
 */
export interface HqCell {
  room: string;
  spawnX: number;
  spawnZ: number;
  shelfX: number;
  shelfZ: number;
  /** 1 if the shelf faces +x (stands on the west wall), -1 if it faces -x. */
  shelfFacing: 1 | -1;
}

export const HQ_CELLS: readonly HqCell[] = [
  { room: 'cell1', spawnX: -21.5, spawnZ: -62.5, shelfX: -27.4, shelfZ: -62.5, shelfFacing: 1 },
];

/** The room at a point, or null. The nave is listed first, so it wins where it overlaps. */
export function hqRoomAt(x: number, z: number): HqRoom | null {
  for (const r of HQ_ROOMS) if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) return r;
  return null;
}
