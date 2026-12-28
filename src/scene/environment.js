import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Simple deterministic PRNG (Mulberry32) so the Kashmir landscape
 * is reproducible across reloads and clean to compare across techniques.
 */
function createRng(seed) {
  let a = seed >>> 0;
  return function rand() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Builds an authentic Himalayan Deodar cedar (Cedrus deodara):
 * tall straight trunk with broad, sweeping, layered tiers of foliage
 * capped with flat-shaded snow shelves.
 */
function buildDeodarTree(materialBank, rand, scale = 1.0) {
  const { materials, registerMesh } = materialBank;
  const tree = new THREE.Group();

  const totalHeight = (11.5 + rand() * 6.5) * scale;
  const trunkHeight = totalHeight * 0.78;
  const trunkR = 0.28 * scale;

  // Straight tapering cedar trunk
  const trunkGeo = new THREE.CylinderGeometry(trunkR * 0.25, trunkR, trunkHeight, 7);
  const trunk = new THREE.Mesh(trunkGeo, materials.deodarTrunk);
  trunk.position.y = trunkHeight * 0.5;
  registerMesh(trunk, 'deodarTrunk');
  tree.add(trunk);

  // 7 broad tiered bough canopies (signature layered deodar silhouette)
  const tiers = 7;
  const startY = totalHeight * 0.16;
  const endY = totalHeight * 0.96;

  for (let i = 0; i < tiers; i++) {
    const frac = i / (tiers - 1);
    const tierY = THREE.MathUtils.lerp(startY, endY, frac);
    // Broad sweeping base tapering gracefully to a narrow nodding crown
    const radius = (3.45 * Math.pow(1 - frac * 0.78, 1.08) + 0.35) * scale;
    const coneH = (2.25 * (1 - frac * 0.38) + 0.7) * scale;
    const sides = i < 4 ? 8 : 7;

    const foliageMat = i % 2 === 0 ? materials.deodarFoliageDark : materials.deodarFoliageMid;
    const boughGeo = new THREE.ConeGeometry(radius, coneH, sides);
    const bough = new THREE.Mesh(boughGeo, foliageMat);
    bough.position.y = tierY;
    bough.rotation.y = rand() * Math.PI * 2;
    // Slight organic droop/tilt on individual cedar tiers
    bough.rotation.z = (rand() - 0.5) * 0.06;
    bough.rotation.x = (rand() - 0.5) * 0.06;
    registerMesh(bough, i % 2 === 0 ? 'deodarFoliageDark' : 'deodarFoliageMid');
    tree.add(bough);

    // Snow shelf resting on the upper slope of each bough tier
    const snowGeo = new THREE.ConeGeometry(radius * 0.84, coneH * 0.58, sides);
    const snowCap = new THREE.Mesh(snowGeo, materials.deodarSnow);
    snowCap.position.y = tierY + coneH * 0.27;
    snowCap.rotation.copy(bough.rotation);
    registerMesh(snowCap, 'deodarSnow');
    tree.add(snowCap);
  }

  return tree;
}

/**
 * Builds a traditional Kashmiri mountain wooden hut (Gulmarg / Pahalgam style):
 * raised stone plinth, timber plank walls, corner beams, steep snow-laden gable roof,
 * covered front veranda with wooden posts/railing, recessed windows & door, and stone chimney.
 */
function buildKashmiriWoodenHut(materialBank, rand, scale = 1.0) {
  const { materials, registerMesh } = materialBank;
  const hut = new THREE.Group();

  const w = (5.4 + rand() * 1.4) * scale;
  const d = (6.6 + rand() * 1.6) * scale;
  const wallH = (2.85 + rand() * 0.45) * scale;
  const roofH = (2.6 + rand() * 0.5) * scale;
  const floorY = 0.48 * scale;
  const plinthH = 5.2 * scale; // deep Himalayan stone foundation anchors cleanly into steep mountain slopes

  function addBox(bw, bh, bd, mat, role, x, y, z, rx = 0, ry = 0, rz = 0) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), mat);
    m.position.set(x, y, z);
    if (rx || ry || rz) m.rotation.set(rx, ry, rz);
    registerMesh(m, role);
    hut.add(m);
    return m;
  }

  // 1. Deep stone plinth foundation extending well below y=0 (covers porch footprint too)
  const porchDepth = 1.45 * scale;
  addBox(w + 0.35, plinthH, d + porchDepth + 0.35, materials.hutStone, 'hutStone', 0, floorY - plinthH * 0.5, porchDepth * 0.5);

  // 2. Main timber walls
  addBox(w, wallH, d, materials.hutWoodWall, 'hutWoodWall', 0, floorY + wallH * 0.5, 0);

  // Horizontal log/plank accent bands & dark timber corner posts
  for (const sx of [-w * 0.5, w * 0.5]) {
    for (const sz of [-d * 0.5, d * 0.5]) {
      addBox(0.24 * scale, wallH + 0.08, 0.24 * scale, materials.hutWoodDark, 'hutWoodDark', sx, floorY + wallH * 0.5, sz);
    }
  }
  addBox(w + 0.14, 0.16 * scale, d + 0.14, materials.hutWoodDark, 'hutWoodDark', 0, floorY + wallH - 0.08 * scale, 0);
  addBox(w + 0.12, 0.14 * scale, d + 0.12, materials.hutWoodTrim, 'hutWoodTrim', 0, floorY + wallH * 0.48, 0);

  // 3. Triangular gable end walls (front +Z and back -Z)
  const gableShape = new THREE.Shape();
  gableShape.moveTo(-w * 0.5, 0);
  gableShape.lineTo(w * 0.5, 0);
  gableShape.lineTo(0, roofH);
  gableShape.closePath();

  const gableGeo = new THREE.ExtrudeGeometry(gableShape, { depth: d, bevelEnabled: false });
  gableGeo.translate(0, 0, -d * 0.5);
  const gableMesh = new THREE.Mesh(gableGeo, materials.hutWoodTrim);
  gableMesh.position.y = floorY + wallH;
  registerMesh(gableMesh, 'hutWoodTrim');
  hut.add(gableMesh);

  // 4. Steep Kashmiri pitched roof (two overhanging sloped slabs + thick snow blanket)
  const eaveOverhangX = 0.68 * scale;
  const eaveOverhangZ = 1.15 * scale;
  const roofLength = d + porchDepth + eaveOverhangZ;
  const roofCenterZ = porchDepth * 0.45;
  const halfSpan = w * 0.5 + eaveOverhangX;
  const slopeAngle = Math.atan2(roofH, w * 0.5);
  const slopeLen = Math.hypot(halfSpan, roofH * (halfSpan / (w * 0.5)));

  for (const side of [-1, 1]) {
    const midX = side * (halfSpan * 0.5);
    const midY = floorY + wallH + roofH - (halfSpan * 0.5) * Math.tan(slopeAngle);

    // Dark timber/corrugated underside eaves
    addBox(
      slopeLen,
      0.16 * scale,
      roofLength,
      materials.hutRoof,
      'hutRoof',
      midX,
      midY,
      roofCenterZ,
      0,
      0,
      -side * slopeAngle
    );

    // Thick sculpted flat snow layer piled on the pitched roof
    addBox(
      slopeLen + 0.14 * scale,
      0.34 * scale,
      roofLength + 0.12 * scale,
      materials.snowRoof,
      'snowRoof',
      midX,
      midY + 0.24 * scale,
      roofCenterZ,
      0,
      0,
      -side * slopeAngle
    );
  }
  // Snow ridge cap along peak
  addBox(0.55 * scale, 0.32 * scale, roofLength + 0.14 * scale, materials.snowRoof, 'snowRoof', 0, floorY + wallH + roofH + 0.26 * scale, roofCenterZ);

  // 5. Front wooden veranda / porch (facing +Z)
  const porchZ = d * 0.5 + porchDepth * 0.5;
  addBox(w + 0.2, 0.22 * scale, porchDepth, materials.hutWoodDark, 'hutWoodDark', 0, floorY + 0.08 * scale, porchZ);
  // Porch columns
  const colPositions = [-w * 0.46, -w * 0.16, w * 0.16, w * 0.46];
  for (const cx of colPositions) {
    addBox(0.18 * scale, wallH, 0.18 * scale, materials.hutWoodDark, 'hutWoodDark', cx, floorY + wallH * 0.5, d * 0.5 + porchDepth - 0.14 * scale);
  }
  // Porch beam & wooden railing (leaving center doorway gap)
  addBox(w + 0.18, 0.18 * scale, 0.2 * scale, materials.hutWoodDark, 'hutWoodDark', 0, floorY + wallH - 0.08 * scale, d * 0.5 + porchDepth - 0.14 * scale);
  for (const side of [-1, 1]) {
    addBox(w * 0.32, 0.1 * scale, 0.1 * scale, materials.hutWoodTrim, 'hutWoodTrim', side * w * 0.31, floorY + 0.95 * scale, d * 0.5 + porchDepth - 0.14 * scale);
    addBox(w * 0.32, 0.62 * scale, 0.06 * scale, materials.hutWoodWall, 'hutWoodWall', side * w * 0.31, floorY + 0.56 * scale, d * 0.5 + porchDepth - 0.14 * scale);
  }

  // 6. Front plank door & Kashmiri framed windows (tagged 'hutWindow' for future warm glow technique!)
  addBox(1.02 * scale, 1.98 * scale, 0.12 * scale, materials.hutDoor, 'hutDoor', 0, floorY + 1.0 * scale, d * 0.5 + 0.04);
  // Front windows flanking door
  for (const side of [-1, 1]) {
    const wx = side * (w * 0.3);
    addBox(0.92 * scale, 0.98 * scale, 0.1 * scale, materials.hutWoodDark, 'hutWoodDark', wx, floorY + 1.55 * scale, d * 0.5 + 0.03);
    addBox(0.72 * scale, 0.78 * scale, 0.12 * scale, materials.hutWindow, 'hutWindow', wx, floorY + 1.55 * scale, d * 0.5 + 0.05);
  }
  // Side wall windows (2 per side)
  for (const side of [-1, 1]) {
    for (const wz of [-d * 0.22, d * 0.2]) {
      addBox(0.1 * scale, 0.94 * scale, 0.96 * scale, materials.hutWoodDark, 'hutWoodDark', side * (w * 0.5 + 0.03), floorY + 1.55 * scale, wz);
      addBox(0.12 * scale, 0.74 * scale, 0.76 * scale, materials.hutWindow, 'hutWindow', side * (w * 0.5 + 0.05), floorY + 1.55 * scale, wz);
    }
  }
  // Upper attic gable window
  addBox(0.72 * scale, 0.76 * scale, 0.12 * scale, materials.hutWindow, 'hutWindow', 0, floorY + wallH + roofH * 0.42, d * 0.5 + 0.06);

  // 7. Stone chimney rising through roof
  const chimX = (rand() > 0.5 ? 1 : -1) * w * 0.28;
  const chimZ = -d * 0.18;
  const chimH = wallH + roofH + 1.15 * scale;
  addBox(0.78 * scale, chimH, 0.78 * scale, materials.hutStone, 'hutStone', chimX, floorY + chimH * 0.5, chimZ);
  addBox(0.94 * scale, 0.18 * scale, 0.94 * scale, materials.snowRoof, 'snowRoof', chimX, floorY + chimH + 0.08 * scale, chimZ);

  // 8. Stacked firewood bundle beside the hut
  addBox(0.62 * scale, 0.68 * scale, 1.55 * scale, materials.hutWoodDark, 'hutWoodDark', w * 0.5 + 0.36 * scale, floorY + 0.34 * scale, -d * 0.15);
  addBox(0.68 * scale, 0.16 * scale, 1.62 * scale, materials.snowRoof, 'snowRoof', w * 0.5 + 0.36 * scale, floorY + 0.74 * scale, -d * 0.15);

  // Store roof eave dimensions on hut.userData so PBR Pro can hang crystalline icicles along eaves
  hut.userData.eaveMeta = {
    halfSpan,
    eaveY: floorY + wallH + roofH - halfSpan * Math.tan(slopeAngle) - 0.08 * scale,
    zStart: roofCenterZ - roofLength * 0.5,
    zEnd: roofCenterZ + roofLength * 0.5,
    scale,
  };

  return hut;
}

