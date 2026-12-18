import { readNum } from '../configUtil.js';
import { clamp01, hypot2 } from '../math.js';

// Min-heap of grid cell indices keyed by a Float32Array elevation.
class MinHeap {
  constructor(maxSize, keys) {
    this.data = new Int32Array(maxSize);
    this.keys = keys;
    this.size = 0;
  }
  push(idx) {
    let i = this.size++;
    this.data[i] = idx;
    const k = this.keys[idx];
    while (i > 0) {
      const p = (i - 1) >> 1;
      const pv = this.data[p];
      if (this.keys[pv] <= k) break;
      this.data[i] = pv;
      i = p;
    }
    this.data[i] = idx;
  }
  pop() {
    const top = this.data[0];
    const last = this.data[--this.size];
    if (this.size > 0) {
      const k = this.keys[last];
      let i = 0;
      const half = this.size >> 1;
      while (i < half) {
        let c = (i << 1) + 1;
        let cv = this.data[c];
        const r = c + 1;
        if (r < this.size && this.keys[this.data[r]] < this.keys[cv]) {
          c = r;
          cv = this.data[r];
        }
        if (k <= this.keys[cv]) break;
        this.data[i] = cv;
        i = c;
      }
      this.data[i] = last;
    }
    return top;
  }
}

