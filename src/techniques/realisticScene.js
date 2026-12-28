import * as THREE from 'three';
import { createSoftParticleTexture } from '../utils/proceduralTextures.js';

// Low winter morning Himalayan sun (~16 deg elevation) so raking light catches tyre treads & fine snow grain
const REALISTIC_SUN_DIR = new THREE.Vector3(0.76, 0.28, 0.58).normalize();
const REALISTIC_SUN_COLOR = new THREE.Color(0xfff0d8);
const REALISTIC_FOG_COLOR = 0xc8dbe9;

const SKY_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4( position, 1.0 );
    vWorldDir = normalize( position );
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uSunDir;
  varying vec3 vWorldDir;

  void main() {
    vec3 dir = normalize( vWorldDir );
    float h = clamp( dir.y, -0.2, 1.0 );

    // Deep high-altitude Kashmir zenith blue -> icy alpine horizon -> soft snow ground bounce
    vec3 zenithCol  = vec3( 0.13, 0.30, 0.56 );
    vec3 midSkyCol  = vec3( 0.44, 0.64, 0.82 );
    vec3 horizonCol = vec3( 0.81, 0.88, 0.94 );
    vec3 groundCol  = vec3( 0.68, 0.76, 0.84 );

    vec3 col;
    if ( h >= 0.0 ) {
      float t1 = smoothstep( 0.0, 0.24, h );
      float t2 = smoothstep( 0.22, 0.85, h );
      col = mix( horizonCol, midSkyCol, t1 );
      col = mix( col, zenithCol, t2 );
    } else {
      col = mix( horizonCol, groundCol, smoothstep( 0.0, -0.2, h ) );
    }

    // Warm winter morning sun glow & crisp alpine halo near the horizon
    float sunDot = max( dot( dir, normalize( uSunDir ) ), 0.0 );
    float wideHalo = pow( sunDot, 6.0 ) * 0.26 * smoothstep( -0.05, 0.35, h + 0.15 );
    float tightHalo = pow( sunDot, 48.0 ) * 0.45;
    float sunDisc = smoothstep( 0.9988, 0.9996, sunDot ) * 2.2;

    col += vec3( 1.0, 0.86, 0.68 ) * wideHalo;
    col += vec3( 1.0, 0.92, 0.78 ) * tightHalo;
    col += vec3( 1.0, 0.97, 0.90 ) * sunDisc;

    gl_FragColor = vec4( col, 1.0 );
  }
