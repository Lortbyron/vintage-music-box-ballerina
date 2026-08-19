/**
 * Renders the demo reel to demo-reel.mp4.
 *
 * Picture: Chrome draws one frame per simulated time slice via the app's
 * deterministic stepper; the PNGs are piped straight into ffmpeg, never
 * touching disk. Sound: the same note events are replayed through an
 * OfflineAudioContext using the app's own synthesiser, so the two passes agree
 * by construction rather than by luck.
 */
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const ROOT = path.resolve(import.meta.dirname, '..');
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

/* ----------------------------- options ----------------------------- */
const argv = Object.fromEntries(
  process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => {
    const [k, v = 'true'] = a.replace(/^--/, '').split('=');
    return [k, v];
  }),
);

const PRESETS = {
  default: { width: 1920, height: 1080 },
  social: { width: 1080, height: 1920 },
  square: { width: 1080, height: 1080 },
  preview: { width: 1280, height: 720, fps: 30 },
};
const preset = PRESETS[argv.preset || 'default'] || PRESETS.default;

const WIDTH = +(argv.width || preset.width);
const HEIGHT = +(argv.height || preset.height);
const FPS = +(argv.fps || preset.fps || 60);
const OUT = argv.out || 'demo-reel.mp4';
const SECONDS = argv.seconds ? +argv.seconds : null;
const CRF = +(argv.crf || 22);
const FORMAT = argv.format || 'jpeg';   // jpeg encodes ~3x faster than png

const log = (...a) => console.log('  ', ...a);

