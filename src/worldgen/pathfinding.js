import { clamp01, hypot2 } from './math.js';

const SQRT2 = 1.4142135623730951;
const DIRS = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, SQRT2],
  [1, -1, SQRT2],
  [-1, 1, SQRT2],
  [-1, -1, SQRT2],
];

function worldToCell(geo, x, z) {
  const { worldSize, gridResolution: res } = geo;
  const half = worldSize * 0.5;
  const gx = clamp01((x + half) / worldSize) * res;
  const gz = clamp01((z + half) / worldSize) * res;
  const ix = Math.min(res - 1, Math.max(1, Math.floor(gx + 0.5)));
  const iz = Math.min(res - 1, Math.max(1, Math.floor(gz + 0.5)));
  return [ix, iz];
}

function cellToWorld(geo, ix, iz) {
  const { worldSize, gridResolution: res } = geo;
  const half = worldSize * 0.5;
  const cellSize = worldSize / res;
  return {
    x: -half + ix * cellSize,
    z: -half + iz * cellSize,
  };
}

// Deterministic A* on the terrain walkability grid.
// Ties in f-cost break by cell index so every machine produces identical paths.
export function findAStarPath({
  geo,
  startX,
  startZ,
  goalX,
  goalZ,
  maxSlopeTan,
  moveSpeed = 6,
  waterSpeedMultiplier = 0.5,
  maxExpansions = 40000,
}) {
  const { gridResolution: res, worldSize, heights, slopes, lakeMask, riverMask } = geo;
  const stride = res + 1;
  const total = stride * stride;
  const cellSize = worldSize / res;

  const [sx, sz] = worldToCell(geo, startX, startZ);
  const [gx, gz] = worldToCell(geo, goalX, goalZ);
  const startIdx = sz * stride + sx;
  const goalIdx = gz * stride + gx;

  if (startIdx === goalIdx) {
    return {
      reachable: true,
      points: [{ x: startX, z: startZ }, { x: goalX, z: goalZ }],
      length: hypot2(goalX - startX, goalZ - startZ),
      travelTimeSec: hypot2(goalX - startX, goalZ - startZ) / Math.max(0.1, moveSpeed),
      expansions: 0,
    };
  }

  const gScore = new Float32Array(total);
  const fScore = new Float32Array(total);
  const cameFrom = new Int32Array(total);
  const state = new Uint8Array(total); // 0 = unvisited, 1 = open, 2 = closed
  gScore.fill(1e30);
  fScore.fill(1e30);
  cameFrom.fill(-1);

  const heap = new Int32Array(total);
  let heapSize = 0;

  function less(aIdx, bIdx) {
    const df = fScore[aIdx] - fScore[bIdx];
    if (df < -1e-6) return true;
    if (df > 1e-6) return false;
    return aIdx < bIdx;
  }

  function push(idx) {
    let i = heapSize++;
    heap[i] = idx;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (less(heap[i], heap[p])) {
        const tmp = heap[i];
        heap[i] = heap[p];
        heap[p] = tmp;
        i = p;
      } else {
        break;
      }
    }
  }

  function pop() {
    const top = heap[0];
    heapSize--;
    if (heapSize > 0) {
      heap[0] = heap[heapSize];
      let i = 0;
      while (true) {
        let best = i;
        const l = (i << 1) + 1;
        const r = l + 1;
        if (l < heapSize && less(heap[l], heap[best])) best = l;
        if (r < heapSize && less(heap[r], heap[best])) best = r;
        if (best === i) break;
        const tmp = heap[i];
        heap[i] = heap[best];
        heap[best] = tmp;
        i = best;
      }
    }
    return top;
  }

  function octile(ix, iz) {
    const dx = Math.abs(gx - ix);
    const dz = Math.abs(gz - iz);
    const mn = dx < dz ? dx : dz;
    const mx = dx > dz ? dx : dz;
    return (mx + (SQRT2 - 1) * mn) * cellSize;
  }

  gScore[startIdx] = 0;
  fScore[startIdx] = octile(sx, sz);
  state[startIdx] = 1;
  push(startIdx);

  const waterMult = Math.max(0.1, waterSpeedMultiplier);
  let expansions = 0;
  let found = false;

  while (heapSize > 0 && expansions < maxExpansions) {
    const cur = pop();
    if (state[cur] === 2) continue;
    if (cur === goalIdx) {
      found = true;
      break;
    }
    state[cur] = 2;
    expansions++;

    const cx = cur % stride;
    const cz = (cur - cx) / stride;
    const ch = heights[cur];

    for (let d = 0; d < 8; d++) {
      const nx = cx + DIRS[d][0];
      const nz = cz + DIRS[d][1];
      if (nx < 1 || nx >= res || nz < 1 || nz >= res) continue;
      const nIdx = nz * stride + nx;
      if (state[nIdx] === 2) continue;

      const stepDist = DIRS[d][2] * cellSize;
      const edgeSlope = Math.abs(heights[nIdx] - ch) / stepDist;
      const cellSlope = slopes ? slopes[nIdx] : edgeSlope;
      const allowEndpoint = nIdx === goalIdx || cur === startIdx;
      const slopeLimit = allowEndpoint ? maxSlopeTan * 1.2 : maxSlopeTan;
      if (edgeSlope > slopeLimit || (!allowEndpoint && cellSlope > maxSlopeTan * 1.15)) continue;

      const inWater = lakeMask[nIdx] === 1 || riverMask[nIdx] === 1;
      const stepCost = inWater ? stepDist / waterMult : stepDist;
      const tentativeG = gScore[cur] + stepCost;

      if (tentativeG < gScore[nIdx]) {
        cameFrom[nIdx] = cur;
        gScore[nIdx] = tentativeG;
        fScore[nIdx] = tentativeG + octile(nx, nz);
        state[nIdx] = 1;
        push(nIdx);
      }
    }
  }

  if (!found) {
    return {
      reachable: false,
      points: [],
      length: Infinity,
      travelTimeSec: Infinity,
      expansions,
    };
  }

  const rev = [];
  let cur = goalIdx;
  while (cur !== -1) {
    const ix = cur % stride;
    const iz = (cur - ix) / stride;
    rev.push(cellToWorld(geo, ix, iz));
    if (cur === startIdx) break;
    cur = cameFrom[cur];
  }
  rev.reverse();
  if (rev.length > 0) {
    rev[0] = { x: startX, z: startZ };
    rev[rev.length - 1] = { x: goalX, z: goalZ };
  }

  let length = 0;
  let travelTimeSec = 0;
  const spd = Math.max(0.1, moveSpeed);
  for (let i = 1; i < rev.length; i++) {
    const a = rev[i - 1];
    const b = rev[i];
    const segLen = hypot2(b.x - a.x, b.z - a.z);
    length += segLen;
    const midX = (a.x + b.x) * 0.5;
    const midZ = (a.z + b.z) * 0.5;
    const inW = geo.isWater(midX, midZ);
    travelTimeSec += segLen / (spd * (inW ? waterMult : 1));
  }

  return {
    reachable: true,
    points: rev,
    length,
    travelTimeSec,
    expansions,
  };
}