`;

function createSkyDome() {
  const geo = new THREE.SphereGeometry(680, 32, 20);
  const mat = new THREE.ShaderMaterial({
    vertexShader: SKY_VERTEX_SHADER,
    fragmentShader: SKY_FRAGMENT_SHADER,
    uniforms: {
      uSunDir: { value: REALISTIC_SUN_DIR.clone() },
    },
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'realistic-kashmir-sky';
  mesh.frustumCulled = false;
  return mesh;
}

function generateWinterEnvMap(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  const sky = createSkyDome();
  sky.scale.setScalar(0.1);
  envScene.add(sky);

  const rt = pmrem.fromScene(envScene, 0.04);
  sky.geometry.dispose();
  sky.material.dispose();
  pmrem.dispose();
  return rt;
}

/**
 * Ambient falling Kashmir snow wrapping seamlessly in a box around the camera.
 */
function createSnowfallSystem(spriteTex) {
  const count = 1350;
  const boxX = 95;
  const boxY = 44;
  const boxZ = 95;

  const positions = new Float32Array(count * 3);
  const speeds = new Float32Array(count);
  const phases = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    positions[i * 3] = (Math.random() - 0.5) * boxX;
    positions[i * 3 + 1] = Math.random() * boxY;
    positions[i * 3 + 2] = (Math.random() - 0.5) * boxZ;
    speeds[i] = 2.2 + Math.random() * 2.4;
    phases[i] = Math.random() * Math.PI * 2;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

  const mat = new THREE.PointsMaterial({
    color: 0xf4f9ff,
    map: spriteTex,
    size: 0.34,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    sizeAttenuation: true,
  });

  const points = new THREE.Points(geo, mat);
  points.name = 'realistic-snowfall';
  points.frustumCulled = false;

  function update(cameraPos, dt, elapsed) {
    if (dt <= 0) return;
    const pos = geo.attributes.position.array;
    const halfX = boxX * 0.5;
    const halfZ = boxZ * 0.5;

    for (let i = 0; i < count; i++) {
      const ix = i * 3;
      const ph = phases[i];
      pos[ix] += Math.sin(elapsed * 0.8 + ph) * 1.15 * dt - 1.4 * dt;
      pos[ix + 1] -= speeds[i] * dt;
      pos[ix + 2] += Math.cos(elapsed * 0.7 + ph) * 0.85 * dt;

      // Wrap around camera volume so snow is always dense around the viewer
      let dx = pos[ix] - cameraPos.x;
      if (dx > halfX) pos[ix] -= boxX;
      else if (dx < -halfX) pos[ix] += boxX;

      let dy = pos[ix + 1] - (cameraPos.y - 6);
      if (dy < 0) pos[ix + 1] += boxY;
      else if (dy > boxY) pos[ix + 1] -= boxY;

      let dz = pos[ix + 2] - cameraPos.z;
      if (dz > halfZ) pos[ix + 2] -= boxZ;
      else if (dz < -halfZ) pos[ix + 2] += boxZ;
    }
    geo.attributes.position.needsUpdate = true;
  }

  return { points, update };
}

/**
 * Dynamic snow powder rooster-tail spray kicked up behind the 4x4's rear wheels.
 */
function createTireSpraySystem(spriteTex) {
  const count = 110;
  const positions = new Float32Array(count * 3);
  const velocities = new Float32Array(count * 3);
  const ages = new Float32Array(count);
  const maxAges = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    positions[i * 3 + 1] = -999;
    ages[i] = 99;
    maxAges[i] = 0.65;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

  const mat = new THREE.PointsMaterial({
    color: 0xe6eff7,
    map: spriteTex,
    size: 1.45,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    sizeAttenuation: true,
  });

  const points = new THREE.Points(geo, mat);
  points.name = 'realistic-tire-spray';
  points.frustumCulled = false;

  let cursor = 0;
  let spawnAccum = 0;
  const tmpEmit = new THREE.Vector3();

  function update(car, dt) {
    if (dt <= 0) return;
    const speed = Math.abs(car.state.speed);
    const pos = geo.attributes.position.array;

    // Emit snow spray puffs from both rear wheels proportional to speed
    if (speed > 2.5) {
      spawnAccum += dt * Math.min(85, speed * 4.5);
      while (spawnAccum >= 1.0) {
        spawnAccum -= 1.0;
        const side = cursor % 2 === 0 ? -0.92 : 0.92;
        tmpEmit
          .copy(car.state.pos)
          .addScaledVector(car.state.forward, -1.78)
          .addScaledVector(car.state.right, side + (Math.random() - 0.5) * 0.28);
        tmpEmit.y += 0.25 + Math.random() * 0.22;

        const ix = cursor * 3;
        pos[ix] = tmpEmit.x;
        pos[ix + 1] = tmpEmit.y;
        pos[ix + 2] = tmpEmit.z;

        const kick = 1.6 + speed * 0.14;
        velocities[ix] = -car.state.forward.x * kick + (Math.random() - 0.5) * 1.4;
        velocities[ix + 1] = 1.1 + Math.random() * 1.35 + speed * 0.04;
        velocities[ix + 2] = -car.state.forward.z * kick + (Math.random() - 0.5) * 1.4;

        ages[cursor] = 0;
        maxAges[cursor] = 0.42 + Math.random() * 0.36;
        cursor = (cursor + 1) % count;
      }
    }

    for (let i = 0; i < count; i++) {
      ages[i] += dt;
      const ix = i * 3;
      if (ages[i] >= maxAges[i]) {
        pos[ix + 1] = -999;
      } else {
        pos[ix] += velocities[ix] * dt;
        pos[ix + 1] += velocities[ix + 1] * dt;
        pos[ix + 2] += velocities[ix + 2] * dt;
        velocities[ix + 1] -= 3.2 * dt;
        velocities[ix] *= Math.max(0, 1 - dt * 1.8);
        velocities[ix + 2] *= Math.max(0, 1 - dt * 1.8);
      }
    }
    geo.attributes.position.needsUpdate = true;
  }

  return { points, update };
}

/**
 * Gentle wood-smoke wisps rising from Kashmiri hut stone chimneys.
 */
function createChimneySmokeSystem(environment, spriteTex) {
  const huts = environment.hutsGroup.children;
  const puffsPerHut = 14;
  const total = huts.length * puffsPerHut;
  const positions = new Float32Array(total * 3);
  const origins = [];
  const phases = new Float32Array(total);

  huts.forEach((hut) => {
    // Approximate chimney top world position above each hut
    const top = hut.position.clone().add(new THREE.Vector3(0, 6.8, 0));
    origins.push(top);
  });

  for (let i = 0; i < total; i++) {
    phases[i] = (i % puffsPerHut) / puffsPerHut;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

  const mat = new THREE.PointsMaterial({
    color: 0xd9e3ec,
    map: spriteTex,
    size: 2.4,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    sizeAttenuation: true,
  });

  const points = new THREE.Points(geo, mat);
  points.name = 'realistic-chimney-smoke';
  points.frustumCulled = false;

  function update(elapsed) {
    const pos = geo.attributes.position.array;
    for (let h = 0; h < huts.length; h++) {
      const o = origins[h];
      for (let p = 0; p < puffsPerHut; p++) {
        const idx = h * puffsPerHut + p;
        const life = (phases[idx] + elapsed * 0.14) % 1.0;
        const rise = life * 10.5;
        const driftX = life * 4.5 + Math.sin(elapsed * 0.9 + idx) * 0.45 * life;
        const driftZ = -life * 2.2 + Math.cos(elapsed * 0.7 + idx) * 0.35 * life;
        pos[idx * 3] = o.x + driftX;
        pos[idx * 3 + 1] = o.y + rise;
        pos[idx * 3 + 2] = o.z + driftZ;
      }
    }
    geo.attributes.position.needsUpdate = true;
  }

  return { points, update };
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

export const realisticSceneTechnique = {
  id: 'realistic-scene',
  name: 'Realistic Scene',
  description: 'Low golden winter sun, soft dynamic shadows, alpine sky & IBL reflections, mountain mist, PBR wood/stone/paint, hut hearth glow, headlights, and snowfall.',
  defaultEnabled: true,

  enable(ctx, state) {
    const { scene, renderer, lighting, materialBank, car, environment } = ctx;
    materialBank.setRenderer(renderer);

    if (!state.built) {
      state.spriteTex = createSoftParticleTexture();

      // 1. Atmospheric Himalayan sky dome + PMREM environment IBL
      state.skyDome = createSkyDome();
      scene.add(state.skyDome);

      state.envRT = generateWinterEnvMap(renderer);

      // 2. Alpine sky-to-snow hemisphere fill light
      state.hemiLight = new THREE.HemisphereLight(0x88b4e0, 0xbcd0e2, 1.05);
      state.hemiLight.name = 'realistic-alpine-hemi';
      scene.add(state.hemiLight);

      // 3. Working 4x4 rally headlight beam + red taillight glow
      state.carLightsGroup = new THREE.Group();
      state.carLightsGroup.name = 'realistic-car-lights';

      const spot = new THREE.SpotLight(0xffe9bf, 52, 58, Math.PI * 0.28, 0.65, 1.35);
      spot.position.set(0, 0.98, 2.08);
      const target = new THREE.Object3D();
      target.position.set(0, -0.45, 24.0);
      state.carLightsGroup.add(target);
      spot.target = target;
      state.carLightsGroup.add(spot);

      const rearGlow = new THREE.PointLight(0xff241c, 0.85, 6.0, 1.8);
      rearGlow.position.set(0, 0.54, -2.72);
      state.carLightsGroup.add(rearGlow);

      car.chassis.add(state.carLightsGroup);

      // 4. Living Kashmir winter atmosphere
      state.snowfall = createSnowfallSystem(state.spriteTex);
      state.tireSpray = createTireSpraySystem(state.spriteTex);
      state.chimneySmoke = createChimneySmokeSystem(environment, state.spriteTex);

      state.atmosphereGroup = new THREE.Group();
      state.atmosphereGroup.name = 'realistic-winter-atmosphere';
      state.atmosphereGroup.add(state.snowfall.points, state.tireSpray.points, state.chimneySmoke.points);
      scene.add(state.atmosphereGroup);

      // Ensure mainLight.target is in the scene so dynamic shadow tracking updates cleanly
      if (!lighting.mainLight.target.parent) {
        scene.add(lighting.mainLight.target);
      }

      state.built = true;
    }

    // Configure ACES Filmic tone mapping & shadows (preserve BasicShadowMap + wide frustum if PCSS is active)
    renderer.shadowMap.enabled = true;
    const sun = lighting.mainLight;
    if (!materialBank.featureFlags.pcssShadows) {
      if (renderer.shadowMap.type !== THREE.PCFShadowMap) {
        renderer.shadowMap.type = THREE.PCFShadowMap;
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
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;

    const applyDaytimeAtmosphere = () => {
      sun.color.copy(REALISTIC_SUN_COLOR);
      sun.intensity = 3.25;
      sun.target.position.copy(car.state.pos);
      sun.position.copy(car.state.pos).addScaledVector(REALISTIC_SUN_DIR, 130);
      sun.target.updateMatrixWorld();

      scene.background = null;
      scene.fog = new THREE.FogExp2(REALISTIC_FOG_COLOR, 0.00195);
      scene.environment = null;
      materialBank.setEnvMap(state.envRT.texture);

      const pbrSky = scene.getObjectByName('pbr-pro-alpine-sky');
      if (pbrSky) pbrSky.visible = false;
      const pbrHemi = scene.getObjectByName('pbr-pro-alpine-hemi');
      if (pbrHemi) pbrHemi.visible = false;

      state.skyDome.visible = true;
      state.hemiLight.visible = true;
      materialBank.updateSunUniforms(REALISTIC_SUN_DIR, REALISTIC_SUN_COLOR);
    };

    ctx.restoreRealisticAtmosphere = applyDaytimeAtmosphere;

    // If Evening Sky & IBL is already active, let it own the sky/sun/hemi while Realistic provides shadows, PBR textures, headlights & snowfall
    if (materialBank.featureFlags.eveningSky) {
      materialBank.setEnvMap(state.envRT.texture);
      state.skyDome.visible = false;
      state.hemiLight.visible = false;
    } else {
      applyDaytimeAtmosphere();
    }

    state.carLightsGroup.visible = true;
    state.atmosphereGroup.visible = true;

    setShadowFlags(ctx, true);
    materialBank.setFeature('realistic', true);
  },

  disable(ctx, state) {
    if (!state.built) return;
    const { scene, renderer, lighting, materialBank } = ctx;

    state.skyDome.visible = false;
    state.hemiLight.visible = false;
    state.carLightsGroup.visible = false;
    state.atmosphereGroup.visible = false;
    ctx.restoreRealisticAtmosphere = null;

    scene.environment = null;
    materialBank.setEnvMap(null);

    const keepPcss = materialBank.featureFlags.pcssShadows;
    const keepPbrPro = materialBank.featureFlags.pbrPro;
    if (!keepPcss && !keepPbrPro) {
      setShadowFlags(ctx, false);
    }

    if (materialBank.featureFlags.eveningSky) {
      // Keep Evening Sky active (and keep PCSS shadows if that switch is still ON)
      if (!keepPcss && !keepPbrPro) {
        renderer.shadowMap.enabled = false;
        lighting.mainLight.castShadow = false;
      }
      materialBank.setFeature('realistic', false);
    } else if (keepPbrPro && ctx.restorePbrProAtmosphere) {
      materialBank.setFeature('realistic', false);
      ctx.restorePbrProAtmosphere();
    } else if (keepPcss) {
      // Restore flat sky/no fog/NoToneMapping while keeping Long PCSS Shadows active
      scene.background = new THREE.Color(0x9cb8cf);
      scene.fog = null;
      renderer.toneMapping = THREE.NoToneMapping;
      renderer.toneMappingExposure = 1.0;
      lighting.mainLight.color.setHex(0xffffff);
      lighting.mainLight.intensity = 2.0;
      materialBank.setFeature('realistic', false);
    } else {
      // Cleanly restore exact baseline single-light, no-fog, no-shadow, NoToneMapping state
      lighting.mainLight.target.position.set(0, 0, 0);
      lighting.mainLight.target.updateMatrixWorld();
      lighting.resetToBaseline(renderer);

      materialBank.updateSunUniforms(lighting.mainLight.position, lighting.mainLight.color);
      materialBank.setFeature('realistic', false);
    }
  },

  update(ctx, dt, elapsed, state) {
    if (!state.built || !state.atmosphereGroup.visible) return;
    const { lighting, car, camera, materialBank } = ctx;

    // Only drive daytime sun & daytime sky dome when Evening Sky & IBL is not overriding the sky
    if (!materialBank.featureFlags.eveningSky) {
      const sun = lighting.mainLight;
      const snap = 2.0;
      const sx = Math.round(car.state.pos.x / snap) * snap;
      const sy = Math.round(car.state.pos.y / snap) * snap;
      const sz = Math.round(car.state.pos.z / snap) * snap;
      sun.target.position.set(sx, sy, sz);
      sun.position.set(
        sx + REALISTIC_SUN_DIR.x * 130,
        sy + REALISTIC_SUN_DIR.y * 130,
        sz + REALISTIC_SUN_DIR.z * 130
      );
      sun.target.updateMatrixWorld();
      state.skyDome.position.copy(camera.position);
    }

    // Update winter snowfall, tire snow spray, and Kashmiri hut chimney smoke
    state.snowfall.update(camera.position, dt, elapsed);
    state.tireSpray.update(car, dt);
    state.chimneySmoke.update(elapsed);
  },
};
