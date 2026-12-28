import * as THREE from 'three';

const GRAIN_COUNT = 3200;
const MIST_COUNT = 120;

// All 4 boxy 4x4 wheel contact offsets in car-local space (+Z forward, +X left, +Y up)
const WHEEL_EMITTERS = [
  { name: 'FL', x: 0.94, z: 1.24, front: true, side: 1 },
  { name: 'FR', x: -0.94, z: 1.24, front: true, side: -1 },
  { name: 'RL', x: 0.94, z: -1.24, front: false, side: 1 },
  { name: 'RR', x: -0.94, z: -1.24, front: false, side: -1 },
];

/**
 * Generates a soft wispy snow-mist puff sprite texture (irregular soft cloud edge, never a hard circle).
 */
function createMistPuffTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const out = img.data;

  for (let y = 0; y < size; y++) {
    const dy = (y / (size - 1) - 0.5) * 2.0;
    for (let x = 0; x < size; x++) {
      const dx = (x / (size - 1) - 0.5) * 2.0;
      const r = Math.hypot(dx, dy);
      if (r >= 1.0) continue;

      const ang = Math.atan2(dy, dx);
      // Soft multi-lobe organic cloud wisp modulation
      const wisp =
        0.84 +
        0.10 * Math.sin(ang * 3.0 + 0.8) +
        0.06 * Math.cos(ang * 5.0 - 1.4) * r;
      const falloff = Math.pow(Math.max(0, 1.0 - r / wisp), 2.15);

      const idx = (y * size + x) * 4;
      out[idx] = 255;
      out[idx + 1] = 255;
      out[idx + 2] = 255;
      out[idx + 3] = Math.round(falloff * 255);
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

const GRAIN_VERTEX_SHADER = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  attribute float aSeed;

  uniform float uPixelRatio;

  varying float vAlpha;
  varying float vSeed;
  varying vec3 vWorldPos;

  void main() {
    vAlpha = aAlpha;
    vSeed = aSeed;
    vec4 wp = modelMatrix * vec4( position, 1.0 );
    vWorldPos = wp.xyz;
    vec4 mvPos = viewMatrix * wp;
    gl_Position = projectionMatrix * mvPos;
    float dist = max( -mvPos.z, 0.5 );
    gl_PointSize = clamp( aSize * uPixelRatio * ( 310.0 / dist ), 1.25, 11.0 );
  }
`;

const GRAIN_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uSunColor;
  uniform float uEveningSky;
  uniform float uRealisticSky;
  uniform vec3 uRearLightPos;

  varying float vAlpha;
  varying float vSeed;
  varying vec3 vWorldPos;

  void main() {
    if ( vAlpha <= 0.005 ) discard;

    vec2 c = gl_PointCoord - vec2( 0.5 );
    float r2 = dot( c, c );
    if ( r2 > 0.25 ) discard;

    // Crisp granular snow speck with soft anti-aliased rim
    float edge = 1.0 - smoothstep( 0.08, 0.25, r2 );

    vec3 baseSnow;
    if ( uEveningSky > 0.5 ) {
      // Twilight blue-white snow grains catching warm sunset peach-pink highlights
      vec3 coolGrain = vec3( 0.72, 0.80, 0.94 );
      vec3 warmGrain = vec3( 1.00, 0.84, 0.78 );
      baseSnow = mix( coolGrain, warmGrain, smoothstep( 0.25, 0.92, vSeed ) );
    } else if ( uRealisticSky > 0.5 ) {
      baseSnow = mix( vec3( 0.84, 0.90, 0.96 ), vec3( 1.0, 0.99, 0.97 ), vSeed );
    } else {
      baseSnow = mix( vec3( 0.84, 0.89, 0.94 ), vec3( 0.96, 0.98, 1.0 ), vSeed );
    }

    // Subtle warm crimson taillight glow on grains kicked up right behind the rear wheels
    if ( uRealisticSky > 0.5 ) {
      float tailDist = length( vWorldPos - uRearLightPos );
      float tailKiss = exp( -tailDist * 0.65 ) * 0.48;
      baseSnow += vec3( 1.0, 0.22, 0.16 ) * tailKiss;
    }

    gl_FragColor = vec4( baseSnow, edge * vAlpha );
  }
`;

const MIST_VERTEX_SHADER = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  attribute float aSeed;

  uniform float uPixelRatio;

  varying float vAlpha;
  varying float vSeed;
  varying vec3 vWorldPos;

  void main() {
    vAlpha = aAlpha;
    vSeed = aSeed;
    vec4 wp = modelMatrix * vec4( position, 1.0 );
    vWorldPos = wp.xyz;
    vec4 mvPos = viewMatrix * wp;
    gl_Position = projectionMatrix * mvPos;
    float dist = max( -mvPos.z, 0.8 );
    gl_PointSize = clamp( aSize * uPixelRatio * ( 360.0 / dist ), 4.0, 145.0 );
  }
`;

const MIST_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uMistTex;
  uniform vec3 uSunColor;
  uniform float uEveningSky;
  uniform float uRealisticSky;
  uniform vec3 uRearLightPos;

  varying float vAlpha;
  varying float vSeed;
  varying vec3 vWorldPos;

  void main() {
    if ( vAlpha <= 0.004 ) discard;

    // Slight per-puff rotation so adjacent mist puffs look organic
    vec2 uv = gl_PointCoord - vec2( 0.5 );
    float ang = vSeed * 6.283185;
    float cs = cos( ang );
    float sn = sin( ang );
    vec2 ruv = vec2( uv.x * cs - uv.y * sn, uv.x * sn + uv.y * cs ) + vec2( 0.5 );

    float mask = texture2D( uMistTex, ruv ).a;
    if ( mask <= 0.01 ) discard;

    vec3 mistCol;
    if ( uEveningSky > 0.5 ) {
      // Backlit evening snow mist glows soft warm rose-peach with cool twilight blue depth
      vec3 coolMist = vec3( 0.66, 0.74, 0.90 );
      vec3 warmMist = vec3( 0.98, 0.78, 0.76 );
      mistCol = mix( coolMist, warmMist, 0.42 + 0.35 * vSeed );
    } else if ( uRealisticSky > 0.5 ) {
      mistCol = mix( vec3( 0.84, 0.90, 0.96 ), vec3( 0.97, 0.98, 1.0 ), vSeed );
    } else {
      mistCol = vec3( 0.88, 0.92, 0.96 );
    }

    if ( uRealisticSky > 0.5 ) {
      float tailDist = length( vWorldPos - uRearLightPos );
      float tailHalo = exp( -tailDist * 0.42 ) * 0.42;
      mistCol += vec3( 1.0, 0.24, 0.18 ) * tailHalo;
    }

    gl_FragColor = vec4( mistCol, mask * vAlpha );
  }
`;

function createGrainSystem(sharedUniforms) {
  const positions = new Float32Array(GRAIN_COUNT * 3);
  const velocities = new Float32Array(GRAIN_COUNT * 3);
  const sizes = new Float32Array(GRAIN_COUNT);
  const alphas = new Float32Array(GRAIN_COUNT);
  const seeds = new Float32Array(GRAIN_COUNT);
  const ages = new Float32Array(GRAIN_COUNT);
  const maxAges = new Float32Array(GRAIN_COUNT);
  const drags = new Float32Array(GRAIN_COUNT);
  const groundYs = new Float32Array(GRAIN_COUNT);

  for (let i = 0; i < GRAIN_COUNT; i++) {
    positions[i * 3 + 1] = -999;
    ages[i] = 99;
    maxAges[i] = 1.0;
    alphas[i] = 0;
    sizes[i] = 0.06;
    seeds[i] = Math.random();
    drags[i] = 1.8;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));

  const mat = new THREE.ShaderMaterial({
    vertexShader: GRAIN_VERTEX_SHADER,
    fragmentShader: GRAIN_FRAGMENT_SHADER,
    uniforms: sharedUniforms,
    transparent: true,
    depthWrite: false,
  });

  const points = new THREE.Points(geo, mat);
  points.name = 'wheel-snow-grains';
  points.frustumCulled = false;
  points.renderOrder = 8;

  return {
    points,
    geo,
    positions,
    velocities,
    sizes,
    alphas,
    seeds,
    ages,
    maxAges,
    drags,
    groundYs,
    cursor: 0,
    spawnAccum: 0,
  };
}

function createMistSystem(sharedUniforms, mistTex) {
  const positions = new Float32Array(MIST_COUNT * 3);
  const velocities = new Float32Array(MIST_COUNT * 3);
  const sizes = new Float32Array(MIST_COUNT);
  const baseSizes = new Float32Array(MIST_COUNT);
  const alphas = new Float32Array(MIST_COUNT);
  const peakAlphas = new Float32Array(MIST_COUNT);
  const seeds = new Float32Array(MIST_COUNT);
  const ages = new Float32Array(MIST_COUNT);
  const maxAges = new Float32Array(MIST_COUNT);
  const drags = new Float32Array(MIST_COUNT);
  const groundYs = new Float32Array(MIST_COUNT);

  for (let i = 0; i < MIST_COUNT; i++) {
    positions[i * 3 + 1] = -999;
    ages[i] = 99;
    maxAges[i] = 1.6;
    alphas[i] = 0;
    sizes[i] = 1.2;
    baseSizes[i] = 1.2;
    peakAlphas[i] = 0.2;
    seeds[i] = Math.random();
    drags[i] = 3.0;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));

  const mat = new THREE.ShaderMaterial({
    vertexShader: MIST_VERTEX_SHADER,
    fragmentShader: MIST_FRAGMENT_SHADER,
    uniforms: {
      ...sharedUniforms,
      uMistTex: { value: mistTex },
    },
    transparent: true,
    depthWrite: false,
  });

  const points = new THREE.Points(geo, mat);
  points.name = 'wheel-snow-mist';
  points.frustumCulled = false;
  points.renderOrder = 7;

  return {
    points,
    geo,
    positions,
    velocities,
    sizes,
    baseSizes,
    alphas,
    peakAlphas,
    seeds,
    ages,
    maxAges,
    drags,
    groundYs,
    cursor: 0,
    spawnAccum: 0,
  };
}

