import * as THREE from 'three';
import { fbm3D, ridgedFbm3D } from '../utils/noise.js';

const BANK_SEGMENTS = 720;
const TERRAIN_SIZE = 620;
const TERRAIN_SEGS = 136;

/**
 * Computes layered-noise terrain snowdrift offset at world (x, z),
 * tapering cleanly to zero near the road deck and wooden hut footprints.
 */
export function sampleTerrainDrift(x, z, road, hutPositions) {
  const info = road.findNearestRoadInfo(x, z);
  const roadFade = THREE.MathUtils.smoothstep(info.dist, road.roadHalfWidth + 1.4, 15.0);
  if (roadFade <= 0.001) return 0;

  let hutFade = 1.0;
  for (let i = 0; i < hutPositions.length; i++) {
    const h = hutPositions[i];
    const d = Math.hypot(x - h.x, z - h.z);
    if (d < 11.5) {
      hutFade = Math.min(hutFade, THREE.MathUtils.smoothstep(d, 4.5, 11.5));
    }
  }

  const macro = fbm3D(x * 0.019 + 4.2, 0.35, z * 0.019 - 2.8, 4) - 0.5;
  const drifts = ridgedFbm3D(x * 0.048 - 1.7, 0.8, z * 0.048 + 3.4, 3) - 0.44;
  const ripples = fbm3D(x * 0.13 + 9.1, 1.4, z * 0.13 - 6.3, 3) - 0.5;

  const displacement = macro * 5.2 + drifts * 2.1 + ripples * 0.65;
  return displacement * roadFade * hutFade;
}

/**
 * Builds high-resolution layered-noise sculpted snow terrain for the valley & slopes.
 */
function buildNoisyTerrain(road, hutPositions, materialBank) {
  const geo = new THREE.PlaneGeometry(TERRAIN_SIZE, TERRAIN_SIZE, TERRAIN_SEGS, TERRAIN_SEGS);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const cCool = new THREE.Color(0xbad0e3);
  const cMid = new THREE.Color(0xdde8f2);
  const cBright = new THREE.Color(0xf4f8fc);
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const baseY = road.getTerrainHeight(x, z);
    const drift = sampleTerrainDrift(x, z, road, hutPositions);
    const y = baseY + drift;
    pos.setY(i, y);

    const nColor = fbm3D(x * 0.032 + 2.1, y * 0.05, z * 0.032 - 1.4, 4);
    const crestBoost = THREE.MathUtils.clamp((drift + 1.8) / 4.2, 0, 1);
    const mixVal = THREE.MathUtils.clamp(nColor * 0.65 + crestBoost * 0.35, 0, 1);

    if (mixVal < 0.5) {
      tmp.copy(cCool).lerp(cMid, mixVal * 2.0);
    } else {
      tmp.copy(cMid).lerp(cBright, (mixVal - 0.5) * 2.0);
    }
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(geo, materialBank.resolveMaterial('snowTerrainNoisy'));
  mesh.name = 'layered-noise-snow-terrain';
  materialBank.registerDynamicMesh(mesh, 'snowTerrainNoisy');
  return mesh;
}

/**
 * Builds dense, irregular, plow-heaped lumpy snow banks along both edges of the road
 * using 3D multi-octave fBm + ridged snow-lump displacement.
 */
