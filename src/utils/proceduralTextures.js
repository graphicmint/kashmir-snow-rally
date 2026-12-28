import * as THREE from 'three';
import { fbm3D, ridgedFbm3D } from './noise.js';

function createRng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates a seamlessly tileable 256x256 3-channel layered noise texture
 * using torus-mapped 3D fBm + ridged fBm from noise.js:
 *   R = broad 4-octave layered fBm
 *   G = 4-octave ridged fBm (clumps & wind ridges)
 *   B = finer 3-octave detail fBm
 */
export function createLayeredNoiseTexture(renderer) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const out = img.data;

  const twoPi = Math.PI * 2;
  const rBroad = 1.15;
  const rRidge = 2.3;
  const rFine = 4.2;

  for (let y = 0; y < size; y++) {
    const v = (y / size) * twoPi;
    const cv = Math.cos(v);
    const sv = Math.sin(v);
    for (let x = 0; x < size; x++) {
      const u = (x / size) * twoPi;
      const cu = Math.cos(u);
      const su = Math.sin(u);

      // Torus mapping guarantees seamless wrapping in both U and V
      const nBroad = fbm3D(
        (2.4 + cu * 0.7) * rBroad,
        (2.4 + su * 0.7) * rBroad,
        (cv + sv * 0.65) * rBroad + 1.3,
        4
      );
      const nRidge = ridgedFbm3D(
        (2.2 + cu * 0.75) * rRidge + 5.1,
        (2.2 + sv * 0.75) * rRidge - 2.7,
        (su + cv * 0.7) * rRidge + 3.2,
        4
      );
      const nFine = fbm3D(
        (1.9 + su * 0.7) * rFine - 3.4,
        (1.9 + cv * 0.7) * rFine + 4.1,
        (cu - sv * 0.65) * rFine + 0.8,
        3
      );

      const idx = (y * size + x) * 4;
      out[idx] = Math.round(THREE.MathUtils.clamp(nBroad, 0, 1) * 255);
      out[idx + 1] = Math.round(THREE.MathUtils.clamp(nRidge, 0, 1) * 255);
      out[idx + 2] = Math.round(THREE.MathUtils.clamp(nFine, 0, 1) * 255);
      out[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = 1;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Converts a scalar heightfield (Float32Array width x height, values roughly in [-1, 1])
 * into a seamless OpenGL tangent-space Normal Map CanvasTexture via Sobel gradient filtering.
 */
function heightfieldToNormalTexture(heightData, width, height, strength = 4.0, repeat = true) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(width, height);
  const out = img.data;

  const sample = (x, y) => {
    const sx = ((x % width) + width) % width;
    const sy = ((y % height) + height) % height;
    return heightData[sy * width + sx];
  };

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dX = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dY = (bl + 2 * b + br) - (tl + 2 * t + tr);

      let nx = -dX * strength;
      let ny = dY * strength;
      let nz = 1.0;
      const invLen = 1.0 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (y * width + x) * 4;
      out[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      out[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      out[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      out[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates high-resolution 4x4 knobby winter rally tyre-tread maps pressed into snow:
 * - normalMap: crisp Sobel tangent-space normal map with depressed chevron lugs,
 *   sipes, center rib grooves, and raised pushed-out snow berms along the track edges.
 * - map: shadowed cool blue-grey recesses inside pressed tread pockets + bright compressed snow ridges.
 * - alphaMap: smooth feathered track outer margins so tracks blend organically into snow.
 * - roughnessMap: slightly smoother compacted ice-snow inside tread bottoms, rougher powder on edges.
 */
export function createTyreTreadMaps(renderer) {
  const W = 512;
  const H = 512;
  const rand = createRng(918273);
  const heightField = new Float32Array(W * H);

  // Precompute subtle snow grain perturbation for tread edges
  const grain = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) {
    grain[i] = (rand() - 0.5) * 0.14;
  }

  const rows = 6; // 6 staggered chevron lug pairs per V-tile repeat

  for (let y = 0; y < H; y++) {
    const v = y / H;
    for (let x = 0; x < W; x++) {
      const u = x / W; // 0..1 across track width
      const cx = (u - 0.5) * 2.0; // -1..1 centered
      const absX = Math.abs(cx);

      let h = 0.0;

      // Outer pushed-up snow berm ridges on either edge of the tyre rut (0.64 < |cx| < 0.94)
      if (absX > 0.62 && absX < 0.95) {
        const bermT = Math.sin(((absX - 0.62) / 0.33) * Math.PI);
        const lumpy = 0.8 + 0.2 * Math.sin(v * Math.PI * 12 + (cx > 0 ? 1.1 : -0.7));
        h += bermT * 0.48 * lumpy;
      }

      // Main depressed tire rut footprint (|cx| <= 0.68)
      if (absX <= 0.68) {
        const wallBlend = THREE.MathUtils.smoothstep(absX, 0.54, 0.68);
        // Base depressed rut trough
        const rutBase = -0.45 * (1.0 - wallBlend);
        h += rutBase;

        // Staggered off-road 4x4 chevron lugs (left & right offset by half-pitch)
        const sideSign = cx >= 0 ? 1 : -1;
        const vShifted = (v * rows + (sideSign > 0 ? 0.0 : 0.5) + absX * 0.62) % 1.0;

        // Two distinct lug zones: outer chunky shoulder lugs & inner angled center blocks
        const isShoulderZone = absX > 0.32 && absX < 0.61;
        const isCenterBlock = absX > 0.06 && absX < 0.28;
        const isCenterGroove = absX <= 0.06;

        // Sharp lug imprint (lug presses DOWN deep into snow -> negative height; snow between lugs stays raised!)
        if (isShoulderZone) {
          const lugMask = smoothBox(vShifted, 0.14, 0.58, 0.07);
          // Micro winter sipe cut across each lug block
          const sipe = smoothBox(vShifted, 0.34, 0.39, 0.018);
          const pressDepth = (lugMask - sipe * 0.42) * (1.0 - wallBlend * 0.6);
          h -= pressDepth * 0.72;
        } else if (isCenterBlock) {
          const vInner = (v * rows + (sideSign > 0 ? 0.22 : 0.72) + absX * 0.45) % 1.0;
          const lugMask = smoothBox(vInner, 0.16, 0.62, 0.075);
          const sipe = smoothBox(vInner, 0.37, 0.42, 0.02);
          h -= (lugMask - sipe * 0.38) * 0.64;
        } else if (isCenterGroove) {
          // Raised snow rib left between center blocks
          h += 0.24;
        } else {
          // Longitudinal snow channel ridge between center & shoulder blocks
          h += 0.28;
        }
      }

      // Add subtle fine snow grain into the heightfield so treads feel pressed in granular snow
      const edgeFade = 1.0 - THREE.MathUtils.smoothstep(absX, 0.82, 0.98);
      heightField[y * W + x] = (h + grain[y * W + x] * 0.45) * edgeFade;
    }
  }

  // Slight 1-pass box blur on heightfield for clean beveled snow slopes without pixel aliasing
  const smoothH = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const ym = (y - 1 + H) % H;
    const yp = (y + 1) % H;
    for (let x = 0; x < W; x++) {
      const xm = Math.max(0, x - 1);
      const xp = Math.min(W - 1, x + 1);
      smoothH[y * W + x] =
        (heightField[y * W + x] * 4 +
          heightField[y * W + xm] +
          heightField[y * W + xp] +
          heightField[ym * W + x] +
          heightField[yp * W + x]) /
        8;
    }
  }

  const maxAniso = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;
  const normalMap = heightfieldToNormalTexture(smoothH, W, H, 5.2, false);
  normalMap.wrapS = THREE.ClampToEdgeWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.anisotropy = maxAniso;

  // Build Albedo/AO + Alpha + Roughness canvases from the exact same pressed heightfield
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = W;
  colorCanvas.height = H;
  const colorCtx = colorCanvas.getContext('2d');
  const colorImg = colorCtx.createImageData(W, H);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = W;
  roughCanvas.height = H;
  const roughCtx = roughCanvas.getContext('2d');
  const roughImg = roughCtx.createImageData(W, H);

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const u = x / W;
      const absX = Math.abs((u - 0.5) * 2.0);
      const hVal = smoothH[y * W + x];

      // Map depth [-1.15 .. +0.45] to cool shadowed snow-blue in deep lugs -> bright snow on ridges/berms
      const t = THREE.MathUtils.clamp((hVal + 1.05) / 1.45, 0, 1);
      const r = Math.round(THREE.MathUtils.lerp(116, 232, t));
      const g = Math.round(THREE.MathUtils.lerp(133, 240, t));
      const b = Math.round(THREE.MathUtils.lerp(152, 248, t));

      // Soft feathered alpha at outer snow berm edges
      const outerAlpha = 1.0 - THREE.MathUtils.smoothstep(absX, 0.78, 0.98);
      const innerAlpha = THREE.MathUtils.clamp(outerAlpha * (0.76 + (1.0 - t) * 0.24), 0, 1);

      const idx = (y * W + x) * 4;
      colorImg.data[idx] = r;
      colorImg.data[idx + 1] = g;
      colorImg.data[idx + 2] = b;
      colorImg.data[idx + 3] = Math.round(innerAlpha * 238);

      // Compressed snow at bottom of tread impressions is slightly glossier (icy), ridges stay matte powder
      const roughByte = Math.round(THREE.MathUtils.lerp(128, 232, t));
      roughImg.data[idx] = roughByte;
      roughImg.data[idx + 1] = roughByte;
      roughImg.data[idx + 2] = roughByte;
      roughImg.data[idx + 3] = 255;
    }
  }

  colorCtx.putImageData(colorImg, 0, 0);
  roughCtx.putImageData(roughImg, 0, 0);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAniso;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.ClampToEdgeWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.anisotropy = maxAniso;

  return { normalMap, map, roughnessMap };
}

function smoothBox(val, edge0, edge1, feather) {
  return (
    THREE.MathUtils.smoothstep(val, edge0 - feather, edge0 + feather) *
    (1.0 - THREE.MathUtils.smoothstep(val, edge1 - feather, edge1 + feather))
  );
}

/**
 * Generates a tileable 512x512 fine crystalline snow-grain normal map
 * with layered wind ripples + sugar-like snow grain facets so low light catches it.
 */
export function createSnowGrainNormalMap(renderer) {
  const W = 512;
  const H = 512;
  const rand = createRng(440512);
  const h = new Float32Array(W * H);

  // Coarse granular layer (downsampled grid upsampled smoothly) + fine sharp crystalline snow grains
  const coarseW = 64;
  const coarse = new Float32Array(coarseW * coarseW);
  for (let i = 0; i < coarse.length; i++) {
    coarse[i] = rand();
  }

  const sampleCoarse = (u, v) => {
    const fx = u * coarseW;
    const fy = v * coarseW;
    const x0 = Math.floor(fx) % coarseW;
    const y0 = Math.floor(fy) % coarseW;
    const x1 = (x0 + 1) % coarseW;
    const y1 = (y0 + 1) % coarseW;
    const tx = fx - Math.floor(fx);
    const ty = fy - Math.floor(fy);
    const ux = tx * tx * (3 - 2 * tx);
    const uy = ty * ty * (3 - 2 * ty);
    const a = coarse[y0 * coarseW + x0];
    const b = coarse[y0 * coarseW + x1];
    const c = coarse[y1 * coarseW + x0];
    const d = coarse[y1 * coarseW + x1];
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  };

  for (let y = 0; y < H; y++) {
    const v = y / H;
    for (let x = 0; x < W; x++) {
      const u = x / W;
      // Subtle wind-scoured snow sastrugi ripples + medium sugar clusters + crisp fine snow crystals
      const ripple = Math.sin(u * Math.PI * 6 + Math.sin(v * Math.PI * 4) * 0.9) * 0.22;
      const medium = (sampleCoarse(u, v) - 0.5) * 0.58;
      const micro = (rand() - 0.5) * 0.72;
      h[y * W + x] = ripple + medium + micro;
    }
  }

  const normalMap = heightfieldToNormalTexture(h, W, H, 2.25, true);
  normalMap.anisotropy = 1;
  return normalMap;
}

/**
 * Generates weathered Kashmiri deodar timber plank diffuse + bump maps for wooden huts.
 */
export function createWoodPlankMaps(renderer) {
  const W = 512;
  const H = 512;
  const rand = createRng(77123);

  const cCanvas = document.createElement('canvas');
  cCanvas.width = W;
  cCanvas.height = H;
  const cCtx = cCanvas.getContext('2d');

  const bCanvas = document.createElement('canvas');
  bCanvas.width = W;
  bCanvas.height = H;
  const bCtx = bCanvas.getContext('2d');

  const plankCount = 8;
  const plankH = H / plankCount;

  for (let p = 0; p < plankCount; p++) {
    const y0 = p * plankH;
    const toneShift = (rand() - 0.5) * 24;
    const baseR = Math.round(118 + toneShift);
    const baseG = Math.round(82 + toneShift * 0.75);
    const baseB = Math.round(54 + toneShift * 0.55);

    cCtx.fillStyle = `rgb(${baseR},${baseG},${baseB})`;
    cCtx.fillRect(0, y0, W, plankH);

    bCtx.fillStyle = 'rgb(148,148,148)';
    bCtx.fillRect(0, y0, W, plankH);

    // Horizontal cedar wood grain streaks
    for (let s = 0; s < 38; s++) {
      const sy = y0 + rand() * (plankH - 3);
      const dark = rand() > 0.45;
      const alpha = 0.06 + rand() * 0.14;
      cCtx.fillStyle = dark ? `rgba(38,24,14,${alpha})` : `rgba(175,134,92,${alpha * 0.7})`;
      cCtx.fillRect(0, sy, W, 1 + rand() * 2.2);

      bCtx.fillStyle = dark ? `rgba(95,95,95,${alpha * 1.4})` : `rgba(195,195,195,${alpha})`;
      bCtx.fillRect(0, sy, W, 1.5);
    }

    // Plank seam groove + vertical butt joint
    cCtx.fillStyle = 'rgba(22,14,8,0.72)';
    cCtx.fillRect(0, y0, W, 3);
    bCtx.fillStyle = 'rgb(28,28,28)';
    bCtx.fillRect(0, y0, W, 3);

    const jointX = Math.floor((0.18 + rand() * 0.64) * W);
    cCtx.fillRect(jointX, y0, 2, plankH);
    bCtx.fillRect(jointX, y0, 2, plankH);
  }

  const maxAniso = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;

  const map = new THREE.CanvasTexture(cCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAniso;

  const bumpMap = new THREE.CanvasTexture(bCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.colorSpace = THREE.NoColorSpace;
  bumpMap.anisotropy = maxAniso;

  return { map, bumpMap };
}

/**
 * Generates Himalayan stacked slate-stone masonry maps for hut plinths & chimneys.
 */
export function createStoneSlateMaps(renderer) {
  const W = 512;
  const H = 512;
  const rand = createRng(334455);

  const cCanvas = document.createElement('canvas');
  cCanvas.width = W;
  cCanvas.height = H;
  const cCtx = cCanvas.getContext('2d');

  const bCanvas = document.createElement('canvas');
  bCanvas.width = W;
  bCanvas.height = H;
  const bCtx = bCanvas.getContext('2d');

  // Dark mortar base
  cCtx.fillStyle = '#3a4046';
  cCtx.fillRect(0, 0, W, H);
  bCtx.fillStyle = '#242424';
  bCtx.fillRect(0, 0, W, H);

  const rows = 10;
  const rowH = H / rows;
  for (let r = 0; r < rows; r++) {
    let x = -Math.floor(rand() * 35);
    const y = r * rowH;
    while (x < W) {
      const sw = 48 + Math.floor(rand() * 58);
      const shade = 82 + Math.floor(rand() * 44);
      const warm = Math.floor((rand() - 0.5) * 14);
      cCtx.fillStyle = `rgb(${shade + warm},${shade + 3},${shade + 9})`;
      cCtx.fillRect(x + 2, y + 2, sw - 4, rowH - 4);

      const bumpShade = 135 + Math.floor(rand() * 85);
      bCtx.fillStyle = `rgb(${bumpShade},${bumpShade},${bumpShade})`;
      bCtx.fillRect(x + 2, y + 2, sw - 4, rowH - 4);
      x += sw;
    }
  }

  const maxAniso = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;
  const map = new THREE.CanvasTexture(cCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAniso;

  const bumpMap = new THREE.CanvasTexture(bCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.colorSpace = THREE.NoColorSpace;
  bumpMap.anisotropy = maxAniso;

  return { map, bumpMap };
}

/**
 * Generates realistic packed-snow / weathered mountain asphalt maps for the Kashmir road.
 */
export function createRoadSurfaceMaps(renderer) {
  const W = 512;
  const H = 512;
  const rand = createRng(55991);

  const h = new Float32Array(W * H);
  const cCanvas = document.createElement('canvas');
  cCanvas.width = W;
  cCanvas.height = H;
  const cCtx = cCanvas.getContext('2d');
  const cImg = cCtx.createImageData(W, H);

  const rCanvas = document.createElement('canvas');
  rCanvas.width = W;
  rCanvas.height = H;
  const rCtx = rCanvas.getContext('2d');
  const rImg = rCtx.createImageData(W, H);

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const n1 = (rand() - 0.5) * 0.85;
      const streak = Math.sin((x / W) * Math.PI * 10 + Math.sin((y / H) * Math.PI * 4) * 0.6) * 0.25;
      const val = n1 + streak;
      h[y * W + x] = val;

      const shade = Math.round(92 + val * 22);
      const idx = (y * W + x) * 4;
      cImg.data[idx] = THREE.MathUtils.clamp(shade, 60, 145);
      cImg.data[idx + 1] = THREE.MathUtils.clamp(shade + 7, 65, 152);
      cImg.data[idx + 2] = THREE.MathUtils.clamp(shade + 14, 72, 160);
      cImg.data[idx + 3] = 255;

      // Subtle glossy icy sheen variation on packed winter road
      const rough = Math.round(THREE.MathUtils.clamp(165 - streak * 55 + n1 * 28, 95, 225));
      rImg.data[idx] = rough;
      rImg.data[idx + 1] = rough;
      rImg.data[idx + 2] = rough;
      rImg.data[idx + 3] = 255;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const maxAniso = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;
  const normalMap = heightfieldToNormalTexture(h, W, H, 1.45, true);
  normalMap.anisotropy = maxAniso;

  const map = new THREE.CanvasTexture(cCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAniso;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.anisotropy = maxAniso;

  return { map, normalMap, roughnessMap };
}

/**
 * Generates a soft circular sprite texture for snowfall, tire snow spray, and chimney smoke.
 */
export function createSoftParticleTexture() {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1.0)');
  grad.addColorStop(0.45, 'rgba(240,247,255,0.75)');
  grad.addColorStop(1, 'rgba(220,235,250,0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
