import * as THREE from 'three';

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

function makeTex(canvas, isSRGB = true, repeatX = 1, repeatY = 1, aniso = 2) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = isSRGB ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = aniso;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 1A. Metallic micro-flake bump texture for clearcoat 4x4 body paint.
 */
export function createMetallicFlakeBumpMap() {
  const S = 256;
  const rand = createRng(104729);
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(S, S);
  for (let i = 0; i < S * S; i++) {
    const v = Math.round(112 + (rand() - 0.5) * 44 + (rand() > 0.92 ? 42 : 0));
    const idx = i * 4;
    img.data[idx] = v;
    img.data[idx + 1] = v;
    img.data[idx + 2] = v;
    img.data[idx + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return makeTex(canvas, false, 6, 6, 1);
}

/**
 * 1B. Procedural lower-panel mud, road salt, and slush splatter texture:
 *   R = splatter coverage mask (0..1)
 *   G = salt/slush lightness (0 = dark wet brown mud, 1 = crusty pale grey road salt/slush)
 *   B = granular clod bump
 */
export function createCarMudSplatterMap() {
  const S = 512;
  const rand = createRng(88421);
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = 'rgb(0, 0, 128)';
  ctx.fillRect(0, 0, S, S);

  // Layered mud/slush spray droplets & streaks (denser toward bottom v -> 0)
  for (let i = 0; i < 650; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const r = 2 + Math.pow(rand(), 2.2) * 26;
    const isSalt = rand() > 0.52;
    const mask = Math.round(150 + rand() * 105);
    const salt = isSalt ? Math.round(165 + rand() * 85) : Math.round(25 + rand() * 65);
    const bump = Math.round(160 + rand() * 90);

    const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, `rgba(${mask},${salt},${bump},0.92)`);
    grad.addColorStop(0.65, `rgba(${mask},${salt},${bump},0.55)`);
    grad.addColorStop(1, `rgba(${mask},${salt},${bump},0.0)`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Fine gritty spatter specks
  for (let i = 0; i < 1800; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const rad = 0.8 + rand() * 2.8;
    const salt = rand() > 0.45 ? 210 : 55;
    ctx.fillStyle = `rgba(235,${salt},215,0.75)`;
    ctx.fillRect(x, y, rad, rad * (1 + rand() * 1.8));
  }

  return makeTex(canvas, false, 1, 1, 2);
}

/**
 * 1C. Deep knobby off-road 4x4 tire tread bumpMap + roughnessMap.
 */
export function createOffroadTireMaps() {
  const W = 512;
  const H = 512;
  const rand = createRng(51923);

  const bCanvas = document.createElement('canvas');
  bCanvas.width = W;
  bCanvas.height = H;
  const bCtx = bCanvas.getContext('2d');

  const rCanvas = document.createElement('canvas');
  rCanvas.width = W;
  rCanvas.height = H;
  const rCtx = rCanvas.getContext('2d');

  // Recessed groove floor
  bCtx.fillStyle = 'rgb(28,28,28)';
  bCtx.fillRect(0, 0, W, H);
  // Rough muddy grooves (0.95) vs slightly worn rubber lugs (0.86)
  rCtx.fillStyle = 'rgb(245,245,245)';
  rCtx.fillRect(0, 0, W, H);

  const lugRows = 16;
  const rowH = H / lugRows;
  for (let row = 0; row < lugRows; row++) {
    const y = row * rowH;
    const stag = (row % 2) * (rowH * 0.42);
    // Left & right chunky shoulder blocks + angled center mud blocks
    const blocks = [
      { x: 16, w: 122, h: rowH * 0.64, dy: 0 },
      { x: 158, w: 84, h: rowH * 0.58, dy: stag * 0.6 },
      { x: 268, w: 84, h: rowH * 0.58, dy: (1 - (row % 2)) * rowH * 0.3 },
      { x: 374, w: 122, h: rowH * 0.64, dy: stag * 0.5 },
    ];
    for (const blk of blocks) {
      const by = (y + blk.dy) % H;
      bCtx.fillStyle = 'rgb(232,232,232)';
      bCtx.fillRect(blk.x, by, blk.w, blk.h);
      // Winter sipe slit across each lug
      bCtx.fillStyle = 'rgb(70,70,70)';
      bCtx.fillRect(blk.x + 8, by + blk.h * 0.46, blk.w - 16, 3);

      rCtx.fillStyle = 'rgb(228,228,228)';
      rCtx.fillRect(blk.x, by, blk.w, blk.h);
    }
  }

  // Rubber micro-grain
  for (let i = 0; i < 3200; i++) {
    const x = rand() * W;
    const y = rand() * H;
    const g = Math.round(218 + rand() * 32);
    rCtx.fillStyle = `rgb(${g},${g},${g})`;
    rCtx.fillRect(x, y, 2, 2);
  }

  return {
    bumpMap: makeTex(bCanvas, false, 1, 2, 2),
    roughnessMap: makeTex(rCanvas, false, 1, 2, 2),
  };
}

/**
 * 2A. Kashmir mountain asphalt road PBR maps:
 *   - High-frequency asphalt noise
 *   - Wet/icy tarmac patches (roughness 0.35) vs rough dry asphalt (roughness 0.85)
 *   - Subtle dark worn tire tracks
 *   - Worn yellow dashed center markings + weathered white edge markings
 */
export function createMountainRoadPBRMaps(renderer) {
  const W = 512;
  const H = 512;
  const rand = createRng(73109);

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

  const bCanvas = document.createElement('canvas');
  bCanvas.width = W;
  bCanvas.height = H;
  const bCtx = bCanvas.getContext('2d');
  const bImg = bCtx.createImageData(W, H);

  for (let y = 0; y < H; y++) {
    const v = y / H;
    for (let x = 0; x < W; x++) {
      const u = x / W;

      // High-frequency asphalt grit + macro wet/icy sheen variation
      const grit = (rand() - 0.5) * 28;
      const wetPatch =
        0.5 +
        0.32 * Math.sin(u * Math.PI * 6 + v * Math.PI * 4) +
        0.22 * Math.cos(u * Math.PI * 10 - v * Math.PI * 6 + 1.3);
      const isIcy = THREE.MathUtils.smoothstep(wetPatch, 0.56, 0.78);

      // Subtle worn dual tire tracks around u = 0.27 & u = 0.73
      const trackL = Math.exp(-Math.pow((u - 0.27) / 0.085, 2));
      const trackR = Math.exp(-Math.pow((u - 0.73) / 0.085, 2));
      const trackWear = Math.max(trackL, trackR);

      // Slight slushy snow-salt dust creeping in from edges (u < 0.09 or u > 0.91)
      const edgeDist = Math.min(u, 1 - u);
      const edgeSlush = 1.0 - THREE.MathUtils.smoothstep(edgeDist, 0.0, 0.11);

      let r = 64 + grit - trackWear * 14 - isIcy * 12 + edgeSlush * 54;
      let g = 70 + grit - trackWear * 13 - isIcy * 8 + edgeSlush * 58;
      let b = 78 + grit - trackWear * 11 - isIcy * 2 + edgeSlush * 64;

      // Roughness: 0.35 (byte 89) in icy/wet patches, 0.85 (byte 217) on dry rough asphalt
      let rough = THREE.MathUtils.lerp(0.85, 0.35, Math.min(1, isIcy * 0.92 + trackWear * 0.38));
      rough = THREE.MathUtils.lerp(rough, 0.9, edgeSlush * 0.65);

      let bump = 128 + grit * 2.2 - isIcy * 26;

      // Worn dashed yellow Kashmir center line (u near 0.50, dashed in v, chipped by grit)
      const centerDist = Math.abs(u - 0.5);
      const dashCycle = (v * 2.0) % 1.0;
      const inDash = dashCycle > 0.16 && dashCycle < 0.72;
      if (centerDist < 0.014 && inDash) {
        const wearNoise = 0.58 + 0.42 * Math.sin(v * Math.PI * 18 + u * 80) + (rand() - 0.5) * 0.35;
        const paint = THREE.MathUtils.clamp(wearNoise * (1.0 - centerDist / 0.014) * 1.45, 0, 0.88);
        r = THREE.MathUtils.lerp(r, 212, paint);
        g = THREE.MathUtils.lerp(g, 168, paint);
        b = THREE.MathUtils.lerp(b, 58, paint);
        rough = THREE.MathUtils.lerp(rough, 0.72, paint);
      }

      // Worn broken white shoulder edge lines (u near 0.095 & 0.905)
      const whiteDist = Math.min(Math.abs(u - 0.095), Math.abs(u - 0.905));
      if (whiteDist < 0.012) {
        const wearNoise = 0.48 + 0.35 * Math.cos(v * Math.PI * 14) + (rand() - 0.5) * 0.4;
        const paint = THREE.MathUtils.clamp(wearNoise * (1.0 - whiteDist / 0.012) * 1.35, 0, 0.76);
        r = THREE.MathUtils.lerp(r, 210, paint);
        g = THREE.MathUtils.lerp(g, 216, paint);
        b = THREE.MathUtils.lerp(b, 224, paint);
      }

      const idx = (y * W + x) * 4;
      cImg.data[idx] = THREE.MathUtils.clamp(Math.round(r), 20, 240);
      cImg.data[idx + 1] = THREE.MathUtils.clamp(Math.round(g), 22, 242);
      cImg.data[idx + 2] = THREE.MathUtils.clamp(Math.round(b), 25, 245);
      cImg.data[idx + 3] = 255;

      const rByte = THREE.MathUtils.clamp(Math.round(rough * 255), 75, 240);
      rImg.data[idx] = rByte;
      rImg.data[idx + 1] = rByte;
      rImg.data[idx + 2] = rByte;
      rImg.data[idx + 3] = 255;

      const bByte = THREE.MathUtils.clamp(Math.round(bump), 20, 240);
      bImg.data[idx] = bByte;
      bImg.data[idx + 1] = bByte;
      bImg.data[idx + 2] = bByte;
      bImg.data[idx + 3] = 255;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  const aniso = renderer ? Math.min(4, renderer.capabilities.getMaxAnisotropy()) : 2;
  return {
    map: makeTex(cCanvas, true, 1, 1, aniso),
    roughnessMap: makeTex(rCanvas, false, 1, 1, aniso),
    bumpMap: makeTex(bCanvas, false, 1, 1, aniso),
  };
}

/**
 * 2B. Roadside snow banks PBR maps:
 *   - Crisp white-to-ice-blue gradient across bank profile
 *   - Slushy brown/grey road-edge transition along u in [0 .. 0.22]
 *   - Fine snow sparkle/grain bumpMap
 */
export function createSnowBankPBRMaps() {
  const W = 512;
  const H = 512;
  const rand = createRng(41129);

  const cCanvas = document.createElement('canvas');
  cCanvas.width = W;
  cCanvas.height = H;
  const cCtx = cCanvas.getContext('2d');
  const cImg = cCtx.createImageData(W, H);

  const bCanvas = document.createElement('canvas');
  bCanvas.width = W;
  bCanvas.height = H;
  const bCtx = bCanvas.getContext('2d');
  const bImg = bCtx.createImageData(W, H);

  for (let y = 0; y < H; y++) {
    const v = y / H;
    for (let x = 0; x < W; x++) {
      const u = x / W; // u = 0 at road edge toe, u = 0.45 at thin crest, u = 1 at outer slope

      // Irregular wavy slush line where snow bank meets salted asphalt road
      const slushLine = 0.17 + 0.055 * Math.sin(v * Math.PI * 6) + 0.025 * Math.cos(v * Math.PI * 14);
      const slushAmt = 1.0 - THREE.MathUtils.smoothstep(u, 0.01, slushLine);

      // Crisp white crest -> ice-blue snow body gradient
      const crestPeak = Math.exp(-Math.pow((u - 0.46) / 0.26, 2));
      const grain = (rand() - 0.5) * 14;

      let r = THREE.MathUtils.lerp(212, 248, crestPeak) + grain * 0.5;
      let g = THREE.MathUtils.lerp(228, 251, crestPeak) + grain * 0.5;
      let b = THREE.MathUtils.lerp(244, 255, crestPeak) + grain * 0.4;

      // Brown-grey road slush & salt grime along the lower road-contact skirt
      const mudPatch = 0.55 + 0.45 * Math.sin(v * Math.PI * 10 + u * 24);
      const slushR = THREE.MathUtils.lerp(116, 134, mudPatch) + grain;
      const slushG = THREE.MathUtils.lerp(110, 126, mudPatch) + grain;
      const slushB = THREE.MathUtils.lerp(106, 122, mudPatch) + grain;

      r = THREE.MathUtils.lerp(r, slushR, slushAmt * 0.85);
      g = THREE.MathUtils.lerp(g, slushG, slushAmt * 0.85);
      b = THREE.MathUtils.lerp(b, slushB, slushAmt * 0.85);

      const sparkle = rand() > 0.94 ? 65 : 0;
      const bump = THREE.MathUtils.clamp(128 + (rand() - 0.5) * 78 + sparkle, 15, 255);

      const idx = (y * W + x) * 4;
      cImg.data[idx] = THREE.MathUtils.clamp(Math.round(r), 40, 255);
      cImg.data[idx + 1] = THREE.MathUtils.clamp(Math.round(g), 40, 255);
      cImg.data[idx + 2] = THREE.MathUtils.clamp(Math.round(b), 45, 255);
      cImg.data[idx + 3] = 255;

      bImg.data[idx] = bump;
      bImg.data[idx + 1] = bump;
      bImg.data[idx + 2] = bump;
      bImg.data[idx + 3] = 255;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  return {
    map: makeTex(cCanvas, true, 1, 1, 2),
    bumpMap: makeTex(bCanvas, false, 1, 1, 1),
  };
}

/**
 * 3A. Himalayan Deodar cedar foliage pine-needle texture + bump.
 */
export function createDeodarNeedleMaps() {
  const S = 512;
  const rand = createRng(314159);

  const cCanvas = document.createElement('canvas');
  cCanvas.width = S;
  cCanvas.height = S;
  const cCtx = cCanvas.getContext('2d');

  const bCanvas = document.createElement('canvas');
  bCanvas.width = S;
  bCanvas.height = S;
  const bCtx = bCanvas.getContext('2d');

  // Deep shadowy cedar evergreen interior
  cCtx.fillStyle = '#13281d';
  cCtx.fillRect(0, 0, S, S);
  bCtx.fillStyle = '#383838';
  bCtx.fillRect(0, 0, S, S);

  // Overlapping drooping pine-needle sprays
  for (let i = 0; i < 1600; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const len = 10 + rand() * 20;
    const ang = Math.PI * 0.5 + (rand() - 0.5) * 1.15;
    const shade = rand();
    const r = Math.round(22 + shade * 26);
    const g = Math.round(52 + shade * 46);
    const b = Math.round(35 + shade * 28);

    cCtx.strokeStyle = `rgb(${r},${g},${b})`;
    cCtx.lineWidth = 1.5 + rand() * 1.8;
    cCtx.beginPath();
    cCtx.moveTo(x, y);
    cCtx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    cCtx.stroke();

    const bv = Math.round(120 + shade * 120);
    bCtx.strokeStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.lineWidth = 1.6;
    bCtx.beginPath();
    bCtx.moveTo(x, y);
    bCtx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    bCtx.stroke();
  }

  return {
    map: makeTex(cCanvas, true, 3, 2, 2),
    bumpMap: makeTex(bCanvas, false, 3, 2, 1),
  };
}

/**
 * 3B. Vertical furrowed Himalayan cedar bark map + bumpMap.
 */
export function createCedarBarkMaps() {
  const W = 256;
  const H = 512;
  const rand = createRng(62831);

  const cCanvas = document.createElement('canvas');
  cCanvas.width = W;
  cCanvas.height = H;
  const cCtx = cCanvas.getContext('2d');

  const bCanvas = document.createElement('canvas');
  bCanvas.width = W;
  bCanvas.height = H;
  const bCtx = bCanvas.getContext('2d');

  cCtx.fillStyle = '#3d2f25';
  cCtx.fillRect(0, 0, W, H);
  bCtx.fillStyle = '#606060';
  bCtx.fillRect(0, 0, W, H);

  // Vertical bark ridges & dark fissures
  for (let i = 0; i < 420; i++) {
    const x = rand() * W;
    const y = rand() * H;
    const h = 40 + rand() * 140;
    const w = 2 + rand() * 6;
    const isCrevice = rand() > 0.52;

    if (isCrevice) {
      cCtx.fillStyle = `rgba(26, 19, 15, ${0.4 + rand() * 0.45})`;
      bCtx.fillStyle = `rgba(20, 20, 20, ${0.5 + rand() * 0.4})`;
    } else {
      const warm = Math.round(68 + rand() * 34);
      cCtx.fillStyle = `rgba(${warm + 10}, ${warm - 2}, ${warm - 12}, 0.65)`;
      const bv = Math.round(165 + rand() * 80);
      bCtx.fillStyle = `rgba(${bv}, ${bv}, ${bv}, 0.7)`;
    }
    cCtx.fillRect(x, y, w, h);
    bCtx.fillRect(x, y, w, h);
  }

  return {
    map: makeTex(cCanvas, true, 2, 3, 2),
    bumpMap: makeTex(bCanvas, false, 2, 3, 1),
  };
}

/**
 * 4A. Traditional Kashmiri Dhajji Dewari timber plank + joinery framing maps.
 */
export function createDhajjiTimberMaps() {
  const W = 512;
  const H = 512;
  const rand = createRng(99123);

  const cCanvas = document.createElement('canvas');
  cCanvas.width = W;
  cCanvas.height = H;
  const cCtx = cCanvas.getContext('2d');

  const bCanvas = document.createElement('canvas');
  bCanvas.width = W;
  bCanvas.height = H;
  const bCtx = bCanvas.getContext('2d');

  const planks = 8;
  const pH = H / planks;
  for (let p = 0; p < planks; p++) {
    const y0 = p * pH;
    const shift = (rand() - 0.5) * 26;
    cCtx.fillStyle = `rgb(${Math.round(112 + shift)},${Math.round(78 + shift * 0.72)},${Math.round(52 + shift * 0.55)})`;
    cCtx.fillRect(0, y0, W, pH);
    bCtx.fillStyle = 'rgb(152,152,152)';
    bCtx.fillRect(0, y0, W, pH);

    // Rich cedar grain lines
    for (let s = 0; s < 48; s++) {
      const sy = y0 + rand() * (pH - 2);
      const dark = rand() > 0.36;
      cCtx.fillStyle = dark ? 'rgba(28,16,9,0.24)' : 'rgba(184,142,98,0.14)';
      cCtx.fillRect(0, sy, W, 1.2 + rand() * 2.6);
      bCtx.fillStyle = dark ? 'rgba(72,72,72,0.28)' : 'rgba(215,215,215,0.18)';
      bCtx.fillRect(0, sy, W, 1.6);
    }

    // Horizontal plank tongue-and-groove shadow
    cCtx.fillStyle = 'rgba(16,9,5,0.92)';
    cCtx.fillRect(0, y0, W, 6);
    bCtx.fillStyle = 'rgb(14,14,14)';
    bCtx.fillRect(0, y0, W, 6);
  }

  // Visible Kashmiri Dhajji Dewari dark vertical & diagonal timber joinery posts
  cCtx.strokeStyle = '#2a1a10';
  cCtx.lineWidth = 18;
  bCtx.strokeStyle = '#e6e6e6';
  bCtx.lineWidth = 18;

  // Vertical posts & cross-brace
  for (const vx of [14, W * 0.5, W - 14]) {
    cCtx.beginPath();
    cCtx.moveTo(vx, 0);
    cCtx.lineTo(vx, H);
    cCtx.stroke();
    bCtx.beginPath();
    bCtx.moveTo(vx, 0);
    bCtx.lineTo(vx, H);
    bCtx.stroke();
  }
  // Diagonal timber struts typical of Kashmiri Dhajji Dewari
  cCtx.lineWidth = 14;
  bCtx.lineWidth = 14;
  cCtx.beginPath();
  cCtx.moveTo(14, H);
  cCtx.lineTo(W * 0.5, 0);
  cCtx.moveTo(W * 0.5, 0);
  cCtx.lineTo(W - 14, H);
  cCtx.stroke();
  bCtx.beginPath();
  bCtx.moveTo(14, H);
  bCtx.lineTo(W * 0.5, 0);
  bCtx.moveTo(W * 0.5, 0);
  bCtx.lineTo(W - 14, H);
  bCtx.stroke();

  return {
    map: makeTex(cCanvas, true, 1, 1, 2),
    bumpMap: makeTex(bCanvas, false, 1, 1, 1),
  };
}

/**
 * 4B. Corrugated weathered metal / shingle Kashmiri pitched roof maps.
 */
export function createCorrugatedRoofMaps() {
  const S = 256;
  const cCanvas = document.createElement('canvas');
  cCanvas.width = S;
  cCanvas.height = S;
  const cCtx = cCanvas.getContext('2d');

  const bCanvas = document.createElement('canvas');
  bCanvas.width = S;
  bCanvas.height = S;
  const bCtx = bCanvas.getContext('2d');

  const ribs = 16;
  for (let x = 0; x < S; x++) {
    const wave = 0.5 + 0.5 * Math.sin((x / S) * Math.PI * 2 * ribs);
    const shade = Math.round(52 + wave * 34);
    cCtx.fillStyle = `rgb(${shade},${shade + 6},${shade + 14})`;
    cCtx.fillRect(x, 0, 1, S);

    const bv = Math.round(35 + wave * 200);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(x, 0, 1, S);
  }

  return {
    map: makeTex(cCanvas, true, 3, 2, 2),
    bumpMap: makeTex(bCanvas, false, 3, 2, 1),
  };
}

/**
 * 4C. Kashmiri wooden lattice window frame (Pinjrakari muntin bars) over warm glowing hearth light.
 */
export function createLatticeWindowMaps() {
  const S = 256;
  const cCanvas = document.createElement('canvas');
  cCanvas.width = S;
  cCanvas.height = S;
  const cCtx = cCanvas.getContext('2d');

  const eCanvas = document.createElement('canvas');
  eCanvas.width = S;
  eCanvas.height = S;
  const eCtx = eCanvas.getContext('2d');

  // Warm glowing interior hearth gradient
  const grad = cCtx.createRadialGradient(S * 0.5, S * 0.55, 10, S * 0.5, S * 0.5, S * 0.65);
  grad.addColorStop(0, '#ffe3a8');
  grad.addColorStop(0.55, '#ffb552');
  grad.addColorStop(1, '#d97a26');
  cCtx.fillStyle = grad;
  cCtx.fillRect(0, 0, S, S);

  eCtx.fillStyle = grad;
  eCtx.fillRect(0, 0, S, S);

  // Dark carved wooden Kashmiri lattice frame & mullions (blocks emissive cleanly!)
  const drawLattice = (ctx, col) => {
    ctx.fillStyle = col;
    ctx.strokeStyle = col;
    // Outer sash
    ctx.fillRect(0, 0, S, 18);
    ctx.fillRect(0, S - 18, S, 18);
    ctx.fillRect(0, 0, 18, S);
    ctx.fillRect(S - 18, 0, 18, S);
    // Center cross mullions
    ctx.fillRect(S * 0.5 - 8, 0, 16, S);
    ctx.fillRect(0, S * 0.5 - 8, S, 16);
    // Fine diagonal Pinjrakari wooden lattice bars
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(16, 16);
    ctx.lineTo(S - 16, S - 16);
    ctx.moveTo(S - 16, 16);
    ctx.lineTo(16, S - 16);
    ctx.stroke();
  };

  drawLattice(cCtx, '#352216');
  drawLattice(eCtx, '#000000');

  return {
    map: makeTex(cCanvas, true, 1, 1, 2),
    emissiveMap: makeTex(eCanvas, true, 1, 1, 2),
  };
}

/**
 * 5. Jagged dark Himalayan slate rock map + bumpMap for tri-planar peak cliff faces.
 */
export function createAlpineRockMaps() {
  const S = 512;
  const rand = createRng(20260);

  const cCanvas = document.createElement('canvas');
  cCanvas.width = S;
  cCanvas.height = S;
  const cCtx = cCanvas.getContext('2d');

  const bCanvas = document.createElement('canvas');
  bCanvas.width = S;
  bCanvas.height = S;
  const bCtx = bCanvas.getContext('2d');

  cCtx.fillStyle = '#38404a';
  cCtx.fillRect(0, 0, S, S);
  bCtx.fillStyle = '#787878';
  bCtx.fillRect(0, 0, S, S);

  // Diagonal fractured Himalayan granite/slate strata & crags
  for (let i = 0; i < 650; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const w = 18 + rand() * 75;
    const h = 4 + rand() * 18;
    const ang = -0.38 + (rand() - 0.5) * 0.35;
    const shade = Math.round(38 + rand() * 52);

    cCtx.save();
    cCtx.translate(x, y);
    cCtx.rotate(ang);
    cCtx.fillStyle = `rgba(${shade},${shade + 4},${shade + 10},0.65)`;
    cCtx.fillRect(-w * 0.5, -h * 0.5, w, h);
    cCtx.restore();

    const bv = Math.round(45 + rand() * 190);
    bCtx.save();
    bCtx.translate(x, y);
    bCtx.rotate(ang);
    bCtx.fillStyle = `rgba(${bv},${bv},${bv},0.65)`;
    bCtx.fillRect(-w * 0.5, -h * 0.5, w, h);
    bCtx.restore();
  }

  return {
    map: makeTex(cCanvas, true, 1, 1, 1),
    bumpMap: makeTex(bCanvas, false, 1, 1, 1),
  };
}
