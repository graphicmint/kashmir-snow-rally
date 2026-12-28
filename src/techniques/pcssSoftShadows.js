import * as THREE from 'three';
import { setShadowMapTypeSafe } from '../utils/pcssShader.js';

// Low cross-road sun angle used when PCSS Soft Shadows runs standalone (without Realistic/Evening Sky)
const STANDALONE_LONG_SUN_DIR = new THREE.Vector3(-0.52, 0.175, -0.836).normalize();

function configureLongShadowFrustum(sun, carPos) {
  sun.castShadow = true;
  if (sun.shadow.mapSize.width !== 1536 || sun.shadow.mapSize.height !== 1536) {
    sun.shadow.mapSize.set(1536, 1536);
    if (sun.shadow.map) {
      sun.shadow.map.dispose();
      sun.shadow.map = null;
    }
  }
  sun.shadow.camera.near = 15;
  sun.shadow.camera.far = 265;
  // Wide frustum captures 40-60m long diagonal shadows cast by roadside deodars & the 4x4 across the road
  const d = 64;
  sun.shadow.camera.left = -d;
  sun.shadow.camera.right = d;
  sun.shadow.camera.top = d;
  sun.shadow.camera.bottom = -d;
  sun.shadow.bias = -0.00055;
  sun.shadow.normalBias = 0.045;
  sun.shadow.camera.updateProjectionMatrix();

  if (carPos) {
    const snap = 2.0;
    const sx = Math.round(carPos.x / snap) * snap;
    const sy = Math.round(carPos.y / snap) * snap;
    const sz = Math.round(carPos.z / snap) * snap;
    sun.target.position.set(sx, sy, sz);
    sun.target.updateMatrixWorld();
  }
}

function setAllShadowFlags(ctx, enabled) {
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

  const treadsObj = ctx.scene.getObjectByName('technique-tyre-tread-normals');
  if (treadsObj) {
    treadsObj.traverse((obj) => {
      if (obj.isMesh) obj.receiveShadow = enabled;
    });
  }
}

export const pcssSoftShadowsTechnique = {
  id: 'pcss-soft-shadows',
  name: 'Long PCSS Shadows',
  description: 'Long cross-road shadows from deodar trees and the 4x4 whose edges soften with distance from the caster.',
  defaultEnabled: true,

  enable(ctx) {
    const { scene, renderer, lighting, car, materialBank } = ctx;
    const sun = lighting.mainLight;

    if (!sun.target.parent) {
      scene.add(sun.target);
    }

    // BasicShadowMap provides raw sampler2D depth for true blocker-search PCSS
    renderer.shadowMap.enabled = true;
    setShadowMapTypeSafe(renderer, sun, THREE.BasicShadowMap);
    configureLongShadowFrustum(sun, car.state.pos);

    // If neither Evening Sky nor Realistic Scene is driving the sun, angle the baseline sun low across the road
    if (!materialBank.featureFlags.eveningSky && !materialBank.featureFlags.realistic) {
      sun.position.copy(sun.target.position).addScaledVector(STANDALONE_LONG_SUN_DIR, 135);
      materialBank.updateSunUniforms(STANDALONE_LONG_SUN_DIR, sun.color);
    }

    setAllShadowFlags(ctx, true);
    materialBank.setFeature('pcssShadows', true);
  },

  disable(ctx) {
    const { renderer, lighting, materialBank } = ctx;
    const sun = lighting.mainLight;

    materialBank.setFeature('pcssShadows', false);

    if (materialBank.featureFlags.realistic) {
      // Hand shadows cleanly back to Realistic Scene's standard PCFShadowMap
      renderer.shadowMap.enabled = true;
      setShadowMapTypeSafe(renderer, sun, THREE.PCFShadowMap);
      sun.shadow.mapSize.set(1024, 1024);
      if (sun.shadow.map) {
        sun.shadow.map.dispose();
        sun.shadow.map = null;
      }
      const d = 48;
      sun.shadow.camera.left = -d;
      sun.shadow.camera.right = d;
      sun.shadow.camera.top = d;
      sun.shadow.camera.bottom = -d;
      sun.shadow.camera.updateProjectionMatrix();
    } else {
      // No other shadow technique active: disable shadows cleanly
      setAllShadowFlags(ctx, false);
      setShadowMapTypeSafe(renderer, sun, THREE.PCFShadowMap);
      renderer.shadowMap.enabled = false;
      sun.castShadow = false;
      if (!materialBank.featureFlags.eveningSky) {
        sun.target.position.set(0, 0, 0);
        sun.target.updateMatrixWorld();
        lighting.resetToBaseline(renderer);
        materialBank.updateSunUniforms(sun.position, sun.color);
      }
    }
  },

  update(ctx) {
    const { renderer, lighting, car, materialBank } = ctx;
    const sun = lighting.mainLight;

    // Ensure BasicShadowMap and wide frustum stay intact even if Realistic Scene toggles on afterward
    if (!renderer.shadowMap.enabled) {
      renderer.shadowMap.enabled = true;
    }
    if (renderer.shadowMap.type !== THREE.BasicShadowMap) {
      setShadowMapTypeSafe(renderer, sun, THREE.BasicShadowMap);
    }
    if (!sun.castShadow || sun.shadow.camera.right !== 64) {
      configureLongShadowFrustum(sun, car.state.pos);
    }

    // Track car cleanly when running standalone without Evening Sky / Realistic Scene
    if (!materialBank.featureFlags.eveningSky && !materialBank.featureFlags.realistic) {
      const snap = 2.0;
      const sx = Math.round(car.state.pos.x / snap) * snap;
      const sy = Math.round(car.state.pos.y / snap) * snap;
      const sz = Math.round(car.state.pos.z / snap) * snap;
      sun.target.position.set(sx, sy, sz);
      sun.position.set(
        sx + STANDALONE_LONG_SUN_DIR.x * 135,
        sy + STANDALONE_LONG_SUN_DIR.y * 135,
        sz + STANDALONE_LONG_SUN_DIR.z * 135
      );
      sun.target.updateMatrixWorld();
    }
  },
};
