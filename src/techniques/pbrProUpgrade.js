import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Low-angle crisp golden-cold Himalayan sunlight (#fff4e0, intensity 2.5)
const PBR_SUN_DIR = new THREE.Vector3(0.68, 0.30, 0.67).normalize();
const PBR_SUN_COLOR = new THREE.Color(0xfff4e0);
const PBR_FOG_COLOR = 0xcfe2f3;
const PBR_FOG_DENSITY = 0.0028;

const ALPINE_SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize( position );
    vec4 wp = modelMatrix * vec4( position, 1.0 );
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const ALPINE_SKY_FRAG = /* glsl */ `
  uniform vec3 uSunDir;
  varying vec3 vDir;

  void main() {
    vec3 d = normalize( vDir );
    float h = clamp( d.y, -0.25, 1.0 );

    vec3 zenith  = vec3( 0.16, 0.42, 0.74 );
    vec3 midSky  = vec3( 0.53, 0.81, 0.92 ); // #87ceeb crisp alpine sky
    vec3 horizon = vec3( 0.81, 0.89, 0.95 ); // #cfe2f3 alpine mist horizon
    vec3 ground  = vec3( 0.23, 0.29, 0.35 ); // #3a4a5a mountain valley bounce

    vec3 col;
    if ( h >= 0.0 ) {
      col = mix( horizon, midSky, smoothstep( 0.0, 0.26, h ) );
      col = mix( col, zenith, smoothstep( 0.24, 0.84, h ) );
      // Subtle distant snow-peak reflection silhouette ring near horizon for glossy paint/glass
      float peakWave = 0.045 + 0.035 * sin( atan( d.z, d.x ) * 7.0 ) + 0.02 * cos( atan( d.z, d.x ) * 13.0 );
      float peakMask = 1.0 - smoothstep( peakWave - 0.012, peakWave + 0.015, h );
      col = mix( col, vec3( 0.74, 0.82, 0.90 ), peakMask * 0.55 );
    } else {
      col = mix( horizon, ground, smoothstep( 0.0, -0.22, h ) );
    }

    float sunDot = max( dot( d, normalize( uSunDir ) ), 0.0 );
    col += vec3( 1.0, 0.95, 0.86 ) * pow( sunDot, 8.0 ) * 0.30;
    col += vec3( 1.0, 0.97, 0.90 ) * pow( sunDot, 64.0 ) * 0.85;
    col += vec3( 1.0, 0.98, 0.92 ) * smoothstep( 0.9988, 0.9996, sunDot ) * 2.2;

    gl_FragColor = vec4( col, 1.0 );
  }
`;

function createAlpineSkyDome() {
  const geo = new THREE.SphereGeometry(690, 32, 20);
  const mat = new THREE.ShaderMaterial({
    vertexShader: ALPINE_SKY_VERT,
    fragmentShader: ALPINE_SKY_FRAG,
    uniforms: {
      uSunDir: { value: PBR_SUN_DIR.clone() },
    },
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'pbr-pro-alpine-sky';
  mesh.frustumCulled = false;
  return mesh;
}

function generateAlpinePbrEnvMap(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  const sky = createAlpineSkyDome();
  sky.scale.setScalar(0.1);
  envScene.add(sky);

  const rt = pmrem.fromScene(envScene, 0.025);
  sky.geometry.dispose();
  sky.material.dispose();
  pmrem.dispose();
  return rt;
}

function createPrng(seed) {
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
 * Builds a single batched mesh of crystalline icicles hanging along the eaves
 * of every traditional Kashmiri wooden hut.
 */
function buildHutEaveIcicles(environment, envMap) {
  const rand = createPrng(40993);
  const parts = [];
  const mat4 = new THREE.Matrix4();
  const localPos = new THREE.Vector3();
  const localQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI, 0, 0));
  const localScale = new THREE.Vector3(1, 1, 1);

  environment.hutsGroup.updateMatrixWorld(true);

  for (const hut of environment.hutsGroup.children) {
    const meta = hut.userData?.eaveMeta;
    if (!meta) continue;
    const { halfSpan, eaveY, zStart, zEnd, scale } = meta;
    const lengthZ = zEnd - zStart;
    const steps = Math.max(8, Math.floor(lengthZ / (0.38 * scale)));

    for (const side of [-1, 1]) {
      for (let i = 0; i <= steps; i++) {
        // Organic alpine clustering with occasional gaps
        if (rand() < 0.22) continue;

        const f = i / steps;
        const z = THREE.MathUtils.lerp(zStart + 0.12 * scale, zEnd - 0.12 * scale, f) + (rand() - 0.5) * 0.12 * scale;
        const icicleLen = (0.20 + Math.pow(rand(), 1.4) * 0.52) * scale;
        const icicleRad = (0.024 + rand() * 0.026) * scale;

        const cone = new THREE.ConeGeometry(icicleRad, icicleLen, 5, 1, false);
        const g = cone.index ? cone.toNonIndexed() : cone;
        if (g !== cone) cone.dispose();
        if (g.attributes.uv) g.deleteAttribute('uv');

        localPos.set(side * (halfSpan - 0.06 * scale), eaveY - icicleLen * 0.45, z);
        mat4.compose(localPos, localQuat, localScale);
        g.applyMatrix4(mat4);
        g.applyMatrix4(hut.matrixWorld);
        parts.push(g);
      }
    }
  }

  if (parts.length === 0) return null;
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  merged.computeVertexNormals();

  const icicleMat = new THREE.MeshPhysicalMaterial({
    color: 0xe6f5ff,
    roughness: 0.08,
    metalness: 0.04,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    envMap,
    envMapIntensity: 1.85,
  });

  const mesh = new THREE.Mesh(merged, icicleMat);
  mesh.name = 'kashmir-hut-eave-icicles';
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return mesh;
}

function setShadowFlags(ctx, enabled) {
  const { road, environment, car, materialBank } = ctx;
  car.root.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = enabled;
      obj.receiveShadow = enabled;
    }
  });
  environment.deodarGroup.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = enabled;
      obj.receiveShadow = enabled;
    }
  });
  environment.hutsGroup.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = enabled;
      obj.receiveShadow = enabled;
    }
  });
  environment.peaksGroup.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = false;
      obj.receiveShadow = enabled;
    }
  });
  road.roadGroup.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = false;
      obj.receiveShadow = enabled;
    }
  });
  for (const mesh of materialBank.dynamicMeshes) {
    mesh.castShadow = false;
    mesh.receiveShadow = enabled;
  }
}

