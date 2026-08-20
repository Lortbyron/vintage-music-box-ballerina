import test from 'node:test';
import assert from 'node:assert/strict';

import { noteToMidi, midiToFreq, compileTune, TUNES } from '../src/audio/tunes.js';

const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} !~= ${b}`);

test('noteToMidi maps scientific pitch notation to MIDI numbers', () => {
  assert.equal(noteToMidi('c-1'), 0);
  assert.equal(noteToMidi('c4'), 60);
  assert.equal(noteToMidi('a4'), 69);
  assert.equal(noteToMidi('b4'), 71);
  assert.equal(noteToMidi('c5'), 72);
  assert.equal(noteToMidi('g9'), 127);
});

test('noteToMidi handles accidentals, case and surrounding space', () => {
  assert.equal(noteToMidi('c#4'), 61);
  assert.equal(noteToMidi('db4'), 61);
  assert.equal(noteToMidi('bb3'), 58);
  assert.equal(noteToMidi('c##4'), 62);
  assert.equal(noteToMidi('cbb4'), 58);
  assert.equal(noteToMidi('A4'), noteToMidi('a4'));
  assert.equal(noteToMidi('  f#5  '), noteToMidi('f#5'));
});

test('noteToMidi rejects anything that is not a pitch', () => {
  for (const bad of ['', 'r', 'h4', '4', 'c', 'c4x', 'c#', '#4', 'c4.5']) {
    assert.equal(noteToMidi(bad), null, `expected null for ${JSON.stringify(bad)}`);
  }
});

test('midiToFreq is anchored on A440 and doubles every octave', () => {
  close(midiToFreq(69), 440);
  close(midiToFreq(81), 880);
  close(midiToFreq(57), 220);
  close(midiToFreq(60), 261.625565);
  close(midiToFreq(70) / midiToFreq(69), Math.pow(2, 1 / 12));
});

test('compileTune turns tracks into sorted, timed events', () => {
  const t = compileTune({
    id: 'x', barLength: 4,
    melody: 'c4:1 r:1 e4:2',
    bass: 'c3:4',
  });
  assert.equal(t.id, 'x', 'the source tune is preserved');
  assert.equal(t.loop, 4);
  assert.deepEqual(t.pitches, [48, 60, 64]);

  const beats = t.events.map((e) => e.beat);
  assert.deepEqual(beats, [...beats].sort((a, b) => a - b), 'events must be time-ordered');
  assert.deepEqual(
    t.events.map((e) => [e.beat, e.midi, e.dur, e.voice]),
    [[0, 48, 4, 'bass'], [0, 60, 1, 'melody'], [2, 64, 2, 'melody']],
  );
});

test('compileTune stacks chords on one beat and skips rests', () => {
  const t = compileTune({ id: 'c', melody: 'c4+e4+g4:2 r:2 c4:2', bass: 'r:6' });
  const chord = t.events.filter((e) => e.beat === 0);
  assert.deepEqual(chord.map((e) => e.midi), [60, 64, 67]);
  assert.equal(t.events.length, 4, 'rests produce no events');
  assert.equal(t.loop, 6);
});

test('compileTune defaults a missing duration to one sixteenth', () => {
  const t = compileTune({ id: 'd', melody: 'c4 d4 e4', bass: '' });
  assert.deepEqual(t.events.map((e) => [e.beat, e.dur]), [[0, 1], [1, 1], [2, 1]]);
  assert.equal(t.loop, 3);
});

test('compileTune loops on the longer of the two tracks', () => {
  assert.equal(compileTune({ id: 'l', melody: 'c4:8', bass: 'c3:32' }).loop, 32);
  assert.equal(compileTune({ id: 'l', melody: 'c4:40', bass: 'c3:4' }).loop, 40);
});

test('compileTune accents downbeats and lightens offbeats', () => {
  const t = compileTune({ id: 'a', barLength: 16, melody: 'c5:8 d5:7 e5:1', bass: 'r:16' });
  const [down, half, off] = t.events;      // beats 0, 8 and 15
  assert.equal(down.beat, 0);
  assert.equal(half.beat, 8);
  assert.equal(off.beat, 15);
  close(down.vel, 1.16);
  close(half.vel, 1.06);
  close(off.vel, 0.88);
});

test('compileTune softens the deepest bass notes', () => {
  const t = compileTune({ id: 'b', barLength: 16, melody: 'r:4', bass: 'c2:2 c4:2' });
  const [low, high] = t.events;
  assert.ok(low.midi < 48 && high.midi >= 48);
  close(low.vel, 0.52 * 1.16 * 0.78);
  close(high.vel, 0.52);
});

test('compileTune defaults barLength to 16', () => {
  const t = compileTune({ id: 'n', melody: 'c5:16 d5:1', bass: 'r:17' });
  close(t.events[0].vel, 1.16);            // beat 0
  close(t.events[1].vel, 1.16);            // beat 16 is the next downbeat
});

test('every shipped cylinder compiles into a playable score', () => {
  assert.equal(TUNES.length, 5);
  const ids = TUNES.map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length, 'cylinder ids must be unique');

  for (const t of TUNES) {
    assert.ok(t.title && t.composer && t.year, `${t.id} is missing credits`);
    assert.ok(t.bpm > 0 && t.bpm < 240, `${t.id} has an implausible tempo`);
    assert.ok(t.finish && t.dancer, `${t.id} has no cabinet or dancer`);
    assert.ok(t.loop > 0, `${t.id} has no length`);
    assert.ok(t.events.length > 8, `${t.id} is suspiciously empty`);
    assert.ok(t.pitches.length > 1, `${t.id} needs more than one tooth`);

    assert.deepEqual(t.pitches, [...t.pitches].sort((a, b) => a - b));
    assert.equal(new Set(t.pitches).size, t.pitches.length);

    for (const e of t.events) {
      assert.ok(t.pitches.includes(e.midi), `${t.id}: ${e.midi} missing from the comb`);
      assert.ok(e.beat >= 0 && e.beat < t.loop, `${t.id}: event at ${e.beat} outside the loop`);
      assert.ok(e.dur > 0, `${t.id}: non-positive duration`);
      assert.ok(e.vel > 0 && e.vel <= 2, `${t.id}: velocity ${e.vel} out of range`);
      assert.ok(e.voice === 'melody' || e.voice === 'bass', `${t.id}: odd voice ${e.voice}`);
      // Every pitch has to be strikeable by a real comb.
      assert.ok(e.midi >= 24 && e.midi <= 108, `${t.id}: ${e.midi} off the comb`);
    }
    assert.ok(t.events.some((e) => e.voice === 'bass'), `${t.id} has no bass`);
    assert.ok(t.events.some((e) => e.voice === 'melody'), `${t.id} has no melody`);

    // Bass never sits above the melody's centre of gravity.
    const avg = (v) => v.reduce((a, b) => a + b, 0) / v.length;
    const mel = t.events.filter((e) => e.voice === 'melody').map((e) => e.midi);
    const bas = t.events.filter((e) => e.voice === 'bass').map((e) => e.midi);
    assert.ok(avg(bas) < avg(mel), `${t.id}: bass is not below the melody`);
  }
});

test('compiling a shipped cylinder twice is idempotent', () => {
  const again = compileTune(TUNES[0]);
  assert.equal(again.loop, TUNES[0].loop);
  assert.deepEqual(again.pitches, TUNES[0].pitches);
});