function buildPloughedSnowBanks(road, hutPositions, materialBank) {
  const group = new THREE.Group();
  group.name = 'layered-noise-ploughed-banks';

  const worldUp = new THREE.Vector3(0, 1, 0);
  const denseSamples = [];
  for (let i = 0; i < BANK_SEGMENTS; i++) {
    const t = i / BANK_SEGMENTS;
    const point = road.curve.getPointAt(t);
    const tangent = road.curve.getTangentAt(t).normalize();
    const right = new THREE.Vector3().crossVectors(tangent, worldUp).normalize();
    denseSamples.push({ t, point, tangent, right });
  }

  const profileOffsets = [0.05, 0.55, 1.15, 1.75, 2.35, 3.05, 3.85, 4.75, 5.75];
  const profileHeights = [-0.03, 0.56, 1.16, 1.56, 1.64, 1.38, 0.94, 0.42, -0.25];
  const profileLumpWeight = [0.12, 0.62, 1.0, 1.18, 1.25, 1.05, 0.78, 0.45, 0.15];
  const profileLatWeight = [0.22, 0.48, 0.65, 0.72, 0.7, 0.6, 0.45, 0.25, 0.05];
  const profileThinness = [0.04, 0.22, 0.62, 0.96, 1.0, 0.84, 0.42, 0.14, 0.0];
  const P = profileOffsets.length;

  const cEdgeSlush = new THREE.Color(0x9fb2c2);
  const cShadowSnow = new THREE.Color(0xbdd0e2);
  const cMidSnow = new THREE.Color(0xe0ebf5);
  const cPowder = new THREE.Color(0xf6fafe);
  const tmpColor = new THREE.Color();

  for (const side of [-1, 1]) {
    const positions = [];
    const colors = [];
    const thinness = [];
    const uvs = [];
    const indices = [];

    let accumDist = 0;
    let prevPt = null;

    for (let i = 0; i <= BANK_SEGMENTS; i++) {
      const idx = i % BANK_SEGMENTS;
      const s = denseSamples[idx];
      if (prevPt) {
        accumDist += s.point.distanceTo(prevPt);
      }
      prevPt = s.point;
      const vCoord = accumDist / 8.0;

      const px0 = s.point.x + s.right.x * side * (road.roadHalfWidth + 2.0);
      const pz0 = s.point.z + s.right.z * side * (road.roadHalfWidth + 2.0);
      const pileMacro = fbm3D(px0 * 0.042 + side * 3.7, 0.5, pz0 * 0.042 - side * 2.1, 4);
      const pileScale = 0.72 + pileMacro * 0.88;

      const rowPts = [];
      const rowCols = [];
      const rowThin = [];
      const rowU = [];

      for (let j = 0; j < P; j++) {
        const baseLat = road.roadHalfWidth + profileOffsets[j];
        const refX = s.point.x + s.right.x * side * baseLat;
        const refY = s.point.y + profileHeights[j] * pileScale;
        const refZ = s.point.z + s.right.z * side * baseLat;

        const lumpLarge = fbm3D(refX * 0.11 + 1.3, refY * 0.16, refZ * 0.11 - 2.7, 4) - 0.5;
        const lumpRidge = ridgedFbm3D(refX * 0.24 - 4.1, refY * 0.26, refZ * 0.24 + 1.9, 4) - 0.42;
        const lumpFine = fbm3D(refX * 0.55 + 7.2, refY * 0.55, refZ * 0.55 + 3.1, 3) - 0.5;

        const wY = profileLumpWeight[j];
        const wLat = profileLatWeight[j];

        const latDisp = (lumpLarge * 0.72 + lumpRidge * 0.44 + lumpFine * 0.18) * wLat;
        const finalLat = Math.max(road.roadHalfWidth - 0.14, baseLat + latDisp);

        const worldX = s.point.x + s.right.x * side * finalLat;
        const worldZ = s.point.z + s.right.z * side * finalLat;

        let worldY;
        if (j === P - 1) {
          const tY = road.getTerrainHeight(worldX, worldZ) + sampleTerrainDrift(worldX, worldZ, road, hutPositions);
          worldY = Math.min(tY - 0.28, s.point.y - 0.25);
        } else if (j === 0) {
          worldY = s.point.y - 0.03 + Math.max(0, lumpFine * 0.16);
        } else {
          const yDisp = (lumpLarge * 0.78 + lumpRidge * 0.62 + lumpFine * 0.24) * wY;
          worldY = Math.max(s.point.y + 0.02, refY + yDisp);
        }

        rowPts.push(new THREE.Vector3(worldX, worldY, worldZ));
        // u = 0 strictly at road edge toe, u = 1 at outer valley base (consistent for both left & right banks!)
        rowU.push(j / (P - 1));

        const lumpScore = THREE.MathUtils.clamp(0.5 + lumpLarge * 0.9 + lumpRidge * 0.65, 0, 1);
        // Sculpted positive snow ridge crests are thinner & more translucent
        const localThin = THREE.MathUtils.clamp(
          profileThinness[j] * (0.72 + lumpScore * 0.45),
          0,
          1
        );
        rowThin.push(localThin);

        if (j <= 1) {
          tmpColor.copy(cEdgeSlush).lerp(cMidSnow, j * 0.45 + lumpScore * 0.35);
        } else if (lumpScore < 0.45) {
          tmpColor.copy(cShadowSnow).lerp(cMidSnow, lumpScore / 0.45);
        } else {
          tmpColor.copy(cMidSnow).lerp(cPowder, (lumpScore - 0.45) / 0.55);
        }
        rowCols.push(tmpColor.clone());
      }

      const orderedPts = side > 0 ? rowPts : rowPts.reverse();
      const orderedCols = side > 0 ? rowCols : rowCols.reverse();
      const orderedThin = side > 0 ? rowThin : rowThin.reverse();
      const orderedU = side > 0 ? rowU : rowU.reverse();

      for (let j = 0; j < P; j++) {
        positions.push(orderedPts[j].x, orderedPts[j].y, orderedPts[j].z);
        colors.push(orderedCols[j].r, orderedCols[j].g, orderedCols[j].b);
        thinness.push(orderedThin[j]);
        uvs.push(orderedU[j], vCoord);
      }
    }

    for (let i = 0; i < BANK_SEGMENTS; i++) {
      const rowA = i * P;
      const rowB = (i + 1) * P;
      for (let j = 0; j < P - 1; j++) {
        const a = rowA + j;
        const b = rowA + j + 1;
        const c = rowB + j;
        const d = rowB + j + 1;
        indices.push(a, b, d);
        indices.push(a, d, c);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('aSnowThinness', new THREE.Float32BufferAttribute(thinness, 1));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const mesh = new THREE.Mesh(geo, materialBank.resolveMaterial('snowBankNoisy'));
    mesh.name = side > 0 ? 'ploughed-bank-right' : 'ploughed-bank-left';
    materialBank.registerDynamicMesh(mesh, 'snowBankNoisy');
    group.add(mesh);
  }

  return group;
}

export const layeredNoiseSnowTechnique = {
  id: 'layered-noise-snow',
  name: 'Layered Noise Snow',
  description: 'Multi-octave fBm shapes snowdrifts, ploughs lumpy banks, varies snow colour, and patches snow onto the 4x4 and deodars.',
  defaultEnabled: true,

  enable(ctx, state) {
    const { scene, road, environment, materialBank, car } = ctx;

    if (!state.built) {
      const hutPositions = environment.hutsGroup.children.map((h) => h.position);

      state.noisyGroup = new THREE.Group();
      state.noisyGroup.name = 'technique-layered-noise-snow-group';

      state.noisyTerrain = buildNoisyTerrain(road, hutPositions, materialBank);
      state.ploughedBanks = buildPloughedSnowBanks(road, hutPositions, materialBank);

      state.noisyGroup.add(state.noisyTerrain);
      state.noisyGroup.add(state.ploughedBanks);
      scene.add(state.noisyGroup);

      state.baselineDeodarSnowMeshes = materialBank.trackedMeshes.filter(
        (m) => m.userData.materialRole === 'deodarSnow'
      );

      state.built = true;
    }

    // Sync shadow flags in case Realistic Scene is already active
    const shadowsOn = ctx.renderer.shadowMap.enabled;
    state.noisyTerrain.receiveShadow = shadowsOn;
    state.ploughedBanks.traverse((child) => {
      if (child.isMesh) {
        child.castShadow = false;
        child.receiveShadow = shadowsOn;
      }
    });

    car.root.updateMatrixWorld(true);
    materialBank.sharedUniforms.uCarInvMatrix.value.copy(car.root.matrixWorld).invert();

    road.terrainMesh.visible = false;
    for (const bank of road.snowBanks) {
      bank.visible = false;
    }
    state.noisyGroup.visible = true;

    for (const m of state.baselineDeodarSnowMeshes) {
      m.visible = false;
    }

    materialBank.setFeature('layeredNoise', true);
  },

  disable(ctx, state) {
    const { road, materialBank } = ctx;
    if (!state.built) return;

    state.noisyGroup.visible = false;
    road.terrainMesh.visible = true;
    for (const bank of road.snowBanks) {
      bank.visible = true;
    }
    for (const m of state.baselineDeodarSnowMeshes) {
      m.visible = true;
    }

    materialBank.setFeature('layeredNoise', false);
  },

  update(ctx, _dt, _elapsed, state) {
    if (!state.built) return;
    ctx.car.root.updateMatrixWorld(true);
    ctx.materialBank.sharedUniforms.uCarInvMatrix.value.copy(ctx.car.root.matrixWorld).invert();
  },
};
