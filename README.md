# Kashmir Snow Rally — Three.js Technique Sandbox

Interactive Three.js snow rally scene set on a mountain pass in Kashmir featuring a curved **Midnight Black Toyota Urban Cruiser Hyryder**, sculpted roadside snow banks, Himalayan deodar cedars, traditional Kashmiri Dhajji Dewari wooden huts, and distant snow-capped peaks.

Every graphics technique is an independent on/off switch in the floating **Techniques** panel, allowing clean toggling all the way down to the original flat-shaded 1-light baseline:

1. **Layered Noise Snow** — Multi-octave fBm snowdrifts, ploughed roadside banks, varied snow colour, and snow patches on the car and trees.
2. **Tyre-Tread Normal Map** — Pressed 3D normal-mapped tyre treads along the live vehicle and prior rally lines.
3. **Snow Fine Grain** — Granular micro-normal detail and low-light crystalline snow sparkle.
4. **Realistic Scene** — Atmospheric Himalayan sky, dynamic shadows, snowfall, chimney smoke, and working lights.
5. **Material Roughness & Ice** — Physically differentiated roughness (ice ~0.2 catching the sky, loose snow 0.9, rubber 0.95).
6. **Contact AO (Blue-Grey)** — Soft blue-grey contact occlusion under the car, deodar trunks, and tyre tracks.
7. **Evening Sky & IBL** — Low warm evening sun ahead, overhead twilight blue fill, pink clouds, and matching sky reflections.
8. **Long PCSS Shadows** — Percentage-Closer Soft Shadows that soften naturally with distance from the caster.
9. **Snow Subsurface Glow** — Warm-pink backlit transmission through thin snow-bank crests plus wrapped diffuse lighting.
10. **Wheel Snow Plumes** — Thousands of tiny snow grains plus soft mist puffs thrown from every wheel with gravity and air drag.
11. **Volumetric Haze & Beams** — Visible headlight beams in cold air, thicker ground-hugging valley haze, and tree shadows cutting through sunlit shafts.
12. **Motion Blur** — Per-pixel velocity motion blur keeping the lead Hyryder sharp while the road and trees streak past.
13. **PBR Pro Materials** — Procedural HTML5 `<canvas>` PBR maps (obsidian Midnight Black clearcoat paint, lower mud/salt splatters, knobby tires, wet/icy tarmac with road markings, sheen snow banks with road slush, pine-needle deodars, Dhajji Dewari huts with eave icicles & Pinjrakari lattice windows, tri-planar slope-textured peaks, and alpine PMREM).
14. **Filmic Finish** — Cinema post-processing grade with warm highlights, blue shadows, gentle contrast S-curve, light bloom, soft lens vignette, and fine 35mm grain.

## Local Development

```bash
npm install
npm run dev
```

## Build

```bash
npm run build
```
