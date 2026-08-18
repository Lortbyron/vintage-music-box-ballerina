/* ------------------------------------------------------------------ *
 * The cylinders.                                                      *
 *                                                                     *
 * Notation: whitespace-separated `pitch:duration` tokens. Duration is  *
 * counted in sixteenth notes; `r` is a rest; `+` stacks a chord.       *
 * Every melody here is public domain (all composers d. before 1900).   *
 * ------------------------------------------------------------------ */

const SEMI = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };

export function noteToMidi(name) {
  const m = /^([a-gA-G])([#b]*)(-?\d+)$/.exec(name.trim());
  if (!m) return null;
  let semi = SEMI[m[1].toLowerCase()];
  for (const ch of m[2]) semi += ch === '#' ? 1 : -1;
  return (parseInt(m[3], 10) + 1) * 12 + semi;
}

export const midiToFreq = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

/** Turns a track string into timed events and reports its total length. */
function parseTrack(src, voice, baseVel) {
  const events = [];
  let beat = 0;
  for (const tok of src.split(/\s+/)) {
    if (!tok) continue;
    const [head, durStr] = tok.split(':');
    const dur = durStr ? parseFloat(durStr) : 1;
    if (head !== 'r') {
      for (const p of head.split('+')) {
        const midi = noteToMidi(p);
        if (midi != null) events.push({ beat, midi, dur, voice, vel: baseVel });
      }
    }
    beat += dur;
  }
  return { events, length: beat };
}

export function compileTune(tune) {
  const mel = parseTrack(tune.melody, 'melody', 1.0);
  const bas = parseTrack(tune.bass, 'bass', 0.52);
  const loop = Math.max(mel.length, bas.length);
  const events = [...mel.events, ...bas.events].sort((a, b) => a.beat - b.beat || a.midi - b.midi);

  // Give the arrangement a little breath: gentle stress on the downbeats and
  // a touch of extra weight on the highest note of each phrase.
  const perBar = tune.barLength || 16;
  for (const e of events) {
    const inBar = e.beat % perBar;
    let v = e.vel;
    if (inBar === 0) v *= 1.16;
    else if (inBar % (perBar / 2) === 0) v *= 1.06;
    else if (inBar % 2 !== 0) v *= 0.88;
    if (e.voice === 'bass' && e.midi < 48) v *= 0.78;
    e.vel = v;
  }

  const pitches = [...new Set(events.map((e) => e.midi))].sort((a, b) => a - b);
  return { ...tune, events, loop, pitches };
}

export const TUNES = [
  {
    id: 'elise',
    title: 'Für Elise',
    composer: 'Ludwig van Beethoven',
    year: '1810',
    bpm: 66,
    barLength: 6,
    finish: 'walnut',
    dancer: 'blush',
    melody: `
      e5:1 d#5:1 e5:1 d#5:1 e5:1 b4:1 d5:1 c5:1
      a4:2 r:1 c4:1 e4:1 a4:1
      b4:2 r:1 e4:1 g#4:1 b4:1
      c5:2 r:1 e4:1 e5:1 d#5:1
      e5:1 d#5:1 e5:1 d#5:1 e5:1 b4:1 d5:1 c5:1
      a4:2 r:1 c4:1 e4:1 a4:1
      b4:2 r:1 e4:1 c5:1 b4:1
      a4:6 r:2
    `,
    bass: `
      r:8
      a2:2 e3:2 a3:2
      e2:2 e3:2 g#3:2
      a2:2 e3:2 a3:2
      r:8
      a2:2 e3:2 a3:2
      e2:2 e3:2 g#3:2
      a2:2 e3:2 a3:2 r:2
    `,
  },
  {
    id: 'swan',
    title: 'Swan Lake',
    composer: 'Pyotr Ilyich Tchaikovsky',
    year: '1876',
    bpm: 58,
    barLength: 16,
    finish: 'ebony',
    dancer: 'moonlight',
    melody: `
      r:14 b4:2
      f#5:6 e5:2 d5:4 c#5:2 b4:2
      b4:4 f#4:2 b4:2 d5:4 c#5:2 b4:2
      a#4:8 f#4:4 a#4:4
      b4:6 c#5:2 d5:4 e5:4
      f#5:6 e5:2 d5:4 c#5:2 b4:2
      b4:4 f#5:4 b5:4 a5:2 g5:2
      f#5:8 e5:4 d5:4
      c#5:8 b4:8
    `,
    bass: `
      r:16
      b2:4 f#3:4 b3:4 f#3:4
      b2:4 f#3:4 b3:4 f#3:4
      f#2:4 c#3:4 f#3:4 c#3:4
      b2:4 f#3:4 b3:4 d4:4
      b2:4 f#3:4 b3:4 f#3:4
      g2:4 d3:4 g3:4 d3:4
      f#2:4 c#3:4 f#3:4 c#3:4
      b2:8 f#3:8
    `,
  },
  {
    id: 'greensleeves',
    title: 'Greensleeves',
    composer: 'Traditional English',
    year: 'c. 1580',
    bpm: 78,
    barLength: 12,
    finish: 'rosewood',
    dancer: 'sage',
    melody: `
      r:10 a4:2
      c5:4 d5:2 e5:3 f5:1 e5:2
      d5:4 b4:2 g4:3 a4:1 b4:2
      c5:4 a4:2 a4:3 g#4:1 a4:2
      b4:4 g#4:2 e4:6
      c5:4 d5:2 e5:3 f5:1 e5:2
      d5:4 b4:2 g4:3 a4:1 b4:2
      c5:4 a4:2 a4:3 g#4:1 a4:2
      b4:4 g#4:2 a4:6
      g5:6 g5:3 f5:1 e5:2
      d5:4 b4:2 g4:3 a4:1 b4:2
      c5:4 a4:2 a4:3 g#4:1 a4:2
      b4:4 g#4:2 e4:6
      g5:6 g5:3 f5:1 e5:2
      d5:4 b4:2 g4:3 a4:1 b4:2
      c5:4 a4:2 a4:3 g#4:1 a4:2
      b4:4 g#4:2 a4:6
    `,
    bass: `
      r:12
      a2:4 e3:4 a3:4
      g2:4 d3:4 g3:4
      a2:4 e3:4 a3:4
      e2:4 b2:4 e3:4
      a2:4 e3:4 a3:4
      g2:4 d3:4 g3:4
      a2:4 e3:4 a3:4
      e2:4 b2:4 e3:4
      c3:4 g3:4 c4:4
      g2:4 d3:4 g3:4
      a2:4 e3:4 a3:4
      e2:4 b2:4 e3:4
      c3:4 g3:4 c4:4
      g2:4 d3:4 g3:4
      a2:4 e3:4 a3:4
      e2:4 b2:4 a2:4
    `,
  },
  {
    id: 'wiegenlied',
    title: 'Wiegenlied',
    composer: 'Johannes Brahms',
    year: '1868',
    bpm: 72,
    barLength: 12,
    finish: 'maple',
    dancer: 'porcelain',
    melody: `
      r:8 e4:2 e4:2
      g4:8 e4:2 e4:2
      g4:8 e4:2 g4:2
      c5:8 b4:4
      a4:4 a4:4 g4:4
      d4:2 e4:2 f4:4 d4:4
      d4:2 e4:2 f4:4 d4:4
      f4:4 e4:4 d4:4
      c4:8 r:4
      g4:4 c5:8
      c5:4 a4:4 c5:4
      g4:4 c5:8
      c5:4 a4:4 c5:4
      g4:4 e5:4 d5:4
      c5:4 b4:4 a4:4
      g4:4 f4:4 e4:4
      d4:4 c4:8
    `,
    bass: `
      r:12
      c3:4 g3:4 e3:4
      c3:4 g3:4 e3:4
      c3:4 g3:4 e3:4
      g2:4 d3:4 f3:4
      g2:4 d3:4 f3:4
      g2:4 d3:4 f3:4
      g2:4 d3:4 b3:4
      c3:4 g3:4 e3:4
      c3:4 g3:4 e3:4
      f2:4 c3:4 a3:4
      c3:4 g3:4 e3:4
      f2:4 c3:4 a3:4
      c3:4 g3:4 e3:4
      g2:4 d3:4 f3:4
      c3:4 g3:4 e3:4
      g2:4 c3:8
    `,
  },
  {
    id: 'canon',
    title: 'Canon in D',
    composer: 'Johann Pachelbel',
    year: 'c. 1680',
    bpm: 62,
    barLength: 16,
    finish: 'mahogany',
    dancer: 'gilt',
    melody: `
      f#5:8 e5:8
      d5:8 c#5:8
      b4:8 a4:8
      b4:8 c#5:8
      f#5:4 e5:4 d5:4 c#5:4
      b4:4 a4:4 b4:4 c#5:4
      d5:4 c#5:4 b4:4 a4:4
      g4:4 f#4:4 g4:4 e4:4
    `,
    bass: `
      d3:4 a3:4 a2:4 e3:4
      b2:4 f#3:4 f#2:4 c#3:4
      g2:4 d3:4 d3:4 a3:4
      g2:4 d3:4 a2:4 e3:4
      d3:4 a3:4 a2:4 e3:4
      b2:4 f#3:4 f#2:4 c#3:4
      g2:4 d3:4 d3:4 a3:4
      g2:4 d3:4 a2:4 e3:4
    `,
  },
].map(compileTune);
