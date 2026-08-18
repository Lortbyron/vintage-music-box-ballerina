import { build } from 'esbuild';
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const dev = process.argv.includes('--dev');

const result = await build({
  entryPoints: ['src/main.js'],
  bundle: true,
  format: 'iife',
  target: ['es2020'],
  minify: !dev,
  legalComments: 'none',
  write: false,
  logLevel: 'info',
});

const js = result.outputFiles[0].text;
const shell = await readFile('src/shell.html', 'utf8');
if (!shell.includes('/*APP*/')) throw new Error('src/shell.html is missing the /*APP*/ marker');

// The bundle can contain "$&"-style sequences, so pass a function to replace().
const html = shell.replace('/*APP*/', () => js);

// Root copy so the repo can be served or opened directly; dist/ is what
// Vercel publishes, so nothing but the finished page is ever exposed.
await writeFile('index.html', html);
await mkdir('dist', { recursive: true });
await writeFile('dist/index.html', html);

const kb = (n) => (n / 1024).toFixed(1) + ' kB';
console.log(`\nindex.html  ${kb(Buffer.byteLength(html))}  (bundle ${kb(Buffer.byteLength(js))})`);
