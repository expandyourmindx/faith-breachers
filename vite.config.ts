import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Dev-only middleware for Rig Studio (`F3`):
 * - `POST /__rig-save` writes the full multi-weapon rig to `src/player/savedRig.json`
 * - `GET /__models` lists all weapon `.glb` files dropped in `public/models/`
 *   (excluding `fp_arms.glb`) so new weapons appear automatically with zero code edits.
 */
function rigSavePlugin() {
  return {
    name: 'rig-save-middleware',
    configureServer(server: {
      middlewares: {
        use: (
          route: string,
          handler: (
            req: { method?: string; on: (ev: string, cb: (chunk?: Buffer) => void) => void },
            res: { statusCode: number; setHeader: (k: string, v: string) => void; end: (s: string) => void },
            next: () => void
          ) => void
        ) => void;
      };
    }) {
      server.middlewares.use('/__models', (req, res, next) => {
        if (req.method !== 'GET') {
          next();
          return;
        }
        try {
          const modelsDir = path.resolve(process.cwd(), 'public/models');
          const files = fs.existsSync(modelsDir)
            ? fs
                .readdirSync(modelsDir)
                .filter((f) => f.toLowerCase().endsWith('.glb') && f.toLowerCase() !== 'fp_arms.glb')
                .sort()
            : [];
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json');
          res.end(
            JSON.stringify({
              models: files.map((f) => ({
                id: f.replace(/\.glb$/i, ''),
                file: f,
                path: `/models/${f}`,
              })),
            })
          );
        } catch (err) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ models: [], error: String(err) }));
        }
      });

      server.middlewares.use('/__rig-save', (req, res, next) => {
        if (req.method !== 'POST') {
          next();
          return;
        }
        let body = '';
        req.on('data', (chunk) => {
          if (chunk) body += chunk.toString();
        });
        req.on('end', () => {
          try {
            const parsed = JSON.parse(body);
            const target = path.resolve(process.cwd(), 'src/player/savedRig.json');
            fs.writeFileSync(target, JSON.stringify(parsed, null, 2) + '\n', 'utf8');
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: true, path: 'src/player/savedRig.json' }));
          } catch (err) {
            res.statusCode = 400;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, error: String(err) }));
          }
        });
      });

      server.middlewares.use('/__atmosphere-save', (req, res, next) => {
        if (req.method !== 'POST') {
          next();
          return;
        }
        let body = '';
        req.on('data', (chunk) => {
          if (chunk) body += chunk.toString();
        });
        req.on('end', () => {
          try {
            const parsed = JSON.parse(body);
            const target = path.resolve(process.cwd(), 'src/world/savedAtmosphere.json');
            fs.writeFileSync(target, JSON.stringify(parsed, null, 2) + '\n', 'utf8');
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: true, path: 'src/world/savedAtmosphere.json' }));
          } catch (err) {
            res.statusCode = 400;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, error: String(err) }));
          }
        });
      });
    },
  };
}

export default defineConfig({
  plugins: [rigSavePlugin()],
});
