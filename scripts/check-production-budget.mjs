import { readdirSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { join, relative, sep } from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const files = [];

function collect(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) collect(path);
    else if (entry.isFile()) files.push(path);
  }
}

collect(dist);
const sizes = files.map((path) => ({
  path: relative(root, path).split(sep).join('/'),
  bytes: gzipSync(readFileSync(path)).byteLength,
})).sort((a, b) => b.bytes - a.bytes);
const total = sizes.reduce((sum, file) => sum + file.bytes, 0);
const renderer = sizes.filter((file) => /dist\/(assets\/index-.*\.(js|css)|index\.html|registerSW\.js|manifest\.webmanifest)$/.test(file.path));
const rendererTotal = renderer.reduce((sum, file) => sum + file.bytes, 0);

for (const file of sizes) console.log(`${file.path}: ${(file.bytes / 1000).toFixed(2)} kB gzip`);
console.log(`Complete dist gzip: ${(total / 1000).toFixed(2)} kB (${total} bytes; budget 3500.00 kB)`);
console.log(`Initial renderer gzip: ${(rendererTotal / 1000).toFixed(2)} kB (${rendererTotal} bytes; budget 600.00 kB)`);
if (total > 3_500_000 || rendererTotal > 600_000) process.exitCode = 1;
