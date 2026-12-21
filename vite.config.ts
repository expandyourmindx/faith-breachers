import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Dev-only middleware that lets Rig Studio (`F3`) save rig/gun/bone poses
 * straight to `src/player/savedRig.json` so changes persist across refreshes
 * and are picked up automatically by the next git commit.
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
    },
  };
}

export default defineConfig({
  plugins: [rigSavePlugin()],
});
