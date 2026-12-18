function buildClusters(world) {
  const placements = world.placements ?? [];
  const clusters = [];
  const visited = new Uint8Array(placements.length);

  for (let i = 0; i < placements.length; i++) {
    if (visited[i]) continue;
    const p = placements[i];
    visited[i] = 1;
    let sumX = p.x;
    let sumY = p.y;
    let sumZ = p.z;
    let count = 1;

    for (let j = i + 1; j < placements.length; j++) {
      if (visited[j]) continue;
      const q = placements[j];
      if (q.type !== p.type) continue;
      const dx = q.x - p.x;
      const dz = q.z - p.z;
      if (dx * dx + dz * dz <= 18 * 18) {
        visited[j] = 1;
        sumX += q.x;
        sumY += q.y;
        sumZ += q.z;
        count++;
      }
    }

    if (count >= 3) {
      clusters.push({
        type: p.type,
        count,
        x: sumX / count,
        y: sumY / count + 4.5,
        z: sumZ / count,
      });
    }
  }
  return clusters;
}

export function createDebugLabels() {
  const container = document.createElement('div');
  container.style.cssText =
    'position:fixed;inset:0;pointer-events:none;z-index:8;overflow:hidden;display:none;';
  document.body.appendChild(container);

  let enabled = false;
  let cachedWorld = null;
  let entries = [];

  function addEntry(text, color, x, y, z, maxDist = 260, minOpacity = 0.0) {
    const el = document.createElement('div');
    el.textContent = text;
    el.style.cssText =
      'position:absolute;transform:translate(-50%,-50%);padding:2px 5px;border-radius:3px;' +
      `font:10px/1.2 monospace;font-weight:600;color:${color};background:rgba(10,14,20,0.72);` +
      `border:1px solid ${color};white-space:nowrap;`;
    container.appendChild(el);
    entries.push({ el, x, y, z, maxDist, minOpacity });
  }

  function rebuild(world) {
    container.innerHTML = '';
    entries = [];
    cachedWorld = world;
    if (!world) return;

    if (world.obelisk) {
      const p = world.obelisk.pos;
      addEntry('OBELISK', '#38bdf8', p.x, p.y + 38, p.z, 700, 0.35);
    }
    if (world.portals?.entry) {
      const p = world.portals.entry.pos;
      addEntry('ENTRY PORTAL', '#10b981', p.x, p.y + 5.5, p.z, 450, 0.25);
    }
    if (world.portals?.exit) {
      const p = world.portals.exit.pos;
      const dash = world.portals.exit.dashTimeSec != null ? ` (${world.portals.exit.dashTimeSec.toFixed(0)}s)` : '';
      addEntry(`EXIT PORTAL${dash}`, '#f59e0b', p.x, p.y + 5.5, p.z, 550, 0.3);
    }
    for (const poi of world.pois ?? []) {
      addEntry(`POI: ${poi.label} [${poi.weaponId}]`, '#e879f9', poi.pos.x, poi.pos.y + (poi.tallHeight ?? 22) + 3, poi.pos.z, 600, 0.25);
      addEntry(`CRADLE: ${poi.weaponId}`, '#f0abfc', poi.pos.x + 3.5, poi.pos.y + 3.2, poi.pos.z, 220, 0.0);
    }
    for (const tr of world.battle?.trenches ?? []) {
      const tx = (tr.ax + tr.bx) * 0.5;
      const tz = (tr.az + tr.bz) * 0.5;
      addEntry('TRENCH', '#fca5a5', tx, world.heightAt(tx, tz) + 2.5, tz, 200, 0.0);
    }
    if (world.battle?.noMansLandCenter) {
      const nml = world.battle.noMansLandCenter;
      addEntry("NO MAN'S LAND", '#f87171', nml.x, world.heightAt(nml.x, nml.z) + 5.0, nml.z, 320, 0.1);
    }
    for (const cl of buildClusters(world)) {
      addEntry(`CLUSTER: ${cl.type} (${cl.count})`, '#cbd5e1', cl.x, cl.y, cl.z, 190, 0.0);
    }
  }

  return {
    get enabled() {
      return enabled;
    },
    toggle() {
      enabled = !enabled;
      container.style.display = enabled ? 'block' : 'none';
      return enabled;
    },
    draw(world, renderer) {
      if (!enabled || !world) return;
      if (cachedWorld !== world) rebuild(world);

      for (const item of entries) {
        const pt = renderer.projectToScreen(item.x, item.y, item.z);
        if (!pt || pt.x < -80 || pt.x > window.innerWidth + 80 || pt.y < -40 || pt.y > window.innerHeight + 40) {
          item.el.style.display = 'none';
          continue;
        }
        const rawOp = 1 - pt.dist / item.maxDist;
        const opacity = Math.max(item.minOpacity, Math.min(1, rawOp));
        if (opacity <= 0.03) {
          item.el.style.display = 'none';
          continue;
        }
        item.el.style.display = 'block';
        item.el.style.left = `${pt.x.toFixed(1)}px`;
        item.el.style.top = `${pt.y.toFixed(1)}px`;
        item.el.style.opacity = opacity.toFixed(2);
      }
    },
  };
}