const tmpWheelPos = new THREE.Vector3();
const tmpKickDir = new THREE.Vector3();

function emitGrain(grains, origin, forward, right, carSpeed, wheel, steerAngle) {
  const i = grains.cursor;
  grains.cursor = (i + 1) % GRAIN_COUNT;

  const ix = i * 3;
  // Spawn right along the tire's trailing lower contact patch
  const spreadX = (Math.random() - 0.5) * 0.34;
  const spreadY = Math.random() * 0.24;
  const spreadZ = (Math.random() - 0.5) * 0.26;

  grains.positions[ix] = origin.x + right.x * spreadX + forward.x * spreadZ;
  grains.positions[ix + 1] = origin.y + 0.08 + spreadY;
  grains.positions[ix + 2] = origin.z + right.z * spreadX + forward.z * spreadZ;

  // Rear wheels throw higher rooster-tails; front wheels splay slightly wider when steering
  const isRear = !wheel.front;
  const speedMag = Math.abs(carSpeed);
  const backKick = (isRear ? 0.58 : 0.42) * speedMag + 1.8 + Math.random() * 3.8;
  const sideOut =
    wheel.side * ((isRear ? 0.55 : 1.05) + Math.random() * (isRear ? 1.55 : 2.15)) +
    (wheel.front ? -steerAngle * speedMag * 0.25 : 0) +
    (Math.random() - 0.5) * 1.15;
  const upKick =
    (isRear ? 2.4 : 1.55) +
    Math.random() * (isRear ? 3.4 : 2.2) +
    speedMag * (isRear ? 0.14 : 0.08);

  // World velocity: partial forward car carry + strong backward/upward/outward tire fling
  const carry = carSpeed * 0.24;
  grains.velocities[ix] = forward.x * (carry - backKick) + right.x * sideOut;
  grains.velocities[ix + 1] = upKick;
  grains.velocities[ix + 2] = forward.z * (carry - backKick) + right.z * sideOut;

  // Varied grain sizes: mostly tiny fine snow grains + occasional slightly chunkier clod
  const isClod = Math.random() > 0.86;
  grains.sizes[i] = isClod ? 0.10 + Math.random() * 0.055 : 0.04 + Math.random() * 0.048;
  // Finer grains have stronger air drag so they brake and hang longer before drifting down
  grains.drags[i] = isClod ? 0.95 + Math.random() * 0.65 : 1.75 + Math.random() * 1.45;
  grains.ages[i] = 0;
  grains.maxAges[i] = isClod ? 0.75 + Math.random() * 0.55 : 0.95 + Math.random() * 0.85;
  grains.groundYs[i] = origin.y + 0.02;
  grains.alphas[i] = 0.0;
}

