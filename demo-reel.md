# Demo reel

The choreography for the reel, and how it is rendered.

This is not an attract mode. An attract mode is the product running itself,
live and interactive, driven through the same input layer a person uses. This
is a rendered artefact: a forty-six second film of the object, produced from
source by `npm run video`. It ages the way a compiled binary ages — change the
wood and the next render has it — but it does not react to anyone.

It is rendered **offline**, not captured live. `window.__bx.step(1, 1/fps)`
advances the whole simulation by an exact time slice, so the renderer can take
as long as it likes per frame and the result is identical on any machine: no
dropped frames, no timing jitter, no thermal throttling in the middle of a
camera move. The audio is rendered separately through an `OfflineAudioContext`
driven by the same note events, then muxed on, so picture and sound come from
one deterministic pass.

The reusable version of everything below lives in `demo-reel-playbook.md`,
outside this repo — this file is only what is specific to this box.

```bash
npm run video                 # 1920x1080, 60 fps, ~46 s -> demo-reel.mp4
npm run video -- --preset=social   # 1080x1920 vertical
npm run video -- --fps=30 --width=1280 --height=720 --seconds=20
```

## The sequence

Times are in seconds. Camera positions are spherical around the case:
`r` = distance, `θ` = azimuth (π is dead front), `φ` = polar angle from
straight up, and `target` is the point the lens is aimed at.

| # | Time | Beat | Camera | What happens |
| --- | --- | --- | --- | --- |
| 1 | 0.0 – 5.0 | **Closed** | r 96 → 74, θ π+0.30, φ 1.06 | Out of black. A slow push toward a shut casket sitting on its doily. Nothing moves but the dust. |
| 2 | 5.0 – 8.5 | **The lid** | r 74 → 68, φ 1.06 → 0.92 | The catch releases and the vitrine swings up. The mirror swings into view with it. |
| 3 | 8.5 – 12.4 | **Winding** | r 57 → 25, θ → π+0.74, φ → 1.04, target on the key | Push in on the brass key. It turns, three and a half times, clicking. The reserve fills. |
| 4 | 12.5 – 19.0 | **First bars** | r 44 → 62, θ drifts −0.35, φ → 0.90 | The key is released. The comb speaks, the dais rises, she begins to turn. Pull back to the full case. |
| 5 | 19.0 – 25.5 | **The movement** | r 55 → 21, θ → π+0.08, φ → 1.16 | Down into the mechanism: cylinder pins sweeping the comb, the going train, the fly smearing into a disc. |
| 6 | 25.5 – 32.0 | **The dancer** | r 21 → 31, θ → π+0.42, φ → 1.02, target between her and the glass | She turns below, her reflection above. Framed wide enough to hold both — at a tighter framing the mirror falls out of shot and the point of the piece goes with it. |
| 7 | 32.0 – 38.5 | **The cylinder change** | r 21 → 58, φ → 0.88 | Pull back; the cylinder swaps to *Swan Lake* and the cabinet turns to ebony and silver under the move. |
| 8 | 38.5 – 44.0 | **Letting down** | r 58 → 70, θ drifts +0.40 | Wide again. The spring runs out: tempo and volume fall away, she slows and settles. |
| 9 | 44.0 – 46.0 | **Close** | hold | The lid comes down. Fade to black. |

## Notes on the staging

**The push in step 1 is slow on purpose.** Five seconds of almost nothing buys
the moment the lid opens; if the reel starts busy, nothing later reads as an
event.

**Step 3 gets the key large in frame.** The single most common question about
the piece is "how do I start it", and the reel should answer that by showing
rather than captioning.

**Step 6 is the shot the whole piece exists for** — her, turning, with her
reflection above her. The lid sits near-upright precisely so the mirror aims
down the front of the case where she stands.

**Step 7 changes cylinder mid-move.** Swapping the finish while the camera is
travelling hides the one-frame texture swap and makes the change feel like part
of the choreography.

**Step 8 needs the full six seconds.** The spring's taper is the character of
the whole object, and a rushed fade would throw away the best sound in it.

## Rendering notes

The renderer forces the top quality preset and disables the adaptive quality
manager: it exists to protect a live frame rate, and an offline render has no
frame rate to protect.

Three things had to be taken away from the app before the render was correct,
and each one was found by the output being wrong rather than by reading the
code:

**The app's animation loop must be stopped.** `setAnimationLoop` keeps running
during a render, so between director calls the app advanced its own simulation
with real-world dt *and* repainted the canvas after our frame. The render was
double-stepped, non-deterministic, and three times slower than it needed to be.
`renderer.setAnimationLoop(null)` is the first thing the director does.

**The canvas must be read in the same turn as the draw.** With
`preserveDrawingBuffer` off — the right setting for a live page — the back
buffer is gone once the compositor has taken it, so an out-of-band screenshot
catches a stale frame or a blank one. The director returns the pixels itself
via `toDataURL`, in the same turn it drew them.

**Two effects run off `performance.now()`**, which is correct live and wrong
offline: a rendered frame takes ~85 ms of wall time instead of 16.7 ms, so the
dust raced five times too fast and the grain reseeded unpredictably. Both are
pinned to simulation time. The app is left alone; the director intercepts.

Grain is switched off entirely for the render. Per-pixel noise that re-rolls
every frame is the pathological case for an inter-frame codec: it drove the
bitrate from 15 Mbit/s to 73 for texture h264 mangles anyway.

Audio is peak-normalised before it is written. The synth is voiced for a live
master where the odd overshoot is harmless; the offline render peaked at 1.33,
which would have clipped hard at 16-bit.

The picture is deterministic in everything that matters — same notes, same
timings, same choreography on every run — but not bit-identical, because GPU
rasterisation order is not. The difference is invisible.

Sound comes in two parts. The comb is collected by wrapping `mech.strike`,
which fires once per note with the tooth index. Pitch comes back from `tune.pitches[tooth]`, velocity is
scaled by the mainspring's volume curve at that instant, and pan is taken from
the tooth's position along the comb — bass to the left, treble to the right,
the way a real comb spreads across the case.

The movement's own noises — the ratchet clicking under the key, the hinge, the
governor's bed of air, the last thunk as it stops — are recorded as their own
event list and replayed through the same synthesiser. Without them the winding
shot is four seconds of a key turning in silence. They are lifted above their
live levels for the reel: under your own hands the room fills them in, but
played back on a phone speaker the hinge disappears without help.

That in turn is why the mechanical calls take an optional absolute time. Live
they fire at `ctx.currentTime`, which in an `OfflineAudioContext` is zero until
rendering starts — every click would land on top of the first frame.