export const pbrProUpgradeTechnique = {
  id: 'pbr-pro-upgrade',
  name: 'PBR Pro Materials',
  description:
    'Procedural canvas PBR maps: metallic clearcoat 4x4 with lower mud/salt splatters, knobby tires, wet/icy tarmac with road markings, sheen snow banks with road slush, pine-needle deodars, Dhajji Dewari huts with icicles & lattice windows, slope-textured peaks, and alpine PMREM.',
  defaultEnabled: true,

  enable(ctx, state) {
    const { scene, renderer, lighting, materialBank, car, environment, camera } = ctx;
    materialBank.setRenderer(renderer);

    if (!state.built) {
      state.envRT = generateAlpinePbrEnvMap(renderer);
      state.skyDome = createAlpineSkyDome();
      state.skyDome.visible = false;
      scene.add(state.skyDome);

      // Cool alpine sky hemisphere light (#87ceeb sky, #3a4a5a ground) for standalone mode
      state.hemiLight = new THREE.HemisphereLight(0x87ceeb, 0x3a4a5a, 1.15);
      state.hemiLight.name = 'pbr-pro-alpine-hemi';
      state.hemiLight.visible = false;
      scene.add(state.hemiLight);

      // Standalone warm LED headlight point/spot glow (only shown when Realistic Scene is OFF)
      state.carLedGroup = new THREE.Group();
      state.carLedGroup.name = 'pbr-pro-led-headlights';
      const ledSpot = new THREE.SpotLight(0xfff1cf, 48, 56, Math.PI * 0.28, 0.65, 1.35);
      ledSpot.position.set(0, 0.98, 2.08);
      const ledTarget = new THREE.Object3D();
      ledTarget.position.set(0, -0.45, 24.0);
      state.carLedGroup.add(ledTarget);
      ledSpot.target = ledTarget;
      state.carLedGroup.add(ledSpot);
      state.carLedGroup.visible = false;
      car.chassis.add(state.carLedGroup);

      // Crystalline eave icicles on every Kashmiri wooden hut
      state.iciclesMesh = buildHutEaveIcicles(environment, state.envRT.texture);
      if (state.iciclesMesh) {
        scene.add(state.iciclesMesh);
      }

      if (!lighting.mainLight.target.parent) {
        scene.add(lighting.mainLight.target);
      }

      state.built = true;
    }

    // Bind procedural alpine PMREM environment map for paint, glass, icicles, and wet tarmac
    materialBank.setPbrEnvMap(state.envRT.texture);

    // Hide plain road-center-strip so the worn dashed yellow tarmac centerline shines cleanly
    const centerStrip = scene.getObjectByName('road-center-strip');
    if (centerStrip) {
      centerStrip.visible = false;
    }

    if (state.iciclesMesh) {
      state.iciclesMesh.visible = true;
    }

    // Keep car inverse matrix up-to-date for lower-panel mud/salt splatter coordinates
    car.root.updateMatrixWorld(true);
    materialBank.sharedUniforms.uCarInvMatrix.value.copy(car.root.matrixWorld).invert();

    const applyStandaloneAlpineAtmosphere = () => {
      const sun = lighting.mainLight;
      renderer.shadowMap.enabled = true;
      if (!materialBank.featureFlags.pcssShadows) {
        if (renderer.shadowMap.type !== THREE.PCFSoftShadowMap) {
          renderer.shadowMap.type = THREE.PCFSoftShadowMap;
          if (sun.shadow.map) {
            sun.shadow.map.dispose();
            sun.shadow.map = null;
          }
        }
        sun.shadow.mapSize.set(1024, 1024);
        sun.shadow.camera.near = 15;
        sun.shadow.camera.far = 260;
        const d = 48;
        sun.shadow.camera.left = -d;
        sun.shadow.camera.right = d;
        sun.shadow.camera.top = d;
        sun.shadow.camera.bottom = -d;
        sun.shadow.bias = -0.0005;
        sun.shadow.normalBias = 0.04;
        sun.shadow.camera.updateProjectionMatrix();
      }
      sun.castShadow = true;
      sun.color.copy(PBR_SUN_COLOR);
      sun.intensity = 2.5;
      sun.target.position.copy(car.state.pos);
      sun.position.copy(car.state.pos).addScaledVector(PBR_SUN_DIR, 130);
      sun.target.updateMatrixWorld();

      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.05;

      scene.background = null;
      scene.fog = new THREE.FogExp2(PBR_FOG_COLOR, PBR_FOG_DENSITY);

      state.skyDome.position.copy(camera.position);
      state.skyDome.visible = true;
      state.hemiLight.visible = true;
      state.carLedGroup.visible = true;

      setShadowFlags(ctx, true);
      materialBank.updateSunUniforms(PBR_SUN_DIR, PBR_SUN_COLOR);
    };

    ctx.restorePbrProAtmosphere = applyStandaloneAlpineAtmosphere;

    const otherAtmosphereActive =
      materialBank.featureFlags.eveningSky || materialBank.featureFlags.realistic;
    if (otherAtmosphereActive) {
      state.skyDome.visible = false;
      state.hemiLight.visible = false;
      state.carLedGroup.visible = !materialBank.featureFlags.realistic;
    } else {
      applyStandaloneAlpineAtmosphere();
    }

    materialBank.setFeature('pbrPro', true);
  },

  disable(ctx, state) {
    if (!state.built) return;
    const { scene, renderer, lighting, materialBank } = ctx;

    const wasStandalone = state.skyDome.visible || state.hemiLight.visible;
    state.skyDome.visible = false;
    state.hemiLight.visible = false;
    state.carLedGroup.visible = false;
    if (state.iciclesMesh) {
      state.iciclesMesh.visible = false;
    }
    ctx.restorePbrProAtmosphere = null;

    // Restore plain road center strip
    const centerStrip = scene.getObjectByName('road-center-strip');
    if (centerStrip) {
      centerStrip.visible = true;
    }

    materialBank.setPbrEnvMap(null);
    materialBank.setFeature('pbrPro', false);

    // If PBR Pro owned standalone lighting/fog/shadows, cleanly restore baseline (preserving PCSS if active)
    if (wasStandalone && !materialBank.featureFlags.eveningSky && !materialBank.featureFlags.realistic) {
      const keepPcss = materialBank.featureFlags.pcssShadows;
      if (!keepPcss) {
        setShadowFlags(ctx, false);
        lighting.mainLight.target.position.set(0, 0, 0);
        lighting.mainLight.target.updateMatrixWorld();
        lighting.resetToBaseline(renderer);
        materialBank.updateSunUniforms(lighting.mainLight.position, lighting.mainLight.color);
      } else {
        scene.background = new THREE.Color(0x9cb8cf);
        scene.fog = null;
        renderer.toneMapping = THREE.NoToneMapping;
        renderer.toneMappingExposure = 1.0;
        lighting.mainLight.color.setHex(0xffffff);
        lighting.mainLight.intensity = 2.0;
      }
    }
  },

  update(ctx, _dt, _elapsed, state) {
    if (!state.built) return;
    const { lighting, car, camera, materialBank } = ctx;

    // Always keep car-local inverse matrix current for mud/salt splatter coordinates
    materialBank.sharedUniforms.uCarInvMatrix.value.copy(car.root.matrixWorld).invert();

    const otherAtmosphereActive =
      materialBank.featureFlags.eveningSky || materialBank.featureFlags.realistic;

    if (otherAtmosphereActive) {
      if (state.skyDome.visible) state.skyDome.visible = false;
      if (state.hemiLight.visible) state.hemiLight.visible = false;
      state.carLedGroup.visible = !materialBank.featureFlags.realistic;
    } else if (state.skyDome.visible) {
      const sun = lighting.mainLight;
      const snap = 2.0;
      const sx = Math.round(car.state.pos.x / snap) * snap;
      const sy = Math.round(car.state.pos.y / snap) * snap;
      const sz = Math.round(car.state.pos.z / snap) * snap;
      sun.target.position.set(sx, sy, sz);
      sun.position.set(
        sx + PBR_SUN_DIR.x * 130,
        sy + PBR_SUN_DIR.y * 130,
        sz + PBR_SUN_DIR.z * 130
      );
      sun.target.updateMatrixWorld();
      state.skyDome.position.copy(camera.position);
    }
  },
};
