import * as THREE from 'three';

const ROAD_SAMPLES = 360;
const ROAD_HALF_WIDTH = 3.85;
const SHOULDER_WIDTH = 0.75;
const BANK_OUTER_OFFSET = 5.4;

/**
 * Deterministic lightweight 2D value/trig noise for sculpted snow drifts and hills.
 */
export function hillNoise(x, z) {
  return (
    Math.sin(x * 0.017 + z * 0.013) * 0.45 +
    Math.cos(x * 0.029 - z * 0.023 + 1.1) * 0.3 +
    Math.sin(x * 0.061 + z * 0.054 + 2.4) * 0.15 +
    Math.cos(x * 0.11 - z * 0.095) * 0.1
  );
}

function bankWave(t, side) {
  const a = t * Math.PI * 2;
  const phase = side > 0 ? 0.7 : 2.9;
  return (
    Math.sin(a * 14 + phase) * 0.28 +
    Math.cos(a * 29 - phase * 1.4) * 0.16 +
    Math.sin(a * 53 + phase * 2.1) * 0.09
  );
}

/**
 * Builds the winding closed-loop Kashmir mountain pass road,
 * continuous sculpted snow banks on both sides, and the snowy valley floor.
 */
export function createMountainRoadAndTerrain(scene, materialBank) {
  const { materials, registerMesh } = materialBank;

  // Closed-loop Kashmir mountain road winding through a high alpine valley.
  // t = 0 starts on a scenic straight climbing gently toward the northern snow peaks.
  const controlPoints = [
    new THREE.Vector3(-4, 0.2, 102),
    new THREE.Vector3(6, 1.4, 52),
    new THREE.Vector3(36, 4.2, 4),
    new THREE.Vector3(84, 8.0, -34),
    new THREE.Vector3(106, 11.4, -84),
    new THREE.Vector3(58, 12.6, -124),
    new THREE.Vector3(-8, 11.0, -116),
    new THREE.Vector3(-68, 8.2, -88),
    new THREE.Vector3(-104, 5.0, -34),
    new THREE.Vector3(-92, 2.5, 32),
    new THREE.Vector3(-54, 0.8, 84),
  ];

  const curve = new THREE.CatmullRomCurve3(controlPoints, true, 'catmullrom', 0.5);
  const totalLength = curve.getLength();
  const worldUp = new THREE.Vector3(0, 1, 0);

  // Pre-sample frames around the loop for fast queries (terrain carving, car physics, prop placement)
  const samples = [];
  for (let i = 0; i < ROAD_SAMPLES; i++) {
    const t = i / ROAD_SAMPLES;
    const point = curve.getPointAt(t);
    const tangent = curve.getTangentAt(t).normalize();
    const right = new THREE.Vector3().crossVectors(tangent, worldUp).normalize();
    const normal = new THREE.Vector3().crossVectors(right, tangent).normalize();
    samples.push({ t, point, tangent, right, normal });
  }

  function getSampleAt(t) {
    const wrapped = ((t % 1) + 1) % 1;
    const point = curve.getPointAt(wrapped);
    const tangent = curve.getTangentAt(wrapped).normalize();
    const right = new THREE.Vector3().crossVectors(tangent, worldUp).normalize();
    const normal = new THREE.Vector3().crossVectors(right, tangent).normalize();
    return { t: wrapped, point, tangent, right, normal };
  }

  function findNearestRoadInfo(x, z) {
    let bestDistSq = Infinity;
    let bestIdx = 0;
    for (let i = 0; i < ROAD_SAMPLES; i++) {
      const p = samples[i].point;
      const dx = x - p.x;
      const dz = z - p.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = i;
      }
    }

    // Refine along the two neighboring segments for smooth distance/elevation
    const prevIdx = (bestIdx - 1 + ROAD_SAMPLES) % ROAD_SAMPLES;
    const nextIdx = (bestIdx + 1) % ROAD_SAMPLES;
    const candidates = [
      [samples[prevIdx], samples[bestIdx]],
      [samples[bestIdx], samples[nextIdx]],
    ];

    let minDistSq = bestDistSq;
    let bestY = samples[bestIdx].point.y;
    let bestSample = samples[bestIdx];
    let bestSignedLat = 0;

    for (const [s0, s1] of candidates) {
      const ax = s0.point.x;
      const az = s0.point.z;
      const abx = s1.point.x - ax;
      const abz = s1.point.z - az;
      const abLenSq = abx * abx + abz * abz;
      const proj = abLenSq > 1e-6 ? THREE.MathUtils.clamp(((x - ax) * abx + (z - az) * abz) / abLenSq, 0, 1) : 0;
      const cx = ax + abx * proj;
      const cz = az + abz * proj;
      const dx = x - cx;
      const dz = z - cz;
      const dSq = dx * dx + dz * dz;
      if (dSq <= minDistSq) {
        minDistSq = dSq;
        bestY = THREE.MathUtils.lerp(s0.point.y, s1.point.y, proj);
        bestSample = proj < 0.5 ? s0 : s1;
        bestSignedLat = dx * bestSample.right.x + dz * bestSample.right.z;
      }
    }

    return {
      dist: Math.sqrt(minDistSq),
      roadY: bestY,
      sample: bestSample,
      signedLateral: bestSignedLat,
    };
  }

  function getTerrainHeight(x, z) {
    const info = findNearestRoadInfo(x, z);
    const d = info.dist;

    // Gentle valley hills inside the loop, rising slopes outside the loop
    const radial = Math.hypot(x, z + 10);
    const outerRise = Math.max(0, radial - 125) * 0.14;
    const macroHills =
      hillNoise(x, z) * 9.5 +
      Math.sin(x * 0.0085 - 0.5) * 5.0 +
      Math.cos(z * 0.009 + 0.4) * 4.5 +
      outerRise;

    // Keep natural terrain near the road's local elevation before blending outward
    const naturalY = info.roadY * 0.55 + macroHills + 2.2;

    if (d < ROAD_HALF_WIDTH + 0.5) {
      // Depress slightly underneath road deck so terrain never pokes through
      return info.roadY - 0.55;
    }
    if (d < 15.0) {
      const k = THREE.MathUtils.smoothstep(d, ROAD_HALF_WIDTH + 0.5, 15.0);
      return THREE.MathUtils.lerp(info.roadY - 0.25, naturalY, k);
    }
    return naturalY;
  }

  const roadGroup = new THREE.Group();
  roadGroup.name = 'mountain-road-and-terrain';

  // Helper to build a closed ribbon mesh along the road loop with seamless arc-length UVs
  function buildClosedRibbon(profileFn, material, role, name, thinnessProfile = null, metersPerTileV = 10.0, flipU = false) {
    const profileCount = profileFn(samples[0], 0).length;
    const positions = [];
    const uvs = [];
    const thinness = thinnessProfile ? [] : null;
    const indices = [];

    let accumDist = 0;
    let prevCenter = null;

    for (let i = 0; i <= ROAD_SAMPLES; i++) {
      const idx = i % ROAD_SAMPLES;
      const sample = samples[idx];
      if (prevCenter) {
        accumDist += sample.point.distanceTo(prevCenter);
      }
      prevCenter = sample.point;
      const vCoord = accumDist / metersPerTileV;

      const pts = profileFn(sample, idx / ROAD_SAMPLES);
      for (let j = 0; j < profileCount; j++) {
        positions.push(pts[j].x, pts[j].y, pts[j].z);
        const rawU = j / Math.max(1, profileCount - 1);
        uvs.push(flipU ? 1.0 - rawU : rawU, vCoord);
        if (thinness) thinness.push(thinnessProfile[j]);
      }
    }

    for (let i = 0; i < ROAD_SAMPLES; i++) {
      const rowA = i * profileCount;
      const rowB = (i + 1) * profileCount;
      for (let j = 0; j < profileCount - 1; j++) {
        const a = rowA + j;
        const b = rowA + j + 1;
        const c = rowB + j;
        const d = rowB + j + 1;
        indices.push(a, b, d);
        indices.push(a, d, c);
      }
    }

    const indexedGeo = new THREE.BufferGeometry();
    indexedGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    indexedGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    if (thinness) {
      indexedGeo.setAttribute('aSnowThinness', new THREE.Float32BufferAttribute(thinness, 1));
    }
    indexedGeo.setIndex(indices);
    const geo = indexedGeo.toNonIndexed();
    indexedGeo.dispose();
    geo.computeVertexNormals();

    const mesh = new THREE.Mesh(geo, material);
    mesh.name = name;
    registerMesh(mesh, role);
    roadGroup.add(mesh);
    return mesh;
  }

  // 1. Main packed-snow mountain road surface (slightly crowned in the middle)
  buildClosedRibbon(
    (s) => [
      s.point.clone().addScaledVector(s.right, -ROAD_HALF_WIDTH),
      s.point.clone().addScaledVector(s.right, -ROAD_HALF_WIDTH * 0.45).add(new THREE.Vector3(0, 0.04, 0)),
      s.point.clone().add(new THREE.Vector3(0, 0.06, 0)),
      s.point.clone().addScaledVector(s.right, ROAD_HALF_WIDTH * 0.45).add(new THREE.Vector3(0, 0.04, 0)),
      s.point.clone().addScaledVector(s.right, ROAD_HALF_WIDTH),
    ],
    materials.road,
    'road',
    'road-surface'
  );

  // 2. Subtle snowy center hump between tire lanes (flat material strip)
  buildClosedRibbon(
    (s) => [
      s.point.clone().addScaledVector(s.right, -0.75).add(new THREE.Vector3(0, 0.068, 0)),
      s.point.clone().add(new THREE.Vector3(0, 0.095, 0)),
      s.point.clone().addScaledVector(s.right, 0.75).add(new THREE.Vector3(0, 0.068, 0)),
    ],
    materials.roadCenter,
    'roadCenter',
    'road-center-strip'
  );

  // 3. Snowy shoulders hugging both sides of the road
  for (const side of [-1, 1]) {
    buildClosedRibbon(
      (s) => {
        const innerX = side * (ROAD_HALF_WIDTH - 0.15);
        const outerX = side * (ROAD_HALF_WIDTH + SHOULDER_WIDTH);
        const p0 = s.point.clone().addScaledVector(s.right, innerX).add(new THREE.Vector3(0, 0.02, 0));
        const p1 = s.point.clone().addScaledVector(s.right, outerX).add(new THREE.Vector3(0, 0.14, 0));
        return side > 0 ? [p0, p1] : [p1, p0];
      },
      materials.roadShoulder,
      'roadShoulder',
      side > 0 ? 'road-shoulder-right' : 'road-shoulder-left',
      null,
      10.0,
      side < 0
    );
  }

  // 4. Sculpted snow banks lining both sides of the mountain road
  const snowBanks = [];
  for (const side of [-1, 1]) {
    const baseThinness = [0.06, 0.58, 1.0, 0.48, 0.0];
    const orderedThinness = side > 0 ? baseThinness : [...baseThinness].reverse();
    const bankMesh = buildClosedRibbon(
      (s, t) => {
        const w = bankWave(t, side);
        const crestH = 1.15 + w * 0.72;
        const innerFoot = ROAD_HALF_WIDTH + 0.3;
        const crestDist = ROAD_HALF_WIDTH + 2.15 + w * 0.35;
        const midOuterDist = ROAD_HALF_WIDTH + 3.65 + w * 0.45;
        const farOuterDist = ROAD_HALF_WIDTH + BANK_OUTER_OFFSET;

        const p0 = s.point.clone().addScaledVector(s.right, side * innerFoot).add(new THREE.Vector3(0, -0.02, 0));
        const p1 = s.point.clone().addScaledVector(s.right, side * (innerFoot + 1.05)).add(new THREE.Vector3(0, crestH * 0.62, 0));
        const p2 = s.point.clone().addScaledVector(s.right, side * crestDist).add(new THREE.Vector3(0, crestH, 0));
        const p3 = s.point.clone().addScaledVector(s.right, side * midOuterDist).add(new THREE.Vector3(0, crestH * 0.52, 0));

        const outerPos = s.point.clone().addScaledVector(s.right, side * farOuterDist);
        const terrainY = getTerrainHeight(outerPos.x, outerPos.z);
        const p4 = new THREE.Vector3(outerPos.x, Math.min(terrainY - 0.2, s.point.y - 0.15), outerPos.z);

        return side > 0 ? [p0, p1, p2, p3, p4] : [p4, p3, p2, p1, p0];
      },
      materials.snowBank,
      'snowBank',
      side > 0 ? 'snow-bank-right' : 'snow-bank-left',
      orderedThinness,
      8.0,
      side < 0
    );
    snowBanks.push(bankMesh);
  }

  // 5. Snowy Kashmir valley floor & surrounding hillsides
  const terrainSize = 620;
  const terrainSegs = 84;
  const terrainPlane = new THREE.PlaneGeometry(terrainSize, terrainSize, terrainSegs, terrainSegs);
  terrainPlane.rotateX(-Math.PI / 2);

  const posAttr = terrainPlane.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const y = getTerrainHeight(x, z);
    posAttr.setY(i, y);
  }

  const terrainGeo = terrainPlane.toNonIndexed();
  terrainPlane.dispose();
  terrainGeo.computeVertexNormals();

  const terrainMesh = new THREE.Mesh(terrainGeo, materials.snowTerrain);
  terrainMesh.name = 'kashmir-snow-terrain';
  registerMesh(terrainMesh, 'snowTerrain');
  roadGroup.add(terrainMesh);

  scene.add(roadGroup);

  return {
    curve,
    samples,
    totalLength,
    roadHalfWidth: ROAD_HALF_WIDTH,
    roadGroup,
    snowBanks,
    terrainMesh,
    getSampleAt,
    findNearestRoadInfo,
    getTerrainHeight,
  };
}
