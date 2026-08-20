# Vintage Music Box Ballerina

Wind it up and watch her turn.

Vintage Music Box Ballerina is an interactive, fully procedural antique music
box that runs in your browser. Wind the brass key, let go, and a Swiss cylinder
movement plays a delicate music box melody while a porcelain ballerina rises and
turns in time with it. As the mainspring lets down, the tempo and volume gently fall away
until the movement comes to rest.

Every mesh, texture, material, animation and note is generated in code. Nothing
is imported: no models, no image files, no audio samples, no fonts.

> [!NOTE]
> This is a concept piece. It is a study in procedural geometry, physically
> based materials and real time audio synthesis, not a simulation of any
> particular historical instrument.

## Highlights

- A complete antique casket built from swept profiles and lathed sections, with
  no imported 3D models
- A working comb and cylinder movement: pinned cylinder, graduated steel comb,
  a three step going train and a butterfly fly governor that turns 257 times for
  every turn of the cylinder
- Cylinder pins placed from the score itself, so what you see turning is exactly
  what you hear
- A porcelain ballerina with jointed arms, a five layer lace tutu that trails her
  turn, and five poses
- A real planar mirror in the glazed lid, reflecting the dancer as she turns
- Five public domain cylinders, each with its own cabinet finish and dancer
- Wood, brass, velvet, lace, patina and antique mirror foxing, all baked pixel
  by pixel at load time
- Comb tooth synthesis with inharmonic partials, a generated room impulse
  response and a spring driven tempo curve
- A self contained experience in a single `index.html`, powered by Three.js

## Try it locally

```bash
npm install
npm run build
npx serve .
```

Then open the local address that is printed.

`build.mjs` writes the finished page twice: `index.html` at the root, so the repo
can be served or opened as is, and `dist/index.html`, which is what gets
published.

## Tests

```bash
npm test              # unit tests, via the node:test runner
npm run test:coverage # the same run, with a per-file coverage report
```

The suite covers the parts that need no browser: the maths and noise helpers,
the score compiler, the cabinet dimensions and finishes, and the geometry
builders. No test framework is installed — it is all `node --test`.

## Controls

| Action                | Control                                                       |
| --------------------- | ------------------------------------------------------------- |
| Wind the movement     | Drag the brass key on the right, round and round, then let go |
| Open or close the lid | Click or tap the lid, or press `Space`                        |
| Change cylinder       | Pick a tune from the rail                                     |
| Orbit the box         | Click or touch and drag the background                        |
| Zoom                  | Mouse wheel or pinch                                          |
| Mute                  | The `♪` button                                                |
| How it works          | The `?` button                                                |

## The spring

The mainspring runs from full to empty over about eighty seconds of play. Speed
holds near constant while there is torque and then tapers away:

```
speed(w) = clamp(0.34 + 1.10w, 0.34, 1) · smoothstep(0, 0.024, w)
```

The pitches never sag as it slows, because a tuned steel tooth cannot go flat.
That is precisely what makes a real music box sound like it is running down.

## The cylinders

All five arrangements are public domain.

| Tune         | Composer                       | Finish                 |
| ------------ | ------------------------------ | ---------------------- |
| Für Elise    | Ludwig van Beethoven, 1810     | Walnut & Brass         |
| Swan Lake    | Pyotr Ilyich Tchaikovsky, 1876 | Ebony & Silver         |
| Greensleeves | Traditional English, c. 1580   | Rosewood & Gilt        |
| Wiegenlied   | Johannes Brahms, 1868          | Birdseye Maple & Pearl |
| Canon in D   | Johann Pachelbel, c. 1680      | Mahogany & Rose Gold   |

## Support the project

If this sparked an idea, or you would like to support more experimental
projects like this, you can buy me a coffee here: <!-- add your link -->. No
pressure. The best support is enjoying it and sharing it with someone who might
like it. ☕

## Licensing

Vintage Music Box Ballerina is available under the
[PolyForm Noncommercial License 1.0.0](LICENSE.md). You may study, share and
adapt it for permitted noncommercial purposes while keeping the required
copyright and license notices.

Commercial use requires a separate commercial license. This includes use in a
paid product, client project, or other business activity. Write to
<creativeaiestudio@gmail.com> for the next step.

This project is source available. It is not an OSI approved open source project.
Third party libraries remain covered by their own licenses. See
[Third party notices](THIRD-PARTY-NOTICES.md).

## Creator and contact

Created by lortbyron.

Find [@lortbyron](https://github.com/lortbyron) on GitHub.

Send email to <creativeaiestudio@gmail.com>.

Copyright © 2026 lortbyron.