export function solveDrainageAndWater({ config, uplift }) {
  const { heights, worldSize, res, cellSize, topology } = uplift;
  const stride = res + 1;
  const total = heights.length;
  const half = worldSize * 0.5;

  const minLakeCells = Math.round(readNum(config, 'world.geology.water.minLakeCells', 36));
  const breachMaxDepth = readNum(config, 'world.geology.water.breachMaxDepth', 2.4);
  let riverThreshold = Math.round(readNum(config, 'world.geology.water.riverFlowThreshold', 180));
  const waterfallMinDrop = readNum(config, 'world.geology.water.waterfallMinDrop', 2.4);
  const maxWaterfalls = Math.round(readNum(config, 'world.geology.water.maxWaterfalls', 3));

  const isMire = topology === 'flooded_arc_mire';
  const budgetMin = readNum(
    config,
    `biomes.${topology}.geology.waterBudgetMin`,
    readNum(
      config,
      isMire ? 'world.geology.water.mireBudgetMin' : 'world.geology.water.defaultBudgetMin',
      isMire ? 0.24 : 0.03
    )
  );
  const budgetMax = readNum(
    config,
    `biomes.${topology}.geology.waterBudgetMax`,
    readNum(
      config,
      isMire ? 'world.geology.water.mireBudgetMax' : 'world.geology.water.defaultBudgetMax',
      isMire ? 0.38 : 0.08
    )
  );

  const filled = new Float32Array(heights);
  const visited = new Uint8Array(total);
  const parent = new Int32Array(total).fill(-1);
  const heap = new MinHeap(total, filled);

  for (let i = 0; i < total; i++) {
    const ix = i % stride;
    const iz = (i - ix) / stride;
    if (ix === 0 || ix === res || iz === 0 || iz === res) {
      visited[i] = 1;
      heap.push(i);
    }
  }

  const nOff = [-1, 1, -stride, stride, -stride - 1, -stride + 1, stride - 1, stride + 1];
  const nDist = [1, 1, 1, 1, 1.41421356, 1.41421356, 1.41421356, 1.41421356];

  while (heap.size > 0) {
    const cur = heap.pop();
    const curH = filled[cur];
    const cx = cur % stride;
    const cz = (cur - cx) / stride;
    for (let k = 0; k < 8; k++) {
      const ni = cur + nOff[k];
      if (ni < 0 || ni >= total || visited[ni]) continue;
      const nx = ni % stride;
      const nz = (ni - nx) / stride;
      if (Math.abs(nx - cx) > 1 || Math.abs(nz - cz) > 1) continue;
      visited[ni] = 1;
      parent[ni] = cur;
      if (filled[ni] < curH) {
        filled[ni] = curH;
      }
      heap.push(ni);
    }
  }

  // Group flooded cells into candidate depressions; breach small ones instead of filling.
  const depId = new Int32Array(total).fill(-1);
  const lakesRaw = [];
  const bfsQueue = new Int32Array(total);

  for (let i = 0; i < total; i++) {
    if (filled[i] <= heights[i] + 0.02 || depId[i] !== -1) continue;
    let qHead = 0;
    let qTail = 0;
    bfsQueue[qTail++] = i;
    depId[i] = lakesRaw.length;
    const cells = [];
    let maxDepth = 0;
    let volume = 0;
    let spillLevel = filled[i];
    let minX = res;
    let maxX = 0;
    let minZ = res;
    let maxZ = 0;

    while (qHead < qTail) {
      const c = bfsQueue[qHead++];
      cells.push(c);
      const d = filled[c] - heights[c];
      if (d > maxDepth) maxDepth = d;
      volume += d * cellSize * cellSize;
      if (filled[c] < spillLevel) spillLevel = filled[c];
      const cx = c % stride;
      const cz = (c - cx) / stride;
      if (cx < minX) minX = cx;
      if (cx > maxX) maxX = cx;
      if (cz < minZ) minZ = cz;
      if (cz > maxZ) maxZ = cz;

      for (let k = 0; k < 4; k++) {
        const ni = c + nOff[k];
        if (ni < 0 || ni >= total || depId[ni] !== -1) continue;
        if (filled[ni] > heights[ni] + 0.02) {
          depId[ni] = lakesRaw.length;
          bfsQueue[qTail++] = ni;
        }
      }
    }

    if (cells.length < minLakeCells && maxDepth < breachMaxDepth) {
      // Breach small depression along its lowest outlet path.
      for (const c of cells) {
        let p = parent[c];
        let guard = 0;
        while (p !== -1 && guard++ < 16) {
          if (heights[p] > heights[c]) {
            heights[p] = heights[c] - 0.02;
          }
          p = parent[p];
        }
        filled[c] = heights[c];
      }
    } else {
      lakesRaw.push({
        cells,
        volume,
        waterLevel: spillLevel,
        minX,
        maxX,
        minZ,
        maxZ,
      });
    }
  }

  lakesRaw.sort((a, b) => b.volume - a.volume);

  // D8 flow direction & accumulation on post-breach surface.
  const flowDown = new Int32Array(total).fill(-1);
  const order = new Int32Array(total);
  for (let i = 0; i < total; i++) order[i] = i;
  order.sort((a, b) => filled[b] - filled[a]);

  for (let i = 0; i < total; i++) {
    const cx = i % stride;
    const cz = (i - cx) / stride;
    if (cx === 0 || cx === res || cz === 0 || cz === res) continue;
    let bestSlope = 0;
    let bestN = -1;
    const h = filled[i];
    for (let k = 0; k < 8; k++) {
      const ni = i + nOff[k];
      const slope = (h - filled[ni]) / nDist[k];
      if (slope > bestSlope) {
        bestSlope = slope;
        bestN = ni;
      }
    }
    if (bestN === -1 && parent[i] !== -1 && filled[parent[i]] <= h) {
      bestN = parent[i];
    }
    flowDown[i] = bestN;
  }

  const flowAcc = new Float32Array(total);
  flowAcc.fill(1);
  for (let k = 0; k < total; k++) {
    const i = order[k];
    const down = flowDown[i];
    if (down !== -1) flowAcc[down] += flowAcc[i];
  }

  // Enforce water budget [budgetMin, budgetMax].
  const lakeMask = new Uint8Array(total);
  const activeLakes = [];

  function rebuildLakeMask() {
    lakeMask.fill(0);
    for (let li = 0; li < activeLakes.length; li++) {
      const lk = activeLakes[li];
      for (const c of lk.cells) {
        if (heights[c] < lk.waterLevel) lakeMask[c] = 1;
      }
    }
  }

  for (const lk of lakesRaw) {
    activeLakes.push(lk);
  }
  rebuildLakeMask();

  // For Flooded Arc-Mire, also establish a global basin water table if lakes alone are below budgetMin.
  let globalWaterTable = -1e9;
  if (isMire) {
    const sortedH = Float32Array.from(heights).sort();
    const targetIdx = Math.floor(clamp01((budgetMin + budgetMax) * 0.5) * (sortedH.length - 1));
    globalWaterTable = sortedH[targetIdx];
    for (let i = 0; i < total; i++) {
      if (heights[i] < globalWaterTable) lakeMask[i] = 1;
    }
  }

  const riverMask = new Uint8Array(total);
  function computeWaterCounts() {
    riverMask.fill(0);
    let lakes = 0;
    let rivers = 0;
    for (let i = 0; i < total; i++) {
      if (lakeMask[i]) {
        lakes++;
      } else if (flowAcc[i] >= riverThreshold) {
        riverMask[i] = 1;
        rivers++;
      }
    }
    return { lakes, rivers, totalWater: lakes + rivers };
  }

  let counts = computeWaterCounts();
  // Trim excess lakes if over budgetMax.
  while (counts.totalWater / total > budgetMax && activeLakes.length > 1) {
    activeLakes.pop();
    rebuildLakeMask();
    if (isMire && globalWaterTable > -1e8) {
      for (let i = 0; i < total; i++) {
        if (heights[i] < globalWaterTable) lakeMask[i] = 1;
      }
    }
    counts = computeWaterCounts();
  }

  // If still over budgetMax, lower water levels (binary-like step) or drop lake / raise riverThreshold.
  let guard = 0;
  while (counts.totalWater / total > budgetMax && guard++ < 40) {
    if (isMire && globalWaterTable > -1e8) {
      globalWaterTable -= 0.8;
      lakeMask.fill(0);
      for (let i = 0; i < total; i++) {
        if (heights[i] < globalWaterTable) lakeMask[i] = 1;
      }
    } else if (activeLakes.length > 0) {
      activeLakes[0].waterLevel -= 1.2;
      rebuildLakeMask();
      let anyCell = false;
      for (const c of activeLakes[0].cells) {
        if (lakeMask[c]) {
          anyCell = true;
          break;
        }
      }
      if (!anyCell) activeLakes.shift();
    } else {
      riverThreshold = Math.round(riverThreshold * 1.25);
    }
    counts = computeWaterCounts();
  }

  // If below budgetMin on standard topologies, gently expand top lake or add lowest basin.
  guard = 0;
  while (counts.totalWater / total < budgetMin && guard++ < 24) {
    if (activeLakes.length > 0) {
      const top = activeLakes[0];
      top.waterLevel += 0.35;
      // Flood any neighbors below new waterLevel within bounding expansion.
      const extra = [];
      for (const c of top.cells) {
        for (let k = 0; k < 4; k++) {
          const ni = c + nOff[k];
          if (ni >= 0 && ni < total && !lakeMask[ni] && heights[ni] < top.waterLevel) {
            lakeMask[ni] = 1;
            extra.push(ni);
          }
        }
      }
      for (const e of extra) top.cells.push(e);
    } else {
      // Create a valley lake around the lowest interior point.
      let minIdx = stride + 1;
      for (let i = stride + 1; i < total - stride - 1; i++) {
        if (heights[i] < heights[minIdx]) minIdx = i;
      }
      const lx = minIdx % stride;
      const lz = (minIdx - lx) / stride;
      activeLakes.push({
        cells: [minIdx],
        volume: 1,
        waterLevel: heights[minIdx] + 1.0,
        minX: lx,
        maxX: lx,
        minZ: lz,
        maxZ: lz,
      });
      rebuildLakeMask();
    }
    counts = computeWaterCounts();
  }

  // Build smooth lake descriptors (bounding quad + waterLevel).
  const lakes = [];
  if (isMire && globalWaterTable > -1e8) {
    lakes.push({
      id: 1,
      waterLevel: globalWaterTable,
      minX: -half,
      maxX: half,
      minZ: -half,
      maxZ: half,
      cellCount: counts.lakes,
      isWaterTable: true,
    });
  } else {
    for (let li = 0; li < activeLakes.length; li++) {
      const lk = activeLakes[li];
      let minX = res;
      let maxX = 0;
      let minZ = res;
      let maxZ = 0;
      let actualCount = 0;
      for (const c of lk.cells) {
        if (!lakeMask[c]) continue;
        actualCount++;
        const cx = c % stride;
        const cz = (c - cx) / stride;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cz < minZ) minZ = cz;
        if (cz > maxZ) maxZ = cz;
      }
      if (actualCount === 0) continue;
      lakes.push({
        id: lakes.length + 1,
        waterLevel: lk.waterLevel,
        minX: -half + Math.max(0, minX - 1) * cellSize,
        maxX: -half + Math.min(res, maxX + 1) * cellSize,
        minZ: -half + Math.max(0, minZ - 1) * cellSize,
        maxZ: -half + Math.min(res, maxZ + 1) * cellSize,
        cellCount: actualCount,
        isWaterTable: false,
      });
    }
  }

  // Trace continuous river polylines for smooth ribbon rendering & length metrics.
  const riverVisited = new Uint8Array(total);
  const rivers = [];
  const riverHeads = [];
  for (let i = 0; i < total; i++) {
    if (!riverMask[i]) continue;
    // Check if any upstream neighbor is also a river.
    let hasUpstreamRiver = false;
    for (let k = 0; k < 8; k++) {
      const ni = i + nOff[k];
      if (ni >= 0 && ni < total && riverMask[ni] && flowDown[ni] === i) {
        hasUpstreamRiver = true;
        break;
      }
    }
    if (!hasUpstreamRiver) riverHeads.push(i);
  }

  for (const head of riverHeads) {
    const pts = [];
    let cur = head;
    let length = 0;
    let steps = 0;
    while (cur !== -1 && riverMask[cur] && !riverVisited[cur] && steps++ < total) {
      riverVisited[cur] = 1;
      const cx = cur % stride;
      const cz = (cur - cx) / stride;
      const wx = -half + cx * cellSize;
      const wz = -half + cz * cellSize;
      const wy = heights[cur];
      if (pts.length > 0) {
        const prev = pts[pts.length - 1];
        length += hypot2(wx - prev.x, wz - prev.z);
      }
      pts.push({ x: wx, y: wy, z: wz, flow: flowAcc[cur] });
      const next = flowDown[cur];
      if (next !== -1 && riverVisited[next]) {
        const nx = next % stride;
        const nz = (next - nx) / stride;
        const nwx = -half + nx * cellSize;
        const nwz = -half + nz * cellSize;
        length += hypot2(nwx - wx, nwz - wz);
        pts.push({ x: nwx, y: heights[next], z: nwz, flow: flowAcc[next] });
        break;
      }
      cur = next;
    }
    if (pts.length >= 3) {
      rivers.push({ points: pts, length });
    }
  }

  // Stage 7: Waterfalls (only on real rivers, merged per drop, max 1-3 per map).
  const wfCandidates = [];
  const wfSeen = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    if (!riverMask[i] || wfSeen[i]) continue;
    const down = flowDown[i];
    if (down === -1) continue;
    const drop = heights[i] - heights[down];
    if (drop < waterfallMinDrop) continue;

    // Merge contiguous steep cells along the same river drop.
    let top = i;
    let bot = down;
    wfSeen[i] = 1;
    let guard = 0;
    while (flowDown[bot] !== -1 && riverMask[bot] && guard++ < 8) {
      const next = flowDown[bot];
      if (heights[bot] - heights[next] >= waterfallMinDrop * 0.6) {
        wfSeen[bot] = 1;
        bot = next;
      } else {
        break;
      }
    }
    const tx = -half + (top % stride) * cellSize;
    const tz = -half + Math.floor(top / stride) * cellSize;
    const bx = -half + (bot % stride) * cellSize;
    const bz = -half + Math.floor(bot / stride) * cellSize;
    const totalDrop = heights[top] - heights[bot];
    wfCandidates.push({
      x: (tx + bx) * 0.5,
      z: (tz + bz) * 0.5,
      yTop: heights[top],
      yBottom: heights[bot],
      drop: totalDrop,
      dirX: bx - tx,
      dirZ: bz - tz,
    });
  }

  wfCandidates.sort((a, b) => b.drop - a.drop);
  const waterfalls = [];
  for (const wf of wfCandidates) {
    if (waterfalls.length >= maxWaterfalls) break;
    const tooClose = waterfalls.some((w) => hypot2(w.x - wf.x, w.z - wf.z) < 35);
    if (!tooClose) waterfalls.push(wf);
  }

  return {
    lakeMask,
    riverMask,
    flowAcc,
    lakes,
    rivers,
    waterfalls,
    lakePct: counts.lakes / total,
    riverPct: counts.rivers / total,
    waterPct: counts.totalWater / total,
  };
}
