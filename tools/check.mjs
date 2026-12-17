// Architecture check. Run: node tools/check.mjs
// Fails (exit 1) if:
//  - Math.random appears in src/sim, src/core or src/worldgen
//  - src/sim imports three or uses window, document or localStorage
//  - src/input, src/render or src/debug import anything from src/sim
//    (they may only talk to the sim through a transport client or read snapshots)
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, relative, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function listFiles(dir) {
  const abs = join(ROOT, dir);
  if (!existsSync(abs)) return [];
  const out = [];
  for (const name of readdirSync(abs)) {
    const full = join(abs, name);
    if (statSync(full).isDirectory()) out.push(...listFiles(relative(ROOT, full)));
    else if (/\.(m?js)$/.test(name)) out.push(full);
  }
  return out;
}

// Blank out comments but keep line numbers, so comments may mention banned names.
function stripComments(src) {
  const blank = (m) => m.replace(/[^\n]/g, ' ');
  return src.replace(/\/\*[\s\S]*?\*\//g, blank).replace(/\/\/[^\n]*/g, blank);
}

const rules = [
  {
    dirs: ['src/sim', 'src/core', 'src/worldgen'],
    pattern: /\bMath\.random\b/,
    message: 'Math.random is not allowed; use a named stream from src/core/rng.js',
  },
  {
    dirs: ['src/sim', 'src/worldgen'],
    pattern: /(\bfrom\s*|\bimport\s*\(?\s*)['"]three(\/[^'"]*)?['"]/,
    message: 'src/sim and src/worldgen must not import three',
  },
  {
    dirs: ['src/sim', 'src/worldgen'],
    pattern: /\b(window|document|localStorage)\b/,
    message: 'src/sim and src/worldgen must not use window, document or localStorage',
  },
  {
    dirs: ['src/input', 'src/render', 'src/debug'],
    pattern: /(\bfrom\s*|\bimport\s*\(?\s*)['"][^'"]*\/sim\/[^'"]*['"]/,
    message: 'input/render/debug must not import src/sim (use the transport client or snapshots)',
  },
  {
    dirs: ['src/worldgen'],
    pattern: /\bMath\.(sin|cos|tan|atan|atan2|exp|log|pow|hypot|random)\b/,
    message: 'src/worldgen may only use + - * / Math.sqrt, floor, abs, min, max, and bitwise ops (no trig/exp/log/pow/hypot/random)',
  },
];

const failures = [];
let fileCount = 0;
const checked = new Set();

for (const rule of rules) {
  for (const dir of rule.dirs) {
    for (const file of listFiles(dir)) {
      checked.add(file);
      const lines = stripComments(readFileSync(file, 'utf8')).split('\n');
      lines.forEach((line, i) => {
        const m = line.match(rule.pattern);
        if (m) {
          failures.push(`${relative(ROOT, file).replace(/\\/g, '/')}:${i + 1}: ${rule.message} (found "${m[0].trim()}")`);
        }
      });
    }
  }
}
fileCount = checked.size;

if (failures.length) {
  console.error(`check FAILED: ${failures.length} problem(s) in ${fileCount} files\n`);
  for (const f of failures) console.error(`  ${f}`);
  process.exit(1);
}
console.log(`check passed: ${fileCount} files, ${rules.length} rules`);
