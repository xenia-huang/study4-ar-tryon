import { cpSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = resolve(root, 'node_modules/@mediapipe/tasks-vision/wasm');
const dest = resolve(root, 'public/models/wasm');
mkdirSync(dest, { recursive: true });
for (const name of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']) {
  cpSync(resolve(src, name), resolve(dest, name));
}
