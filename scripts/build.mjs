import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const mimeTypes = { html: 'text/html', css: 'text/css', mjs: 'text/javascript', json: 'application/json', svg: 'image/svg+xml' };
const assets = {};
for (const name of (await readdir(`${root}web`)).sort()) {
  const type = mimeTypes[name.split('.').at(-1)];
  if (!type) throw new Error(`Unsupported web asset: ${name}`);
  assets[`/${name}`] = { type: `${type}; charset=utf-8`, body: await readFile(`${root}web/${name}`, 'utf8') };
}
const source = await readFile(`${root}worker/index.js`, 'utf8');
const manifest = await readFile(`${root}.openai/hosting.json`, 'utf8');
if (JSON.parse(manifest).static) throw new Error('Worker manifest must not declare static hosting');
await mkdir(`${root}dist/server`, { recursive: true });
await mkdir(`${root}dist/.openai`, { recursive: true });
await writeFile(`${root}dist/server/index.js`, `const STATIC_ASSETS = ${JSON.stringify(assets)};\n${source}`);
await writeFile(`${root}dist/.openai/hosting.json`, manifest);
console.log(`Built Worker with ${Object.keys(assets).length} embedded web assets`);
