function sectorList(sectors, outcome) {
  const names = (sectors ?? []).filter((s) => s.outcome === outcome).map((s) => s.name);
  if (names.length === 0) return 'none';
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names[0]}, ${names[1]} and ${names[2]}`;
}

function compassDir(dx, dz) {
  const ax = Math.abs(dx);
  const az = Math.abs(dz);
  if (ax > az * 2) return dx >= 0 ? 'east' : 'west';
  if (az > ax * 2) return dz >= 0 ? 'south' : 'north';
  return `${dz >= 0 ? 'south' : 'north'}-${dx >= 0 ? 'east' : 'west'}`;
}

export function generateBattleLog({ battle, pois, ancientCount }) {
  const lines = [];
  const feature =
    battle.anchorType === 'river'
      ? 'river line'
      : battle.anchorType === 'escarpment'
        ? 'escarpment'
        : 'ridge';
  const attFrom = compassDir(battle.attackerDir.x, battle.attackerDir.z);
  const crossTxt = battle.crossesRoute ? 'across the main approach' : 'flanking the main approach';

  lines.push(
    `Defenders dug in along a ${feature} ${crossTxt}, facing an assault from the ${attFrom}.`
  );

  const batCount = battle.artilleryBatteries?.length ?? 0;
  lines.push(
    `Attackers pushed along ${battle.attackAxes?.length ?? 2} axes behind a ${battle.craters?.length ?? 0}-shell barrage${batCount ? ` while ${batCount} defender artillery ${batCount === 1 ? 'battery' : 'batteries'} fired from the reverse slope` : ''}.`
  );

  const held = sectorList(battle.sectors, 'held');
  const broke = sectorList(battle.sectors, 'broke');
  if (broke === 'none') {
    lines.push('All three trench sectors held at the wire, leaving attack wreckage piled in No Man\'s Land.');
  } else if (held === 'none') {
    lines.push('Every sector broke under the barrage, spilling wreckage and abandoned guns behind the line.');
  } else {
    lines.push(`The ${held} sector${battle.heldCount === 1 ? '' : 's'} held at the wire, while the ${broke} sector${battle.brokeCount === 1 ? '' : 's'} broke.`);
  }

  const siege = pois?.find((p) => p.type === 'fallen_siege_construct');
  const arcSec = battle.arctech?.targetSector ?? 'center';
  lines.push(
    siege
      ? `In the later arc-tech engagement, a Siege Construct fell near the ${arcSec} breakthrough.`
      : `Later arc-tech forces clashed over the ${arcSec} sector, leaving wrecked coils over the old trenches.`
  );

  lines.push(
    ancientCount > 0
      ? `${ancientCount} weathered ancient stone fragments still jut from the hard-rock outcrops.`
      : 'Little remains of the older stone ruins on the high ground.'
  );

  return lines.join(' ');
}
