/**
 * Shared 3D layered noise (fBm + ridged fBm) used identically on CPU
 * (sculpting terrain snowdrifts & lumpy plowed road banks) and in GLSL shaders
 * (varying snow colour and placing snow patches on the 4x4 and deodar trees).
 */

function fract(x) {
  return x - Math.floor(x);
}

function hash3(ix, iy, iz) {
  const n = Math.sin(ix * 127.1 + iy * 311.7 + iz * 74.7) * 43758.5453123;
  return fract(n);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

/**
 * Smooth 3D value noise in [0, 1].
 */
export function valueNoise3D(x, y, z) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);

  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;

  // Quintic Hermite interpolation for artifact-free ridges & contours
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const uz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);

  const n000 = hash3(ix, iy, iz);
  const n100 = hash3(ix + 1, iy, iz);
  const n010 = hash3(ix, iy + 1, iz);
  const n110 = hash3(ix + 1, iy + 1, iz);
  const n001 = hash3(ix, iy, iz + 1);
  const n101 = hash3(ix + 1, iy, iz + 1);
  const n011 = hash3(ix, iy + 1, iz + 1);
  const n111 = hash3(ix + 1, iy + 1, iz + 1);

  const nx00 = lerp(n000, n100, ux);
  const nx10 = lerp(n010, n110, ux);
  const nx01 = lerp(n001, n101, ux);
  const nx11 = lerp(n011, n111, ux);

  const nxy0 = lerp(nx00, nx10, uy);
  const nxy1 = lerp(nx01, nx11, uy);

  return lerp(nxy0, nxy1, uz);
}

/**
 * Layered fractal Brownian motion (fBm) in [0, 1].
 */
export function fbm3D(x, y, z, octaves = 4, lacunarity = 2.04, gain = 0.5) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1.0;
  let norm = 0;

  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise3D(x * freq, y * freq, z * freq);
    norm += amp;
    freq *= lacunarity;
    amp *= gain;
  }

  return sum / norm;
}

/**
 * Layered ridged / billow noise in [0, 1] for wind-carved snowdrifts and
 * lumpy snowplow banks along the mountain road.
 */
export function ridgedFbm3D(x, y, z, octaves = 4, lacunarity = 2.1, gain = 0.52) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1.0;
  let norm = 0;

  for (let i = 0; i < octaves; i++) {
    const n = valueNoise3D(x * freq, y * freq, z * freq);
    const ridge = 1.0 - Math.abs(n * 2.0 - 1.0);
    sum += amp * (ridge * ridge);
    norm += amp;
    freq *= lacunarity;
    amp *= gain;
  }

  return sum / norm;
}

/**
 * Identical GLSL 3D layered noise functions (valueNoise3D, fbm3D, ridgedFbm3D)
 * injected into Three.js shaders via onBeforeCompile so snow colour variation
 * and snow patches on the car and deodar trees share the exact same noise basis.
 */
export const GLSL_LAYERED_NOISE = /* glsl */ `
float lnHash3(vec3 p) {
  return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453123);
}

float lnValueNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = p - i;
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);

  float n000 = lnHash3(i + vec3(0.0, 0.0, 0.0));
  float n100 = lnHash3(i + vec3(1.0, 0.0, 0.0));
  float n010 = lnHash3(i + vec3(0.0, 1.0, 0.0));
  float n110 = lnHash3(i + vec3(1.0, 1.0, 0.0));
  float n001 = lnHash3(i + vec3(0.0, 0.0, 1.0));
  float n101 = lnHash3(i + vec3(1.0, 0.0, 1.0));
  float n011 = lnHash3(i + vec3(0.0, 1.0, 1.0));
  float n111 = lnHash3(i + vec3(1.0, 1.0, 1.0));

  float nx00 = mix(n000, n100, u.x);
  float nx10 = mix(n010, n110, u.x);
  float nx01 = mix(n001, n101, u.x);
  float nx11 = mix(n011, n111, u.x);

  float nxy0 = mix(nx00, nx10, u.y);
  float nxy1 = mix(nx01, nx11, u.y);
  return mix(nxy0, nxy1, u.z);
}

float lnFbm(vec3 p) {
  float sum = 0.0;
  float amp = 0.5;
  float freq = 1.0;
  float norm = 0.0;
  for (int i = 0; i < 4; i++) {
    sum += amp * lnValueNoise(p * freq);
    norm += amp;
    freq *= 2.04;
    amp *= 0.5;
  }
  return sum / norm;
}

float lnRidgedFbm(vec3 p) {
  float sum = 0.0;
  float amp = 0.5;
  float freq = 1.0;
  float norm = 0.0;
  for (int i = 0; i < 4; i++) {
    float n = lnValueNoise(p * freq);
    float r = 1.0 - abs(n * 2.0 - 1.0);
    sum += amp * (r * r);
    norm += amp;
    freq *= 2.1;
    amp *= 0.52;
  }
  return sum / norm;
}
`;
