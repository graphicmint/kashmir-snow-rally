import * as THREE from 'three';

/**
 * Builds a closed, watertight 3D lofted automotive mesh from longitudinal Z-stations.
 * Each station supplies an array of [x, y, z] points ordered CCW when viewed from +Z:
 *   bottom-center -> right flank -> roof-center -> left flank -> (closed back to bottom-center)
 * Outward normals are guaranteed on all side faces and optional front/rear end caps.
 */
function buildLoftedMeshGeometry(stations, capRear = true, capFront = true) {
  const numStations = stations.length;
  const ringLen = stations[0].length;
  const positions = [];
  const uvs = [];
  const indices = [];

  // Compute longitudinal V range
  const zMin = stations[0][0][2];
  const zMax = stations[numStations - 1][0][2];
  const zSpan = Math.max(0.001, zMax - zMin);

  for (let i = 0; i < numStations; i++) {
    const ring = stations[i];
    const v = (ring[0][2] - zMin) / zSpan;
    for (let j = 0; j < ringLen; j++) {
      const p = ring[j];
      positions.push(p[0], p[1], p[2]);
      uvs.push(j / ringLen, v);
    }
  }

  for (let i = 0; i < numStations - 1; i++) {
    const rowA = i * ringLen;
    const rowB = (i + 1) * ringLen;
    for (let j = 0; j < ringLen; j++) {
      const jNext = (j + 1) % ringLen;
      const a = rowA + j;
      const b = rowB + j;
      const c = rowA + jNext;
      const d = rowB + jNext;
      indices.push(a, c, d);
      indices.push(a, d, b);
    }
  }

  if (capRear) {
    const first = stations[0];
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (const p of first) {
      cx += p[0];
      cy += p[1];
      cz += p[2];
    }
    const centerIdx = positions.length / 3;
    positions.push(cx / ringLen, cy / ringLen, cz / ringLen);
    uvs.push(0.5, 0);
    for (let j = 0; j < ringLen; j++) {
      const jNext = (j + 1) % ringLen;
      indices.push(centerIdx, jNext, j);
    }
  }

  if (capFront) {
    const last = stations[numStations - 1];
    const base = (numStations - 1) * ringLen;
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (const p of last) {
      cx += p[0];
      cy += p[1];
      cz += p[2];
    }
    const centerIdx = positions.length / 3;
    positions.push(cx / ringLen, cy / ringLen, cz / ringLen);
    uvs.push(0.5, 1);
    for (let j = 0; j < ringLen; j++) {
      const jNext = (j + 1) % ringLen;
      indices.push(centerIdx, base + j, base + jNext);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Helper: constructs one symmetric 12-vertex automotive cross-section ring at longitudinal z.
 */
function makeSymmetricRing(z, yBot, ptsRight, yTop) {
  // ptsRight: array of [x, y] going up the right side (+X) from bottom sill to top shoulder
  const ring = [[0, yBot, z]];
  for (let i = 0; i < ptsRight.length; i++) {
    ring.push([ptsRight[i][0], ptsRight[i][1], z]);
  }
  ring.push([0, yTop, z]);
  for (let i = ptsRight.length - 1; i >= 0; i--) {
    ring.push([-ptsRight[i][0], ptsRight[i][1], z]);
  }
  return ring;
}

/**
 * Builds a curved automotive glass or trim panel from a 2D grid of [x, y, z] points.
 */
function buildCurvedPatch(grid, flip = false) {
  const rows = grid.length;
  const cols = grid[0].length;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const p = grid[r][c];
      positions.push(p[0], p[1], p[2]);
      uvs.push(c / Math.max(1, cols - 1), r / Math.max(1, rows - 1));
    }
  }

  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = (r + 1) * cols + c + 1;
      const e = (r + 1) * cols + c;
      if (flip) {
        indices.push(a, d, b);
        indices.push(a, e, d);
      } else {
        indices.push(a, b, d);
        indices.push(a, d, e);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a realistic rounded-shoulder SUV tire using LatheGeometry (aligned along X axle).
 */
function buildRoundedTireGeometry(outerR, innerR, width) {
  const hw = width * 0.5;
  const rMid = (outerR + innerR) * 0.5;
  const shoulderR = outerR - 0.032;
  const profile = [
    new THREE.Vector2(innerR, -hw * 0.86),
    new THREE.Vector2(rMid, -hw),
    new THREE.Vector2(shoulderR, -hw * 0.96),
    new THREE.Vector2(outerR, -hw * 0.72),
    new THREE.Vector2(outerR + 0.004, 0),
    new THREE.Vector2(outerR, hw * 0.72),
    new THREE.Vector2(shoulderR, hw * 0.96),
    new THREE.Vector2(rMid, hw),
    new THREE.Vector2(innerR, hw * 0.86),
  ];
  const geo = new THREE.LatheGeometry(profile, 28);
  geo.rotateZ(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Helper to create a curved horizontal bar following an elliptical arc in XZ.
 */
function buildCurvedBar(halfWidth, y, zCenter, zPullBack, radius, segments = 14) {
  const pts = [];
  for (let i = 0; i <= segments; i++) {
    const t = (i / segments) * 2 - 1; // -1 .. +1
    const x = t * halfWidth;
    const z = zCenter + zPullBack * (t * t);
    pts.push(new THREE.Vector3(x, y, z));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  return new THREE.TubeGeometry(curve, segments, radius, 8, false);
}

/**
 * Builds the 3D Toyota overlapping-oval emblem group.
 */
function buildToyotaEmblem(material, role, registerMesh, scale = 1.0) {
  const g = new THREE.Group();
  const outer = new THREE.TorusGeometry(0.056 * scale, 0.0095 * scale, 8, 22);
  outer.scale(1.38, 0.9, 1.0);
  const mOuter = new THREE.Mesh(outer, material);
  registerMesh(mOuter, role);
  g.add(mOuter);

  const vOval = new THREE.TorusGeometry(0.034 * scale, 0.0075 * scale, 8, 16);
  vOval.scale(0.52, 1.28, 1.0);
  const mV = new THREE.Mesh(vOval, material);
  registerMesh(mV, role);
  g.add(mV);

  const hOval = new THREE.TorusGeometry(0.032 * scale, 0.0075 * scale, 8, 16);
  hOval.scale(1.55, 0.42, 1.0);
  const mH = new THREE.Mesh(hOval, material);
  mH.position.y = 0.016 * scale;
  registerMesh(mH, role);
  g.add(mH);

  return g;
}

/**
 * Builds a showroom-grade curved 3D Toyota Urban Cruiser Hyryder (Midnight Black / Cave Black)
 * oriented with front at +Z, rear at -Z, up at +Y.
 */
export function createBoxy4x4(scene, materialBank) {
  const { materials, registerMesh } = materialBank;

  const root = new THREE.Group();
  root.name = 'toyota-hyryder-root';

  const chassis = new THREE.Group();
  chassis.name = 'car-chassis';
  root.add(chassis);

  function addMesh(parent, geo, material, role, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x, y, z);
    if (rx || ry || rz) mesh.rotation.set(rx, ry, rz);
    registerMesh(mesh, role);
    parent.add(mesh);
    return mesh;
  }

  function addBox(parent, w, h, d, material, role, x, y, z, rx = 0, ry = 0, rz = 0) {
    return addMesh(parent, new THREE.BoxGeometry(w, h, d), material, role, x, y, z, rx, ry, rz);
  }

  function addCyl(parent, rt, rb, h, segs, material, role, x, y, z, rx = 0, ry = 0, rz = 0) {
    return addMesh(parent, new THREE.CylinderGeometry(rt, rb, h, segs), material, role, x, y, z, rx, ry, rz);
  }

  // --- 1. Dark Underbody Chassis Floor + Recessed Wheel-Well Liners ---
  addBox(chassis, 1.46, 0.14, 3.72, materials.carTrim, 'carTrim', 0, 0.36, 0.02);
  for (const [wx, wz] of [
    [0.74, 1.24],
    [-0.74, 1.24],
    [0.74, -1.24],
    [-0.74, -1.24],
  ]) {
    addCyl(chassis, 0.44, 0.44, 0.34, 16, materials.carTrim, 'carTrim', wx, 0.42, wz, 0, 0, Math.PI / 2);
  }

  // --- 2. Sculpted Multi-Station Lofted Hyryder Lower SUV Body (Plan-View + Cross-Section Curves!) ---
  // Notice smooth plan-view taper toward front/rear corners and sculpted muscular fender flares!
  const lowerStations = [
    // Rear bumper tip (curved inward!)
    makeSymmetricRing(-2.14, 0.47, [[0.56, 0.49], [0.68, 0.68], [0.70, 0.94], [0.66, 1.07], [0.58, 1.11]], 1.125),
    // Rear tailgate outer wrap
    makeSymmetricRing(-2.04, 0.44, [[0.72, 0.47], [0.84, 0.68], [0.85, 0.97], [0.81, 1.11], [0.74, 1.15]], 1.165),
    // Rear quarter haunch
    makeSymmetricRing(-1.76, 0.41, [[0.82, 0.44], [0.91, 0.70], [0.91, 0.98], [0.87, 1.13], [0.81, 1.16]], 1.175),
    // Rear wheel arch flare peak
    makeSymmetricRing(-1.26, 0.40, [[0.86, 0.43], [0.94, 0.72], [0.93, 0.99], [0.88, 1.13], [0.83, 1.16]], 1.17),
    // Rear door sculpted waist
    makeSymmetricRing(-0.62, 0.39, [[0.84, 0.42], [0.90, 0.70], [0.90, 0.98], [0.86, 1.12], [0.82, 1.15]], 1.16),
    // Front door sculpted waist
    makeSymmetricRing(0.28, 0.39, [[0.84, 0.42], [0.90, 0.70], [0.90, 0.97], [0.86, 1.11], [0.82, 1.14]], 1.155),
    // Base of windshield / cowl
    makeSymmetricRing(0.96, 0.40, [[0.85, 0.43], [0.92, 0.70], [0.92, 0.97], [0.87, 1.11], [0.80, 1.135]], 1.165),
    // Front wheel arch flare peak
    makeSymmetricRing(1.30, 0.41, [[0.86, 0.44], [0.94, 0.71], [0.92, 0.96], [0.85, 1.09], [0.76, 1.115]], 1.15),
    // Sculpted clamshell hood slope
    makeSymmetricRing(1.78, 0.42, [[0.80, 0.45], [0.88, 0.69], [0.86, 0.92], [0.79, 1.04], [0.68, 1.065]], 1.10),
    // Front corner cheek taper
    makeSymmetricRing(2.04, 0.44, [[0.68, 0.46], [0.76, 0.68], [0.76, 0.89], [0.70, 0.99], [0.58, 1.02]], 1.05),
    // Bold upright curved Hyryder nose
    makeSymmetricRing(2.16, 0.46, [[0.52, 0.48], [0.60, 0.68], [0.61, 0.88], [0.56, 0.97], [0.46, 0.99]], 1.01),
  ];
  addMesh(chassis, buildLoftedMeshGeometry(lowerStations, true, true), materials.carBody, 'carBody');

  // --- 3. Sculpted Tapered Lofted Hyryder Cabin / Greenhouse (True Automotive Tumblehome & Curved Roof!) ---
  const cabinStations = [
    // Rear tailgate hatch base (curves smoothly into rear glass)
    makeSymmetricRing(-1.92, 1.11, [[0.76, 1.13], [0.74, 1.18], [0.71, 1.24], [0.66, 1.28]], 1.30),
    // Mid rear hatch & D-pillar
    makeSymmetricRing(-1.68, 1.12, [[0.80, 1.14], [0.77, 1.28], [0.71, 1.47], [0.64, 1.58]], 1.62),
    // Rear roofline crest (above rear doors)
    makeSymmetricRing(-1.26, 1.12, [[0.82, 1.14], [0.79, 1.32], [0.72, 1.52], [0.65, 1.615]], 1.66),
    // Roof crown apex (B-pillar)
    makeSymmetricRing(-0.35, 1.11, [[0.82, 1.13], [0.79, 1.33], [0.72, 1.54], [0.65, 1.63]], 1.675),
    // Front roof header (top of raked windshield)
    makeSymmetricRing(0.36, 1.11, [[0.81, 1.13], [0.78, 1.32], [0.71, 1.52], [0.64, 1.60]], 1.645),
    // Mid raked A-pillar
    makeSymmetricRing(0.72, 1.11, [[0.80, 1.125], [0.77, 1.24], [0.72, 1.36], [0.65, 1.40]], 1.43),
    // Windshield cowl base
    makeSymmetricRing(1.02, 1.10, [[0.77, 1.12], [0.74, 1.15], [0.68, 1.17], [0.60, 1.18]], 1.195),
  ];
  addMesh(chassis, buildLoftedMeshGeometry(cabinStations, true, true), materials.carRoof, 'carRoof');

  // --- 4. Flush Curved Wrap-Around Glass Panels (Windshield, Rear Glass, Side Greenhouse, Panoramic Sunroof) ---
  // Curved raked front windshield
  const wsGrid = [];
  for (let r = 0; r <= 4; r++) {
    const f = r / 4;
    const zBase = THREE.MathUtils.lerp(0.98, 0.37, f);
    const yBase = THREE.MathUtils.lerp(1.17, 1.605, f);
    const halfW = THREE.MathUtils.lerp(0.70, 0.60, f);
    const row = [];
    for (let c = 0; c <= 6; c++) {
      const u = (c / 6) * 2 - 1;
      const x = u * halfW;
      const zCurve = zBase - 0.085 * (u * u);
      const yCurve = yBase + 0.032 * (1 - u * u);
      row.push([x, yCurve, zCurve + 0.018]);
    }
    wsGrid.push(row);
  }
  addMesh(chassis, buildCurvedPatch(wsGrid, false), materials.carGlass, 'carGlass');

  // Curved raked rear tailgate windscreen (Hero Chase-Cam Glass!)
  const rearGlassGrid = [];
  for (let r = 0; r <= 4; r++) {
    const f = r / 4;
    const zBase = THREE.MathUtils.lerp(-1.95, -1.67, f);
    const yBase = THREE.MathUtils.lerp(1.22, 1.565, f);
    const halfW = THREE.MathUtils.lerp(0.66, 0.57, f);
    const row = [];
    for (let c = 0; c <= 6; c++) {
      const u = (c / 6) * 2 - 1;
      const x = u * halfW;
      const zCurve = zBase + 0.08 * (u * u);
      const yCurve = yBase + 0.026 * (1 - u * u);
      row.push([x, yCurve, zCurve - 0.018]);
    }
    rearGlassGrid.push(row);
  }
  addMesh(chassis, buildCurvedPatch(rearGlassGrid, true), materials.carGlass, 'carGlass');

  // Flush curved side greenhouse windows (left & right, matching cabin tumblehome & swept rear quarter!)
  for (const side of [-1, 1]) {
    const sideWinZ = [-1.52, -1.16, -0.38, 0.36, 0.68];
    const sideWinGrid = [];
    for (let r = 0; r <= 2; r++) {
      const f = r / 2;
      const row = [];
      for (let c = 0; c < sideWinZ.length; c++) {
        const z = sideWinZ[c];
        // Slight Hyryder upward kick in lower beltline at rear quarter window
        const yBot = z < -1.1 ? 1.245 : 1.185;
        const yTop = z > 0.45 ? 1.38 : z < -1.3 ? 1.51 : 1.555;
        const y = THREE.MathUtils.lerp(yBot, yTop, f);
        const xBase = THREE.MathUtils.lerp(0.805, 0.685, f) - (z < -1.25 || z > 0.45 ? 0.03 : 0);
        row.push([side * (xBase + 0.012), y, z]);
      }
      sideWinGrid.push(row);
    }
    addMesh(chassis, buildCurvedPatch(sideWinGrid, side > 0), materials.carGlass, 'carGlass');

    // Gloss-black slim B-pillar & C-pillar vertical dividers
    addBox(chassis, 0.024, 0.37, 0.075, materials.carTrim, 'carTrim', side * 0.76, 1.37, -0.36, 0, 0, side * 0.28);
    addBox(chassis, 0.024, 0.34, 0.095, materials.carTrim, 'carTrim', side * 0.75, 1.38, -1.16, 0, 0, side * 0.28);

    // Signature Curved Chrome Lower Window Beltline Trim kicking up at C-pillar
    const beltPts = [
      new THREE.Vector3(side * 0.815, 1.18, 0.68),
      new THREE.Vector3(side * 0.822, 1.182, 0.0),
      new THREE.Vector3(side * 0.82, 1.188, -0.98),
      new THREE.Vector3(side * 0.79, 1.245, -1.52),
    ];
    const beltGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(beltPts), 14, 0.013, 6, false);
    addMesh(chassis, beltGeo, materials.carChrome, 'carChrome');
  }

  // Curved Panoramic Sunroof dark glass panel flush on the roof crown
  const sunGrid = [];
  for (let r = 0; r <= 3; r++) {
    const f = r / 3;
    const z = THREE.MathUtils.lerp(-1.12, 0.24, f);
    const yRoof = 1.655 + 0.02 * Math.sin(f * Math.PI);
    const row = [];
    for (let c = 0; c <= 4; c++) {
      const u = (c / 4) * 2 - 1;
      row.push([u * 0.54, yRoof + 0.024 * (1 - u * u) + 0.008, z]);
    }
    sunGrid.push(row);
  }
  addMesh(chassis, buildCurvedPatch(sunGrid, false), materials.carGlass, 'carGlass');

  // --- 5. Roof Spoiler, Flush Silver Roof Rails, Shark-Fin Antenna & Wing Mirrors ---
  // Curved aerodynamic Midnight Black rear roof spoiler + side glass aero winglets + slim red HMSL
  const spoilerGeo = buildCurvedBar(0.61, 1.61, -1.72, 0.09, 0.044, 14);
  spoilerGeo.scale(1, 0.65, 1.8);
  addMesh(chassis, spoilerGeo, materials.carRoof, 'carRoof');
  addMesh(chassis, buildCurvedBar(0.22, 1.605, -1.775, 0.02, 0.012, 8), materials.carTaillight, 'carTaillight');
  for (const side of [-1, 1]) {
    addBox(chassis, 0.04, 0.30, 0.09, materials.carTrim, 'carTrim', side * 0.65, 1.44, -1.79, 0.56, 0, 0);
  }

  // Sleek curved brushed-silver flush Roof Rails
  for (const side of [-1, 1]) {
    const railPts = [
      new THREE.Vector3(side * 0.59, 1.625, 0.24),
      new THREE.Vector3(side * 0.60, 1.662, -0.45),
      new THREE.Vector3(side * 0.585, 1.63, -1.32),
    ];
    addMesh(chassis, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(railPts), 12, 0.02, 8, false), materials.carRim, 'carRim');
  }

  // Sleek Midnight Black Shark-Fin Antenna
  const finGeo = new THREE.ConeGeometry(0.035, 0.14, 6);
  finGeo.scale(0.55, 1.0, 2.2);
  addMesh(chassis, finGeo, materials.carRoof, 'carRoof', 0, 1.69, -1.28, -0.35, 0, 0);

  // Sculpted Midnight Black ORVMs (wing mirrors) with slim glowing LED turn strip
  for (const side of [-1, 1]) {
    const mirCap = new THREE.SphereGeometry(0.082, 12, 8);
    mirCap.scale(1.25, 0.72, 0.88);
    addMesh(chassis, mirCap, materials.carBody, 'carBody', side * 0.94, 1.21, 0.48);
    addBox(chassis, 0.11, 0.036, 0.06, materials.carTrim, 'carTrim', side * 0.85, 1.18, 0.48);
    addBox(chassis, 0.10, 0.015, 0.018, materials.carHeadlight, 'carHeadlight', side * 0.96, 1.21, 0.55);
    // Flush chrome door pull handles
    addBox(chassis, 0.025, 0.03, 0.17, materials.carChrome, 'carChrome', side * 0.915, 1.01, 0.02);
    addBox(chassis, 0.025, 0.03, 0.17, materials.carChrome, 'carChrome', side * 0.915, 1.02, -0.82);
  }

  // --- 6. Curved Semicircular Matte-Black SUV Wheel-Arch Cladding + Side Sill Cladding ---
  const archHalfRing = new THREE.TorusGeometry(0.455, 0.042, 8, 18, Math.PI);
  archHalfRing.rotateY(Math.PI / 2);
  for (const [ax, az] of [
    [0.925, 1.24],
    [-0.925, 1.24],
    [0.925, -1.24],
    [-0.925, -1.24],
  ]) {
    addMesh(chassis, archHalfRing, materials.carTrim, 'carTrim', ax, 0.42, az);
  }
  for (const side of [-1, 1]) {
    addBox(chassis, 0.07, 0.09, 1.66, materials.carTrim, 'carTrim', side * 0.87, 0.40, 0.0);
  }

  // --- 7. SIGNATURE REAR FASCIA (Curved Wrap-Around C-Shaped LED Tail Lamps + Full-Width Chrome Bar!) ---
  const taillights = [];

  // Curved smoked gloss-black rear lamp housing band across upper tailgate
  const smokedBand = buildCurvedBar(0.76, 1.105, -2.075, 0.145, 0.058, 18);
  smokedBand.scale(1, 1.05, 0.72);
  addMesh(chassis, smokedBand, materials.carGlass, 'carGlass');

  // Iconic Full-Width Curved Chrome Tailgate Garnish Strip bridging the LED tail lamps
  addMesh(chassis, buildCurvedBar(0.56, 1.108, -2.112, 0.075, 0.017, 14), materials.carChrome, 'carChrome');

  // Central Rear 3D Toyota Oval Chrome Emblem
  const rearBadge = buildToyotaEmblem(materials.carChrome, 'carChrome', registerMesh, 1.08);
  rearBadge.position.set(0, 1.11, -2.132);
  chassis.add(rearBadge);

  // Sleek Wrap-Around Double-Prong C-Shaped LED Tail Lamps (curving naturally around the rear corners!)
  for (const side of [-1, 1]) {
    // Upper glowing ruby C-blade wrapping onto fender
    const upperPts = [
      new THREE.Vector3(side * 0.46, 1.138, -2.10),
      new THREE.Vector3(side * 0.68, 1.138, -2.055),
      new THREE.Vector3(side * 0.82, 1.132, -1.97),
      new THREE.Vector3(side * 0.875, 1.122, -1.83),
    ];
    const upperLed = addMesh(
      chassis,
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(upperPts), 14, 0.017, 8, false),
      materials.carTaillight,
      'carTaillight'
    );
    taillights.push(upperLed);

    // Lower glowing ruby C-blade wrapping onto fender
    const lowerPts = [
      new THREE.Vector3(side * 0.50, 1.076, -2.095),
      new THREE.Vector3(side * 0.70, 1.076, -2.048),
      new THREE.Vector3(side * 0.825, 1.078, -1.965),
      new THREE.Vector3(side * 0.875, 1.082, -1.85),
    ];
    addMesh(
      chassis,
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(lowerPts), 14, 0.015, 8, false),
      materials.carTaillight,
      'carTaillight'
    );

    // Outer vertical C-connector glowing bar
    addBox(chassis, 0.032, 0.072, 0.038, materials.carTaillight, 'carTaillight', side * 0.82, 1.105, -1.98);
  }

  // Rear wiper arm tucked cleanly at base of curved rear glass
  addBox(chassis, 0.34, 0.018, 0.02, materials.carTrim, 'carTrim', 0.14, 1.24, -1.95, 0, 0, 0.08);

  // Recessed Rear License Plate Pocket + Crisp White Plate + Chrome Handle Trim
  addBox(chassis, 0.54, 0.17, 0.025, materials.carTrim, 'carTrim', 0, 0.84, -2.125);
  addBox(chassis, 0.46, 0.125, 0.025, materials.carNumberPlate, 'carNumberPlate', 0, 0.84, -2.142);
  addMesh(chassis, buildCurvedBar(0.27, 0.945, -2.128, 0.018, 0.011, 8), materials.carChrome, 'carChrome');

  // Signature Hyryder Vertical Outer Rear Bumper Lamp Pods (turn signal / reverse / reflector)
  for (const side of [-1, 1]) {
    const px = side * 0.70;
    addBox(chassis, 0.11, 0.21, 0.055, materials.carTrim, 'carTrim', px, 0.69, -2.075, 0, side * -0.26, 0);
    addBox(chassis, 0.065, 0.07, 0.035, materials.carFoglight, 'carFoglight', px, 0.74, -2.098, 0, side * -0.26, 0);
    addBox(chassis, 0.065, 0.06, 0.035, materials.carTaillight, 'carTaillight', px, 0.645, -2.098, 0, side * -0.26, 0);
  }

  // Curved Lower Rear Matte Bumper Apron + Sporty Brushed-Silver Diffuser Skid Plate
  const rearApron = buildCurvedBar(0.76, 0.49, -2.10, 0.18, 0.085, 16);
  rearApron.scale(1, 1.15, 0.75);
  addMesh(chassis, rearApron, materials.carTrim, 'carTrim');

  const rearSkid = buildCurvedBar(0.54, 0.46, -2.125, 0.085, 0.058, 14);
  rearSkid.scale(1, 1.1, 0.65);
  addMesh(chassis, rearSkid, materials.carRim, 'carRim');
  for (const dx of [-0.30, 0, 0.30]) {
    addBox(chassis, 0.028, 0.11, 0.04, materials.carTrim, 'carTrim', dx, 0.46, -2.155);
  }

  // --- 8. SIGNATURE FRONT FASCIA (Curved Crystal Acrylic Grille + Twin Chrome Bars + Twin LED DRLs + Projectors) ---
  const headlights = [];

  // Curved Crystal Acrylic Upper Grille (smoked glossy black panel)
  const acrylicGrille = buildCurvedBar(0.58, 0.96, 2.135, -0.10, 0.055, 14);
  acrylicGrille.scale(1, 1.2, 0.65);
  addMesh(chassis, acrylicGrille, materials.carGlass, 'carGlass');

  // Signature Twin Curved Chrome Garnish Bars flowing out from the central Toyota emblem
  addMesh(chassis, buildCurvedBar(0.66, 1.005, 2.162, -0.13, 0.014, 16), materials.carChrome, 'carChrome');
  addMesh(chassis, buildCurvedBar(0.58, 0.92, 2.162, -0.11, 0.012, 16), materials.carChrome, 'carChrome');

  // Central Front 3D Toyota Oval Chrome Emblem
  const frontBadge = buildToyotaEmblem(materials.carChrome, 'carChrome', registerMesh, 1.15);
  frontBadge.position.set(0, 0.965, 2.178);
  chassis.add(frontBadge);

  // Curved Twin Stacked LED Daytime Running Lamps (DRLs) wrapping into the front fenders
  for (const side of [-1, 1]) {
    const drlUpperPts = [
      new THREE.Vector3(side * 0.48, 1.005, 2.115),
      new THREE.Vector3(side * 0.66, 1.005, 2.04),
      new THREE.Vector3(side * 0.78, 0.995, 1.92),
    ];
    const drlUpper = addMesh(
      chassis,
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(drlUpperPts), 10, 0.014, 6, false),
      materials.carHeadlight,
      'carHeadlight'
    );
    headlights.push(drlUpper);

    const drlLowerPts = [
      new THREE.Vector3(side * 0.50, 0.955, 2.11),
      new THREE.Vector3(side * 0.67, 0.955, 2.035),
      new THREE.Vector3(side * 0.78, 0.95, 1.93),
    ];
    addMesh(
      chassis,
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(drlLowerPts), 10, 0.012, 6, false),
      materials.carHeadlight,
      'carHeadlight'
    );

    // Split Low-Mounted LED Projector Headlamp inside chrome-accented bumper scoop
    addBox(chassis, 0.22, 0.14, 0.07, materials.carTrim, 'carTrim', side * 0.62, 0.75, 2.07, 0, side * 0.26, 0);
    addBox(chassis, 0.24, 0.02, 0.04, materials.carChrome, 'carChrome', side * 0.62, 0.825, 2.09, 0, side * 0.26, 0);
    const proj = addBox(chassis, 0.14, 0.085, 0.05, materials.carHeadlight, 'carHeadlight', side * 0.62, 0.75, 2.10, 0, side * 0.26, 0);
    headlights.push(proj);
  }

  // Wide Trapezoidal Lower Honeycomb Grille + Brushed-Silver Front Skid Plate Lip
  const lowerGrille = buildCurvedBar(0.50, 0.64, 2.145, -0.07, 0.115, 12);
  lowerGrille.scale(1, 1.35, 0.55);
  addMesh(chassis, lowerGrille, materials.carTrim, 'carTrim');
  const frontSkid = buildCurvedBar(0.54, 0.45, 2.135, -0.09, 0.045, 14);
  frontSkid.scale(1, 0.85, 0.8);
  addMesh(chassis, frontSkid, materials.carRim, 'carRim');

  // --- 9. Four Articulated 17" Rounded-Shoulder Tires + Dual-Tone 5-Spoke Diamond-Cut Alloys ---
  const wheelRadius = 0.40;
  const wheelWidth = 0.26;
  const tireGeo = buildRoundedTireGeometry(wheelRadius, 0.255, wheelWidth);
  const wheels = [];
  const frontSteerPivots = [];

  const wheelDefs = [
    { name: 'FL', x: 0.91, z: 1.24, front: true },
    { name: 'FR', x: -0.91, z: 1.24, front: true },
    { name: 'RL', x: 0.91, z: -1.24, front: false },
    { name: 'RR', x: -0.91, z: -1.24, front: false },
  ];

  for (const def of wheelDefs) {
    const pivot = new THREE.Group();
    pivot.position.set(def.x, wheelRadius, def.z);
    root.add(pivot);

    const spinGroup = new THREE.Group();
    pivot.add(spinGroup);

    // Realistic rounded-shoulder winter SUV tire
    addMesh(spinGroup, tireGeo, materials.carTire, 'carTire');
    // Gloss-black inner alloy wheel barrel
    addCyl(spinGroup, 0.258, 0.258, wheelWidth * 0.88, 22, materials.carTrim, 'carTrim', 0, 0, 0, 0, 0, Math.PI / 2);
    // Machined silver outer alloy rim ring
    addCyl(spinGroup, 0.264, 0.264, wheelWidth * 0.82, 22, materials.carRim, 'carRim', 0, 0, 0, 0, 0, Math.PI / 2);
    // Metallic brake rotor disc visible inside spokes
    addCyl(spinGroup, 0.19, 0.19, 0.04, 18, materials.carRim, 'carRim', 0, 0, 0, 0, 0, Math.PI / 2);

    // 5 Split Y-Shaped Dual-Tone Diamond-Cut Alloy Spokes
    const outSign = Math.sign(def.x);
    for (let k = 0; k < 5; k++) {
      const ang = (k / 5) * Math.PI * 2;
      for (const offset of [-0.14, 0.14]) {
        const spoke = new THREE.BoxGeometry(0.036, 0.22, 0.034);
        spoke.translate(0, 0.115, 0);
        addMesh(spinGroup, spoke, materials.carRim, 'carRim', outSign * (wheelWidth * 0.42), 0, 0, ang + offset, 0, 0);
      }
    }

    // Center hub + chrome Toyota cap
    addCyl(spinGroup, 0.068, 0.068, wheelWidth * 0.94, 14, materials.carTrim, 'carTrim', 0, 0, 0, 0, 0, Math.PI / 2);
    addCyl(spinGroup, 0.036, 0.036, wheelWidth * 0.98, 12, materials.carChrome, 'carChrome', 0, 0, 0, 0, 0, Math.PI / 2);

    wheels.push(spinGroup);
    if (def.front) {
      frontSteerPivots.push(pivot);
    }
  }

  scene.add(root);

  // --- Driving & suspension state ---
  const state = {
    autoDrive: true,
    t: 0.008,
    lateralOffset: 0.0,
    speed: 14.5,
    targetAutoSpeed: 15.0,
    steerAngle: 0,
    wheelSpin: 0,
    roll: 0,
    pitch: 0,
    heavePhase: 0,
    heading: 0,
    pos: new THREE.Vector3(),
    forward: new THREE.Vector3(0, 0, -1),
    right: new THREE.Vector3(1, 0, 0),
    up: new THREE.Vector3(0, 1, 0),
  };

  const keys = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    brake: false,
  };

  function placeAtStart(road) {
    state.t = 0.008;
    state.lateralOffset = 0.0;
    state.speed = state.autoDrive ? 14.5 : 0;
    state.steerAngle = 0;
    state.roll = 0;
    state.pitch = 0;
    syncTransformToRoad(road, 0);
  }

  const tmpLook = new THREE.Vector3();
  const tmpNext = new THREE.Vector3();
  const tmpMatrix = new THREE.Matrix4();
  const tmpQuat = new THREE.Quaternion();

  function syncTransformToRoad(road, dt) {
    const sample = road.getSampleAt(state.t);
    const aheadSample = road.getSampleAt(state.t + 0.012);

    const crossY = sample.tangent.x * aheadSample.tangent.z - sample.tangent.z * aheadSample.tangent.x;
    const curvature = THREE.MathUtils.clamp(-crossY * 14.0, -1, 1);

    state.pos.copy(sample.point).addScaledVector(sample.right, state.lateralOffset);
    state.pos.y += 0.04;

    state.forward.copy(sample.tangent);
    state.right.copy(sample.right);
    state.up.copy(sample.normal);

    root.position.copy(state.pos);

    const localX = new THREE.Vector3().crossVectors(state.up, state.forward).normalize();
    const localY = new THREE.Vector3().crossVectors(state.forward, localX).normalize();
    tmpMatrix.makeBasis(localX, localY, state.forward);
    tmpQuat.setFromRotationMatrix(tmpMatrix);

    const slipYaw = state.steerAngle * 0.22;
    const yawQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), slipYaw);
    root.quaternion.copy(tmpQuat).multiply(yawQuat);

    const dist = state.speed * dt;
    state.wheelSpin += dist / wheelRadius;
    for (const w of wheels) {
      w.rotation.x = state.wheelSpin;
    }

    const desiredSteer = state.autoDrive ? curvature * 0.42 : state.steerAngle;
    const smoothSteer = THREE.MathUtils.lerp(frontSteerPivots[0].rotation.y, desiredSteer, Math.min(1, dt * 10 || 1));
    for (const p of frontSteerPivots) {
      p.rotation.y = smoothSteer;
    }

    const speedFactor = THREE.MathUtils.clamp(Math.abs(state.speed) / 18, 0, 1.2);
    state.heavePhase += dt * (4.5 + Math.abs(state.speed) * 0.55);
    const bumpHeave =
      (Math.sin(state.heavePhase * 2.1) * 0.016 + Math.cos(state.heavePhase * 3.7) * 0.011) * speedFactor;
    const targetRoll = -(curvature * 0.052 + (state.autoDrive ? 0 : state.steerAngle * 0.08)) * speedFactor;
    const targetPitch = (keys.forward ? -0.02 : keys.backward ? 0.026 : 0) + Math.sin(state.heavePhase * 1.4) * 0.009 * speedFactor;

    state.roll = THREE.MathUtils.lerp(state.roll, targetRoll, Math.min(1, dt * 7 || 1));
    state.pitch = THREE.MathUtils.lerp(state.pitch, targetPitch, Math.min(1, dt * 7 || 1));

    chassis.position.y = bumpHeave;
    chassis.rotation.z = state.roll;
    chassis.rotation.x = state.pitch;

    return { sample, curvature, tmpLook, tmpNext };
  }

  function update(road, dt) {
    if (state.autoDrive) {
      const s0 = road.getSampleAt(state.t);
      const s1 = road.getSampleAt(state.t + 0.02);
      const turnSeverity = 1 - THREE.MathUtils.clamp(s0.tangent.dot(s1.tangent), 0, 1);
      const cruise = THREE.MathUtils.lerp(16.8, 11.2, THREE.MathUtils.clamp(turnSeverity * 22, 0, 1));
      state.speed = THREE.MathUtils.lerp(state.speed, cruise, Math.min(1, dt * 2.5));

      const desiredLat = Math.sin(state.t * Math.PI * 10) * 0.85;
      state.lateralOffset = THREE.MathUtils.lerp(state.lateralOffset, desiredLat, Math.min(1, dt * 1.6));
      state.steerAngle = THREE.MathUtils.lerp(state.steerAngle, (desiredLat - state.lateralOffset) * 0.4, Math.min(1, dt * 6));
    } else {
      const accel = 14.0;
      const brakeDecel = 20.0;
      const drag = 4.0;
      const maxSpeed = 24.0;
      const maxReverse = -7.0;

      if (keys.forward) {
        state.speed += accel * dt;
      } else if (keys.backward) {
        state.speed -= (state.speed > 0 ? brakeDecel : accel * 0.7) * dt;
      } else {
        if (Math.abs(state.speed) < drag * dt) {
          state.speed = 0;
        } else {
          state.speed -= Math.sign(state.speed) * drag * dt;
        }
      }
      state.speed = THREE.MathUtils.clamp(state.speed, maxReverse, maxSpeed);

      const steerInput = (keys.left ? 1 : 0) - (keys.right ? 1 : 0);
      state.steerAngle = THREE.MathUtils.lerp(state.steerAngle, steerInput * 0.48, Math.min(1, dt * 9));

      const latVel = -state.steerAngle * state.speed * 0.52;
      state.lateralOffset += latVel * dt;
      const maxLat = road.roadHalfWidth - 1.08;
      if (Math.abs(state.lateralOffset) > maxLat) {
        state.lateralOffset = Math.sign(state.lateralOffset) * maxLat;
        state.speed *= Math.max(0.85, 1 - dt * 1.4);
      }
    }

    state.t = (((state.t + (state.speed * dt) / road.totalLength) % 1) + 1) % 1;
    syncTransformToRoad(road, dt);
  }

  return {
    root,
    chassis,
    wheels,
    headlights,
    taillights,
    state,
    keys,
    placeAtStart,
    update,
  };
}

export const createToyotaHyryder = createBoxy4x4;