function emitMist(mist, origin, forward, right, carSpeed, wheel) {
  const i = mist.cursor;
  mist.cursor = (i + 1) % MIST_COUNT;

  const ix = i * 3;
  const isRear = !wheel.front;
  const speedMag = Math.abs(carSpeed);

  mist.positions[ix] = origin.x + right.x * ((Math.random() - 0.5) * 0.35);
  mist.positions[ix + 1] = origin.y + 0.28 + Math.random() * 0.25;
  mist.positions[ix + 2] = origin.z + right.z * ((Math.random() - 0.5) * 0.35);

  const backKick = (isRear ? 0.38 : 0.28) * speedMag + 1.2 + Math.random() * 1.6;
  const sideOut = wheel.side * ((isRear ? 0.45 : 0.85) + Math.random() * 1.15) + (Math.random() - 0.5) * 0.6;
  const upKick = (isRear ? 1.45 : 1.05) + Math.random() * 1.25 + speedMag * 0.045;

  const carry = carSpeed * 0.22;
  mist.velocities[ix] = forward.x * (carry - backKick) + right.x * sideOut;
  mist.velocities[ix + 1] = upKick;
  mist.velocities[ix + 2] = forward.z * (carry - backKick) + right.z * sideOut;

  mist.baseSizes[i] = (isRear ? 1.15 : 0.85) + Math.random() * 0.65;
  mist.sizes[i] = mist.baseSizes[i];
  mist.peakAlphas[i] = (isRear ? 0.20 : 0.14) + Math.random() * 0.07;
  // High air drag + gentle settling gravity so mist puffs hang in the air and slowly drift down
  mist.drags[i] = 2.6 + Math.random() * 1.3;
  mist.ages[i] = 0;
  mist.maxAges[i] = 1.45 + Math.random() * 0.95;
  mist.groundYs[i] = origin.y + 0.08;
  mist.alphas[i] = 0.0;
}

