const MODES = ['off', 'materials', 'topology', 'sites', 'routes', 'battle', 'hardness', 'water', 'erosion', 'deposition', 'wetness'];
const SIZE = 220;

const MAT_RGB = [
  [124, 110, 96],  // bedrock
  [93, 85, 77],    // scree
  [125, 96, 69],   // sediment
  [118, 113, 104], // gravel
  [203, 176, 122], // sand
  [59, 49, 38],    // mud
  [96, 100, 67],   // soil
];

function colorFor(mode, world, idx) {
  const h = world.heights[idx];
  const isLake = world.lakeMask?.[idx] === 1;
  const isRiver = world.riverMask?.[idx] === 1;

  if (mode === 'materials') {
    if (isLake) return [24, 92, 168];
    if (isRiver) return [56, 178, 224];
    const mw = world.materialWeights;
    if (!mw) return [96, 100, 67];
    const base = idx * 7;
    let r = 0;
    let g = 0;
    let b = 0;
    for (let m = 0; m < 7; m++) {
      const w = mw[base + m];
      r += MAT_RGB[m][0] * w;
      g += MAT_RGB[m][1] * w;
      b += MAT_RGB[m][2] * w;
    }
    return [Math.round(r), Math.round(g), Math.round(b)];
  }
  if (mode === 'erosion') {
    const v = Math.min(255, Math.round((world.eroded?.[idx] ?? 0) * 260));
    return [v, Math.round(v * 0.35), 25];
  }
  if (mode === 'deposition') {
    const d = (world.deposited?.[idx] ?? 0) + (world.talus?.[idx] ?? 0) * 0.5;
    const v = Math.min(255, Math.round(d * 280));
    return [Math.round(v * 0.9), Math.round(v * 0.72), 30];
  }
  if (mode === 'wetness') {
    if (isLake || isRiver) return [32, 140, 220];
    const f = Math.min(1, Math.sqrt((world.flowAcc?.[idx] ?? 1) / 220));
    const v = Math.round(f * 255);
    return [25, Math.round(v * 0.75), v];
  }
  if (mode === 'water') {
    if (isLake) return [24, 96, 175];
    if (isRiver) return [56, 178, 224];
    return [45, 52, 48];
  }
  if (mode === 'hardness') {
    const v = Math.round((world.hardness?.[idx] ?? 0.5) * 255);
    return [Math.round(v * 0.85), Math.round(v * 0.85), v];
  }
  // topology
  if (isLake) return [24, 88, 148];
  if (isRiver) return [52, 160, 210];
  const t = Math.min(1, Math.max(0, (h + 20) / 80));
  const c = Math.round(45 + t * 185);
  return [c, Math.round(c * 0.94), Math.round(c * 0.84)];
}

