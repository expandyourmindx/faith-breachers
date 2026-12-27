import type { PowerId } from '../game/powers';
import type { WildId } from '../game/wilds';
import type { UpgradeId } from '../game/upgrades';

/** Drawn in a 24 by 24 box in the text color: `s` is a stroke, `f` a filled shape. Each must be known at 30 pixels. */
const s = (d: string): string => `<path d="${d}" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`;
const f = (d: string): string => `<path d="${d}" fill="currentColor"/>`;

const ICONS: Record<UpgradeId | PowerId | WildId, string> = {
  // One fat bullet, three quick ones, an arrow going round, a magazine
  damage: f('M12 1.5C15.5 4.5 17 8 17 11.5V14H7V11.5C7 8 8.500 4.500 12 1.500ZM7 15.500H17V20H7ZM6 21H18V23H6Z'),
  fireRate: f('M9 2H16Q21 3.500 22 5Q21 6.500 16 8H9ZM9 9H16Q21 10.500 22 12Q21 13.500 16 15H9ZM9 16H16Q21 17.500 22 19Q21 20.500 16 22H9Z') + s('M2 5H5M2 12H5M2 19H5'),
  reload: s('M19.500 9A8.300 8.300 0 1 0 20.300 14') + f('M22.500 3V11H14.500Z'),
  magazine: f('M7 1.500H17V5C17 11 18.500 16 21 20.500L12.500 23C9 17.500 7 11.500 7 5Z') + '<path d="M10 7H15M10.700 11.500H15.700M12 16H17" stroke="#0b0b0e" stroke-width="1.700"/>',
  // A heart, a shield, chevrons, a drop, an arrow in the wind, a magnet
  maxHp: f('M12 21.500C4 15.500 1.500 12 1.500 7.800C1.500 4.500 4 2.500 6.800 2.500C9 2.500 11 3.700 12 5.700C13 3.700 15 2.500 17.200 2.500C20 2.500 22.500 4.500 22.500 7.800C22.500 12 20 15.500 12 21.500Z'),
  armor: f('M12 1.200L21.500 4.500V11C21.500 17 17.500 21 12 23C6.500 21 2.500 17 2.500 11V4.500Z') + '<path d="M12 4.500V19.500C8.500 18 5.500 15 5.500 11V6.700Z" fill="#0b0b0e" opacity="0.450"/>',
  speed: s('M3 4L10.500 12L3 20M12 4L19.500 12L12 20').replace('2.4', '3.800'),
  leech: f('M12 1.500C16 7.500 19.500 11 19.500 15.500A7.500 7.500 0 0 1 4.500 15.500C4.500 11 8 7.500 12 1.500Z') + '<path d="M12 11.500V19.500M8 15.500H16" stroke="#0b0b0e" stroke-width="2.600"/>',
  dash: f('M13 3.500L23 12L13 20.500V15.500H8V8.500H13Z') + s('M1.500 8H4.500M1.500 12H4.500M1.500 16H4.500'),
  pickup: f('M2.500 2H8.500V12A3.500 3.500 0 0 0 15.500 12V2H21.500V12A9.500 9.500 0 0 1 2.500 12Z') + '<path d="M2.500 6.800H8.500M15.500 6.800H21.500" stroke="#0b0b0e" stroke-width="1.700"/>',
  // A skull bursting, a round bouncing off, a magazine on a slide, a fist in a ring of spikes
  corpsePop: f('M12 6A6 6 0 0 1 15.500 17V20H8.500V17A6 6 0 0 1 12 6Z') + '<path d="M9.800 10.500V13.500M14.200 10.500V13.500" stroke="#0b0b0e" stroke-width="2.200"/>' + s('M12 1V3.200M2.500 4L4.700 6M21.500 4L19.300 6M1.500 13H3.800M22.500 13H20.200'),
  ricochet: s('M2 3L11 18L18 8') + f('M22 2L21 12L13.500 6.500Z') + s('M3 21.500H21'),
  // Three rounds fanning out
  splitShot: f('M12 1L15 5.500V14H9V5.500ZM9 15.500H15V18H9Z') + f('M3 4.500L6.800 7.500L8 15.500L4.300 16.500L2.500 8.500ZM21 4.500L21.500 8.500L19.700 16.500L16 15.500L17.200 7.500Z') + s('M8 22H16'),
  // An arrow going round a dash, and a heart racing
  momentum: s('M20 8A9 9 0 1 0 21 13.500') + f('M22.500 2.500V10H15Z') + f('M12.500 7L17.500 12L12.500 17V14H7V10H12.500Z'),
  adrenaline: s('M1 13H6L9 4L14 21L17.500 10L19 13H23').replace('2.4', '3'),
  slideReload: f('M9 1.500H17V5C17 8.500 17.800 11 19 13.500L12 15.500C10 12 9 8.500 9 5Z') + s('M2 20.500H16M1.500 15.500H7') + f('M15.500 16.500L23 20.500L15.500 24Z'),
  retaliation: f('M12 0.500L14.500 6L20 3.500L18 9.500L23.500 12L18 14.500L20 20.500L14.500 18L12 23.500L9.500 18L4 20.500L6 14.500L0.500 12L6 9.500L4 3.500L9.500 6Z') + '<circle cx="12" cy="12" r="3.400" fill="#0b0b0e"/>',
  // A round through two bodies, a blast, a crown, a boot coming down
  lastRites: s('M1.500 12H15') + f('M14 6.500L23 12L14 17.500Z') + s('M6 4V8.500M6 15.500V20M11 4V8.500M11 15.500V20'),
  emptyHand: f('M12 8L15 10L16 13L13 16L9.500 15.500L8 12.500Z') + s('M12 1.500V4.500M12 19.500V22.500M1.500 12H4.500M19.500 12H22.500M4.500 4.500L6.700 6.700M17.300 17.300L19.500 19.500M19.500 4.500L17.300 6.700M6.700 17.300L4.500 19.500'),
  batteringRam: f('M1.500 5L7 11L12 2.500L17 11L22.500 5L20.500 17.500H3.500ZM3.500 19H20.500V22H3.500Z'),
  hammerfall: f('M7 1H14V10L21 12.500Q22.500 13.500 22.500 16H7ZM7 17H22.500V19H7Z') + s('M3 5V12M1.500 22.500H22.500'),
  // Shards into a magazine, a wheel, a halo over a cross, a flame
  harvest: f('M12 1L16 6L12 13L8 6ZM4.500 5L7 8.500L4.500 13L2 8.500ZM19.500 5L22 8.500L19.500 13L17 8.500Z') + s('M4 16.500V22H20V16.500'),
  youDieFirst: '<circle cx="12" cy="12" r="9.300" fill="none" stroke="currentColor" stroke-width="2.600"/><circle cx="12" cy="12" r="3.200" fill="currentColor"/>' + s('M12 3V8M12 16V21M3 12H8M16 12H21'),
  haveFaith: '<ellipse cx="12" cy="3.700" rx="7" ry="2.200" fill="none" stroke="currentColor" stroke-width="2"/>' + f('M10 8H14V11.500H18.500V15H14V23H10V15H5.500V11.500H10Z'),
  followMe: f('M13 1C14 6 20 9 20 15.500C20 20 16.500 23 12 23C7.500 23 4 20 4 15.500C4 12 6 10 7 7.500C8.500 9 9 10.500 9 12C12 9.500 13 5.500 13 1Z') + '<path d="M12 21C9.700 21 8.500 19.500 8.500 17.800C8.500 15.800 11 14.800 12 12.500C13.500 14.500 15.500 15.800 15.500 17.800C15.500 19.500 14.300 21 12 21Z" fill="#0b0b0e" opacity="0.550"/>',
};

/** The same as a picture of `size` pixels, for painting on things in the world. */
export async function iconImage(id: UpgradeId | PowerId | WildId, color: string, size: number): Promise<HTMLImageElement> {
  const img = new Image(size, size);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${size}" height="${size}">${ICONS[id]}</svg>`;
  img.src = `data:image/svg+xml,${encodeURIComponent(svg.replace(/currentColor/g, color))}`;
  await img.decode();
  return img;
}

export function buildIcon(id: UpgradeId | PowerId | WildId): string {
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[id]}</svg>`;
}