function stepPhysics(state, carPos, carForward, carRight, carSpeed, steerAngle, dt) {
  const { grains, mist } = state;
  const speedMag = Math.abs(carSpeed);

  // 1. Emit new snow grains & mist puffs from all 4 wheels proportional to wheel speed
  if (speedMag > 1.2) {
    // ~1,800-2,600 grains/sec across all 4 wheels at rally cruise speed -> thousands visible at once!
    const grainRate = Math.min(2600, speedMag * 155);
    grains.spawnAccum += dt * grainRate;
    while (grains.spawnAccum >= 1.0) {
      grains.spawnAccum -= 1.0;
      // Weight slightly more toward rear drive wheels (60% rear, 40% front) while every wheel throws snow
      const r = Math.random();
      const wheel =
        r < 0.30 ? WHEEL_EMITTERS[2] :
        r < 0.60 ? WHEEL_EMITTERS[3] :
        r < 0.80 ? WHEEL_EMITTERS[0] :
        WHEEL_EMITTERS[1];

      // Car local +X is left (-right in road basis); wheel.side matches right/left symmetry cleanly
      tmpWheelPos
        .copy(carPos)
        .addScaledVector(carForward, wheel.z - 0.32)
        .addScaledVector(carRight, wheel.side * 0.94);

      emitGrain(grains, tmpWheelPos, carForward, carRight, carSpeed, wheel, steerAngle);
    }

    // Soft hanging mist puffs (~38-58 puffs/sec across all 4 wheels)
    const mistRate = Math.min(58, speedMag * 3.4);
    mist.spawnAccum += dt * mistRate;
    while (mist.spawnAccum >= 1.0) {
      mist.spawnAccum -= 1.0;
      const r = Math.random();
      const wheel =
        r < 0.34 ? WHEEL_EMITTERS[2] :
        r < 0.68 ? WHEEL_EMITTERS[3] :
        r < 0.84 ? WHEEL_EMITTERS[0] :
        WHEEL_EMITTERS[1];

      tmpWheelPos
        .copy(carPos)
        .addScaledVector(carForward, wheel.z - 0.38)
        .addScaledVector(carRight, wheel.side * 0.94);

      emitMist(mist, tmpWheelPos, carForward, carRight, carSpeed, wheel);
    }
  }

  // 2. Integrate gravity + exponential air drag for all snow grains
  const gPos = grains.positions;
  const gVel = grains.velocities;
  const gGravity = 9.2;

  for (let i = 0; i < GRAIN_COUNT; i++) {
    const age = grains.ages[i] + dt;
    grains.ages[i] = age;
    const maxAge = grains.maxAges[i];
    const ix = i * 3;

    if (age >= maxAge) {
      grains.alphas[i] = 0.0;
      gPos[ix + 1] = -999;
      continue;
    }

    // Exponential air drag slows horizontal & vertical burst speed naturally so fine grains hang & fall
    const dragFactor = Math.exp(-grains.drags[i] * dt);
    gVel[ix] *= dragFactor;
    gVel[ix + 1] = gVel[ix + 1] * dragFactor - gGravity * dt;
    gVel[ix + 2] *= dragFactor;

    // Gentle mountain cross-breeze drift
    gVel[ix] += 0.35 * dt;

    gPos[ix] += gVel[ix] * dt;
    gPos[ix + 1] += gVel[ix + 1] * dt;
    gPos[ix + 2] += gVel[ix + 2] * dt;

    // Settle on snow surface instead of sinking below the road
    const floorY = grains.groundYs[i];
    if (gPos[ix + 1] < floorY) {
      gPos[ix + 1] = floorY;
      gVel[ix] *= 0.4;
      gVel[ix + 1] = 0;
      gVel[ix + 2] *= 0.4;
    }

    const life = age / maxAge;
    const fadeIn = Math.min(1.0, life / 0.06);
    const fadeOut = 1.0 - THREE.MathUtils.smoothstep(life, 0.55, 1.0);
    grains.alphas[i] = fadeIn * fadeOut * 0.92;
  }

  // 3. Integrate high-drag hang + slow settling gravity for soft mist puffs
  const mPos = mist.positions;
  const mVel = mist.velocities;
  const mGravity = 1.45; // low terminal fall speed so mist puffs hang in the air then slowly settle

  for (let i = 0; i < MIST_COUNT; i++) {
    const age = mist.ages[i] + dt;
    mist.ages[i] = age;
    const maxAge = mist.maxAges[i];
    const ix = i * 3;

    if (age >= maxAge) {
      mist.alphas[i] = 0.0;
      mPos[ix + 1] = -999;
      continue;
    }

    const dragFactor = Math.exp(-mist.drags[i] * dt);
    mVel[ix] *= dragFactor;
    mVel[ix + 1] = mVel[ix + 1] * dragFactor - mGravity * dt;
    mVel[ix + 2] *= dragFactor;

    // Slight terminal fall speed clamp so fine mist genuinely hangs in the wake
    if (mVel[ix + 1] < -0.55) mVel[ix + 1] = -0.55;
    mVel[ix] += 0.42 * dt; // subtle alpine breeze

    mPos[ix] += mVel[ix] * dt;
    mPos[ix + 1] += mVel[ix + 1] * dt;
    mPos[ix + 2] += mVel[ix + 2] * dt;

    const floorY = mist.groundYs[i];
    if (mPos[ix + 1] < floorY) {
      mPos[ix + 1] = floorY;
      mVel[ix + 1] = 0;
    }

    const life = age / maxAge;
    // Mist puffs expand softly as they hang in the air
    mist.sizes[i] = mist.baseSizes[i] * (0.85 + life * 2.1);
    const fadeIn = Math.min(1.0, life / 0.14);
    const fadeOut = 1.0 - THREE.MathUtils.smoothstep(life, 0.34, 1.0);
    mist.alphas[i] = fadeIn * fadeOut * mist.peakAlphas[i];
  }

  grains.geo.attributes.position.needsUpdate = true;
  grains.geo.attributes.aSize.needsUpdate = true;
  grains.geo.attributes.aAlpha.needsUpdate = true;

  mist.geo.attributes.position.needsUpdate = true;
  mist.geo.attributes.aSize.needsUpdate = true;
  mist.geo.attributes.aAlpha.needsUpdate = true;
}

