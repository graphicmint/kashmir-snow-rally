import { layeredNoiseSnowTechnique } from './layeredNoiseSnow.js';
import { tyreTreadNormalsTechnique } from './tyreTreadNormals.js';
import { snowFineGrainTechnique } from './snowFineGrain.js';
import { realisticSceneTechnique } from './realisticScene.js';
import { materialRoughnessIceTechnique } from './materialRoughnessIce.js';
import { contactAOTechnique } from './contactAO.js';
import { eveningSkyTechnique } from './eveningSky.js';
import { pcssSoftShadowsTechnique } from './pcssSoftShadows.js';
import { snowSubsurfaceTechnique } from './snowSubsurface.js';
import { wheelSnowPlumesTechnique } from './wheelSnowPlumes.js';
import { volumetricHazeBeamsTechnique } from './volumetricHazeBeams.js';
import { motionBlurTechnique } from './motionBlur.js';
import { pbrProUpgradeTechnique } from './pbrProUpgrade.js';
import { filmicFinishTechnique } from './filmicFinish.js';

/**
 * Ordered list of toggleable rendering / scene techniques.
 * Every technique requested by the user is registered here as an independent switch.
 */
export const TECHNIQUE_DEFINITIONS = [
  layeredNoiseSnowTechnique,
  tyreTreadNormalsTechnique,
  snowFineGrainTechnique,
  realisticSceneTechnique,
  materialRoughnessIceTechnique,
  contactAOTechnique,
  eveningSkyTechnique,
  pcssSoftShadowsTechnique,
  snowSubsurfaceTechnique,
  wheelSnowPlumesTechnique,
  volumetricHazeBeamsTechnique,
  motionBlurTechnique,
  pbrProUpgradeTechnique,
  filmicFinishTechnique,
];
