import * as THREE from 'three';

// Low warm evening sun ahead-left over the northern snow peaks so trees & 4x4 cast long diagonal shadows across the road
export const EVENING_SUN_DIR = new THREE.Vector3(-0.46, 0.165, -0.872).normalize();
export const EVENING_SUN_COLOR = new THREE.Color(0xffab66);
export const EVENING_FOG_COLOR = 0x8d8ea8;

const EVENING_SKY_VERTEX = /* glsl */ `
  varying vec3 vSkyDir;
  void main() {
    vSkyDir = normalize( position );
    vec4 wp = modelMatrix * vec4( position, 1.0 );
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const EVENING_SKY_FRAGMENT = /* glsl */ `
  uniform vec3 uSunDir;
  uniform float uTime;
  varying vec3 vSkyDir;

  float skyHash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  float skyNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = p - i;
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = skyHash(i);
    float b = skyHash(i + vec2(1.0, 0.0));
    float c = skyHash(i + vec2(0.0, 1.0));
    float d = skyHash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float cloudFbm(vec2 p) {
    float s = 0.0;
    float a = 0.52;
    mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
    for (int i = 0; i < 4; i++) {
      s += a * skyNoise(p);
      p = rot * p * 2.08 + vec2(1.7, -1.2);
      a *= 0.5;
    }
    return s;
  }

  void main() {
    vec3 dir = normalize( vSkyDir );
    vec3 sun = normalize( uSunDir );
    float h = clamp( dir.y, -0.25, 1.0 );
    float sunDot = max( dot( dir, sun ), 0.0 );

    // Deep blue evening vault overhead -> dusky twilight blue -> warm apricot-rose sunset horizon
    vec3 zenithBlue   = vec3( 0.08, 0.19, 0.46 );
    vec3 midBlue      = vec3( 0.24, 0.42, 0.72 );
    vec3 coolHorizon  = vec3( 0.58, 0.62, 0.78 );
    vec3 warmHorizon  = vec3( 0.96, 0.58, 0.44 );
    vec3 groundBounce = vec3( 0.34, 0.38, 0.52 );

    // Azimuthal sunset warmth concentrated around the low sun ahead
    float sunAzimuth = pow( max( dot( normalize( vec3( dir.x, 0.0, dir.z ) ), normalize( vec3( sun.x, 0.0, sun.z ) ) ), 0.0 ), 1.7 );
    vec3 horizonCol = mix( coolHorizon, warmHorizon, sunAzimuth * 0.88 + 0.12 );

    vec3 col;
    if ( h >= 0.0 ) {
      col = mix( horizonCol, midBlue, smoothstep( 0.0, 0.28, h ) );
      col = mix( col, zenithBlue, smoothstep( 0.22, 0.82, h ) );
    } else {
      col = mix( horizonCol, groundBounce, smoothstep( 0.0, -0.22, h ) );
    }

    // Low warm sunset glow & glowing solar disc ahead over the Himalayan peaks
    float wideGlow  = pow( sunDot, 4.5 ) * 0.42 * smoothstep( -0.08, 0.35, h + 0.14 );
    float tightGlow = pow( sunDot, 32.0 ) * 0.68;
    float sunDisc   = smoothstep( 0.9982, 0.9994, sunDot ) * 2.8;

    col += vec3( 1.0, 0.58, 0.34 ) * wideGlow;
    col += vec3( 1.0, 0.78, 0.52 ) * tightGlow;
    col += vec3( 1.0, 0.93, 0.78 ) * sunDisc;

    // Layered pink evening clouds across the whole sky dome (visible ahead & reflected in paint/glass)
    if ( dir.y > -0.02 ) {
      float proj = 1.0 / ( max( dir.y, 0.03 ) + 0.20 );
      vec2 cloudUv = dir.xz * proj * 0.58 + vec2( uTime * 0.004, -uTime * 0.002 );

      // Broad wispy alpine lenticular cloud strata + fine pink streaks
      float c1 = cloudFbm( cloudUv * vec2( 1.15, 1.55 ) + vec2( 2.3, -1.1 ) );
      float c2 = cloudFbm( cloudUv * vec2( 2.4, 2.9 ) - vec2( 4.1, 2.8 ) );
      float cloudField = c1 * 0.68 + c2 * 0.32;

      float horizonMask = smoothstep( 0.0, 0.12, dir.y ) * ( 1.0 - smoothstep( 0.62, 0.96, dir.y ) );
      float cloudDensity = smoothstep( 0.44, 0.74, cloudField ) * horizonMask;

      // Lit pink-coral undersides facing the low sun, soft rose-lavender shadows on upper cloud tops
      float litEdge = smoothstep( 0.42, 0.78, c2 ) * ( 0.48 + 0.52 * sunAzimuth );
      vec3 cloudShadow = vec3( 0.54, 0.44, 0.64 );
      vec3 cloudPink   = vec3( 0.96, 0.56, 0.66 );
      vec3 cloudPeach  = vec3( 1.00, 0.74, 0.62 );

      vec3 cloudCol = mix( cloudShadow, cloudPink, smoothstep( 0.15, 0.65, litEdge + 0.22 ) );
      cloudCol = mix( cloudCol, cloudPeach, pow( sunDot, 2.6 ) * 0.72 + smoothstep( 0.65, 0.92, litEdge ) * 0.35 );

      col = mix( col, cloudCol, cloudDensity * 0.86 );
    }

    gl_FragColor = vec4( col, 1.0 );
  }