/**
 * Pre-warms ~1.1 seconds of particle trajectory behind the car so frame 1 (or enabling
 * while paused) immediately shows thousands of mid-air grains and hanging mist puffs.
 */
function prewarmPlumes(ctx, state) {
  const { road, car } = ctx;
  const speed = Math.max(12.0, Math.abs(car.state.speed));
  const steps = 34;
  const dt = 0.032;
  const totalTime = steps * dt;
  const totalDist = speed * totalTime;
  const deltaT = totalDist / road.totalLength;

  // Clear existing particles cleanly
  for (let i = 0; i < GRAIN_COUNT; i++) {
    state.grains.ages[i] = 99;
    state.grains.alphas[i] = 0;
    state.grains.positions[i * 3 + 1] = -999;
  }
  for (let i = 0; i < MIST_COUNT; i++) {
    state.mist.ages[i] = 99;
    state.mist.alphas[i] = 0;
    state.mist.positions[i * 3 + 1] = -999;
  }
  state.grains.spawnAccum = 0;
  state.mist.spawnAccum = 0;

  const pos = new THREE.Vector3();
  for (let k = 0; k < steps; k++) {
    const frac = k / (steps - 1);
    const t = (((car.state.t - deltaT * (1 - frac)) % 1) + 1) % 1;
    const s = road.getSampleAt(t);
    const lat = THREE.MathUtils.lerp(Math.sin(t * Math.PI * 10) * 0.85, car.state.lateralOffset, frac);
    pos.copy(s.point).addScaledVector(s.right, lat);
    pos.y += 0.04;
    stepPhysics(state, pos, s.tangent, s.right, speed, car.state.steerAngle, dt);
  }

  state.lastCarPos.copy(car.state.pos);
}

