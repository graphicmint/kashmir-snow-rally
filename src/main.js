import * as THREE from 'three';
import { createMaterialBank } from './scene/materials.js';
import { createBaselineLighting } from './scene/lighting.js';
import { createMountainRoadAndTerrain } from './scene/road.js';
import { createBoxy4x4 } from './scene/car.js';
import { createKashmirEnvironment } from './scene/environment.js';
import { createChaseCamera } from './scene/camera.js';
import { createTechniqueRegistry } from './techniques/registry.js';
import { TECHNIQUE_DEFINITIONS } from './techniques/index.js';

const container = document.getElementById('canvas-root');

// Baseline WebGLRenderer: clean flat shading, no shadows, no tone mapping
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = false;
renderer.toneMapping = THREE.NoToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();

// Build baseline Kashmir snow rally world
const materialBank = createMaterialBank();
materialBank.setRenderer(renderer);
const lighting = createBaselineLighting(scene);
const road = createMountainRoadAndTerrain(scene, materialBank);
const environment = createKashmirEnvironment(scene, road, materialBank);
const car = createBoxy4x4(scene, materialBank);
const cameraController = createChaseCamera(renderer);

car.placeAtStart(road);
cameraController.snapToCar(car);

// Shared context passed to every toggleable rendering technique
const sceneCtx = {
  THREE,
  scene,
  renderer,
  camera: cameraController.camera,
  cameraController,
  lighting,
  materialBank,
  road,
  car,
  environment,
};

const techniques = createTechniqueRegistry(sceneCtx, TECHNIQUE_DEFINITIONS);

// --- UI Controls ---
let paused = false;
let needsRender = true;
const markDirty = () => {
  needsRender = true;
};

cameraController.orbit.addEventListener('change', markDirty);
document.getElementById('technique-panel').addEventListener('click', markDirty);

const btnDriveMode = document.getElementById('btn-drive-mode');
const btnPause = document.getElementById('btn-pause');
const btnCameraMode = document.getElementById('btn-camera-mode');
const btnReset = document.getElementById('btn-reset');
const manualHint = document.getElementById('manual-hint');
const hudSpeed = document.getElementById('hud-speed');
const hudFps = document.getElementById('hud-fps');

const panel = document.getElementById('technique-panel');
const btnTogglePanel = document.getElementById('btn-toggle-panel');
const panelChevron = document.getElementById('panel-chevron');

function syncDriveUI() {
  btnDriveMode.textContent = car.state.autoDrive ? 'Auto Drive' : 'Manual (WASD)';
  btnDriveMode.classList.toggle('active', car.state.autoDrive);
  manualHint.hidden = car.state.autoDrive;
}

function syncPauseUI() {
  btnPause.textContent = paused ? 'Resume' : 'Pause';
  btnPause.classList.toggle('active', paused);
}

function syncCameraUI() {
  const isChase = cameraController.state.mode === 'chase';
  btnCameraMode.textContent = isChase ? 'Chase Cam' : 'Free Orbit';
  btnCameraMode.classList.toggle('active', isChase);
}

btnDriveMode.addEventListener('click', () => {
  car.state.autoDrive = !car.state.autoDrive;
  syncDriveUI();
  markDirty();
});

btnPause.addEventListener('click', () => {
  paused = !paused;
  syncPauseUI();
  markDirty();
});

btnCameraMode.addEventListener('click', () => {
  const next = cameraController.state.mode === 'chase' ? 'orbit' : 'chase';
  cameraController.setMode(next, car);
  syncCameraUI();
  markDirty();
});

btnReset.addEventListener('click', () => {
  car.placeAtStart(road);
  if (cameraController.state.mode === 'chase') {
    cameraController.snapToCar(car);
  }
  markDirty();
});

btnTogglePanel.addEventListener('click', () => {
  const collapsed = panel.classList.toggle('collapsed');
  btnTogglePanel.setAttribute('aria-expanded', String(!collapsed));
  panelChevron.textContent = collapsed ? '▸' : '▾';
});

// Keyboard driving & shortcuts
function handleKey(e, isDown) {
  const code = e.code;
  if (code === 'KeyW' || code === 'ArrowUp') {
    car.keys.forward = isDown;
    if (isDown && car.state.autoDrive) {
      car.state.autoDrive = false;
      syncDriveUI();
    }
  } else if (code === 'KeyS' || code === 'ArrowDown') {
    car.keys.backward = isDown;
  } else if (code === 'KeyA' || code === 'ArrowLeft') {
    car.keys.left = isDown;
    if (isDown && car.state.autoDrive) {
      car.state.autoDrive = false;
      syncDriveUI();
    }
  } else if (code === 'KeyD' || code === 'ArrowRight') {
    car.keys.right = isDown;
    if (isDown && car.state.autoDrive) {
      car.state.autoDrive = false;
      syncDriveUI();
    }
  }

  if (!isDown) return;
  if (code === 'Space') {
    e.preventDefault();
    paused = !paused;
    syncPauseUI();
    markDirty();
  } else if (code === 'KeyC') {
    const next = cameraController.state.mode === 'chase' ? 'orbit' : 'chase';
    cameraController.setMode(next, car);
    syncCameraUI();
    markDirty();
  } else if (code === 'KeyR') {
    car.placeAtStart(road);
    if (cameraController.state.mode === 'chase') {
      cameraController.snapToCar(car);
    }
    markDirty();
  }
}

window.addEventListener('keydown', (e) => handleKey(e, true));
window.addEventListener('keyup', (e) => handleKey(e, false));

window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  cameraController.onResize();
  techniques.onResize(window.innerWidth, window.innerHeight);
  markDirty();
});

// Expose debug handle for automated inspection and quick testing
window.__rally = {
  sceneCtx,
  techniques,
  setPaused: (v) => {
    paused = Boolean(v);
    syncPauseUI();
    markDirty();
  },
};

// --- Main render loop ---
let lastTime = performance.now();
let elapsed = 0;
let fpsFrames = 0;
let fpsAccum = 0;

function animate(now) {
  requestAnimationFrame(animate);

  const frameSec = Math.max((now - lastTime) / 1000, 0.0001);
  const rawDt = Math.min(frameSec, 0.05);
  lastTime = now;

  if (!paused) {
    fpsFrames++;
    fpsAccum += frameSec;
    if (fpsAccum >= 0.4) {
      hudFps.textContent = String(Math.round(fpsFrames / fpsAccum));
      fpsFrames = 0;
      fpsAccum = 0;
    }

    elapsed += rawDt;
    car.update(road, rawDt);
    techniques.update(rawDt, elapsed);
    cameraController.update(car, rawDt);
    hudSpeed.textContent = String(Math.round(Math.abs(car.state.speed) * 3.6));

    if (!techniques.renderFrame()) {
      renderer.render(scene, cameraController.camera);
    }
    needsRender = false;
  } else if (needsRender || cameraController.state.mode === 'orbit') {
    techniques.update(0, elapsed);
    cameraController.update(car, rawDt);
    if (!techniques.renderFrame()) {
      renderer.render(scene, cameraController.camera);
    }
    needsRender = false;
  }
}

syncDriveUI();
syncPauseUI();
syncCameraUI();
requestAnimationFrame(animate);
