// Network plumbing constants. Not tuning values.
export const SNAPSHOT_RATE = 15; // snapshots per second sent to clients
export const INTERP_DELAY_SNAPSHOTS = 2; // render this many snapshot intervals behind the latest
export const MAX_TICKS_PER_FRAME = 5; // drop sim backlog beyond this (e.g. after a hidden tab)
