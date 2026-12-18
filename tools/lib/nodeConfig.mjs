// Headless config for Node: reads /config/*.json and exposes get(path),
// matching the browser config's API. Overrides map path -> value.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export function loadNodeConfig(configDir, overrides = {}) {
  const values = new Map();

  function walk(node, path) {
    for (const key of Object.keys(node)) {
      const child = node[key];
      if (child === null || typeof child !== 'object' || Array.isArray(child)) continue;
      const childPath = `${path}.${key}`;
      if ('value' in child) values.set(childPath, child.value);
      else walk(child, childPath);
    }
  }

  for (const file of readdirSync(configDir)) {
    if (!file.endsWith('.json')) continue;
    walk(JSON.parse(readFileSync(join(configDir, file), 'utf8')), file.slice(0, -5));
  }
  const biomesDir = join(configDir, 'biomes');
  try {
    for (const file of readdirSync(biomesDir)) {
      if (!file.endsWith('.json')) continue;
      walk(JSON.parse(readFileSync(join(biomesDir, file), 'utf8')), `biomes.${file.slice(0, -5)}`);
    }
  } catch {
    // Optional biomes directory.
  }
  for (const [path, value] of Object.entries(overrides)) values.set(path, value);

  return {
    get(path) {
      return values.get(path);
    },
  };
}