// Measures narrow walkable corridors along a path to identify tactical chokepoints.
export function detectChokepoints({ geo, points, maxSlopeTan }) {
  if (!points || points.length < 6) return [];
  const { gridResolution: res, worldSize, slopes, lakeMask, riverMask } = geo;
  const stride = res + 1;
  const half = worldSize * 0.5;
  const cellSize = worldSize / res;

  function isWalkableAt(wx, wz) {
    if (wx <= -half + cellSize || wx >= half - cellSize || wz <= -half + cellSize || wz >= half - cellSize) {
      return false;
    }
    const [ix, iz] = worldToCell(geo, wx, wz);
    const idx = iz * stride + ix;
    if (lakeMask[idx] === 1 || riverMask[idx] === 1) return false;
    return (slopes ? slopes[idx] : 0) <= maxSlopeTan;
  }

  const startPt = points[0];
  const endPt = points[points.length - 1];
  const candidates = [];

  for (let i = 2; i < points.length - 2; i += 2) {
    const p = points[i];
    if (hypot2(p.x - startPt.x, p.z - startPt.z) < 22) continue;
    if (hypot2(p.x - endPt.x, p.z - endPt.z) < 22) continue;

    const prev = points[i - 2];
    const next = points[i + 2];
    const tx = next.x - prev.x;
    const tz = next.z - prev.z;
    const tLen = hypot2(tx, tz);
    if (tLen < 1e-4) continue;
    const nx = -tz / tLen;
    const nz = tx / tLen;

    let leftW = 0;
    for (let s = cellSize; s <= 44; s += cellSize) {
      if (!isWalkableAt(p.x + nx * s, p.z + nz * s)) break;
      leftW = s;
    }
    let rightW = 0;
    for (let s = cellSize; s <= 44; s += cellSize) {
      if (!isWalkableAt(p.x - nx * s, p.z - nz * s)) break;
      rightW = s;
    }

    const width = leftW + rightW;
    if (width <= 34) {
      candidates.push({ x: p.x, z: p.z, width });
    }
  }

  // Keep well-spaced local minima.
  candidates.sort((a, b) => a.width - b.width);
  const chosen = [];
  for (const c of candidates) {
    let tooClose = false;
    for (const k of chosen) {
      if (hypot2(c.x - k.x, c.z - k.z) < 28) {
        tooClose = true;
        break;
      }
    }
    if (!tooClose) {
      chosen.push(c);
      if (chosen.length >= 4) break;
    }
  }
  return chosen;
}

// Heightmap raycast between eye point A and target point B.
export function hasLineOfSight({ geo, ax, ay, az, bx, by, bz, clearance = 0.15 }) {
  const dist = hypot2(bx - ax, bz - az);
  if (dist < 1e-4) return true;
  const stepDist = (geo.worldSize / geo.gridResolution) * 0.5;
  const steps = Math.max(4, Math.floor(dist / stepDist));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const x = ax + (bx - ax) * t;
    const z = az + (bz - az) * t;
    const rayY = ay + (by - ay) * t;
    if (geo.heightAt(x, z) > rayY + clearance) {
      return false;
    }
  }
  return true;
}
