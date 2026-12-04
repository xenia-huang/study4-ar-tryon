import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, cpSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const root = dirname(fileURLToPath(import.meta.url));

function readKey(): string {
  if (process.env.VITE_RESEARCHER_KEY) return process.env.VITE_RESEARCHER_KEY;
  const file = resolve(root, 'config/local.json');
  if (!existsSync(file)) return '';
  try {
    const json = JSON.parse(readFileSync(file, 'utf8')) as { researcherKey?: unknown };
    return typeof json.researcherKey === 'string' ? json.researcherKey : '';
  } catch {
    return '';
  }
}

const CONFIG_FILES = [
  'brand.json',
  'catalog.json',
  'psc.json',
  'gestures.json',
  'session.json',
  'prompts.json',
  'partner-script.json',
  'copy.json',
];

function configPlugin(): Plugin {
  const serve = (
    req: { url?: string },
    res: NodeJS.WritableStream & { statusCode?: number; setHeader: (k: string, v: string) => void; end: (s?: string) => void },
    next: () => void,
  ) => {
    const url = (req.url ?? '').split('?')[0];
    if (!url.startsWith('/config/')) return next();
    const rel = decodeURIComponent(url.slice('/config/'.length));
    if (rel.includes('..') || rel === 'local.json' || rel === 'local.example.json') {
      res.statusCode = 404;
      res.end('Not found');
      return;
    }
    const file = resolve(root, 'config', rel);
    const configRoot = resolve(root, 'config');
    if (!file.startsWith(configRoot) || !existsSync(file) || !statSync(file).isFile()) {
      res.statusCode = 404;
      res.end('Not found');
      return;
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    createReadStream(file).pipe(res);
  };
  return {
    name: 'study4-config',
    configureServer(server) {
      server.middlewares.use(serve);
    },
    configurePreviewServer(server) {
      server.middlewares.use(serve);
    },
    closeBundle() {
      const dest = resolve(root, 'dist/config');
      mkdirSync(dest, { recursive: true });
      for (const name of CONFIG_FILES) {
        cpSync(resolve(root, 'config', name), resolve(dest, name));
      }
      mkdirSync(resolve(dest, 'donors'), { recursive: true });
    },
  };
}

const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as { version: string };

export default defineConfig({
  base: './',
  appType: 'mpa',
  plugins: [configPlugin()],
  define: {
    __RESEARCHER_KEY__: JSON.stringify(readKey()),
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  build: {
    rollupOptions: {
      input: {
        main: resolve(root, 'index.html'),
        debug: resolve(root, 'debug.html'),
      },
    },
  },
});
