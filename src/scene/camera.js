import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

/**
 * Smooth chase camera locked behind the boxy 4x4, plus an optional
 * Free Orbit inspection mode that never overrides the default chase cam on load.
 */
export function createChaseCamera(renderer) {
  const camera = new THREE.PerspectiveCamera(56, window.innerWidth / window.innerHeight, 0.25, 1200);

  const orbit = new OrbitControls(camera, renderer.domElement);
  orbit.enableDamping = true;
  orbit.dampingFactor = 0.08;
  orbit.maxPolarAngle = Math.PI * 0.49;
  orbit.minDistance = 4;
  orbit.maxDistance = 120;
  orbit.enabled = false;

  const state = {
    mode: 'chase', // 'chase' | 'orbit'
    distance: 7.1,
    height: 2.55,
    lookAhead: 11.5,
    lookHeight: 1.45,
    smoothPos: new THREE.Vector3(),
    smoothLook: new THREE.Vector3(),
    initialized: false,
    // Extra shake offset hooks that future camera-shake techniques can write into
    shakeOffset: new THREE.Vector3(),
  };

  const desiredPos = new THREE.Vector3();
  const desiredLook = new THREE.Vector3();

  function setMode(mode, car) {
    state.mode = mode;
    if (mode === 'orbit') {
      orbit.enabled = true;
      orbit.target.copy(car.state.pos).add(new THREE.Vector3(0, 1.2, 0));
      orbit.update();
    } else {
      orbit.enabled = false;
      state.initialized = false;
    }
  }

  function snapToCar(car) {
    computeDesired(car);
    state.smoothPos.copy(desiredPos);
    state.smoothLook.copy(desiredLook);
    camera.position.copy(state.smoothPos);
    camera.lookAt(state.smoothLook);
    state.initialized = true;
  }

  function computeDesired(car) {
    const { pos, forward, right } = car.state;
    // Dynamic slightly-offset rally chase camera showcasing the curved Hyryder rear 3/4 stance
    desiredPos
      .copy(pos)
      .addScaledVector(forward, -state.distance)
      .addScaledVector(right, 0.58)
      .add(new THREE.Vector3(0, state.height, 0));

    desiredLook
      .copy(pos)
      .addScaledVector(forward, state.lookAhead)
      .add(new THREE.Vector3(0, state.lookHeight, 0));
  }

  function update(car, dt) {
    if (state.mode === 'orbit') {
      // Gently follow car translation so user stays centered near the 4x4 while orbiting
      orbit.target.lerp(
        new THREE.Vector3(car.state.pos.x, car.state.pos.y + 1.2, car.state.pos.z),
        Math.min(1, dt * 6)
      );
      orbit.update();
      return;
    }

    computeDesired(car);

    if (!state.initialized) {
      snapToCar(car);
      return;
    }

    const posLerp = 1 - Math.exp(-6.5 * dt);
    const lookLerp = 1 - Math.exp(-8.5 * dt);

    state.smoothPos.lerp(desiredPos, posLerp);
    state.smoothLook.lerp(desiredLook, lookLerp);

    camera.position.copy(state.smoothPos).add(state.shakeOffset);
    camera.lookAt(state.smoothLook);
  }

  function onResize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  }

  return {
    camera,
    orbit,
    state,
    setMode,
    snapToCar,
    update,
    onResize,
  };
}