`;

export function createEveningSkyDome() {
  const geo = new THREE.SphereGeometry(700, 40, 24);
  const mat = new THREE.ShaderMaterial({
    vertexShader: EVENING_SKY_VERTEX,
    fragmentShader: EVENING_SKY_FRAGMENT,
    uniforms: {
      uSunDir: { value: EVENING_SUN_DIR.clone() },
      uTime: { value: 0.0 },
    },
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'evening-kashmir-sky';
  mesh.frustumCulled = false;
  return mesh;
}

/**
 * Renders the exact evening sky dome into a PMREM environment cubemap
 * so paint and glass reflect the exact same blue zenith, pink clouds, and low warm sun.
 */
function generateEveningEnvMap(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  const sky = createEveningSkyDome();
  sky.scale.setScalar(0.1);
  envScene.add(sky);

  const rt = pmrem.fromScene(envScene, 0.02);
  sky.geometry.dispose();
  sky.material.dispose();
  pmrem.dispose();
  return rt;
}

function applyEveningSun(ctx) {
  const { lighting, car, renderer } = ctx;
  const sun = lighting.mainLight;

  if (!sun.target.parent) {
    ctx.scene.add(sun.target);
  }

  sun.visible = true;
  sun.color.copy(EVENING_SUN_COLOR);
  sun.intensity = 3.25;

  const snap = 2.0;
  const sx = Math.round(car.state.pos.x / snap) * snap;
  const sy = Math.round(car.state.pos.y / snap) * snap;
  const sz = Math.round(car.state.pos.z / snap) * snap;

  sun.target.position.set(sx, sy, sz);
  sun.position.set(
    sx + EVENING_SUN_DIR.x * 135,
    sy + EVENING_SUN_DIR.y * 135,
    sz + EVENING_SUN_DIR.z * 135
  );
  sun.target.updateMatrixWorld();

  // Ensure crisp tone mapping for warm sunset highlights & pink clouds
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
}

export const eveningSkyTechnique = {
  id: 'evening-sky',
  name: 'Evening Sky & IBL',
  description: 'Low warm sun ahead, blue twilight fill from above, pink sunset clouds, and matching sky reflections on paint and glass.',
  defaultEnabled: true,

  enable(ctx, state) {
    const { scene, renderer, materialBank, camera } = ctx;
    materialBank.setRenderer(renderer);

    if (!state.built) {
      state.skyDome = createEveningSkyDome();
      scene.add(state.skyDome);

      state.envRT = generateEveningEnvMap(renderer);

      // Blue evening skylight from above + soft dusk snow bounce from below
      state.hemiLight = new THREE.HemisphereLight(0x4b82db, 0x7b6a82, 1.32);
      state.hemiLight.name = 'evening-sky-hemi';
      scene.add(state.hemiLight);

      // Subtle cool zenith fill directional bounce from straight above to emphasize blue overhead sky light
      state.zenithFill = new THREE.DirectionalLight(0x5288e2, 0.55);
      state.zenithFill.name = 'evening-zenith-blue-fill';
      state.zenithFill.position.set(0, 120, 15);
      state.zenithFill.castShadow = false;
      scene.add(state.zenithFill);

      state.built = true;
    }

    // Hide Realistic Scene & PBR Pro standalone skies/hemis if present so evening sky owns the atmosphere
    const daySky = scene.getObjectByName('realistic-kashmir-sky');
    if (daySky) daySky.visible = false;
    const dayHemi = scene.getObjectByName('realistic-alpine-hemi');
    if (dayHemi) dayHemi.visible = false;
    const pbrSky = scene.getObjectByName('pbr-pro-alpine-sky');
    if (pbrSky) pbrSky.visible = false;
    const pbrHemi = scene.getObjectByName('pbr-pro-alpine-hemi');
    if (pbrHemi) pbrHemi.visible = false;

    state.skyDome.position.copy(camera.position);
    state.skyDome.visible = true;
    state.hemiLight.visible = true;
    state.zenithFill.visible = true;

    scene.background = null;
    if (materialBank.featureFlags.realistic) {
      scene.fog = new THREE.FogExp2(EVENING_FOG_COLOR, 0.00175);
    } else {
      scene.fog = new THREE.FogExp2(EVENING_FOG_COLOR, 0.00095);
    }

    applyEveningSun(ctx);

    materialBank.setEveningEnvMap(state.envRT.texture);
    materialBank.updateSunUniforms(EVENING_SUN_DIR, EVENING_SUN_COLOR);
    materialBank.setFeature('eveningSky', true);
  },

  disable(ctx, state) {
    if (!state.built) return;
    const { scene, renderer, lighting, materialBank } = ctx;

    state.skyDome.visible = false;
    state.hemiLight.visible = false;
    state.zenithFill.visible = false;

    materialBank.setEveningEnvMap(null);
    materialBank.setFeature('eveningSky', false);

    if (materialBank.featureFlags.realistic) {
      // Hand sky, sun, fog, and IBL cleanly back to Realistic Scene's daytime morning setup
      const daySky = scene.getObjectByName('realistic-kashmir-sky');
      if (daySky) daySky.visible = true;
      const dayHemi = scene.getObjectByName('realistic-alpine-hemi');
      if (dayHemi) dayHemi.visible = true;
      if (ctx.restoreRealisticAtmosphere) {
        ctx.restoreRealisticAtmosphere();
      }
    } else if (materialBank.featureFlags.pbrPro && ctx.restorePbrProAtmosphere) {
      ctx.restorePbrProAtmosphere();
    } else {
      lighting.mainLight.target.position.set(0, 0, 0);
      lighting.mainLight.target.updateMatrixWorld();
      lighting.resetToBaseline(renderer);
      materialBank.updateSunUniforms(lighting.mainLight.position, lighting.mainLight.color);
    }
  },

  update(ctx, _dt, elapsed, state) {
    if (!state.built || !state.skyDome.visible) return;
    const { camera, scene, materialBank } = ctx;

    // Ensure daytime sky/hemi stay hidden if Realistic Scene was toggled ON after Evening Sky
    const daySky = scene.getObjectByName('realistic-kashmir-sky');
    if (daySky && daySky.visible) daySky.visible = false;
    const dayHemi = scene.getObjectByName('realistic-alpine-hemi');
    if (dayHemi && dayHemi.visible) dayHemi.visible = false;

    state.skyDome.position.copy(camera.position);
    state.skyDome.material.uniforms.uTime.value = elapsed;

    if (scene.fog && scene.fog.color.getHex() !== EVENING_FOG_COLOR) {
      scene.fog.color.setHex(EVENING_FOG_COLOR);
      scene.fog.density = materialBank.featureFlags.realistic ? 0.00175 : 0.00095;
    }

    applyEveningSun(ctx);
    materialBank.updateSunUniforms(EVENING_SUN_DIR, EVENING_SUN_COLOR);
  },
};