/* ------------------------- tiny static server ----------------------- */
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.jpg': 'image/jpeg' };
function serve(dir) {
  return new Promise((resolve) => {
    const server = createServer(async (req, res) => {
      const rel = decodeURIComponent(req.url.split('?')[0]);
      const file = path.join(dir, rel === '/' ? 'index.html' : rel);
      if (!file.startsWith(dir) || !existsSync(file)) { res.writeHead(404).end(); return; }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
      res.end(await readFile(file));
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

/* ------------------------------- main ------------------------------- */
if (!existsSync(CHROME)) {
  console.error(`No Chrome at ${CHROME}. Pass --chrome=<path> or install Google Chrome.`);
  process.exit(1);
}
if (!existsSync(path.join(ROOT, 'index.html'))) {
  console.error('index.html is missing — run `npm run build` first.');
  process.exit(1);
}

console.log(`\n  Vintage Music Box Ballerina — demo reel`);
console.log(`   ${WIDTH}x${HEIGHT} @ ${FPS} fps, crf ${CRF}, ${FORMAT} frames -> ${OUT}\n`);

const { server, port } = await serve(ROOT);

const browser = await puppeteer.launch({
  executablePath: argv.chrome || CHROME,
  headless: true,
  args: [
    '--headless=new',
    '--hide-scrollbars',
    '--mute-audio',
    '--enable-gpu',
    '--use-angle=metal',
    '--enable-unsafe-swiftshader',
    '--disable-frame-rate-limit',
    '--autoplay-policy=no-user-gesture-required',
    `--window-size=${WIDTH},${HEIGHT}`,
  ],
});

try {
  const page = await browser.newPage();
  await page.setViewport({ width: WIDTH, height: HEIGHT, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => console.error('   page error:', e.message));

  log('loading…');
  await page.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'load' });
  await page.waitForFunction('window.__bx && window.__bx.S && window.__bx.S.ready', { timeout: 60000 });

  const gpu = await page.evaluate(() => {
    const gl = document.getElementById('c').getContext('webgl2') || document.getElementById('c').getContext('webgl');
    const d = gl && gl.getExtension('WEBGL_debug_renderer_info');
    return d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : 'unknown';
  });
  log('renderer:', gpu);

  // Let the app's own reveal fade finish before freezing its clock: it runs
  // off wall time, so grabbing the wheel mid-fade would bake a different
  // brightness into the first second on every run.
  await new Promise((r) => setTimeout(r, 1600));

  log('staging the shot list…');
  await page.evaluate(await readFile(path.join(ROOT, 'tools/director.js'), 'utf8'));

  const duration = SECONDS ?? (await page.evaluate('window.__director.duration'));
  const total = Math.round(duration * FPS);
  log(`${total} frames (${duration.toFixed(1)} s)\n`);

  /* ------------------------- picture pass -------------------------- */
  const ff = spawn('ffmpeg', [
    '-y', '-loglevel', 'error',
    '-f', 'image2pipe', '-framerate', String(FPS), '-i', 'pipe:0',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', String(CRF),
    '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
    path.join(ROOT, '.tmp-video.mp4'),
  ], { stdio: ['pipe', 'inherit', 'inherit'] });

  const t0 = Date.now();
  for (let i = 0; i < total; i++) {
    // One round trip: step and read the pixels back in the same page turn.
    const dataUrl = await page.evaluate(
      (idx, fps, fmt) => window.__director.frame(idx, fps, fmt), i, FPS, FORMAT,
    );
    const shot = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
    if (!ff.stdin.write(shot)) await new Promise((r) => ff.stdin.once('drain', r));

    if (i % Math.max(1, Math.round(FPS)) === 0 || i === total - 1) {
      const pct = ((i + 1) / total) * 100;
      const el = (Date.now() - t0) / 1000;
      const eta = el / Math.max(1, i + 1) * (total - i - 1);
      process.stdout.write(`\r   frame ${i + 1}/${total}  ${pct.toFixed(1)}%  eta ${eta.toFixed(0)}s     `);
    }
  }
  ff.stdin.end();
  await new Promise((res, rej) => ff.on('close', (c) => (c === 0 ? res() : rej(new Error('ffmpeg exited ' + c)))));
  process.stdout.write('\n');
  log(`picture done in ${((Date.now() - t0) / 1000).toFixed(0)}s`);

  /* -------------------------- sound pass --------------------------- */
  log('rendering audio offline…');
  const wavB64 = await page.evaluate(async (dur) => {
    const B = window.__bx;
    const notes = window.__director.notes;
    const mech = window.__director.mech || [];
    const SR = 48000;
    const off = new OfflineAudioContext(2, Math.ceil(SR * (dur + 2.5)), SR);

    // Re-instantiate the synth's prototype against the offline context, so the
    // reel is voiced by exactly the same code that plays live.
    const synth = Object.create(Object.getPrototypeOf(B.audio));
    synth.ctx = off;
    synth.buffers = new Map();
    synth.muted = false;
    synth._volume = 1;
    synth.ready = true;
    synth._build();
    synth.prepare([...new Set(notes.map((n) => n.midi))]);
    synth.setLid(1);
    for (const n of notes) synth.note(n.midi, n.vel, n.t, n.pan);

    // The movement's own noises: the ratchet under the key, the hinge, the
    // governor's bed of air, the last thunk as it stops. Without these the
    // winding shot is four seconds of a key turning in silence.
    // Balanced by ear against the comb: live, these sit under your hands and
    // the room fills them in; on a reel, played back on a phone speaker, the
    // hinge in particular disappears without help.
    const LIFT = { ratchet: 1.5, hinge: 4.0, windDown: 2.0 };
    const at = (kind, fn) => { synth._volume = LIFT[kind] || 1; fn(); synth._volume = 1; };
    for (const m of mech) {
      if (m.kind === 'ratchet') at('ratchet', () => synth.ratchet(m.strength, m.t));
      else if (m.kind === 'hinge') at('hinge', () => synth.hinge(m.opening, m.t));
      else if (m.kind === 'windDown') at('windDown', () => synth.windDown(m.t));
      else if (m.kind === 'whirr') synth.setWhirr(m.level, m.rate, m.t);
    }

    const buf = await off.startRendering();

    // The synth is voiced for a live master where the odd peak is harmless;
    // written straight to 16-bit it would clip at the loudest strikes. Scale
    // the whole render to leave a decibel of headroom instead of clamping
    // sample by sample.
    let peak = 0;
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > peak) peak = a; }
    }
    const gain = peak > 0 ? Math.min(1, 0.89 / peak) : 1;

    // Pack to 16-bit PCM WAV.
    const len = buf.length, ch = 2;
    const out = new DataView(new ArrayBuffer(44 + len * ch * 2));
    const str = (o, s) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
    str(0, 'RIFF'); out.setUint32(4, 36 + len * ch * 2, true); str(8, 'WAVEfmt ');
    out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, ch, true);
    out.setUint32(24, SR, true); out.setUint32(28, SR * ch * 2, true);
    out.setUint16(32, ch * 2, true); out.setUint16(34, 16, true);
    str(36, 'data'); out.setUint32(40, len * ch * 2, true);
    const L = buf.getChannelData(0), R = buf.numberOfChannels > 1 ? buf.getChannelData(1) : L;
    let o = 44;
    for (let i = 0; i < len; i++) {
      for (const s of [L[i] * gain, R[i] * gain]) {
        const v = Math.max(-1, Math.min(1, s));
        out.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true);
        o += 2;
      }
    }
    let bin = '';
    const bytes = new Uint8Array(out.buffer);
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return { wav: btoa(bin), notes: notes.length, mech: mech.length, peak: +peak.toFixed(3), gain: +gain.toFixed(3) };
  }, duration);

  const wavPath = path.join(ROOT, '.tmp-audio.wav');
  await (await import('node:fs/promises')).writeFile(wavPath, Buffer.from(wavB64.wav, 'base64'));
  log(`${wavB64.notes} notes + ${wavB64.mech} mechanism events, peak ${wavB64.peak} -> gain ${wavB64.gain}`);

  /* ----------------------------- mux ------------------------------- */
  log('muxing…');
  await new Promise((res, rej) => {
    const m = spawn('ffmpeg', [
      '-y', '-loglevel', 'error',
      '-i', path.join(ROOT, '.tmp-video.mp4'),
      '-i', wavPath,
      '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k',
      '-shortest', '-movflags', '+faststart',
      path.join(ROOT, OUT),
    ], { stdio: 'inherit' });
    m.on('close', (c) => (c === 0 ? res() : rej(new Error('mux failed ' + c))));
  });

  const { unlink, stat } = await import('node:fs/promises');
  await unlink(path.join(ROOT, '.tmp-video.mp4')).catch(() => {});
  await unlink(wavPath).catch(() => {});
  const size = (await stat(path.join(ROOT, OUT))).size;
  console.log(`\n   ${OUT} — ${(size / 1048576).toFixed(1)} MB\n`);
} finally {
  await browser.close();
  server.close();
}