/**
 * Builds a towering faceted Himalayan / Pir Panjal snow peak
 * using purely plain flat vertex-colored Lambert geometry (dark rocky lower faces,
 * crisp snow-covered upper slopes and ridges).
 */
function buildHimalayanPeak(materialBank, rand, radius, height) {
  const { materials, registerMesh } = materialBank;

  const radialSegs = 9 + Math.floor(rand() * 4);
  const heightSegs = 6;
  const baseGeo = new THREE.ConeGeometry(radius, height, radialSegs, heightSegs, true);
  baseGeo.translate(0, height * 0.5, 0);

  // Sculpt sharp mountain ridges and asymmetric sub-peaks
  const ridgeAngles = [rand() * Math.PI * 2, rand() * Math.PI * 2, rand() * Math.PI * 2];
  const pos = baseGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const hNorm = y / height;
    const r = Math.hypot(x, z);
    if (r > 0.01) {
      const ang = Math.atan2(z, x);
      let ridgeBoost = 0;
      for (const ra of ridgeAngles) {
        ridgeBoost += Math.pow(Math.max(0, Math.cos(ang - ra)), 3) * 0.24;
      }
      const jagged =
        Math.sin(ang * 5 + hNorm * 4.5) * 0.09 +
        Math.cos(ang * 3 - hNorm * 3.0) * 0.11;
      const scaleR = 1 + (ridgeBoost + jagged) * (1 - hNorm * 0.55);
      pos.setX(i, x * scaleR);
      pos.setZ(i, z * scaleR);
      // Slight vertical crag variation away from base/tip
      if (hNorm > 0.08 && hNorm < 0.96) {
        pos.setY(i, y + (ridgeBoost * 0.32 + jagged * 0.18) * height * (1 - hNorm));
      }
    }
  }

  // Convert to non-indexed so every triangle has crisp flat normals & solid per-face color
  const geo = baseGeo.toNonIndexed();
  baseGeo.dispose();
  geo.computeVertexNormals();

  const pAttr = geo.attributes.position;
  const nAttr = geo.attributes.normal;
  const colors = new Float32Array(pAttr.count * 3);

  const rockDark = new THREE.Color(0x47505a);
  const rockMid = new THREE.Color(0x5c6773);
  const snowMix = new THREE.Color(0xb6c7d6);
  const snowBright = new THREE.Color(0xe7f0f8);
  const faceColor = new THREE.Color();

  for (let i = 0; i < pAttr.count; i += 3) {
    const avgY = (pAttr.getY(i) + pAttr.getY(i + 1) + pAttr.getY(i + 2)) / 3;
    const avgNy = (nAttr.getY(i) + nAttr.getY(i + 1) + nAttr.getY(i + 2)) / 3;
    const hNorm = avgY / height;

    // Snow accumulates on high elevations and gentler ledges; sheer cliffs expose dark slate rock
    const snowScore = hNorm * 1.12 + avgNy * 0.72;
    if (snowScore > 0.86 || hNorm > 0.64) {
      faceColor.copy(snowBright);
    } else if (snowScore > 0.66) {
      faceColor.copy(snowMix);
    } else if (snowScore > 0.48) {
      faceColor.copy(rockMid);
    } else {
      faceColor.copy(rockDark);
    }

    for (let k = 0; k < 3; k++) {
      colors[(i + k) * 3] = faceColor.r;
      colors[(i + k) * 3 + 1] = faceColor.g;
      colors[(i + k) * 3 + 2] = faceColor.b;
    }
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mesh = new THREE.Mesh(geo, materials.peakVertex);
  registerMesh(mesh, 'peakVertex');
  return mesh;
}

