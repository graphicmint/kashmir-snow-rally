/**
 * Snow Fine Grain technique:
 * Adds world-space triplanar fine crystalline snow-grain normal perturbation
 * plus grazing low-light micro-crystal sparkles across all snow surfaces
 * (terrain, plowed banks, hut roofs, road snow drifts, and snow patches).
 */
export const snowFineGrainTechnique = {
  id: 'snow-fine-grain',
  name: 'Snow Fine Grain',
  description: 'Adds fine granular snow micro-normals and low-light ice crystal glints across all snow surfaces.',
  defaultEnabled: true,

  enable(ctx) {
    ctx.materialBank.setRenderer(ctx.renderer);
    // Sync sun direction & color so grazing snow grain always tracks the active light
    const light = ctx.lighting.mainLight;
    ctx.materialBank.updateSunUniforms(light.position, light.color);
    ctx.materialBank.setFeature('snowGrain', true);
  },

  disable(ctx) {
    ctx.materialBank.setFeature('snowGrain', false);
  },

  update(ctx) {
    const light = ctx.lighting.mainLight;
    // Track actual light-to-target vector (accounts for dynamic shadow-following sun in Realistic mode)
    const dir = light.position.clone().sub(light.target.position);
    ctx.materialBank.updateSunUniforms(dir, light.color);
  },
};
