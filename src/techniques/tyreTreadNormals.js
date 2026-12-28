import * as THREE from 'three';
import { createTyreTreadMaps } from '../utils/proceduralTextures.js';
import { patchShaderWithPCSS } from '../utils/pcssShader.js';

const LIVE_MAX_NODES = 260;
const LIVE_MIN_STEP = 0.42;
const TRACK_WIDTH = 0.62;
const UV_METERS_PER_TILE = 1.15;
const STAGE_SEGMENTS = 520;
const WHEEL_HALF_TRACK = 0.92;

/**
 * Builds a continuous closed-loop pressed tyre-tread ribbon along a previous
 * rally car's line through the mountain pass.
 */
function buildStageTrackRibbon(road, wheelSide, material, name) {
  const halfW = TRACK_WIDTH * 0.5;
  const positions = [];
  const uvs = [];
  const indices = [];

  let accumDist = 0;
  let prevCenter = null;

  for (let i = 0; i <= STAGE_SEGMENTS; i++) {
    const idx = i % STAGE_SEGMENTS;
    const t = idx / STAGE_SEGMENTS;
    const s = road.getSampleAt(t);

    // Earlier rally car's slightly offset apex line along the mountain pass
    const carLat = Math.sin(t * Math.PI * 10 + 1.35) * 0.72 - 0.42;
    const wheelLat = carLat + wheelSide * WHEEL_HALF_TRACK;

    const center = s.point.clone().addScaledVector(s.right, wheelLat);
    // Lift slightly above road crown (0.06..0.095m) so treads never z-fight
    center.y += 0.102;

    if (prevCenter) {
      accumDist += center.distanceTo(prevCenter);
    }
    prevCenter = center;

    const pL = center.clone().addScaledVector(s.right, -halfW);
    const pR = center.clone().addScaledVector(s.right, halfW);

    positions.push(pL.x, pL.y, pL.z);
    positions.push(pR.x, pR.y, pR.z);

    const vCoord = accumDist / UV_METERS_PER_TILE;
    uvs.push(0, vCoord);
    uvs.push(1, vCoord);
  }

  for (let i = 0; i < STAGE_SEGMENTS; i++) {
    const a = i * 2;
    const b = i * 2 + 1;
    const c = (i + 1) * 2;
    const d = (i + 1) * 2 + 1;
    indices.push(a, b, d);
    indices.push(a, d, c);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(geo, material);
  mesh.name = name;
  return mesh;
}

/**
 * Dynamic ring-buffer ribbon that presses crisp normal-mapped tyre treads
 * directly into the snow behind one rear wheel of our live 4x4.
 */
function createLiveWheelTrail(material, name) {
  const maxVerts = LIVE_MAX_NODES * 2;
  const maxIndices = (LIVE_MAX_NODES - 1) * 6;

  const positions = new Float32Array(maxVerts * 3);
  const normals = new Float32Array(maxVerts * 3);
  const uvs = new Float32Array(maxVerts * 2);
  const indices = new Uint16Array(maxIndices);

  for (let i = 0; i < LIVE_MAX_NODES - 1; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    const k = i * 6;
    indices[k] = a;
    indices[k + 1] = b;
    indices[k + 2] = d;
    indices[k + 3] = a;
    indices[k + 4] = d;
    indices[k + 5] = c;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.setDrawRange(0, 0);

  const mesh = new THREE.Mesh(geo, material);
  mesh.name = name;
  mesh.frustumCulled = false;

  const nodes = [];
  let accumV = 0;

  function clear() {
    nodes.length = 0;
    accumV = 0;
    geo.setDrawRange(0, 0);
  }

  function pushNode(centerPos, rightVec, normalVec) {
    if (nodes.length > 0) {
      const prev = nodes[nodes.length - 1];
      const dist = centerPos.distanceTo(prev.center);
      if (dist < LIVE_MIN_STEP * 0.45) return false;
      accumV += dist / UV_METERS_PER_TILE;
    }

    nodes.push({
      center: centerPos.clone(),
      right: rightVec.clone(),
      normal: normalVec.clone(),
      v: accumV,
    });

    if (nodes.length > LIVE_MAX_NODES) {
      nodes.shift();
    }

    rebuildBuffers();
    return true;
  }

  function rebuildBuffers() {
    const count = nodes.length;
    if (count < 2) {
      geo.setDrawRange(0, 0);
      return;
    }

    const halfW = TRACK_WIDTH * 0.5;
    for (let i = 0; i < count; i++) {
      const n = nodes[i];
      const lx = n.center.x - n.right.x * halfW;
      const ly = n.center.y - n.right.y * halfW;
      const lz = n.center.z - n.right.z * halfW;

      const rx = n.center.x + n.right.x * halfW;
      const ry = n.center.y + n.right.y * halfW;
      const rz = n.center.z + n.right.z * halfW;

      const vIdx = i * 2;
      positions[vIdx * 3] = lx;
      positions[vIdx * 3 + 1] = ly;
      positions[vIdx * 3 + 2] = lz;

      positions[(vIdx + 1) * 3] = rx;
      positions[(vIdx + 1) * 3 + 1] = ry;
      positions[(vIdx + 1) * 3 + 2] = rz;

      normals[vIdx * 3] = n.normal.x;
      normals[vIdx * 3 + 1] = n.normal.y;
      normals[vIdx * 3 + 2] = n.normal.z;

      normals[(vIdx + 1) * 3] = n.normal.x;
      normals[(vIdx + 1) * 3 + 1] = n.normal.y;
      normals[(vIdx + 1) * 3 + 2] = n.normal.z;

      uvs[vIdx * 2] = 0;
      uvs[vIdx * 2 + 1] = n.v;
      uvs[(vIdx + 1) * 2] = 1;
      uvs[(vIdx + 1) * 2 + 1] = n.v;
    }

    geo.attributes.position.needsUpdate = true;
    geo.attributes.normal.needsUpdate = true;
    geo.attributes.uv.needsUpdate = true;
    geo.setDrawRange(0, (count - 1) * 6);
  }

  return {
    mesh,
    nodes,
    clear,
    pushNode,
  };
}

export const tyreTreadNormalsTechnique = {
  id: 'tyre-tread-normals',
  name: 'Tyre-Tread Normal Map',
  description: 'Presses a 3D normal-mapped 4x4 knobby chevron tread pattern into the snow behind our car and along earlier stage tracks.',
  defaultEnabled: true,

  enable(ctx, state) {
    const { scene, renderer, road, car } = ctx;

    if (!state.built) {
      const maps = createTyreTreadMaps(renderer);
      state.iceModeUniform = { value: 0.0 };

      const attachIceTreadShader = (mat, key, usePcss) => {
        mat.customProgramCacheKey = () => `tyre-tread-ice-ao-${key}-pcss${usePcss ? 1 : 0}`;
        mat.onBeforeCompile = (shader) => {
          shader.uniforms.uIceMode = state.iceModeUniform;
          shader.uniforms.uContactAO = ctx.materialBank.sharedUniforms.uContactAO;
          shader.uniforms.uSunDir = ctx.materialBank.sharedUniforms.uSunDir;
          shader.uniforms.uSunColor = ctx.materialBank.sharedUniforms.uSunColor;
          shader.uniforms.uRealisticSky = ctx.materialBank.sharedUniforms.uRealisticSky;
          shader.uniforms.uEveningSky = ctx.materialBank.sharedUniforms.uEveningSky;

          shader.vertexShader = shader.vertexShader
            .replace(
              '#include <common>',
              `#include <common>
              varying vec3 vTreadWorldPos;
              varying vec3 vTreadWorldNormal;
              varying vec2 vTreadUv;`
            )
            .replace(
              '#include <beginnormal_vertex>',
              `#include <beginnormal_vertex>
              vTreadWorldNormal = normalize( mat3( modelMatrix ) * objectNormal );
              vTreadUv = uv;`
            )
            .replace(
              '#include <project_vertex>',
              `#include <project_vertex>
              vTreadWorldPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;`
            );

          shader.fragmentShader = shader.fragmentShader
            .replace(
              '#include <common>',
              `#include <common>
              varying vec3 vTreadWorldPos;
              varying vec3 vTreadWorldNormal;
              varying vec2 vTreadUv;
              uniform float uIceMode;
              uniform float uContactAO;
              uniform vec3 uSunDir;
              uniform vec3 uSunColor;
              uniform float uRealisticSky;
              uniform float uEveningSky;`
            )
            .replace(
              'void main() {',
              `void main() {
              float treadIceMask = 0.0;
              float treadAoMask = 0.0;`
            )
            .replace(
              '#include <roughnessmap_fragment>',
              `#include <roughnessmap_fragment>
              {
                // Capture recessed cavity depth inside pressed tyre treads before any roughness remapping
                float rawCavity = 1.0 - smoothstep( 0.50, 0.88, roughnessFactor );
                float rutCenter = 1.0 - smoothstep( 0.24, 0.74, abs( vTreadUv.x - 0.5 ) * 2.0 );
                treadAoMask = clamp( rawCavity * 0.78 + rutCenter * 0.42, 0.0, 1.0 );
              }
              if ( uIceMode > 0.5 ) {
                // Compressed bottoms of pressed tyre treads pack into ~0.20 ice; raised snow rims stay 0.90 loose snow
                treadIceMask = 1.0 - smoothstep( 0.52, 0.74, roughnessFactor );
                roughnessFactor = mix( 0.90, 0.20, treadIceMask );
              }`
            )
            .replace(
              '#include <opaque_fragment>',
              `if ( uContactAO > 0.5 && treadAoMask > 0.02 ) {
                // Soft glacial blue-grey contact darkening inside pressed tyre tracks (never black)
                vec3 aoBlueGrey = vec3( 0.26, 0.37, 0.50 );
                vec3 softened = mix( outgoingLight * vec3( 0.62, 0.72, 0.85 ), aoBlueGrey, 0.48 );
                outgoingLight = mix( outgoingLight, softened, treadAoMask * 0.76 );
              }
              if ( uIceMode > 0.5 && treadIceMask > 0.05 ) {
                vec3 V = normalize( cameraPosition - vTreadWorldPos );
                vec3 N = normalize( vTreadWorldNormal );
                float ndotv = max( dot( N, V ), 0.0 );
                float fresnel = 0.04 + 0.85 * pow( 1.0 - ndotv, 3.0 );
                vec3 R = reflect( -V, N );
                float h = clamp( R.y, 0.0, 1.0 );
                vec3 skyCol;
                if ( uEveningSky > 0.5 ) {
                  skyCol = mix( vec3( 0.95, 0.60, 0.56 ), vec3( 0.22, 0.40, 0.74 ), smoothstep( 0.0, 0.48, h ) );
                } else if ( uRealisticSky > 0.5 ) {
                  skyCol = mix( vec3( 0.80, 0.88, 0.95 ), vec3( 0.24, 0.48, 0.78 ), smoothstep( 0.0, 0.55, h ) );
                } else {
                  skyCol = vec3( 0.62, 0.73, 0.83 );
                }
                vec3 H = normalize( normalize( uSunDir ) + V );
                float spec = pow( max( dot( N, H ), 0.0 ), 38.0 ) * 0.48;
                outgoingLight = mix( outgoingLight, skyCol, treadIceMask * fresnel * 0.74 ) + uSunColor * ( spec * treadIceMask );
              }
              #include <opaque_fragment>`
            );

          if (usePcss) {
            patchShaderWithPCSS(shader);
          }
        };
      };

      const makeTreadMat = (normalScaleVal, opacityVal, polyFactor, key, usePcss) => {
        const m = new THREE.MeshStandardMaterial({
          map: maps.map,
          normalMap: maps.normalMap,
          normalScale: new THREE.Vector2(normalScaleVal, normalScaleVal),
          roughnessMap: maps.roughnessMap,
          roughness: 1.0,
          metalness: 0.0,
          transparent: true,
          opacity: opacityVal,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: polyFactor,
          polygonOffsetUnits: polyFactor,
        });
        attachIceTreadShader(m, key, usePcss);
        return m;
      };

      state.liveMaterialStd = makeTreadMat(2.8, 0.96, -3, 'live', false);
      state.liveMaterialPcss = makeTreadMat(2.8, 0.96, -3, 'live', true);
      state.stageMaterialStd = makeTreadMat(2.1, 0.74, -2, 'stage', false);
      state.stageMaterialPcss = makeTreadMat(2.1, 0.74, -2, 'stage', true);
      state.lastPcssFlag = null;

      state.group = new THREE.Group();
      state.group.name = 'technique-tyre-tread-normals';

      // Earlier rally car path along the full mountain loop
      state.stageLeft = buildStageTrackRibbon(road, -1, state.stageMaterialStd, 'stage-tyre-track-left');
      state.stageRight = buildStageTrackRibbon(road, 1, state.stageMaterialStd, 'stage-tyre-track-right');
      state.group.add(state.stageLeft, state.stageRight);

      // Live dynamically pressed tracks right behind our 4x4's rear tires
      state.liveLeft = createLiveWheelTrail(state.liveMaterialStd, 'live-tyre-track-left');
      state.liveRight = createLiveWheelTrail(state.liveMaterialStd, 'live-tyre-track-right');
      state.group.add(state.liveLeft.mesh, state.liveRight.mesh);

      state.lastCarPos = new THREE.Vector3();
      state.tmpLeft = new THREE.Vector3();
      state.tmpRight = new THREE.Vector3();

      scene.add(state.group);
      state.built = true;
    }

    state.iceModeUniform.value = ctx.materialBank.featureFlags.materialRoughness ? 1.0 : 0.0;
    syncTreadShadowMaterials(ctx, state);

    // Seed crisp initial trail behind current car position so frame 1 shows fresh treads immediately
    seedTrailBehindCar(road, car, state);
    state.group.visible = true;
  },

  disable(_ctx, state) {
    if (!state.built) return;
    state.group.visible = false;
  },

  update(ctx, _dt, _elapsed, state) {
    if (!state.built || !state.group.visible) return;
    const { road, car } = ctx;

    // Sync icy groove mode & PCSS shadow material variant
    state.iceModeUniform.value = ctx.materialBank.featureFlags.materialRoughness ? 1.0 : 0.0;
    syncTreadShadowMaterials(ctx, state);

    // Detect car reset / teleport (> 12m jump) and cleanly re-seed trail behind new position
    const moved = car.state.pos.distanceTo(state.lastCarPos);
    if (moved > 12.0) {
      seedTrailBehindCar(road, car, state);
      return;
    }

    if (moved < LIVE_MIN_STEP) return;

    // Sample rear-left and rear-right tire contact points on the snowy road
    const rearOffset = -1.24;
    const sample = road.getSampleAt(car.state.t);
    const roadY = sample.point.y + 0.112;

    state.tmpLeft
      .copy(car.state.pos)
      .addScaledVector(car.state.forward, rearOffset)
      .addScaledVector(car.state.right, -WHEEL_HALF_TRACK);
    state.tmpLeft.y = roadY;

    state.tmpRight
      .copy(car.state.pos)
      .addScaledVector(car.state.forward, rearOffset)
      .addScaledVector(car.state.right, WHEEL_HALF_TRACK);
    state.tmpRight.y = roadY;

    state.liveLeft.pushNode(state.tmpLeft, car.state.right, sample.normal);
    state.liveRight.pushNode(state.tmpRight, car.state.right, sample.normal);
    state.lastCarPos.copy(car.state.pos);
  },
};

function syncTreadShadowMaterials(ctx, state) {
  const shadowsOn = ctx.renderer.shadowMap.enabled;
  const usePcss = Boolean(ctx.materialBank.featureFlags.pcssShadows);

  if (state.lastPcssFlag !== usePcss) {
    const liveMat = usePcss ? state.liveMaterialPcss : state.liveMaterialStd;
    const stageMat = usePcss ? state.stageMaterialPcss : state.stageMaterialStd;
    state.liveLeft.mesh.material = liveMat;
    state.liveRight.mesh.material = liveMat;
    state.stageLeft.material = stageMat;
    state.stageRight.material = stageMat;
    state.lastPcssFlag = usePcss;
  }

  if (state.liveLeft.mesh.receiveShadow !== shadowsOn) {
    state.group.traverse((child) => {
      if (child.isMesh) child.receiveShadow = shadowsOn;
    });
    state.liveLeft.mesh.material.needsUpdate = true;
    state.stageLeft.material.needsUpdate = true;
  }
}

function seedTrailBehindCar(road, car, state) {
  state.liveLeft.clear();
  state.liveRight.clear();

  const seedDist = 52; // 52 meters of freshly pressed tracks behind the 4x4 on start/reset
  const steps = 90;
  const deltaT = seedDist / road.totalLength;
  const baseLat = car.state.lateralOffset;

  for (let i = 0; i <= steps; i++) {
    const frac = i / steps;
    const t = (((car.state.t - deltaT * (1 - frac)) % 1) + 1) % 1;
    const s = road.getSampleAt(t);
    const lat = THREE.MathUtils.lerp(Math.sin(t * Math.PI * 10) * 0.85, baseLat, frac * frac);

    const pL = s.point.clone().addScaledVector(s.right, lat - WHEEL_HALF_TRACK);
    pL.y += 0.112;
    const pR = s.point.clone().addScaledVector(s.right, lat + WHEEL_HALF_TRACK);
    pR.y += 0.112;

    state.liveLeft.pushNode(pL, s.right, s.normal);
    state.liveRight.pushNode(pR, s.right, s.normal);
  }

  state.lastCarPos.copy(car.state.pos);
}
