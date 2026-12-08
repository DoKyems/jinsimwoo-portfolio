import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const runtimeRequire = createRequire(require.resolve('tesseract.js'));
const core = path.dirname(
  runtimeRequire.resolve('tesseract.js-core/package.json'),
);
await fs.mkdir('public/ocr', { recursive: true });
await fs.copyFile(
  path.join(
    path.dirname(require.resolve('tesseract.js/package.json')),
    'dist/worker.min.js',
  ),
  'public/ocr/worker.min.js',
);
for (const name of await fs.readdir(core))
  if (/^tesseract-core.*\.wasm(?:\.js)?$/.test(name))
    await fs.copyFile(path.join(core, name), path.join('public/ocr', name));
