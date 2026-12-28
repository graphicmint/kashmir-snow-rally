import * as THREE from 'three';
import { sampleTerrainDrift } from './layeredNoiseSnow.js';

// Soft glacial blue-grey contact AO tint (never black)
const AO_BLUE_GREY = { r: 74, g: 102, b: 134 };

/**
 * Generates a soft feathered blue-grey under-car + 4-wheel contact AO texture
 * aligned with the boxy 4x4 footprint (3.5m wide x 5.6m long).
 */
function createCarUnderAOTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const out = img.data;

  // Boxy 4x4 wheel centers mapped onto 3.5m x 5.6m decal UV space
  const wheels = [
    { u: 0.5 - 0.92 / 3.5, v: 0.5 - 1.24 / 5.6 },
    { u: 0.5 + 0.92 / 3.5, v: 0.5 - 1.24 / 5.6 },
    { u: 0.5 - 0.92 / 3.5, v: 0.5 + 1.24 / 5.6 },
    { u: 0.5 + 0.92 / 3.5, v: 0.5 + 1.24 / 5.6 },
  ];

  for (let y = 0; y < size; y++) {
    const v = y / (size - 1);
    for (let x = 0; x < size; x++) {
      const u = x / (size - 1);

      // Soft rounded-box chassis underbody occlusion
      const bx = Math.max(0, Math.abs(u - 0.5) - 0.21) / 0.24;
      const by = Math.max(0, Math.abs(v - 0.5) - 0.28) / 0.20;
      const bodyDist = Math.hypot(bx, by);
      const bodyAo = Math.pow(Math.max(0, 1.0 - bodyDist), 2.1) * 0.52;

      // Broader super-soft outer halo feathering gently onto the snow around the sills
      const haloDist = Math.hypot((u - 0.5) / 0.48, (v - 0.5) / 0.48);
      const haloAo = Math.pow(Math.max(0, 1.0 - haloDist), 2.4) * 0.24;

      // Deeper soft blue-grey contact pools directly beneath all 4 knobby tires
      let wheelAo = 0;
      for (const w of wheels) {
        const dx = (u - w.u) / 0.135;
        const dy = (v - w.v) / 0.125;
        const d = Math.hypot(dx, dy);
        if (d < 1.0) {
          const lobe = Math.pow(1.0 - d, 1.85) * 0.52;
          wheelAo = Math.max(wheelAo, lobe);
        }
      }

      const alpha = THREE.MathUtils.clamp(Math.max(bodyAo, haloAo) + wheelAo * 0.62, 0, 0.72);
      const idx = (y * size + x) * 4;
      out[idx] = AO_BLUE_GREY.r;
      out[idx + 1] = AO_BLUE_GREY.g;
      out[idx + 2] = AO_BLUE_GREY.b;
      out[idx + 3] = Math.round(alpha * 255);
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a soft radial blue-grey contact AO texture for deodar tree bases
 * (stronger soft core where trunk enters snow well + wide feathered canopy shadow).
 */
function createTreeBaseAOTexture() {
  const size = 256;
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

      // Trunk-to-snow contact core + soft wide drooping-bough contact pool
      const trunkCore = Math.pow(Math.max(0, 1.0 - r / 0.34), 1.9) * 0.42;
      const canopyPool = Math.pow(1.0 - r, 2.2) * 0.46;
      const alpha = THREE.MathUtils.clamp(trunkCore + canopyPool, 0, 0.64);

      const idx = (y * size + x) * 4;
      out[idx] = AO_BLUE_GREY.r + 4;
      out[idx + 1] = AO_BLUE_GREY.g + 6;
      out[idx + 2] = AO_BLUE_GREY.b + 8;
      out[idx + 3] = Math.round(alpha * 255);
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a soft feathered horizontal-fade blue-grey rut texture for fallback
 * tyre-track contact AO when the Tyre-Tread Normal Map switch is turned OFF.
 */
function createSoftRutAOTexture() {
  const W = 128;
  const H = 32;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(W, H);
  const out = img.data;

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const cx = Math.abs((x / (W - 1) - 0.5) * 2.0);
      const alpha = Math.pow(Math.max(0, 1.0 - cx), 1.75) * 0.46;
      const idx = (y * W + x) * 4;
      out[idx] = AO_BLUE_GREY.r;
      out[idx + 1] = AO_BLUE_GREY.g;
      out[idx + 2] = AO_BLUE_GREY.b;
      out[idx + 3] = Math.round(alpha * 255);
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds a single merged terrain-conforming mesh of soft blue-grey contact AO patches
 * under every deodar tree in the valley (1 draw call for all ~165 trees).
 */
function buildTreeBaseAOMesh(trees, heightFn, material, name) {
  const grid = 4; // 4x4 quads per tree patch so it hugs mountain slopes & drifts seamlessly
  const vertsPerSide = grid + 1;
  const vertsPerTree = vertsPerSide * vertsPerSide;
  const indicesPerTree = grid * grid * 6;

  const positions = new Float32Array(trees.length * vertsPerTree * 3);
  const uvs = new Float32Array(trees.length * vertsPerTree * 2);
  const indices = new Uint32Array(trees.length * indicesPerTree);

  let vOffset = 0;
  let iOffset = 0;

  for (let t = 0; t < trees.length; t++) {
    const tree = trees[t];
    const scale = tree.userData.scale || 1.0;
    const radius = 4.35 * scale;
    const cx = tree.position.x;
    const cz = tree.position.z;
    const baseVertex = t * vertsPerTree;

    for (let gz = 0; gz < vertsPerSide; gz++) {
      const v = gz / grid;
      const oz = (v - 0.5) * 2.0 * radius;
      for (let gx = 0; gx < vertsPerSide; gx++) {
        const u = gx / grid;
        const ox = (u - 0.5) * 2.0 * radius;
        const wx = cx + ox;
        const wz = cz + oz;
        const wy = heightFn(wx, wz) + 0.09;

        positions[vOffset * 3] = wx;
        positions[vOffset * 3 + 1] = wy;
        positions[vOffset * 3 + 2] = wz;

        uvs[vOffset * 2] = u;
        uvs[vOffset * 2 + 1] = v;
        vOffset++;
      }
    }

    for (let gz = 0; gz < grid; gz++) {
      for (let gx = 0; gx < grid; gx++) {
        const a = baseVertex + gz * vertsPerSide + gx;
        const b = a + 1;
        const c = a + vertsPerSide;
        const d = c + 1;
        indices[iOffset++] = a;
        indices[iOffset++] = c;
        indices[iOffset++] = d;
        indices[iOffset++] = a;
        indices[iOffset++] = d;
        indices[iOffset++] = b;
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(geo, material);
  mesh.name = name;
  mesh.renderOrder = 3;
  return mesh;
}

/**
 * Builds fallback soft blue-grey tyre-track AO ribbons along the road (shown only when
 * Contact AO is ON and Tyre-Tread Normal Map is OFF so tyre-track AO still works standalone).
 */
function buildFallbackTrackAO(road, material) {
  const segs = 360;
  const halfW = 0.34;
  const wheelHalfTrack = 0.92;
  const group = new THREE.Group();
  group.name = 'contact-ao-fallback-tracks';

  for (const side of [-1, 1]) {
    const positions = [];
    const uvs = [];
    const indices = [];

    for (let i = 0; i <= segs; i++) {
      const idx = i % segs;
      const t = idx / segs;
      const s = road.getSampleAt(t);
      const carLat = Math.sin(t * Math.PI * 10) * 0.85;
      const center = s.point.clone().addScaledVector(s.right, carLat + side * wheelHalfTrack);
      center.y += 0.106;

      const pL = center.clone().addScaledVector(s.right, -halfW);
      const pR = center.clone().addScaledVector(s.right, halfW);
      positions.push(pL.x, pL.y, pL.z, pR.x, pR.y, pR.z);
      uvs.push(0, i * 0.25, 1, i * 0.25);
    }

    for (let i = 0; i < segs; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, d, a, d, c);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);

    const mesh = new THREE.Mesh(geo, material);
    mesh.renderOrder = 4;
    group.add(mesh);
  }

  return group;
}

export const contactAOTechnique = {
  id: 'contact-ao',
  name: 'Contact AO (Blue-Grey)',
  description: 'Soft cool blue-grey contact occlusion under the 4x4, around every deodar tree base, and inside the tyre tracks.',
  defaultEnabled: true,

  enable(ctx, state) {
    const { scene, road, environment, car, materialBank } = ctx;

    if (!state.built) {
      // 1. Under-car soft blue-grey contact AO decal attached directly to car.root
      const carTex = createCarUnderAOTexture();
      state.carAoMat = new THREE.MeshBasicMaterial({
        map: carTex,
        transparent: true,
        opacity: 1.0,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
        fog: true,
      });
      const carGeo = new THREE.PlaneGeometry(3.5, 5.6);
      carGeo.rotateX(-Math.PI / 2);
      state.carAoMesh = new THREE.Mesh(carGeo, state.carAoMat);
      state.carAoMesh.name = 'contact-ao-under-car';
      state.carAoMesh.position.set(0, 0.085, 0.0);
      state.carAoMesh.renderOrder = 6;
      car.root.add(state.carAoMesh);

      // 2. Terrain-conforming tree-base soft blue-grey AO pools (1 draw call for all ~165 deodars)
      const treeTex = createTreeBaseAOTexture();
      state.treeAoMat = new THREE.MeshBasicMaterial({
        map: treeTex,
        transparent: true,
        opacity: 0.96,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        fog: true,
      });

      const hutPositions = environment.hutsGroup.children.map((h) => h.position);

      state.treeAoBaseline = buildTreeBaseAOMesh(
        environment.trees,
        (x, z) => road.getTerrainHeight(x, z),
        state.treeAoMat,
        'contact-ao-trees-baseline'
      );

      state.treeAoNoisy = buildTreeBaseAOMesh(
        environment.trees,
        (x, z) => road.getTerrainHeight(x, z) + sampleTerrainDrift(x, z, road, hutPositions),
        state.treeAoMat,
        'contact-ao-trees-noisy'
      );

      // 3. Fallback soft blue-grey tyre-track AO ribbons when Tyre-Tread Normal Map switch is OFF
      const rutTex = createSoftRutAOTexture();
      state.fallbackRutMat = new THREE.MeshBasicMaterial({
        map: rutTex,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        fog: true,
      });
      state.fallbackTracks = buildFallbackTrackAO(road, state.fallbackRutMat);

      state.worldGroup = new THREE.Group();
      state.worldGroup.name = 'technique-contact-ao';
      state.worldGroup.add(state.treeAoBaseline, state.treeAoNoisy, state.fallbackTracks);
      scene.add(state.worldGroup);

      state.built = true;
    }

    // Activate soft blue-grey occlusion inside pressed tyre tracks
    materialBank.sharedUniforms.uContactAO.value = 1.0;

    state.carAoMesh.visible = true;
    state.worldGroup.visible = true;
    syncVisibility(ctx, state);
  },

  disable(ctx, state) {
    ctx.materialBank.sharedUniforms.uContactAO.value = 0.0;
    if (!state.built) return;
    state.carAoMesh.visible = false;
    state.worldGroup.visible = false;
  },

  update(ctx, _dt, _elapsed, state) {
    if (!state.built || !state.worldGroup.visible) return;
    syncVisibility(ctx, state);

    // Subtle suspension heave responsiveness under the boxy 4x4
    const heave = ctx.car.chassis.position.y;
    state.carAoMat.opacity = THREE.MathUtils.clamp(0.96 - heave * 1.4, 0.84, 1.0);
  },
};

function syncVisibility(ctx, state) {
  const noisyOn = Boolean(ctx.materialBank.featureFlags.layeredNoise);
  state.treeAoBaseline.visible = !noisyOn;
  state.treeAoNoisy.visible = noisyOn;

  // Show fallback smooth rut AO only when Tyre-Tread Normal Map is turned OFF
  const treadsObj = ctx.scene.getObjectByName('technique-tyre-tread-normals');
  const treadsVisible = Boolean(treadsObj && treadsObj.visible);
  state.fallbackTracks.visible = !treadsVisible;
}
