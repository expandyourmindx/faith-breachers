import { readNum, readRange } from './configUtil.js';
import { TWO_PI, approxCos, approxSin, hypot2 } from './math.js';

export const POI_TYPES = Object.freeze([
  {
    type: 'shattered_trench_redoubt',
    label: 'Shattered Trench Redoubt',
    lightColor: '#ffd480',
    lightKind: 'searchlight',
    tallHeight: 22,
  },
  {
    type: 'fallen_siege_construct',
    label: 'Fallen Siege Construct',
    lightColor: '#66d9ff',
    lightKind: 'sparking_joint',
    tallHeight: 24,
  },
  {
    type: 'blasted_timber_grove',
    label: 'Blasted Timber Grove',
    lightColor: '#ff944d',
    lightKind: 'flickering_lamp',
    tallHeight: 20,
  },
  {
    type: 'relic_relay_emplacement',
    label: 'Relic Relay Emplacement',
    lightColor: '#7ef9ff',
    lightKind: 'arcing_tip',
    tallHeight: 25,
  },
]);

const UNLOCK_WEAPONS = [
  'galvanic_trench_sweeper',
  'tesla_coil_carbine',
  'voltaic_arc_lance',
  'galvanic_trench_sweeper',
];

function shuffle(arr, stream) {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = stream.int(0, i);
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

export function generatePoisAndPaths({ config, rng, terrain }) {
  const poiStream = rng.stream('worldgen.pois');
  const pathStream = rng.stream('worldgen.paths');

  const clearingRadius = readNum(config, 'world.pois.clearingRadius', 13);
  const [minDist, maxDist] = readRange(
    config,
    'world.pois.minDistanceFromSpawn',
    'world.pois.maxDistanceFromSpawn',
    85,
    230
  );

  const weapons = shuffle(UNLOCK_WEAPONS, poiStream);
  const baseAngle = poiStream.range(0, TWO_PI);
  const pois = [];

  for (let i = 0; i < POI_TYPES.length; i++) {
    const def = POI_TYPES[i];
    let bestX = 0;
    let bestZ = 0;

    for (let attempt = 0; attempt < 16; attempt++) {
      const ang = baseAngle + (i * TWO_PI) / POI_TYPES.length + poiStream.range(-0.35, 0.35);
      const dist = poiStream.range(minDist, maxDist);
      const x = approxCos(ang) * dist;
      const z = approxSin(ang) * dist;

      const tooCloseOb = hypot2(x - terrain.obelisk.pos.x, z - terrain.obelisk.pos.z) < clearingRadius + 24;
      const tooClosePoi = pois.some((p) => hypot2(x - p.pos.x, z - p.pos.z) < clearingRadius * 2 + 28);
      if (tooCloseOb || tooClosePoi) continue;

      bestX = x;
      bestZ = z;
      if (!terrain.isWater(x, z)) break;
    }

    const y = terrain.heightAt(bestX, bestZ);
    pois.push({
      id: i + 1,
      type: def.type,
      label: def.label,
      pos: { x: bestX, y, z: bestZ },
      yaw: poiStream.range(-Math.PI, Math.PI),
      clearingRadius,
      tallHeight: def.tallHeight,
      lightColor: def.lightColor,
      lightKind: def.lightKind,
      weaponId: weapons[i],
    });
  }

  // Main route from Entry Portal (0,0) to Obelisk with a slight organic curve.
  const obX = terrain.obelisk.pos.x;
  const obZ = terrain.obelisk.pos.z;
  const routePerpX = -obZ;
  const routePerpZ = obX;
  const routeLen = hypot2(obX, obZ) || 1;
  const curveOffset = pathStream.range(-26, 26);
  const midX = obX * 0.5 + (routePerpX / routeLen) * curveOffset;
  const midZ = obZ * 0.5 + (routePerpZ / routeLen) * curveOffset;

  const paths = [
    [
      { x: 0, z: 0 },
      { x: midX, z: midZ },
      { x: obX, z: obZ },
    ],
  ];

  // Branch trail from main route into each POI clearing.
  for (const poi of pois) {
    const t = Math.max(0.2, Math.min(0.85, (poi.pos.x * obX + poi.pos.z * obZ) / (routeLen * routeLen)));
    const joinX = obX * t + (routePerpX / routeLen) * curveOffset * (1 - Math.abs(t - 0.5) * 2);
    const joinZ = obZ * t + (routePerpZ / routeLen) * curveOffset * (1 - Math.abs(t - 0.5) * 2);
    const bMidX = (joinX + poi.pos.x) * 0.5 + pathStream.range(-12, 12);
    const bMidZ = (joinZ + poi.pos.z) * 0.5 + pathStream.range(-12, 12);
    paths.push([
      { x: joinX, z: joinZ },
      { x: bMidX, z: bMidZ },
      { x: poi.pos.x, z: poi.pos.z },
    ]);
  }

  return { pois, paths };
}
