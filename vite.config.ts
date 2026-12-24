import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

/**
 * Dev-only middleware for Rig Studio (`F3`):
 * - `POST /__rig-save` writes the full multi-weapon rig to `src/player/savedRig.json`
 * - `GET /__models` lists all weapon `.glb` files dropped in `public/models/`
 *   (excluding `fp_arms.glb`) so new weapons appear automatically with zero code edits.
 */
function rigSavePlugin() {
  return {
    name: 'rig-save-middleware',
    // Saving from Rig Studio must not reload the page and throw you back to the menu. The next load reads the new file
    handleHotUpdate({ file }: { file: string }) {
      return file.endsWith('savedRig.json') ? [] : undefined;
    },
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

      const registerJsonSave = (route: string, relPath: string) => {
        server.middlewares.use(route, (req, res, next) => {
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
              const target = path.resolve(process.cwd(), relPath);
              fs.mkdirSync(path.dirname(target), { recursive: true });
              fs.writeFileSync(target, JSON.stringify(parsed, null, 2) + '\n', 'utf8');
              res.statusCode = 200;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ ok: true, path: relPath }));
            } catch (err) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ ok: false, error: String(err) }));
            }
          });
        });
      };

      registerJsonSave('/__enemy-save', 'src/enemies/savedEnemy.json');
      registerJsonSave('/__perf-save', 'src/world/savedRenderOpts.json');
      registerJsonSave('/__world-save', 'src/world/savedWorldParams.json');
      registerJsonSave('/__movement-save', 'src/player/savedMovement.json');
      registerJsonSave('/__gameplay-save', 'src/game/savedGameplay.json');
      registerJsonSave('/__audio-save', 'src/audio/savedAudio.json');

      // Auto-discover audio variation files inside public/audio/<folder>/*.{ogg,mp3,m4a,webm,wav}
      server.middlewares.use('/__audio-manifest', (req, res, next) => {
        if (req.method !== 'GET') {
          next();
          return;
        }
        try {
          const audioRoot = path.resolve(process.cwd(), 'public/audio');
          const exts = new Set(['.ogg', '.mp3', '.m4a', '.webm', '.wav']);
          const manifest: Record<string, string[]> = {};
          if (fs.existsSync(audioRoot)) {
            for (const entry of fs.readdirSync(audioRoot, { withFileTypes: true })) {
              if (!entry.isDirectory()) continue;
              const dir = path.join(audioRoot, entry.name);
              const files = fs
                .readdirSync(dir)
                .filter((f) => exts.has(path.extname(f).toLowerCase()))
                .sort();
              if (files.length > 0) {
                manifest[entry.name] = files.map((f) => `/audio/${entry.name}/${f}`);
              }
            }
          }
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ folders: manifest }));
        } catch (err) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ folders: {}, error: String(err) }));
        }
      });

      // Serve public/audio/* directly from disk so newly dropped files (even with spaces!)
      // work immediately without restarting Vite while keeping server.watch ignoring public/audio.
      server.middlewares.use('/audio', (req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          next();
          return;
        }
        try {
          const rawUrl = ((req as unknown as { url?: string }).url ?? '/').split('?')[0];
          const relPath = decodeURIComponent(rawUrl).replace(/^\/+/, '');
          const audioRoot = path.resolve(process.cwd(), 'public/audio');
          const fullPath = path.resolve(audioRoot, relPath);
          if (!fullPath.startsWith(audioRoot) || !fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
            res.statusCode = 404;
            res.end('Not found');
            return;
          }
          const mimeMap: Record<string, string> = {
            '.wav': 'audio/wav',
            '.mp3': 'audio/mpeg',
            '.ogg': 'audio/ogg',
            '.m4a': 'audio/mp4',
            '.webm': 'audio/webm',
          };
          res.statusCode = 200;
          res.setHeader('Content-Type', mimeMap[path.extname(fullPath).toLowerCase()] ?? 'application/octet-stream');
          if (req.method === 'HEAD') {
            res.end('');
            return;
          }
          const buf = fs.readFileSync(fullPath);
          (res as unknown as { end: (data: Buffer | string) => void }).end(buf);
        } catch {
          next();
        }
      });
    },
    closeBundle() {
      // Strip raw .wav source files from dist/audio so only compressed browser assets ship
      const distAudio = path.resolve(process.cwd(), 'dist/audio');
      if (!fs.existsSync(distAudio)) return;
      const prune = (dir: string) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) prune(full);
          else if (entry.name.toLowerCase().endsWith('.wav')) fs.unlinkSync(full);
        }
      };
      prune(distAudio);
    },
  };
}

/** Puts the git commit in the page, for the run log. Read on every page load, so it is right after a pull too. */
function buildIdPlugin() {
  return {
    name: 'build-id',
    transformIndexHtml() {
      let id = 'unknown';
      try {
        id = execSync('git describe --always --dirty', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
      } catch {
        // Not a git checkout
      }
      return [{ tag: 'meta', attrs: { name: 'build', content: id }, injectTo: 'head' as const }];
    },
  };
}

export default defineConfig({
  plugins: [rigSavePlugin(), buildIdPlugin()],
  server: {
    watch: {
      // Avoid Windows EBUSY watcher crashes when copying large WAVs into public/audio/, or when a browser is
      // still writing a download into public/models/Props/. Not all of public/models: Vite only serves the
      // public files its watcher knows, so models added there while it runs must be seen
      ignored: ['**/public/audio/**', '**/public/models/Props/**', '**/*.zip'],
    },
  },
});
