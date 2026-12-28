import * as THREE from 'three';

export const BASELINE_SKY_COLOR = 0x9cb8cf;

/**
 * Baseline lighting setup: strictly ONE simple directional light,
 * no shadows, no ambient/hemisphere fill, no fog, plain flat sky color.
 */
export function createBaselineLighting(scene) {
  scene.background = new THREE.Color(BASELINE_SKY_COLOR);
  scene.fog = null;

  const mainLight = new THREE.DirectionalLight(0xffffff, 2.0);
  mainLight.name = 'baseline-main-light';
  mainLight.position.set(42, 128, 92);
  mainLight.castShadow = false;
  scene.add(mainLight);

  function resetToBaseline(renderer) {
    scene.background = new THREE.Color(BASELINE_SKY_COLOR);
    scene.fog = null;
    mainLight.visible = true;
    mainLight.color.setHex(0xffffff);
    mainLight.intensity = 2.0;
    mainLight.position.set(42, 128, 92);
    mainLight.castShadow = false;

    if (renderer) {
      renderer.shadowMap.enabled = false;
      renderer.toneMapping = THREE.NoToneMapping;
      renderer.toneMappingExposure = 1.0;
    }
  }

  return {
    mainLight,
    resetToBaseline,
  };
}