function syncUniforms(ctx, state) {
  const { renderer, car } = ctx;
  state.sharedUniforms.uPixelRatio.value = Math.min(renderer.getPixelRatio(), 2);
  tmpKickDir
    .copy(car.state.pos)
    .addScaledVector(car.state.forward, -2.15);
  tmpKickDir.y += 0.85;
  state.sharedUniforms.uRearLightPos.value.copy(tmpKickDir);
}

export const wheelSnowPlumesTechnique = {
  id: 'wheel-snow-plumes',
  name: 'Wheel Snow Plumes',
  description: 'Throws thousands of tiny snow grains and soft hanging mist puffs from all four wheels with gravity and air drag.',
  defaultEnabled: true,

  enable(ctx, state) {
    const { scene, materialBank } = ctx;

    if (!state.built) {
      state.mistTex = createMistPuffTexture();
      state.sharedUniforms = {
        uPixelRatio: { value: Math.min(ctx.renderer.getPixelRatio(), 2) },
        uSunColor: materialBank.sharedUniforms.uSunColor,
        uEveningSky: materialBank.sharedUniforms.uEveningSky,
        uRealisticSky: materialBank.sharedUniforms.uRealisticSky,
        uRearLightPos: { value: new THREE.Vector3() },
      };

      state.grains = createGrainSystem(state.sharedUniforms);
      state.mist = createMistSystem(state.sharedUniforms, state.mistTex);
      state.lastCarPos = new THREE.Vector3();

      state.group = new THREE.Group();
      state.group.name = 'technique-wheel-snow-plumes';
      state.group.add(state.mist.points, state.grains.points);
      scene.add(state.group);
      state.built = true;
    }

    // Hide Realistic Scene's simple fallback rear spray while full 4-wheel plumes are active
    const simpleSpray = scene.getObjectByName('realistic-tire-spray');
    if (simpleSpray) simpleSpray.visible = false;

    syncUniforms(ctx, state);
    prewarmPlumes(ctx, state);
    state.group.visible = true;
  },

  disable(ctx, state) {
    if (!state.built) return;
    state.group.visible = false;

    // Restore Realistic Scene's simple spray if Realistic Scene is still active
    const simpleSpray = ctx.scene.getObjectByName('realistic-tire-spray');
    if (simpleSpray && ctx.materialBank.featureFlags.realistic) {
      simpleSpray.visible = true;
    }
  },

  update(ctx, dt, _elapsed, state) {
    if (!state.built || !state.group.visible) return;
    const { car, scene } = ctx;

    // Keep simple spray hidden if Realistic Scene toggles on while Wheel Snow Plumes is active
    const simpleSpray = scene.getObjectByName('realistic-tire-spray');
    if (simpleSpray && simpleSpray.visible) simpleSpray.visible = false;

    syncUniforms(ctx, state);

    // Detect car reset (>12m jump) and re-seed plumes cleanly behind the new position
    if (car.state.pos.distanceTo(state.lastCarPos) > 12.0) {
      prewarmPlumes(ctx, state);
      return;
    }

    if (dt <= 0) return;

    stepPhysics(
      state,
      car.state.pos,
      car.state.forward,
      car.state.right,
      car.state.speed,
      car.state.steerAngle,
      dt
    );
    state.lastCarPos.copy(car.state.pos);
  },
};
