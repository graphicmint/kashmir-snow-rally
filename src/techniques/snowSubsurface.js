/**
 * Snow Subsurface Glow technique:
 * - Sunlight passes through the thin sculpted tops of the snow banks so they glow warm pink from inside.
 * - Wrapped diffuse subsurface scatter lets light wrap smoothly past the shadow edge / terminator.
 */
export const snowSubsurfaceTechnique = {
  id: 'snow-subsurface',
  name: 'Snow Subsurface Glow',
  description: 'Backlit warm-pink internal glow through thin snow bank tops with soft light wrapping past shadow edges.',
  defaultEnabled: true,

  enable(ctx) {
    const light = ctx.lighting.mainLight;
    const dir = light.position.clone().sub(light.target.position);
    ctx.materialBank.updateSunUniforms(dir, light.color);
    ctx.materialBank.setFeature('snowSubsurface', true);
  },

  disable(ctx) {
    ctx.materialBank.setFeature('snowSubsurface', false);
  },

  update(ctx) {
    const light = ctx.lighting.mainLight;
    const dir = light.position.clone().sub(light.target.position);
    ctx.materialBank.updateSunUniforms(dir, light.color);
  },
};