/**
 * Populates the Kashmir alpine valley with deodar cedar groves,
 * traditional wooden huts, and a dramatic 360° ring of Himalayan snow peaks.
 */
export function createKashmirEnvironment(scene, road, materialBank) {
  const rand = createRng(20261228);

  const deodarGroup = new THREE.Group();
  deodarGroup.name = 'deodar-forest';
  const hutsGroup = new THREE.Group();
  hutsGroup.name = 'kashmiri-wooden-huts';
  const peaksGroup = new THREE.Group();
  peaksGroup.name = 'himalayan-snow-peaks';

  const hutLocations = [];

  // --- 1. Place Kashmiri Wooden Huts in scenic roadside clearings ---
  // Hand-curated loop parameters (t, side, distanceFromCenter, scale, yawOffset)
  // First 3 huts frame the opening vista right in front of the starting chase camera!
  const hutSpecs = [
    // Opening valley hamlet (clearly visible on start!)
    { t: 0.045, side: -1, dist: 14.5, scale: 0.98, yawOffset: Math.PI * 0.48 },
    { t: 0.088, side: 1, dist: 15.2, scale: 1.0, yawOffset: -Math.PI * 0.52 },
    { t: 0.132, side: 1, dist: 16.5, scale: 1.05, yawOffset: -Math.PI * 0.42 },

    // Alpine climb cluster
    { t: 0.255, side: -1, dist: 16.0, scale: 0.95, yawOffset: Math.PI * 0.5 },
    { t: 0.295, side: -1, dist: 19.5, scale: 0.88, yawOffset: Math.PI * 0.35 },

    // High pass dhaba hut overlooking northern peaks
    { t: 0.485, side: 1, dist: 15.5, scale: 1.02, yawOffset: -Math.PI * 0.52 },

    // Western valley village stretch
    { t: 0.72, side: 1, dist: 16.5, scale: 0.96, yawOffset: -Math.PI * 0.45 },
    { t: 0.76, side: -1, dist: 17.5, scale: 1.04, yawOffset: Math.PI * 0.55 },
    { t: 0.88, side: 1, dist: 16.0, scale: 0.92, yawOffset: -Math.PI * 0.5 },
  ];

  for (const spec of hutSpecs) {
    const s = road.getSampleAt(spec.t);
    const pos = s.point.clone().addScaledVector(s.right, spec.side * spec.dist);
    const groundY = road.getTerrainHeight(pos.x, pos.z);

    const hut = buildKashmiriWoodenHut(materialBank, rand, spec.scale);
    hut.position.set(pos.x, groundY + 0.1, pos.z);

    // Orient hut porch roughly facing the mountain road
    const roadYaw = Math.atan2(s.tangent.x, s.tangent.z);
    hut.rotation.y = roadYaw + spec.yawOffset;

    hutsGroup.add(hut);
    hutLocations.push(new THREE.Vector2(pos.x, pos.z));
  }

  function isTooCloseToHut(x, z, minClearance = 10.5) {
    for (const h of hutLocations) {
      if (Math.hypot(x - h.x, z - h.y) < minClearance) return true;
    }
    return false;
  }

  // --- 2. Place Himalayan Deodar Cedar Trees ---
  const trees = [];

  function tryPlaceDeodar(x, z, scaleMin, scaleMax, minRoadDist = 9.2) {
    const roadInfo = road.findNearestRoadInfo(x, z);
    if (roadInfo.dist < minRoadDist) return false;
    if (isTooCloseToHut(x, z, 9.5)) return false;

    for (const existing of trees) {
      const dx = x - existing.position.x;
      const dz = z - existing.position.z;
      if (dx * dx + dz * dz < 42) return false; // keep clean cedar spacing
    }

    const groundY = road.getTerrainHeight(x, z);
    const scale = scaleMin + rand() * (scaleMax - scaleMin);
    const tree = buildDeodarTree(materialBank, rand, scale);
    tree.position.set(x, groundY - 0.35, z);
    tree.userData.scale = scale;
    tree.rotation.y = rand() * Math.PI * 2;
    // Subtle natural mountain-slope lean
    tree.rotation.z = (rand() - 0.5) * 0.05;
    deodarGroup.add(tree);
    trees.push(tree);
    return true;
  }

  // Hero roadside deodars lining the road corridor (gives immediate sense of speed & Kashmir forest framing)
  for (let i = 0; i < 86; i++) {
    const t = (i / 86) + (rand() - 0.5) * 0.008;
    const s = road.getSampleAt(t);
    const side = i % 2 === 0 ? 1 : -1;
    const offset = 9.6 + rand() * 14.5;
    const p = s.point.clone().addScaledVector(s.right, side * offset);
    tryPlaceDeodar(p.x, p.z, 0.85, 1.35, 9.2);
  }

  // Dense hillside & interior-valley deodar forest clusters
  for (let attempt = 0; attempt < 340 && trees.length < 165; attempt++) {
    const angle = rand() * Math.PI * 2;
    const radius = 14 + Math.sqrt(rand()) * 185;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius - 8;
    tryPlaceDeodar(x, z, 0.78, 1.45, 10.5);
  }

  // --- 3. Towering 360° Ring of Himalayan Snow Peaks ---
  // Hero northern massif directly ahead of the starting chase camera (-Z)
  const heroPeaks = [
    { x: -75, z: -265, r: 95, h: 158 },
    { x: 24, z: -295, r: 112, h: 192 }, // towering Pir Panjal / Harmukh centerpiece
    { x: 122, z: -258, r: 96, h: 162 },
    { x: -165, z: -220, r: 88, h: 144 },
    { x: 205, z: -185, r: 92, h: 148 },
    // Mid-distance foreground rocky snow ridges flanking the northern pass
    { x: -24, z: -215, r: 62, h: 92 },
    { x: 96, z: -205, r: 66, h: 98 },
    { x: -128, z: -175, r: 58, h: 86 },
  ];

  for (const hp of heroPeaks) {
    const peak = buildHimalayanPeak(materialBank, rand, hp.r, hp.h);
    peak.position.set(hp.x, -6, hp.z);
    peak.rotation.y = rand() * Math.PI * 2;
    peaksGroup.add(peak);
  }

  // Outer 360° Himalayan range enclosing the entire valley
  const outerCount = 22;
  for (let i = 0; i < outerCount; i++) {
    const angle = (i / outerCount) * Math.PI * 2 + (rand() - 0.5) * 0.14;
    // Skip duplicating right on top of the northern hero centerpiece
    const dist = 285 + rand() * 85;
    const x = Math.cos(angle) * dist;
    const z = Math.sin(angle) * dist - 10;
    if (z < -235 && Math.abs(x) < 130) continue;

    const r = 82 + rand() * 44;
    const h = 115 + rand() * 72;
    const peak = buildHimalayanPeak(materialBank, rand, r, h);
    peak.position.set(x, -10, z);
    peak.rotation.y = rand() * Math.PI * 2;
    peaksGroup.add(peak);
  }

  // Secondary mid-ring foothills around East, South, and West
  const midCount = 14;
  for (let i = 0; i < midCount; i++) {
    const angle = (i / midCount) * Math.PI * 2 + 0.2;
    const dist = 205 + rand() * 40;
    const x = Math.cos(angle) * dist;
    const z = Math.sin(angle) * dist - 10;
    if (z < -165 && Math.abs(x) < 135) continue;

    const r = 56 + rand() * 26;
    const h = 64 + rand() * 42;
    const peak = buildHimalayanPeak(materialBank, rand, r, h);
    peak.position.set(x, -8, z);
    peak.rotation.y = rand() * Math.PI * 2;
    peaksGroup.add(peak);
  }

  /**
   * Merges static child meshes sharing the same materialRole into a single draw call
   * while preserving flat-shaded normals, vertex colors, and role registration.
   */
  function batchGroupByRole(group, prefix) {
    group.updateMatrixWorld(true);
    const buckets = new Map();
    const toRemoveFromTracking = new Set();

    group.traverse((obj) => {
      if (!obj.isMesh || !obj.userData.materialRole) return;
      const role = obj.userData.materialRole;
      if (!buckets.has(role)) {
        buckets.set(role, { material: obj.userData.baseMaterial || obj.material, geos: [] });
      }
      let g = obj.geometry.clone();
      g.applyMatrix4(obj.matrixWorld);
      if (g.index) {
        const nonIdx = g.toNonIndexed();
        g.dispose();
        g = nonIdx;
      }
      // Keep consistent attributes (including UVs for procedural bark & pine-needle maps)
      if (!g.attributes.normal) g.computeVertexNormals();
      buckets.get(role).geos.push(g);
      toRemoveFromTracking.add(obj);
      obj.geometry.dispose();
    });

    // Remove individual pre-merge meshes from trackedMeshes
    if (toRemoveFromTracking.size > 0) {
      let writeIdx = 0;
      for (let i = 0; i < materialBank.trackedMeshes.length; i++) {
        const m = materialBank.trackedMeshes[i];
        if (!toRemoveFromTracking.has(m)) {
          materialBank.trackedMeshes[writeIdx++] = m;
        }
      }
      materialBank.trackedMeshes.length = writeIdx;
    }

    group.clear();
    for (const [role, bucket] of buckets.entries()) {
      const merged = mergeGeometries(bucket.geos, false);
      for (const g of bucket.geos) g.dispose();
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, bucket.material);
      mesh.name = `${prefix}-${role}`;
      materialBank.registerMesh(mesh, role);
      group.add(mesh);
    }
  }

  // Batch 165 deodar trees (2,475 cones -> 4 meshes) and 44 peaks -> 1 mesh
  batchGroupByRole(deodarGroup, 'deodar-batch');
  batchGroupByRole(peaksGroup, 'peaks-batch');

  scene.add(deodarGroup);
  scene.add(hutsGroup);
  scene.add(peaksGroup);

  return {
    deodarGroup,
    hutsGroup,
    peaksGroup,
    trees,
  };
}
