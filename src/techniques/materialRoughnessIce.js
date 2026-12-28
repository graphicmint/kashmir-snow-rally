/**
 * Material Roughness & Ice technique:
 * Sets physically distinct roughness per material:
 *   - Ice / glazed icy patches: ~0.20 roughness, catching the winter sky via Schlick Fresnel
 *   - Loose snow (drifts, banks, roofs, snow patches): 0.90 matte, zero sky reflection
 *   - Rubber (tires, mudflaps, bumpers, rubber trim): 0.95 dead-matte, zero sky reflection
 * Ensures ONLY the icy patches catch the sky.
 */
export const materialRoughnessIceTechnique = {
  id: 'material-roughness-ice',
  name: 'Material Roughness & Ice',
  description: 'Sets ice to ~0.2, loose snow to 0.9, and rubber to 0.95; only glazed icy patches catch the sky.',
  defaultEnabled: true,

  enable(ctx) {
    const light = ctx.lighting.mainLight;
    const dir = light.position.clone().sub(light.target.position);
    ctx.materialBank.updateSunUniforms(dir, light.color);
    ctx.materialBank.setFeature('materialRoughness', true);
  },

  disable(ctx) {
    ctx.materialBank.setFeature('materialRoughness', false);
  },

  update(ctx) {
    const light = ctx.lighting.mainLight;
    const dir = light.position.clone().sub(light.target.position);
    ctx.materialBank.updateSunUniforms(dir, light.color);
  },
};
