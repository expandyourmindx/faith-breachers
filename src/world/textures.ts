import * as THREE from 'three';

const loader = new THREE.TextureLoader();

function loadTile(path: string, repeatX: number, repeatY: number, isColor: boolean): THREE.Texture {
  const tex = loader.load(path);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  return tex;
}

export interface ProceduralTextureSet {
  // Terrain (Poly Haven: burned_ground_01 + muddy_tracks/brown_mud)
  terrainAlbedo: THREE.Texture;
  terrainBump: THREE.Texture;
  terrainNormal: THREE.Texture;
  terrainRoughness: THREE.Texture;
  // Stone / Brutalist Ruins / Statues (Poly Haven: rabdentse_ruins_wall)
  stoneAlbedo: THREE.Texture;
  stoneBump: THREE.Texture;
  stoneNormal: THREE.Texture;
  stoneRoughness: THREE.Texture;
  // Dark Volcanic Rock Spikes (Poly Haven: dark_rock)
  rockAlbedo: THREE.Texture;
  rockNormal: THREE.Texture;
  rockRoughness: THREE.Texture;
  // Charred Bark / Timber (Poly Haven: jolcham_oak_bark_01)
  barkAlbedo: THREE.Texture;
  barkBump: THREE.Texture;
  barkNormal: THREE.Texture;
  barkRoughness: THREE.Texture;
  // Rusted Metal (Poly Haven: rusty_metal_04 — Gustav/airship/radar/rails)
  metalAlbedo: THREE.Texture;
  metalNormal: THREE.Texture;
  metalRoughness: THREE.Texture;
  // Cracked Concrete (Poly Haven: cracked_concrete — Bombed Temple/bunkers/pads)
  concreteAlbedo: THREE.Texture;
  concreteNormal: THREE.Texture;
  concreteRoughness: THREE.Texture;
  // Muddy Tracks (Poly Haven: muddy_tracks — craters/ballast/road)
  mudAlbedo: THREE.Texture;
  mudNormal: THREE.Texture;
  mudRoughness: THREE.Texture;
  // Additional terrain splat maps
  burnedAlbedo: THREE.Texture;
  trenchMudAlbedo: THREE.Texture;
  rockGroundAlbedo: THREE.Texture;
  snowAlbedo: THREE.Texture;
}

export function createProceduralTextures(): ProceduralTextureSet {
  return {
    terrainAlbedo: loadTile('/textures/brown_mud_02/brown_mud_02_diff_1k.jpg', 9, 9, true),
    terrainBump: loadTile('/textures/brown_mud_02/brown_mud_02_rough_1k.jpg', 9, 9, false),
    terrainNormal: loadTile('/textures/brown_mud_02/brown_mud_02_nor_gl_1k.jpg', 9, 9, false),
    terrainRoughness: loadTile('/textures/brown_mud_02/brown_mud_02_rough_1k.jpg', 9, 9, false),

    stoneAlbedo: loadTile('/textures/rabdentse_ruins_wall/rabdentse_ruins_wall_diff_1k.jpg', 2, 2, true),
    stoneBump: loadTile('/textures/rabdentse_ruins_wall/rabdentse_ruins_wall_rough_1k.jpg', 2, 2, false),
    stoneNormal: loadTile('/textures/rabdentse_ruins_wall/rabdentse_ruins_wall_nor_gl_1k.jpg', 2, 2, false),
    stoneRoughness: loadTile('/textures/rabdentse_ruins_wall/rabdentse_ruins_wall_rough_1k.jpg', 2, 2, false),

    rockAlbedo: loadTile('/textures/dark_rock/dark_rock_diff_1k.jpg', 2, 2, true),
    rockNormal: loadTile('/textures/dark_rock/dark_rock_nor_gl_1k.jpg', 2, 2, false),
    rockRoughness: loadTile('/textures/dark_rock/dark_rock_rough_1k.jpg', 2, 2, false),

    barkAlbedo: loadTile('/textures/jolcham_oak_bark_01/jolcham_oak_bark_01_diff_1k.jpg', 1, 2, true),
    barkBump: loadTile('/textures/jolcham_oak_bark_01/jolcham_oak_bark_01_rough_1k.jpg', 1, 2, false),
    barkNormal: loadTile('/textures/jolcham_oak_bark_01/jolcham_oak_bark_01_nor_gl_1k.jpg', 1, 2, false),
    barkRoughness: loadTile('/textures/jolcham_oak_bark_01/jolcham_oak_bark_01_rough_1k.jpg', 1, 2, false),

    metalAlbedo: loadTile('/textures/rusty_metal_04/rusty_metal_04_diff_1k.jpg', 2, 2, true),
    metalNormal: loadTile('/textures/rusty_metal_04/rusty_metal_04_nor_gl_1k.jpg', 2, 2, false),
    metalRoughness: loadTile('/textures/rusty_metal_04/rusty_metal_04_rough_1k.jpg', 2, 2, false),

    concreteAlbedo: loadTile('/textures/cracked_concrete/cracked_concrete_diff_1k.jpg', 2, 2, true),
    concreteNormal: loadTile('/textures/cracked_concrete/cracked_concrete_nor_gl_1k.jpg', 2, 2, false),
    concreteRoughness: loadTile('/textures/cracked_concrete/cracked_concrete_rough_1k.jpg', 2, 2, false),

    mudAlbedo: loadTile('/textures/muddy_tracks/muddy_tracks_diff_1k.jpg', 2, 2, true),
    mudNormal: loadTile('/textures/muddy_tracks/muddy_tracks_nor_gl_1k.jpg', 2, 2, false),
    mudRoughness: loadTile('/textures/muddy_tracks/muddy_tracks_rough_1k.jpg', 2, 2, false),

    burnedAlbedo: loadTile('/textures/burned_ground_01/burned_ground_01_diff_1k.jpg', 1, 1, true),
    trenchMudAlbedo: loadTile('/textures/brown_mud_03/brown_mud_03_diff_1k.jpg', 1, 1, true),
    rockGroundAlbedo: loadTile('/textures/rock_ground/rock_ground_diff_1k.jpg', 1, 1, true),
    snowAlbedo: loadTile('/textures/snow_field_aerial/snow_field_aerial_col_1k.jpg', 1, 1, true),
  };
}