export function createDebugMap() {
  const wrap = document.createElement('div');
  wrap.style.cssText =
    'position:fixed;bottom:10px;left:10px;z-index:10;display:none;' +
    'background:rgba(0,0,0,0.78);border:1px solid #4b5563;border-radius:4px;padding:6px;pointer-events:none;';

  const title = document.createElement('div');
  title.style.cssText = 'font:11px monospace;color:#e5e7eb;margin-bottom:4px;';
  const row = document.createElement('div');
  row.style.cssText = 'display:flex;gap:8px;align-items:flex-start;';
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  canvas.style.display = 'block';
  const legend = document.createElement('div');
  legend.style.cssText =
    'font:10px/1.4 monospace;color:#d1d5db;min-width:175px;white-space:pre;';
  row.append(canvas, legend);
  wrap.append(title, row);
  document.body.appendChild(wrap);

  const ctx = canvas.getContext('2d');
  let modeIdx = 0;
  let cachedWorld = null;
  let cachedMode = null;
  let offscreen = null;

  function renderBackground(world, mode) {
    const res = world.gridResolution;
    if (!offscreen) {
      offscreen = document.createElement('canvas');
    }
    offscreen.width = res + 1;
    offscreen.height = res + 1;
    const octx = offscreen.getContext('2d');
    const img = octx.createImageData(res + 1, res + 1);
    for (let iz = 0; iz <= res; iz++) {
      for (let ix = 0; ix <= res; ix++) {
        const idx = iz * (res + 1) + ix;
        const [r, g, b] = colorFor(mode, world, idx);
        const p = idx * 4;
        img.data[p] = r;
        img.data[p + 1] = g;
        img.data[p + 2] = b;
        img.data[p + 3] = 255;
      }
    }
    octx.putImageData(img, 0, 0);
    cachedWorld = world;
    cachedMode = mode;
  }

  function toPx(world, x, z) {
    const half = world.worldSize * 0.5;
    return [((x + half) / world.worldSize) * SIZE, ((z + half) / world.worldSize) * SIZE];
  }

  return {
    get mode() {
      return MODES[modeIdx];
    },
    cycleMode() {
      modeIdx = (modeIdx + 1) % MODES.length;
      wrap.style.display = MODES[modeIdx] === 'off' ? 'none' : 'block';
      return MODES[modeIdx];
    },
    draw(world, playerPos) {
      const mode = MODES[modeIdx];
      if (mode === 'off' || !world) return;
      if (cachedWorld !== world || cachedMode !== mode) {
        renderBackground(world, mode);
      }

      title.textContent = `map: ${mode} (${world.topology})`;
      legend.innerHTML =
        `<span style="color:#fde047">●</span> Obelisk\n` +
        `<span style="color:#38bdf8">●↗</span> Entry Portal & facing\n` +
        `<span style="color:#fb923c">● Ns</span> Exit Portal & dash time\n` +
        `<span style="color:#e879f9">■</span> POI Landmark\n` +
        `<span style="color:#d6b37c">━</span> A* Routes & POI trails\n` +
        `<span style="color:#f87171">┄</span> Battlefront line\n` +
        `<span style="color:#fb7185">×</span> Chokepoint\n` +
        `<span style="color:#ffffff">○</span> Playable ring (${world.playableRadius}u)\n` +
        `<span style="color:#facc15">○</span> Gas wave bands` +
        (mode === 'sites'
          ? `\n<span style="color:#4ade80">●.XX</span> Site cand (>=bar)\n` +
            `<span style="color:#f87171">●.XX</span> Site cand (<bar)\n` +
            `<span style="color:#93c5fd">■.XX</span> Spawn cand (LOS)`
          : mode === 'battle'
            ? `\n<span style="color:#38bdf8">■</span> Defender side / <span style="color:#f87171">■</span> Attacker\n` +
              `<span style="color:#ef4444">━</span> Front / <span style="color:#fca5a5">━</span> Support & comm\n` +
              `<span style="color:#fb923c">━</span> Jump-off / <span style="color:#fbbf24">┄</span> Attack axes\n` +
              `<span style="color:#4ade80">●H</span> Held / <span style="color:#f43f5e">●B</span> Broke sector\n` +
              `<span style="color:#facc15">▲</span> Artillery / <span style="color:#22d3ee">●</span> Vignette`
            : '');
      ctx.drawImage(offscreen, 0, 0, SIZE, SIZE);

      // Playable boundary ring & gas bands (centered on Obelisk)
      if (world.playableRadius) {
        const ctr = world.playableCenter ?? world.obelisk?.pos ?? { x: 0, z: 0 };
        const [cx, cz] = toPx(world, ctr.x, ctr.z);
        const rPx = (world.playableRadius / world.worldSize) * SIZE;
        ctx.save();
        ctx.strokeStyle = 'rgba(255,255,255,0.75)';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.arc(cx, cz, rPx, 0, Math.PI * 2);
        ctx.stroke();

        if (world.gasBands?.bands?.length) {
          ctx.strokeStyle = 'rgba(250,204,21,0.45)';
          ctx.lineWidth = 1;
          ctx.setLineDash([2, 3]);
          for (const b of world.gasBands.bands) {
            if (b.rInner > 0) {
              const bPx = (b.rInner / world.worldSize) * SIZE;
              ctx.beginPath();
              ctx.arc(cx, cz, bPx, 0, Math.PI * 2);
              ctx.stroke();
            }
          }
        }
        ctx.restore();
      }

      // Candidate Obelisk sites and spawn candidates (in 'sites' mode)
      if (mode === 'sites') {
        ctx.save();
        ctx.font = '8px monospace';
        for (const c of world.siteCandidates ?? []) {
          const [sx, sz] = toPx(world, c.x, c.z);
          ctx.fillStyle = c.chosen ? '#facc15' : c.score >= 0.55 ? '#4ade80' : '#f87171';
          ctx.beginPath();
          ctx.arc(sx, sz, c.chosen ? 4 : 2.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#e5e7eb';
          ctx.fillText(c.score.toFixed(2).slice(1), sx + 3, sz - 2);
        }
        for (const s of world.spawnCandidates ?? []) {
          const [sx, sz] = toPx(world, s.x, s.z);
          ctx.fillStyle = s.chosen ? '#38bdf8' : s.obeliskVisible ? '#93c5fd' : '#64748b';
          ctx.fillRect(sx - 2, sz - 2, 4, 4);
          if (s.chosen || s.obeliskVisible) {
            ctx.fillStyle = '#bae6fd';
            ctx.fillText(s.viewScore.toFixed(2).slice(1), sx + 3, sz + 7);
          }
        }
        ctx.restore();
      }

      // Chokepoints along main route
      if (world.routes?.spawnToObelisk?.chokepoints?.length) {
        ctx.save();
        ctx.strokeStyle = '#fb7185';
        ctx.lineWidth = 1.5;
        for (const cp of world.routes.spawnToObelisk.chokepoints) {
          const [cx, cz] = toPx(world, cp.x, cp.z);
          ctx.beginPath();
          ctx.moveTo(cx - 3, cz - 3);
          ctx.lineTo(cx + 3, cz + 3);
          ctx.moveTo(cx + 3, cz - 3);
          ctx.lineTo(cx - 3, cz + 3);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Paths (tan)
      if (world.paths?.length) {
        ctx.strokeStyle = '#d6b37c';
        ctx.lineWidth = 1.5;
        for (const path of world.paths) {
          ctx.beginPath();
          path.forEach((pt, idx) => {
            const [px, pz] = toPx(world, pt.x, pt.z);
            if (idx === 0) ctx.moveTo(px, pz);
            else ctx.lineTo(px, pz);
          });
          ctx.stroke();
        }
      }

      // Battle simulation layer (defenders/attackers, trenches, attack axes, sectors, artillery, vignettes)
      if (mode === 'battle' && world.battle) {
        const b = world.battle;
        ctx.save();

        // Defenders vs Attackers side shading around frontLine
        if (b.center && b.defendedDir) {
          const [cx, cz] = toPx(world, b.center.x, b.center.z);
          const nx = b.defendedDir.x;
          const nz = b.defendedDir.z;
          const tx = -nz;
          const tz = nx;
          ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
          ctx.beginPath();
          ctx.moveTo(cx - tx * SIZE, cz - tz * SIZE);
          ctx.lineTo(cx + tx * SIZE, cz + tz * SIZE);
          ctx.lineTo(cx + tx * SIZE + nx * SIZE, cz + tz * SIZE + nz * SIZE);
          ctx.lineTo(cx - tx * SIZE + nx * SIZE, cz - tz * SIZE + nz * SIZE);
          ctx.closePath();
          ctx.fill();

          ctx.fillStyle = 'rgba(248, 113, 113, 0.14)';
          ctx.beginPath();
          ctx.moveTo(cx - tx * SIZE, cz - tz * SIZE);
          ctx.lineTo(cx + tx * SIZE, cz + tz * SIZE);
          ctx.lineTo(cx + tx * SIZE - nx * SIZE, cz + tz * SIZE - nz * SIZE);
          ctx.lineTo(cx - tx * SIZE - nx * SIZE, cz - tz * SIZE - nz * SIZE);
          ctx.closePath();
          ctx.fill();
        }

        const drawSegList = (list, color, width) => {
          if (!list?.length) return;
          ctx.strokeStyle = color;
          ctx.lineWidth = width;
          for (const tr of list) {
            const [ax, az] = toPx(world, tr.ax, tr.az);
            const [bx, bz] = toPx(world, tr.bx, tr.bz);
            ctx.beginPath();
            ctx.moveTo(ax, az);
            ctx.lineTo(bx, bz);
            ctx.stroke();
          }
        };
        drawSegList(b.frontTrenches, '#ef4444', 1.8);
        drawSegList(b.supportTrenches, '#fca5a5', 1.3);
        drawSegList(b.commTrenches, '#fda4af', 1.0);
        drawSegList(b.jumpOffTrenches, '#fb923c', 1.3);

        // Attack axes
        for (const ax of b.attackAxes ?? []) {
          ctx.strokeStyle = ax.outcome === 'broke' ? '#f87171' : '#fbbf24';
          ctx.lineWidth = 1.4;
          ctx.setLineDash([3, 2]);
          ctx.beginPath();
          ax.points.forEach((pt, idx) => {
            const [px, pz] = toPx(world, pt.x, pt.z);
            if (idx === 0) ctx.moveTo(px, pz);
            else ctx.lineTo(px, pz);
          });
          ctx.stroke();
        }
        ctx.setLineDash([]);

        // Sector outcomes
        ctx.font = '8px monospace';
        for (const sec of b.sectors ?? []) {
          const [sx, sz] = toPx(world, sec.x, sec.z);
          ctx.fillStyle = sec.outcome === 'held' ? '#4ade80' : '#f43f5e';
          ctx.beginPath();
          ctx.arc(sx, sz, 3.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillText(sec.outcome === 'held' ? 'H' : 'B', sx + 4, sz - 2);
        }

        // Artillery positions (yellow triangles)
        for (const bat of b.artilleryBatteries ?? []) {
          const [bx, bz] = toPx(world, bat.x, bat.z);
          ctx.fillStyle = '#facc15';
          ctx.beginPath();
          ctx.moveTo(bx, bz - 4);
          ctx.lineTo(bx - 3.5, bz + 3);
          ctx.lineTo(bx + 3.5, bz + 3);
          ctx.closePath();
          ctx.fill();
        }

        // Vignettes (cyan dots)
        for (const v of world.vignettes ?? []) {
          const [vx, vz] = toPx(world, v.x, v.z);
          ctx.fillStyle = '#22d3ee';
          ctx.beginPath();
          ctx.arc(vx, vz, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.restore();
      }

      // Battlefront line (dashed red)
      if (world.battle?.frontLine) {
        const fl = world.battle.frontLine;
        const [x1, z1] = toPx(world, fl.x1, fl.z1);
        const [x2, z2] = toPx(world, fl.x2, fl.z2);
        ctx.save();
        ctx.strokeStyle = '#f87171';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(x1, z1);
        ctx.lineTo(x2, z2);
        ctx.stroke();
        ctx.restore();
      }

      // POIs (magenta)
      for (const poi of world.pois ?? []) {
        const [px, pz] = toPx(world, poi.pos.x, poi.pos.z);
        ctx.fillStyle = '#e879f9';
        ctx.fillRect(px - 3, pz - 3, 6, 6);
      }

      // Obelisk marker
      if (world.obelisk) {
        const [ox, oz] = toPx(world, world.obelisk.pos.x, world.obelisk.pos.z);
        ctx.fillStyle = '#fde047';
        ctx.beginPath();
        ctx.arc(ox, oz, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }

      // Exit Portal marker + dash time
      if (world.portals?.exit) {
        const [ex, ez] = toPx(world, world.portals.exit.pos.x, world.portals.exit.pos.z);
        ctx.fillStyle = '#fb923c';
        ctx.beginPath();
        ctx.arc(ex, ez, 3.2, 0, Math.PI * 2);
        ctx.fill();
        if (world.portals.exit.dashTimeSec != null) {
          ctx.fillStyle = '#fed7aa';
          ctx.font = '8px monospace';
          ctx.fillText(`${world.portals.exit.dashTimeSec.toFixed(0)}s`, ex + 4, ez + 3);
        }
      }

      // Entry Portal & spawn facing arrow
      if (world.spawn) {
        const [sx, sz] = toPx(world, world.spawn.pos.x, world.spawn.pos.z);
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(sx, sz);
        ctx.lineTo(
          sx - Math.sin(world.spawn.yaw) * 14,
          sz - Math.cos(world.spawn.yaw) * 14
        );
        ctx.stroke();

        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(sx, sz, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }

      // Player marker
      if (playerPos) {
        const [px, pz] = toPx(world, playerPos.x, playerPos.z);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(px, pz, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    },
  };
}
