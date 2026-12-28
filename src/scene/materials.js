import * as THREE from 'three';
import {
  createLayeredNoiseTexture,
  createSnowGrainNormalMap,
  createWoodPlankMaps,
  createStoneSlateMaps,
  createRoadSurfaceMaps,
} from '../utils/proceduralTextures.js';
import {
  createMetallicFlakeBumpMap,
  createCarMudSplatterMap,
  createOffroadTireMaps,
  createMountainRoadPBRMaps,
  createSnowBankPBRMaps,
  createDeodarNeedleMaps,
  createCedarBarkMaps,
  createDhajjiTimberMaps,
  createCorrugatedRoofMaps,
  createLatticeWindowMaps,
  createAlpineRockMaps,
} from '../utils/pbrCanvasTextures.js';
import { patchShaderWithPCSS } from '../utils/pcssShader.js';

const BASE_COLORS = {
  road: 0x5e6974,
  roadShoulder: 0x95a4b2,
  roadCenter: 0x7d8a96,
  snowBank: 0xdde7f0,
  snowTerrain: 0xcbd8e4,
  snowTerrainNoisy: 0xffffff,
  snowBankNoisy: 0xffffff,
  snowRoof: 0xe8f0f7,

  deodarTrunk: 0x4b3626,
  deodarFoliageDark: 0x1f3e2e,
  deodarFoliageMid: 0x2a513b,
  deodarSnow: 0xdbe6f0,

  hutWoodWall: 0x735035,
  hutWoodDark: 0x47301e,
  hutWoodTrim: 0x8c6645,
  hutStone: 0x636970,
  hutRoof: 0x404954,
  hutWindow: 0x27333e,
  hutDoor: 0x573b24,

  peakVertex: 0xffffff,

  carBody: 0x12151b,
  carRoof: 0x0f1218,
  carChrome: 0xdde5ee,
  carTrim: 0x20242a,
  carGlass: 0x263442,
  carTire: 0x181a1e,
  carRim: 0xb4bec8,
  carHeadlight: 0xf0f5ff,
  carFoglight: 0xd99e28,
  carTaillight: 0xc21e24,
  carNumberPlate: 0xede9df,
  carGearOlive: 0x586944,
  carGearOchre: 0xba842b,
};

const VERTEX_COLOR_ROLES = new Set(['peakVertex', 'snowTerrainNoisy', 'snowBankNoisy']);
const SMOOTH_NOISY_ROLES = new Set(['snowTerrainNoisy', 'snowBankNoisy']);

const FULL_SNOW_ROLES = new Set([
  'snowBank',
  'snowTerrain',
  'snowTerrainNoisy',
  'snowBankNoisy',
  'snowRoof',
  'deodarSnow',
  'roadShoulder',
]);

const ROAD_ROLES = new Set(['road', 'roadCenter']);
const CAR_BODY_ROLES = new Set([
  'carBody',
  'carRoof',
  'carTrim',
  'carGlass',
  'carNumberPlate',
  'carGearOlive',
  'carGearOchre',
]);
const CAR_WHEEL_ROLES = new Set(['carTire', 'carRim']);
const RUBBER_ROLES = new Set(['carTire', 'carTrim']);
const DEODAR_FOLIAGE_ROLES = new Set(['deodarFoliageDark', 'deodarFoliageMid']);
const WOOD_ROLES = new Set(['hutWoodWall', 'hutWoodDark', 'hutWoodTrim', 'hutDoor']);

/**
 * Trig-free fast 3D hash + 3D layered noise texture lookup + analytic winter sky lookup.
 */
const GLSL_FAST_HELPERS = /* glsl */ `
float fastHash3(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}

vec3 fastHash33(vec3 p3) {
  p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yxz + 33.33);
  return fract((p3.xxy + p3.yxx) * p3.zyx);
}

vec3 sampleLayeredNoise3D(sampler2D tex, vec3 p, float scale) {
  vec2 uvA = p.xz * scale + vec2(p.y * scale * 0.43, -p.y * scale * 0.29);
  vec2 uvB = p.xy * (scale * 1.47) + vec2(p.z * scale * 0.51 + 0.37, -p.z * scale * 0.33 + 0.19);
  return texture2D(tex, uvA).rgb * 0.62 + texture2D(tex, uvB).rgb * 0.38;
}

vec3 evalKashmirSky(vec3 dir, vec3 sunDir, float realisticSky, float eveningSky) {
  vec3 d = normalize(dir);
  vec3 s = normalize(sunDir);
  float h = clamp(d.y, 0.0, 1.0);
  if (eveningSky > 0.5) {
    vec3 zenithBlue  = vec3(0.09, 0.21, 0.50);
    vec3 midBlue     = vec3(0.25, 0.44, 0.75);
    vec3 coolHoriz   = vec3(0.62, 0.60, 0.78);
    vec3 warmHoriz   = vec3(0.98, 0.58, 0.45);
    float sunAz = pow(max(dot(normalize(vec3(d.x, 0.0, d.z)), normalize(vec3(s.x, 0.0, s.z))), 0.0), 1.6);
    vec3 horiz = mix(coolHoriz, warmHoriz, sunAz * 0.85 + 0.15);
    vec3 col = mix(horiz, midBlue, smoothstep(0.0, 0.28, h));
    col = mix(col, zenithBlue, smoothstep(0.22, 0.82, h));
    // Pink cloud reflection band across mid-low sky
    float pinkBand = smoothstep(0.04, 0.18, h) * (1.0 - smoothstep(0.26, 0.56, h));
    float cloudWave = 0.5 + 0.5 * sin(d.x * 7.5 + d.z * 5.2) * cos(d.x * 4.1 - d.z * 6.8);
    col = mix(col, vec3(0.98, 0.60, 0.68), pinkBand * cloudWave * 0.62);
    float sunDot = max(dot(d, s), 0.0);
    col += vec3(1.0, 0.64, 0.38) * pow(sunDot, 7.0) * 0.55;
    col += vec3(1.0, 0.88, 0.68) * pow(sunDot, 48.0) * 1.15;
    return col;
  }
  if (realisticSky < 0.5) {
    return mix(vec3(0.70, 0.80, 0.88), vec3(0.54, 0.67, 0.78), smoothstep(0.0, 0.6, h));
  }
  vec3 zenithCol  = vec3(0.14, 0.34, 0.64);
  vec3 midSkyCol  = vec3(0.46, 0.68, 0.88);
  vec3 horizonCol = vec3(0.84, 0.91, 0.97);
  vec3 col = mix(horizonCol, midSkyCol, smoothstep(0.0, 0.26, h));
  col = mix(col, zenithCol, smoothstep(0.24, 0.82, h));
  float sunDot = max(dot(d, s), 0.0);
  col += vec3(1.0, 0.88, 0.70) * pow(sunDot, 10.0) * 0.38;
  col += vec3(1.0, 0.96, 0.86) * pow(sunDot, 64.0) * 0.95;
  return col;
}
`;

/**
 * Fast texture-backed layered noise GLSL snippets (same fBm + ridged fBm basis at 30x speed).
 */
const SNOW_COLOR_GLSL = /* glsl */ `
  vec3 ln = sampleLayeredNoise3D( uLayeredNoiseMap, vLnWorldPos, 0.022 );
  float tone = smoothstep( 0.24, 0.78, ln.r * 0.48 + ln.g * 0.34 + ln.b * 0.18 );

  vec3 coolSnow  = vec3( 0.66, 0.77, 0.88 );
  vec3 midSnow   = vec3( 0.86, 0.91, 0.96 );
  vec3 warmCrest = vec3( 0.99, 0.99, 1.00 );

  vec3 snowTint = tone < 0.5
    ? mix( coolSnow, midSnow, tone * 2.0 )
    : mix( midSnow, warmCrest, ( tone - 0.5 ) * 2.0 );

  float cleanSnowKeep = smoothstep( 0.54, 0.76, dot( diffuseColor.rgb, vec3( 0.299, 0.587, 0.114 ) ) );
  diffuseColor.rgb = mix( diffuseColor.rgb * ( 0.88 + tone * 0.22 ), snowTint, 0.58 * cleanSnowKeep );
  lnSnowMask = clamp( 0.25 + 0.75 * cleanSnowKeep, 0.0, 1.0 );
`;

const ROAD_NOISE_GLSL = /* glsl */ `
  vec3 ln = sampleLayeredNoise3D( uLayeredNoiseMap, vLnWorldPos, 0.055 );
  float snowMask = smoothstep( 0.54, 0.75, ln.r * 0.60 + ln.g * 0.26 + ln.b * 0.14 );
  vec3 roadSnow = mix( vec3( 0.74, 0.82, 0.90 ), vec3( 0.94, 0.97, 1.00 ), ln.b );
  diffuseColor.rgb = mix( diffuseColor.rgb * ( 0.90 + ln.r * 0.20 ), roadSnow, snowMask * 0.66 );
  lnSnowMask = snowMask * 0.75;
`;

const ROAD_NOISE_PBR_GLSL = /* glsl */ `
  vec3 ln = sampleLayeredNoise3D( uLayeredNoiseMap, vLnWorldPos, 0.055 );
  float snowMask = smoothstep( 0.58, 0.78, ln.r * 0.60 + ln.g * 0.26 + ln.b * 0.14 );
  vec3 roadSnow = mix( vec3( 0.76, 0.84, 0.92 ), vec3( 0.95, 0.98, 1.00 ), ln.b );
  diffuseColor.rgb = mix( diffuseColor.rgb, roadSnow, snowMask * 0.42 );
  lnSnowMask = snowMask * 0.58;
`;

const PEAK_NOISE_GLSL = /* glsl */ `
  vec3 ln = sampleLayeredNoise3D( uLayeredNoiseMap, vLnWorldPos, 0.008 );
  float lum = dot( diffuseColor.rgb, vec3( 0.299, 0.587, 0.114 ) );
  float isSnow = smoothstep( 0.52, 0.78, lum );
  vec3 variedSnow = mix( vec3( 0.74, 0.83, 0.92 ), vec3( 0.98, 0.99, 1.00 ), smoothstep( 0.25, 0.78, ln.r * 0.6 + ln.g * 0.4 ) );
  diffuseColor.rgb = mix( diffuseColor.rgb * ( 0.92 + ln.r * 0.16 ), variedSnow, isSnow * 0.58 );
  lnSnowMask = isSnow;
`;

function makeCarNoiseGlsl(extraBias = 0.0, strength = 1.0) {
  return /* glsl */ `
    vec3 cp = ( uCarInvMatrix * vec4( vLnWorldPos, 1.0 ) ).xyz;
    vec3 cn = normalize( mat3( uCarInvMatrix ) * vLnWorldNormal );

    vec3 ln = sampleLayeredNoise3D( uLayeredNoiseMap, cp + vec3( 1.2, 0.4, -0.8 ), 0.36 );
    float layered = ln.r * 0.52 + ln.g * 0.32 + ln.b * 0.16;

    float topExposure = smoothstep( 0.35, 0.82, cn.y );
    float topPatch = smoothstep( 0.55 - ${extraBias.toFixed(2)}, 0.67 - ${extraBias.toFixed(2)}, layered + topExposure * 0.14 ) * topExposure;

    float lowZone = smoothstep( 1.12, 0.36, cp.y );
    float rearZone = smoothstep( -1.20, -1.86, cp.z ) * smoothstep( 1.40, 0.52, cp.y );
    float splashZone = clamp( lowZone * 0.74 + rearZone * 0.52, 0.0, 1.0 );
    float splashPatch = smoothstep( 0.56 - ${extraBias.toFixed(2)}, 0.68 - ${extraBias.toFixed(2)}, layered + splashZone * 0.14 ) * smoothstep( 0.14, 0.62, splashZone );

    float snowAmt = clamp( max( topPatch, splashPatch ) * ${strength.toFixed(2)}, 0.0, 0.95 );
    vec3 snowCol = mix( vec3( 0.75, 0.83, 0.91 ), vec3( 0.96, 0.98, 1.00 ), smoothstep( 0.45, 0.82, layered + snowAmt * 0.2 ) );
    diffuseColor.rgb = mix( diffuseColor.rgb, snowCol, snowAmt );
    lnSnowMask = snowAmt;
  `;
}

const TIRE_NOISE_GLSL = /* glsl */ `
  vec3 ln = sampleLayeredNoise3D( uLayeredNoiseMap, vLnLocalPos, 1.15 );
  float layered = ln.r * 0.58 + ln.g * 0.42;
  float snowAmt = smoothstep( 0.52, 0.67, layered ) * 0.88;
  vec3 snowCol = mix( vec3( 0.74, 0.82, 0.90 ), vec3( 0.95, 0.97, 0.99 ), ln.b );
  diffuseColor.rgb = mix( diffuseColor.rgb, snowCol, snowAmt );
  lnSnowMask = snowAmt;
`;

const DEODAR_FOLIAGE_NOISE_GLSL = /* glsl */ `
  vec3 wn = normalize( vLnWorldNormal );
  vec3 ln = sampleLayeredNoise3D( uLayeredNoiseMap, vLnWorldPos, 0.11 );
  float layered = ln.r * 0.48 + ln.g * 0.34 + ln.b * 0.18;

  float upward = smoothstep( 0.15, 0.68, wn.y );
  float patchMask = smoothstep( 0.51, 0.64, layered + upward * 0.14 ) * smoothstep( 0.05, 0.34, wn.y );

  vec3 foliageCol = diffuseColor.rgb * ( 0.86 + ln.r * 0.28 );
  vec3 snowCol = mix( vec3( 0.72, 0.82, 0.91 ), vec3( 0.97, 0.99, 1.00 ), clamp( ln.g * 0.6 + ln.b * 0.4, 0.0, 1.0 ) );
  diffuseColor.rgb = mix( foliageCol, snowCol, patchMask * 0.94 );
  lnSnowMask = patchMask;
`;

const DEODAR_TRUNK_NOISE_GLSL = /* glsl */ `
  vec3 wn = normalize( vLnWorldNormal );
  vec3 ln = sampleLayeredNoise3D( uLayeredNoiseMap, vLnWorldPos, 0.22 );
  float windSide = smoothstep( 0.1, 0.75, dot( wn, normalize( vec3( 0.55, 0.25, 0.78 ) ) ) );
  float patchMask = smoothstep( 0.52, 0.66, ln.r * 0.62 + ln.g * 0.38 + windSide * 0.18 ) * windSide;
  vec3 snowCol = mix( vec3( 0.78, 0.85, 0.92 ), vec3( 0.94, 0.97, 0.99 ), ln.b );
  diffuseColor.rgb = mix( diffuseColor.rgb * ( 0.90 + ln.r * 0.2 ), snowCol, patchMask * 0.85 );
  lnSnowMask = patchMask * 0.85;
`;

/**
 * Material Roughness & Ice patches:
 * - Road icy sheets (melt-refreeze black ice & slick glazed patches): roughness ~0.20, catches the sky.
 * - Snow-bank & shoulder glazed wind-ice patches (scattered pockets): roughness ~0.20, catches the sky.
 * - Loose snow everywhere else: roughness = 0.90, ZERO sky reflection.
 * - Rubber (tires, trim): roughness = 0.95, ZERO sky reflection.
 */
const ROAD_ICE_PATCH_GLSL = /* glsl */ `
  vec3 iceN = sampleLayeredNoise3D( uLayeredNoiseMap, vLnWorldPos + vec3( 8.4, 0.0, -5.2 ), 0.036 );
  vec3 iceDetail = sampleLayeredNoise3D( uLayeredNoiseMap, vLnWorldPos + vec3( -2.1, 0.0, 6.7 ), 0.11 );
  float iceField = iceN.r * 0.62 + iceN.g * 0.24 + iceDetail.b * 0.14;
  // Crisp sheets of glazed black-ice on packed mountain road (suppressed where loose snow covers road)
  float rawIce = smoothstep( 0.51, 0.62, iceField );
  lnIceMask = rawIce * ( 1.0 - smoothstep( 0.28, 0.60, lnSnowMask ) );
  // Subtle glassy cool blue-slate tint where frozen meltwater forms ice
  vec3 iceTint = vec3( 0.30, 0.38, 0.47 );
  diffuseColor.rgb = mix( diffuseColor.rgb, iceTint, lnIceMask * 0.52 );
`;

const SNOW_ICE_PATCH_GLSL = /* glsl */ `
  vec3 wnI = normalize( vLnWorldNormal );
  vec3 iceN = sampleLayeredNoise3D( uLayeredNoiseMap, vLnWorldPos + vec3( 14.2, 1.1, -9.6 ), 0.032 );
  vec3 iceDet = sampleLayeredNoise3D( uLayeredNoiseMap, vLnWorldPos + vec3( -5.3, 0.4, 3.8 ), 0.095 );
  float iceField = iceN.r * 0.58 + iceN.g * 0.28 + iceDet.b * 0.14;
  // Wind-glazed frozen crust patches on flatter/upward snow shelves (most snow stays loose matte 0.90)
  float slopeOk = smoothstep( 0.42, 0.82, wnI.y );
  lnIceMask = smoothstep( 0.63, 0.72, iceField ) * slopeOk;
  vec3 glazedTint = vec3( 0.68, 0.79, 0.89 );
  diffuseColor.rgb = mix( diffuseColor.rgb, glazedTint, lnIceMask * 0.36 );
`;

const SHOULDER_ICE_PATCH_GLSL = /* glsl */ `
  vec3 iceN = sampleLayeredNoise3D( uLayeredNoiseMap, vLnWorldPos + vec3( 6.1, 0.0, 11.4 ), 0.044 );
  lnIceMask = smoothstep( 0.53, 0.64, iceN.r * 0.65 + iceN.g * 0.35 );
  vec3 glazedTint = vec3( 0.52, 0.63, 0.74 );
  diffuseColor.rgb = mix( diffuseColor.rgb, glazedTint, lnIceMask * 0.45 );
`;

/**
 * Analytic Schlick-Fresnel sky reflection applied STRICTLY to icy patches (lnIceMask > 0).
 * Loose snow (0.9) and rubber (0.95) have lnIceMask = 0 so they never catch the sky.
 */
const ICE_SKY_CATCH_GLSL = /* glsl */ `
  if ( lnIceMask > 0.01 ) {
    vec3 wpI = vLnWorldPos;
    vec3 wnI = normalize( vLnWorldNormal );
    // Slight subtle frozen-surface ripple so reflected sky shimmers realistically across ice sheets
    vec3 rippleN = sampleLayeredNoise3D( uLayeredNoiseMap, wpI, 0.32 ) * 2.0 - 1.0;
    vec3 iceN = normalize( wnI + vec3( rippleN.x, 0.0, rippleN.y ) * 0.055 );

    vec3 V = normalize( cameraPosition - wpI );
    float ndotv = max( dot( iceN, V ), 0.0 );
    // Physical water-ice Fresnel (IOR 1.31 -> F0 ~ 0.02, strong sky reflection at grazing chase-cam angles)
    float fresnel = 0.04 + 0.92 * pow( 1.0 - ndotv, 3.2 );
    vec3 R = reflect( -V, iceN );
    R.y = max( R.y, 0.02 );

    vec3 skyCol = evalKashmirSky( R, uSunDir, uRealisticSky, uEveningSky );
    // Crisp sun specular highlight on roughness ~0.2 ice
    vec3 L = normalize( uSunDir );
    vec3 H = normalize( L + V );
    float iceSpec = pow( max( dot( iceN, H ), 0.0 ), 42.0 ) * smoothstep( 0.0, 0.2, dot( iceN, L ) );

    float catchAmt = lnIceMask * clamp( fresnel * 0.92, 0.0, 0.88 );
    outgoingLight = mix( outgoingLight, skyCol, catchAmt ) + uSunColor * ( iceSpec * 0.55 * lnIceMask );
  }
`;

/**
 * Translucent snow subsurface scattering (SSS) & wrapped diffuse lighting:
 * - Sunlight transmits through thin snow bank crests so they glow warm pink from inside.
 * - Wrapped diffuse bleeds warm rose-blush light slightly past geometric shadow terminators.
 */
const SNOW_SSS_GLSL = /* glsl */ `
  float sssSnowAmt = lnSnowMask * ( 1.0 - lnIceMask * 0.78 );
  if ( sssSnowAmt > 0.05 ) {
    vec3 wpT = vLnWorldPos;
    vec3 wnT = normalize( vLnWorldNormal );
    vec3 L = normalize( uSunDir );
    vec3 V = normalize( cameraPosition - wpT );
    float rawNdotL = dot( wnT, L );

    // 1. Wrapped diffuse: lets sunlight wrap smoothly past the shadow edge / terminator
    float wrap = 0.46;
    float wrappedNdotL = clamp( ( rawNdotL + wrap ) / ( 1.0 + wrap ), 0.0, 1.0 );
    float wrapExtra = max( 0.0, wrappedNdotL - max( rawNdotL, 0.0 ) );
    float terminatorBell = smoothstep( -0.50, -0.04, rawNdotL ) * ( 1.0 - smoothstep( 0.06, 0.44, rawNdotL ) );
    float wrapStrength = wrapExtra * 0.68 + terminatorBell * 0.22;

    // 2. Backlit internal transmission through the thin sculpted tops of the snow banks
    float thin = clamp( vSnowThinness, 0.0, 1.0 );
    float noiseMod = 0.72 + 0.48 * sampleLayeredNoise3D( uLayeredNoiseMap, wpT, 0.075 ).g;
    float effectiveThin = clamp( thin * noiseMod, 0.0, 1.0 );

    vec3 bentLight = normalize( L + wnT * 0.46 );
    float backTrans = pow( clamp( dot( V, -bentLight ), 0.0, 1.0 ), 2.1 );
    float rimGlow = pow( 1.0 - max( dot( wnT, V ), 0.0 ), 1.55 );
    float crestTrans = effectiveThin * effectiveThin * (
      backTrans * 0.92 +
      rimGlow * 0.44 +
      smoothstep( -0.40, 0.50, rawNdotL ) * 0.36
    );

    // Rich warm pink internal scatter (rosy coral deeper inside -> luminous warm pink-peach at thin tips)
    vec3 deepRose  = vec3( 1.00, 0.42, 0.56 );
    vec3 warmPink  = vec3( 1.00, 0.68, 0.66 );
    vec3 sunFactor = 0.58 + 0.52 * uSunColor;
    vec3 sssCol  = mix( deepRose, warmPink, smoothstep( 0.32, 0.94, effectiveThin ) ) * sunFactor;
    vec3 wrapCol = mix( vec3( 1.00, 0.54, 0.64 ), warmPink, 0.48 ) * sunFactor;

    outgoingLight += (
      sssCol * ( crestTrans * 0.74 ) +
      wrapCol * ( wrapStrength * ( 0.24 + 0.34 * effectiveThin ) )
    ) * sssSnowAmt;
  }
`;

/**
 * Analytical height-stratified cold ground haze:
 * Dense mist hugs the cold road and valley floor (0..6m above road elevation)
 * and clears rapidly higher up on deodar crowns and towering snow peaks.
 */
const GROUND_HAZE_GLSL = /* glsl */ `
  {
    vec3 viewVecH = vLnWorldPos - cameraPosition;
    float distH = length( viewVecH );
    vec3 rayDirH = viewVecH / max( distH, 0.0001 );

    float h0 = max( cameraPosition.y - uHazeBaseY, 0.0 );
    float h1 = max( vLnWorldPos.y - uHazeBaseY, 0.0 );
    float kH = 0.165;
    float dh = h1 - h0;
    float opticalDepth;
    if ( abs( dh ) < 0.02 ) {
      opticalDepth = distH * exp( -kH * h0 );
    } else {
      opticalDepth = distH * ( exp( -kH * h0 ) - exp( -kH * h1 ) ) / ( kH * dh );
    }

    float mistWisp = 0.80 + 0.40 * sampleLayeredNoise3D(
      uLayeredNoiseMap,
      vLnWorldPos + vec3( uHazeTime * 0.55, 0.0, -uHazeTime * 0.25 ),
      0.026
    ).r;

    float nearRamp = smoothstep( 5.5, 22.0, distH );
    float groundFogAmt = clamp( ( 1.0 - exp( -opticalDepth * 0.022 * mistWisp ) ) * nearRamp, 0.0, 0.78 );

    float sunAlign = max( dot( rayDirH, normalize( uSunDir ) ), 0.0 );
    float miePhase = pow( sunAlign, 4.2 );

    vec3 coolHaze;
    vec3 warmHaze;
    if ( uEveningSky > 0.5 ) {
      coolHaze = vec3( 0.40, 0.48, 0.70 );
      warmHaze = vec3( 0.96, 0.65, 0.56 );
    } else if ( uRealisticSky > 0.5 ) {
      coolHaze = vec3( 0.74, 0.82, 0.90 );
      warmHaze = vec3( 0.98, 0.90, 0.78 );
    } else {
      coolHaze = vec3( 0.68, 0.76, 0.84 );
      warmHaze = vec3( 0.90, 0.92, 0.95 );
    }

    vec3 hazeCol = mix( coolHaze, warmHaze, miePhase * 0.74 );
    outgoingLight = mix( outgoingLight, hazeCol, groundFogAmt );
  }
`;

/**
 * Fast 2-tap world-space fine granular snow normal perturbation (suppressed on smooth 0.2 icy patches!).
 */
const SNOW_GRAIN_NORMAL_GLSL = /* glsl */ `
  float looseSnowAmt = lnSnowMask * ( 1.0 - lnIceMask );
  if ( looseSnowAmt > 0.05 ) {
    vec3 wpG = vLnWorldPos;
    vec3 wnG = normalize( vLnWorldNormal );
    vec2 gUv1 = wpG.xz * 0.58 + vec2( wpG.y * 0.38, -wpG.y * 0.27 );
    vec2 gUv2 = gUv1 * 2.65 + vec2( 0.37, 0.61 );

    vec2 g1 = texture2D( uSnowGrainMap, gUv1 ).xy * 2.0 - 1.0;
    vec2 g2 = texture2D( uSnowGrainMap, gUv2 ).xy * 2.0 - 1.0;

    float camDist = length( cameraPosition - wpG );
    float distFade = smoothstep( 125.0, 6.0, camDist );
    vec2 grainXY = ( g1 * 0.68 + g2 * 0.54 ) * ( 0.56 * looseSnowAmt * distFade );

    vec3 tAxis = normalize( abs( wnG.y ) < 0.92 ? cross( vec3( 0.0, 1.0, 0.0 ), wnG ) : vec3( 1.0, 0.0, 0.0 ) );
    vec3 bAxis = cross( wnG, tAxis );
    vec3 viewPerturb = mat3( viewMatrix ) * ( tAxis * grainXY.x + bAxis * grainXY.y );
    normal = normalize( normal + viewPerturb );
  }
`;

/**
 * Fast trig-free low-light granular sheen + ice-crystal micro-glint sparkle on loose snow.
 */
const SNOW_GRAIN_SPARKLE_GLSL = /* glsl */ `
  float looseSparkleAmt = lnSnowMask * ( 1.0 - lnIceMask );
  if ( looseSparkleAmt > 0.12 ) {
    vec3 wpS = vLnWorldPos;
    vec3 wnS = normalize( vLnWorldNormal );
    vec3 viewVec = cameraPosition - wpS;
    float camDist = length( viewVec );
    if ( camDist < 115.0 ) {
      vec3 V = viewVec / max( camDist, 0.0001 );
      vec3 L = normalize( uSunDir );
      float ndotl = dot( wnS, L );
      if ( ndotl > 0.02 ) {
        vec3 H = normalize( L + V );
        float distAtten = smoothstep( 110.0, 5.0, camDist );
        float lowLightGrazing = smoothstep( 0.02, 0.24, ndotl ) * ( 0.68 + 0.68 * ( 1.0 - smoothstep( 0.32, 0.90, ndotl ) ) );
        float viewGrazing = 0.55 + 0.78 * pow( 1.0 - max( dot( wnS, V ), 0.0 ), 1.4 );

        vec2 gSample = texture2D( uSnowGrainMap, wpS.xz * 1.45 + vec2( wpS.y * 0.35 ) ).xy * 2.0 - 1.0;
        vec3 grainN = normalize( wnS + vec3( gSample.x, 0.0, gSample.y ) * 0.58 );
        float grainSheen = pow( max( dot( grainN, H ), 0.0 ), 14.0 ) * 0.38;

        vec3 cellA = floor( wpS * 16.0 );
        vec3 rndA = fastHash33( cellA ) * 2.0 - 1.0;
        float glintA = pow( max( dot( normalize( wnS + rndA * 0.75 ), H ), 0.0 ), 42.0 ) * step( 0.54, fastHash3( cellA * 1.31 ) );

        vec3 cellB = floor( wpS * 34.0 );
        vec3 rndB = fastHash33( cellB ) * 2.0 - 1.0;
        float glintB = pow( max( dot( normalize( wnS + rndB * 0.86 ), H ), 0.0 ), 50.0 ) * step( 0.60, fastHash3( cellB * 1.73 ) );

        float sparkle = ( grainSheen + glintA * 0.90 + glintB * 1.25 ) * lowLightGrazing * viewGrazing * distAtten * looseSparkleAmt;
        vec3 glintColor = mix( vec3( 0.90, 0.96, 1.0 ), uSunColor, 0.68 );
        outgoingLight += glintColor * sparkle;
      }
    }
  }
`;

const REALISTIC_WOOD_COLOR_GLSL = /* glsl */ `
  vec3 an = abs( vLnLocalNormal );
  vec2 wuv = an.x > 0.5 ? vLnLocalPos.zy : ( an.y > 0.5 ? vLnLocalPos.xz : vLnLocalPos.xy );
  vec3 woodTex = texture2D( uWoodMap, wuv * 0.36 ).rgb;
  diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * ( woodTex * 1.65 ), 0.85 );
`;

const REALISTIC_STONE_COLOR_GLSL = /* glsl */ `
  vec3 an = abs( vLnLocalNormal );
  vec2 suv = an.x > 0.5 ? vLnLocalPos.zy : ( an.y > 0.5 ? vLnLocalPos.xz : vLnLocalPos.xy );
  vec3 stoneTex = texture2D( uStoneMap, suv * 0.38 ).rgb;
  diffuseColor.rgb = mix( diffuseColor.rgb, stoneTex * 1.12, 0.88 );
`;

const REALISTIC_ROAD_COLOR_GLSL = /* glsl */ `
  vec2 ruv = vLnWorldPos.xz * 0.22;
  vec3 roadTex = texture2D( uRoadMap, ruv ).rgb;
  diffuseColor.rgb = mix( diffuseColor.rgb, roadTex * 0.96, 0.78 );
`;

const REALISTIC_ROAD_NORMAL_GLSL = /* glsl */ `
  vec2 rN = texture2D( uRoadNormalMap, vLnWorldPos.xz * 0.22 ).xy * 2.0 - 1.0;
  vec3 rDelta = mat3( viewMatrix ) * vec3( rN.x * 0.32, 0.0, rN.y * 0.32 );
  normal = normalize( normal + rDelta * ( 1.0 - max( lnSnowMask * 0.7, lnIceMask * 0.88 ) ) );
`;

/**
 * PBR Pro 4x4 lower-panel mud, road salt, and slush splatter (lower 30% of doors, wheel arches, bumpers & tailgate).
 */
const CAR_MUD_SPLATTER_GLSL = /* glsl */ `
  vec3 cpMud = ( uCarInvMatrix * vec4( vLnWorldPos, 1.0 ) ).xyz;
  vec3 cnMud = normalize( mat3( uCarInvMatrix ) * vLnWorldNormal );

  vec2 mudUv = abs( cnMud.x ) > 0.5
    ? vec2( cpMud.z * 0.40 + 0.5, cpMud.y * 0.82 )
    : vec2( cpMud.x * 0.54 + 0.5, cpMud.y * 0.82 );
  vec3 mudSample = texture2D( uCarMudMap, mudUv ).rgb;
  vec3 mudFine   = texture2D( uCarMudMap, mudUv * 2.35 + vec2( 0.31, 0.17 ) ).rgb;

  // Lower 30% door/rocker band + wheel arch spray + lower rear bumper apron
  float lowerBand = smoothstep( 0.72, 0.38, cpMud.y );
  float wheelSpray = exp( -pow( ( abs( cpMud.z ) - 1.24 ) / 0.52, 2.0 ) ) * smoothstep( 0.86, 0.42, cpMud.y ) * 0.72;
  float rearSpray = smoothstep( -1.52, -2.06, cpMud.z ) * smoothstep( 0.74, 0.42, cpMud.y ) * 0.68;
  float nonRoof = 1.0 - smoothstep( 0.55, 0.82, cnMud.y );
  float mudZone = clamp( max( lowerBand, max( wheelSpray, rearSpray ) ) * nonRoof, 0.0, 1.0 );

  float cov = clamp( mudSample.r * 0.72 + mudFine.r * 0.42, 0.0, 1.0 );
  float mudAmt = smoothstep( 0.32, 0.68, cov * mudZone + mudZone * 0.20 ) * smoothstep( 0.08, 0.44, mudZone );

  // Dark wet Himalayan road mud -> crusty pale grey road salt & slush
  float saltMix = clamp( mudSample.g * 0.68 + mudFine.g * 0.32, 0.0, 1.0 );
  vec3 wetMud  = vec3( 0.19, 0.13, 0.09 );
  vec3 saltSlush = vec3( 0.62, 0.64, 0.62 );
  vec3 mudCol = mix( wetMud, saltSlush, smoothstep( 0.30, 0.78, saltMix ) );

  diffuseColor.rgb = mix( diffuseColor.rgb, mudCol, mudAmt * 0.90 );
  lnMudMask = clamp( mudAmt * 0.92, 0.0, 1.0 );
`;

/**
 * PBR Pro Deodar Cedar canopy: deep dark-green shadows underneath + frosted white snow resting on top surfaces (vLnWorldNormal.y > 0.4).
 */
const DEODAR_FROST_GLSL = /* glsl */ `
  vec3 wnF = normalize( vLnWorldNormal );
  vec3 lnF = sampleLayeredNoise3D( uLayeredNoiseMap, vLnWorldPos, 0.16 );
  float underShade = mix( 0.46, 1.08, smoothstep( -0.35, 0.48, wnF.y ) );
  diffuseColor.rgb *= underShade;

  float frostMask = smoothstep( 0.44, 0.70, wnF.y + ( lnF.r - 0.5 ) * 0.28 );
  frostMask *= smoothstep( 0.34, 0.68, lnF.g * 0.55 + wnF.y * 0.65 );
  vec3 frostSnow = mix( vec3( 0.78, 0.86, 0.94 ), vec3( 0.98, 0.99, 1.00 ), clamp( lnF.g * 0.6 + lnF.b * 0.4, 0.0, 1.0 ) );
  diffuseColor.rgb = mix( diffuseColor.rgb, frostSnow, frostMask * 0.88 );
  lnSnowMask = max( lnSnowMask, frostMask * 0.88 );
`;

/**
 * PBR Pro Himalayan peaks: tri-planar dark jagged slate rock on steep cliff faces (roughness 0.9)
 * blended into bright smooth alpine snow on flatter ridges & slopes (roughness 0.4).
 */
const PEAK_TRIPLANAR_SLOPE_GLSL = /* glsl */ `
  vec3 wnP = normalize( vLnWorldNormal );
  vec3 bw = pow( abs( wnP ), vec3( 4.0 ) );
  bw /= max( bw.x + bw.y + bw.z, 0.0001 );

  vec3 rX = texture2D( uAlpineRockMap, vLnWorldPos.zy * 0.025 ).rgb;
  vec3 rY = texture2D( uAlpineRockMap, vLnWorldPos.xz * 0.025 ).rgb;
  vec3 rZ = texture2D( uAlpineRockMap, vLnWorldPos.xy * 0.025 ).rgb;
  vec3 slateRock = ( rX * bw.x + rY * bw.y + rZ * bw.z ) * 0.58;

  vec3 lnP = sampleLayeredNoise3D( uLayeredNoiseMap, vLnWorldPos, 0.012 );
  float altFactor = smoothstep( 36.0, 110.0, vLnWorldPos.y + ( lnP.r - 0.5 ) * 26.0 );
  float slopeSnow = smoothstep( 0.50, 0.72, wnP.y + ( lnP.g - 0.5 ) * 0.22 + altFactor * 0.12 );
  float peakSnow = clamp( max( slopeSnow, smoothstep( 0.68, 0.86, wnP.y ) * 0.96 ), 0.0, 1.0 );

  vec3 alpineSnow = mix( vec3( 0.78, 0.86, 0.94 ), vec3( 0.99, 0.99, 1.00 ), smoothstep( 0.22, 0.78, lnP.r * 0.55 + lnP.b * 0.45 ) );
  diffuseColor.rgb = mix( slateRock, alpineSnow, peakSnow );
  lnSnowMask = peakSnow;
`;

/**
 * Composable Material Bank.
 * Keeps untouched plain flat Lambert materials as the exact baseline, and composes
 * Layered Noise Snow + Snow Fine Grain + Realistic PBR + Material Roughness & Ice + PBR Pro
 * in ANY on/off combination.
 */
export function createMaterialBank() {
  const flat = (color, extra = {}) =>
    new THREE.MeshLambertMaterial({
      color,
      flatShading: true,
      ...extra,
    });

  const materials = {};
  for (const [role, hex] of Object.entries(BASE_COLORS)) {
    materials[role] = flat(hex, {
      vertexColors: VERTEX_COLOR_ROLES.has(role),
      flatShading: !SMOOTH_NOISY_ROLES.has(role),
    });
  }

  const trackedMeshes = [];
  const dynamicMeshes = [];

  const featureFlags = {
    layeredNoise: false,
    snowGrain: false,
    realistic: false,
    materialRoughness: false,
    eveningSky: false,
    pcssShadows: false,
    snowSubsurface: false,
    volumetricHaze: false,
    pbrPro: false,
  };

  const sharedUniforms = {
    uCarInvMatrix: { value: new THREE.Matrix4() },
    uSunDir: { value: new THREE.Vector3(42, 128, 92).normalize() },
    uSunColor: { value: new THREE.Color(0xffffff) },
    uRealisticSky: { value: 0.0 },
    uEveningSky: { value: 0.0 },
    uContactAO: { value: 0.0 },
    uHazeBaseY: { value: -0.5 },
    uHazeTime: { value: 0.0 },
  };

  let procTextures = null;
  let pbrTextures = null;
  let rendererRef = null;
  let envMapRef = null;
  let eveningEnvMapRef = null;
  let pbrEnvMapRef = null;
  const variantCache = new Map();

  function ensureProceduralTextures() {
    if (procTextures) return procTextures;
    procTextures = {
      layeredNoiseMap: createLayeredNoiseTexture(rendererRef),
      snowGrainMap: createSnowGrainNormalMap(rendererRef),
      wood: createWoodPlankMaps(rendererRef),
      stone: createStoneSlateMaps(rendererRef),
      road: createRoadSurfaceMaps(rendererRef),
    };
    return procTextures;
  }

  function ensurePbrProTextures() {
    if (pbrTextures) return pbrTextures;
    pbrTextures = {
      metallicFlakeBump: createMetallicFlakeBumpMap(),
      carMudSplatter: createCarMudSplatterMap(),
      offroadTire: createOffroadTireMaps(),
      road: createMountainRoadPBRMaps(rendererRef),
      snowBank: createSnowBankPBRMaps(),
      deodarNeedle: createDeodarNeedleMaps(),
      cedarBark: createCedarBarkMaps(),
      dhajjiTimber: createDhajjiTimberMaps(),
      corrugatedRoof: createCorrugatedRoofMaps(),
      latticeWindow: createLatticeWindowMaps(),
      alpineRock: createAlpineRockMaps(),
    };
    return pbrTextures;
  }

  function registerMesh(mesh, role) {
    mesh.userData.materialRole = role;
    mesh.userData.baseMaterial = mesh.material;
    trackedMeshes.push(mesh);
    return mesh;
  }

  function registerDynamicMesh(mesh, role) {
    mesh.userData.materialRole = role;
    mesh.userData.baseMaterial = materials[role] || mesh.material;
    if (!dynamicMeshes.includes(mesh)) {
      dynamicMeshes.push(mesh);
    }
    mesh.material = resolveMaterial(role);
    return mesh;
  }

  function getActiveEnvMap(role, flags) {
    const { realistic, materialRoughness, eveningSky, pbrPro } = flags;
    const isPaintOrGlass =
      role === 'carBody' ||
      role === 'carRoof' ||
      role === 'carGlass' ||
      role === 'carChrome' ||
      role === 'hutWindow';
    if (pbrPro) {
      if (isPaintOrGlass || role === 'carRim' || ROAD_ROLES.has(role) || role === 'hutRoof') {
        if (eveningSky && eveningEnvMapRef) return eveningEnvMapRef;
        return pbrEnvMapRef || envMapRef || eveningEnvMapRef;
      }
      return null;
    }
    if (eveningSky && isPaintOrGlass) {
      return eveningEnvMapRef;
    }
    if (
      realistic &&
      !materialRoughness &&
      (isPaintOrGlass || role === 'carRim' || ROAD_ROLES.has(role))
    ) {
      return eveningSky ? eveningEnvMapRef : envMapRef;
    }
    return null;
  }

  function buildComposedMaterial(role, flags) {
    const {
      layeredNoise,
      snowGrain,
      realistic,
      materialRoughness,
      eveningSky,
      pcssShadows,
      snowSubsurface,
      volumetricHaze,
      pbrPro,
    } = flags;

    if (
      !layeredNoise &&
      !snowGrain &&
      !realistic &&
      !materialRoughness &&
      !eveningSky &&
      !pcssShadows &&
      !snowSubsurface &&
      !volumetricHaze &&
      !pbrPro
    ) {
      return materials[role];
    }

    const tex = ensureProceduralTextures();
    const pbr = pbrPro ? ensurePbrProTextures() : null;
    const baseHex = BASE_COLORS[role] ?? 0xffffff;
    const isVertexColor = VERTEX_COLOR_ROLES.has(role);
    const isFullSnow = FULL_SNOW_ROLES.has(role);
    const isSnowBank = role === 'snowBank' || role === 'snowBankNoisy';
    const isRoad = ROAD_ROLES.has(role);
    const isCarBody = CAR_BODY_ROLES.has(role);
    const isCarWheel = CAR_WHEEL_ROLES.has(role);
    const isRubber = RUBBER_ROLES.has(role);
    const isDeodarFoliage = DEODAR_FOLIAGE_ROLES.has(role);
    const isWood = WOOD_ROLES.has(role);
    const isStone = role === 'hutStone';
    const isPaintOrGlass =
      role === 'carBody' ||
      role === 'carRoof' ||
      role === 'carGlass' ||
      role === 'carChrome' ||
      role === 'hutWindow';

    const activeEnv = getActiveEnvMap(role, flags);
    const useStandard = pbrPro || realistic || materialRoughness || (eveningSky && isPaintOrGlass);

    let mat;
    if (pbrPro) {
      const pbrBase = {
        color: baseHex,
        vertexColors: isVertexColor,
        flatShading: false,
        envMap: activeEnv,
        envMapIntensity: activeEnv ? 1.0 : 0.0,
        roughness: 0.86,
        metalness: 0.0,
      };

      if (role === 'carBody') {
        // Toyota Urban Cruiser Hyryder — Cave/Midnight Black obsidian metallic clearcoat
        mat = new THREE.MeshPhysicalMaterial({
          ...pbrBase,
          color: 0x05070b,
          metalness: 0.34,
          roughness: 0.14,
          clearcoat: 1.0,
          clearcoatRoughness: 0.06,
          bumpMap: pbr.metallicFlakeBump,
          bumpScale: 0.004,
          envMapIntensity: eveningSky ? 1.35 : 1.2,
        });
      } else if (role === 'carRoof') {
        // Matching obsidian Midnight Black curved roof & spoiler
        mat = new THREE.MeshPhysicalMaterial({
          ...pbrBase,
          color: 0x04060a,
          metalness: 0.30,
          roughness: 0.15,
          clearcoat: 1.0,
          clearcoatRoughness: 0.07,
          bumpMap: pbr.metallicFlakeBump,
          bumpScale: 0.003,
          envMapIntensity: eveningSky ? 1.05 : 0.95,
        });
      } else if (role === 'carChrome') {
        // Mirror-polished chrome for Hyryder front grille bar, rear tailgate strip & Toyota emblems
        mat = new THREE.MeshStandardMaterial({
          ...pbrBase,
          color: 0xf4f8fc,
          metalness: 0.96,
          roughness: 0.06,
          envMapIntensity: eveningSky ? 2.75 : 2.4,
        });
      } else if (role === 'carGlass') {
        // Dark tinted reflective automotive glass & panoramic sunroof
        mat = new THREE.MeshPhysicalMaterial({
          ...pbrBase,
          color: 0x0a131c,
          metalness: 0.12,
          roughness: 0.04,
          clearcoat: 1.0,
          clearcoatRoughness: 0.03,
          reflectivity: 1.0,
          envMapIntensity: eveningSky ? 2.75 : 2.45,
        });
      } else if (role === 'carTire') {
        // Deep knobby winter SUV tire tread bumpMap + roughnessMap
        mat = new THREE.MeshStandardMaterial({
          ...pbrBase,
          color: 0x17191d,
          bumpMap: pbr.offroadTire.bumpMap,
          bumpScale: 0.095,
          roughnessMap: pbr.offroadTire.roughnessMap,
          roughness: 0.95,
          metalness: 0.0,
          envMap: null,
          envMapIntensity: 0.0,
        });
      } else if (role === 'carTrim') {
        mat = new THREE.MeshStandardMaterial({
          ...pbrBase,
          color: 0x1b1e24,
          roughness: 0.92,
          metalness: 0.06,
          envMap: null,
          envMapIntensity: 0.0,
        });
      } else if (role === 'carRim') {
        // Diamond-cut machined silver R17 alloy spokes & brushed silver skid plates
        mat = new THREE.MeshStandardMaterial({
          ...pbrBase,
          color: 0xbcc6d0,
          roughness: 0.24,
          metalness: 0.82,
          envMapIntensity: 1.75,
        });
      } else if (role === 'carHeadlight') {
        mat = new THREE.MeshStandardMaterial({
          ...pbrBase,
          color: 0xf6f9ff,
          emissive: new THREE.Color(0xfff4dc),
          emissiveIntensity: 4.2,
          roughness: 0.12,
          metalness: 0.05,
        });
      } else if (role === 'carFoglight') {
        mat = new THREE.MeshStandardMaterial({
          ...pbrBase,
          color: 0xffca58,
          emissive: new THREE.Color(0xff9f1e),
          emissiveIntensity: 2.6,
          roughness: 0.18,
        });
      } else if (role === 'carTaillight') {
        // Crisp C-shaped glowing ruby LED tail lamp signature
        mat = new THREE.MeshStandardMaterial({
          ...pbrBase,
          color: 0xff1e24,
          emissive: new THREE.Color(0xff141c),
          emissiveIntensity: 3.4,
          roughness: 0.15,
        });
      } else if (isRoad) {
        // Wet/icy Kashmir tarmac (0.35 icy / 0.85 rough asphalt) + worn yellow/white road markings
        mat = new THREE.MeshStandardMaterial({
          ...pbrBase,
          color: 0xffffff,
          map: pbr.road.map,
          roughnessMap: pbr.road.roughnessMap,
          roughness: 1.0,
          bumpMap: pbr.road.bumpMap,
          bumpScale: 0.038,
          metalness: 0.04,
          envMapIntensity: eveningSky ? 1.35 : 1.15,
        });
      } else if (isSnowBank) {
        // Layered roadside snow banks with sheen, ice-blue gradient, sparkle bump & slushy road edge
        mat = new THREE.MeshPhysicalMaterial({
          ...pbrBase,
          color: 0xffffff,
          map: pbr.snowBank.map,
          bumpMap: pbr.snowBank.bumpMap,
          bumpScale: 0.045,
          sheen: 0.6,
          sheenRoughness: 0.4,
          sheenColor: new THREE.Color(0xdaf0ff),
          roughness: materialRoughness ? 0.9 : 0.78,
          metalness: 0.0,
          envMap: null,
          envMapIntensity: 0.0,
        });
      } else if (isFullSnow) {
        // Cohesive physical sheen on terrain, roof snow caps, and shoulders
        mat = new THREE.MeshPhysicalMaterial({
          ...pbrBase,
          color: isVertexColor ? 0xffffff : baseHex,
          bumpMap: pbr.snowBank.bumpMap,
          bumpScale: 0.032,
          sheen: 0.55,
          sheenRoughness: 0.42,
          sheenColor: new THREE.Color(0xd8ecff),
          roughness: materialRoughness ? 0.9 : 0.82,
          metalness: 0.0,
          envMap: null,
          envMapIntensity: 0.0,
        });
      } else if (isDeodarFoliage) {
        mat = new THREE.MeshStandardMaterial({
          ...pbrBase,
          color: role === 'deodarFoliageDark' ? 0xd2e4d8 : 0xeaf6ee,
          map: pbr.deodarNeedle.map,
          bumpMap: pbr.deodarNeedle.bumpMap,
          bumpScale: 0.065,
          roughness: 0.9,
          metalness: 0.0,
          envMap: null,
          envMapIntensity: 0.0,
        });
      } else if (role === 'deodarTrunk') {
        mat = new THREE.MeshStandardMaterial({
          ...pbrBase,
          color: 0xe6dcd2,
          map: pbr.cedarBark.map,
          bumpMap: pbr.cedarBark.bumpMap,
          bumpScale: 0.085,
          roughness: 0.94,
          metalness: 0.0,
          envMap: null,
          envMapIntensity: 0.0,
        });
      } else if (isWood) {
        const woodTint =
          role === 'hutWoodDark'
            ? 0xa48c7a
            : role === 'hutWoodTrim'
              ? 0xffebd6
              : role === 'hutDoor'
                ? 0xc9a98e
                : 0xf4ede6;
        mat = new THREE.MeshStandardMaterial({
          ...pbrBase,
          color: woodTint,
          map: pbr.dhajjiTimber.map,
          bumpMap: pbr.dhajjiTimber.bumpMap,
          bumpScale: 0.05,
          roughness: 0.88,
          metalness: 0.0,
          envMap: null,
          envMapIntensity: 0.0,
        });
      } else if (isStone) {
        mat = new THREE.MeshStandardMaterial({
          ...pbrBase,
          color: 0xe0e0e0,
          map: tex.stone.map,
          bumpMap: tex.stone.bumpMap,
          bumpScale: 0.055,
          roughness: 0.92,
          metalness: 0.0,
          envMap: null,
          envMapIntensity: 0.0,
        });
      } else if (role === 'hutRoof') {
        mat = new THREE.MeshStandardMaterial({
          ...pbrBase,
          color: 0xd0d8e0,
          map: pbr.corrugatedRoof.map,
          bumpMap: pbr.corrugatedRoof.bumpMap,
          bumpScale: 0.048,
          roughness: 0.64,
          metalness: 0.35,
          envMapIntensity: 0.75,
        });
      } else if (role === 'hutWindow') {
        mat = new THREE.MeshStandardMaterial({
          ...pbrBase,
          color: 0xffffff,
          map: pbr.latticeWindow.map,
          emissive: new THREE.Color(0xffaa44),
          emissiveMap: pbr.latticeWindow.emissiveMap,
          emissiveIntensity: 1.5,
          roughness: 0.14,
          metalness: 0.1,
          envMapIntensity: eveningSky ? 1.45 : 1.1,
        });
      } else if (role === 'peakVertex') {
        mat = new THREE.MeshStandardMaterial({
          ...pbrBase,
          color: 0xffffff,
          vertexColors: true,
          roughness: 0.9,
          metalness: 0.0,
          envMap: null,
          envMapIntensity: 0.0,
        });
      } else {
        mat = new THREE.MeshStandardMaterial({
          ...pbrBase,
          roughness: 0.82,
          metalness: 0.0,
          envMap: null,
          envMapIntensity: 0.0,
        });
      }
    } else if (useStandard) {
      const stdOpts = {
        color: baseHex,
        vertexColors: isVertexColor,
        flatShading: realistic
          ? !SMOOTH_NOISY_ROLES.has(role) && !isCarBody && !isRoad && !isFullSnow
          : !SMOOTH_NOISY_ROLES.has(role) && !(eveningSky && isPaintOrGlass),
        envMap: activeEnv,
        envMapIntensity: activeEnv ? 1.0 : 0.0,
        roughness: 0.86,
        metalness: 0.0,
      };

      if (isRubber) {
        mat = new THREE.MeshStandardMaterial({
          ...stdOpts,
          roughness: materialRoughness ? 0.95 : 0.88,
          metalness: 0.0,
          envMap: null,
          envMapIntensity: 0.0,
        });
      } else if (isFullSnow) {
        mat = new THREE.MeshStandardMaterial({
          ...stdOpts,
          flatShading: realistic ? role === 'snowRoof' : !SMOOTH_NOISY_ROLES.has(role),
          roughness: materialRoughness ? 0.9 : 0.82,
          metalness: 0.0,
          envMap: null,
          envMapIntensity: 0.0,
        });
      } else if (isRoad) {
        mat = new THREE.MeshStandardMaterial({
          ...stdOpts,
          flatShading: !realistic,
          roughness: materialRoughness ? 0.88 : 0.62,
          metalness: 0.0,
          envMap: activeEnv,
          envMapIntensity: activeEnv ? 0.85 : 0.0,
        });
      } else if (role === 'carBody') {
        mat = new THREE.MeshStandardMaterial({
          ...stdOpts,
          roughness: eveningSky ? 0.22 : materialRoughness ? 0.58 : 0.24,
          metalness: eveningSky ? 0.24 : realistic && !materialRoughness ? 0.28 : 0.08,
          envMapIntensity: eveningSky ? 1.95 : activeEnv ? 1.4 : 0.0,
        });
      } else if (role === 'carRoof') {
        mat = new THREE.MeshStandardMaterial({
          ...stdOpts,
          roughness: eveningSky ? 0.24 : materialRoughness ? 0.62 : 0.3,
          metalness: eveningSky ? 0.22 : 0.14,
          envMapIntensity: eveningSky ? 1.8 : activeEnv ? 1.25 : 0.0,
        });
      } else if (role === 'carChrome') {
        mat = new THREE.MeshStandardMaterial({
          ...stdOpts,
          color: 0xeef4fa,
          roughness: 0.08,
          metalness: 0.92,
          envMapIntensity: activeEnv ? 2.2 : 0.0,
        });
      } else if (role === 'carGlass') {
        mat = new THREE.MeshStandardMaterial({
          ...stdOpts,
          color: realistic || eveningSky ? 0x162230 : baseHex,
          roughness: eveningSky ? 0.04 : materialRoughness ? 0.42 : 0.06,
          metalness: eveningSky ? 0.32 : realistic && !materialRoughness ? 0.24 : 0.05,
          envMapIntensity: eveningSky ? 2.65 : activeEnv ? 1.9 : 0.0,
        });
      } else if (role === 'carRim') {
        mat = new THREE.MeshStandardMaterial({
          ...stdOpts,
          roughness: materialRoughness ? 0.55 : 0.34,
          metalness: realistic ? 0.65 : 0.15,
          envMapIntensity: activeEnv ? 1.35 : 0.0,
        });
      } else if (role === 'carHeadlight' && (realistic || volumetricHaze)) {
        mat = new THREE.MeshStandardMaterial({
          ...stdOpts,
          color: 0xfff8e2,
          emissive: new THREE.Color(0xffecc0),
          emissiveIntensity: 3.4,
          roughness: 0.25,
        });
      } else if (role === 'carFoglight' && (realistic || volumetricHaze)) {
        mat = new THREE.MeshStandardMaterial({
          ...stdOpts,
          color: 0xffc654,
          emissive: new THREE.Color(0xff9d1a),
          emissiveIntensity: 2.3,
          roughness: 0.25,
        });
      } else if (role === 'carTaillight' && realistic) {
        mat = new THREE.MeshStandardMaterial({
          ...stdOpts,
          color: 0xd92424,
          emissive: new THREE.Color(0xff1e16),
          emissiveIntensity: 2.6,
          roughness: 0.25,
        });
      } else if (role === 'hutWindow') {
        if (realistic) {
          mat = new THREE.MeshStandardMaterial({
            ...stdOpts,
            color: 0xffd28e,
            emissive: new THREE.Color(0xff9b3d),
            emissiveIntensity: 1.95,
            roughness: eveningSky ? 0.12 : 0.3,
            metalness: eveningSky ? 0.15 : 0.0,
            envMapIntensity: eveningSky ? 1.35 : 0.0,
          });
        } else {
          mat = new THREE.MeshStandardMaterial({
            ...stdOpts,
            color: 0x1c2836,
            roughness: 0.08,
            metalness: 0.25,
            envMapIntensity: eveningSky ? 2.1 : 0.0,
          });
        }
      } else if (isDeodarFoliage) {
        mat = new THREE.MeshStandardMaterial({
          ...stdOpts,
          flatShading: true,
          roughness: 0.92,
          metalness: 0.0,
        });
      } else if (role === 'peakVertex') {
        mat = new THREE.MeshStandardMaterial({
          ...stdOpts,
          flatShading: true,
          roughness: materialRoughness ? 0.9 : 0.88,
          metalness: 0.0,
        });
      } else {
        mat = new THREE.MeshStandardMaterial({
          ...stdOpts,
          roughness: isWood ? 0.88 : isStone ? 0.92 : 0.82,
          metalness: 0.0,
        });
      }
    } else {
      mat = new THREE.MeshLambertMaterial({
        color: baseHex,
        vertexColors: isVertexColor,
        flatShading: !SMOOTH_NOISY_ROLES.has(role),
      });
    }

    let colorPatch = '';
    let normalPatch = '';
    let sparklePatch = '';
    let roughnessPatch = '';
    let physicalPatch = '';
    let iceSkyPatch = '';
    let sssPatch = '';
    let groundHazePatch = '';
    let needsHelpers = false;
    let usesThinnessAttr = false;
    let baseThinnessVal = 0.0;
    const extraUniforms = {};

    if (isFullSnow) {
      colorPatch += 'lnSnowMask = 1.0;\n';
    } else if (role === 'peakVertex' && !pbrPro) {
      colorPatch += 'lnSnowMask = smoothstep( 0.55, 0.78, dot( diffuseColor.rgb, vec3( 0.299, 0.587, 0.114 ) ) );\n';
    }

    // 0. PBR Pro specialized procedural shaders (car mud/salt splatter, deodar frost, Himalayan tri-planar slope peaks)
    if (pbrPro) {
      if (role === 'carBody' || role === 'carTrim') {
        extraUniforms.uCarInvMatrix = sharedUniforms.uCarInvMatrix;
        extraUniforms.uCarMudMap = { value: pbr.carMudSplatter };
        colorPatch += CAR_MUD_SPLATTER_GLSL;
        roughnessPatch += 'roughnessFactor = mix( roughnessFactor, 0.90, lnMudMask );\n';
        if (mat.isMeshPhysicalMaterial) {
          physicalPatch += /* glsl */ `
            float coatBlock = clamp( max( lnMudMask, lnSnowMask ), 0.0, 1.0 );
            #ifdef USE_CLEARCOAT
              material.clearcoat *= ( 1.0 - coatBlock * 0.96 );
              material.clearcoatRoughness = mix( material.clearcoatRoughness, 0.88, coatBlock );
            #endif
            material.metalness *= ( 1.0 - coatBlock * 0.92 );
          `;
        }
      } else if (isDeodarFoliage) {
        needsHelpers = true;
        extraUniforms.uLayeredNoiseMap = { value: tex.layeredNoiseMap };
        colorPatch += DEODAR_FROST_GLSL;
      } else if (role === 'peakVertex') {
        needsHelpers = true;
        extraUniforms.uLayeredNoiseMap = { value: tex.layeredNoiseMap };
        extraUniforms.uAlpineRockMap = { value: pbr.alpineRock.map };
        colorPatch += PEAK_TRIPLANAR_SLOPE_GLSL;
        roughnessPatch += 'roughnessFactor = mix( 0.90, 0.40, lnSnowMask );\n';
      }
    }

    // 1. Realistic procedural wood/stone/road surface textures (yield to PBR Pro canvas maps when pbrPro is ON)
    if (realistic && !pbrPro) {
      if (isWood) {
        extraUniforms.uWoodMap = { value: tex.wood.map };
        colorPatch += REALISTIC_WOOD_COLOR_GLSL;
      } else if (isStone) {
        extraUniforms.uStoneMap = { value: tex.stone.map };
        colorPatch += REALISTIC_STONE_COLOR_GLSL;
      } else if (isRoad) {
        extraUniforms.uRoadMap = { value: tex.road.map };
        extraUniforms.uRoadNormalMap = { value: tex.road.normalMap };
        colorPatch += REALISTIC_ROAD_COLOR_GLSL;
        normalPatch += REALISTIC_ROAD_NORMAL_GLSL;
      }
    }

    // 2. Layered Noise Snow patches & varied snow colour
    if (layeredNoise) {
      if (isFullSnow) {
        needsHelpers = true;
        extraUniforms.uLayeredNoiseMap = { value: tex.layeredNoiseMap };
        colorPatch += SNOW_COLOR_GLSL;
      } else if (isRoad) {
        needsHelpers = true;
        extraUniforms.uLayeredNoiseMap = { value: tex.layeredNoiseMap };
        colorPatch += pbrPro ? ROAD_NOISE_PBR_GLSL : ROAD_NOISE_GLSL;
      } else if (role === 'peakVertex' && !pbrPro) {
        needsHelpers = true;
        extraUniforms.uLayeredNoiseMap = { value: tex.layeredNoiseMap };
        colorPatch += PEAK_NOISE_GLSL;
      } else if (isCarBody) {
        needsHelpers = true;
        extraUniforms.uLayeredNoiseMap = { value: tex.layeredNoiseMap };
        extraUniforms.uCarInvMatrix = sharedUniforms.uCarInvMatrix;
        const biasMap = {
          carBody: [pbrPro ? -0.09 : -0.04, pbrPro ? 0.28 : 0.65],
          carRoof: [pbrPro ? -0.12 : -0.04, pbrPro ? 0.22 : 0.68],
          carTrim: [0.0, 0.65],
          carGlass: [-0.14, pbrPro ? 0.16 : 0.45],
          carNumberPlate: [-0.12, 0.22],
          carGearOlive: [0.05, 1.0],
          carGearOchre: [0.04, 1.0],
        };
        const [bias, str] = biasMap[role] || [0.0, 1.0];
        colorPatch += makeCarNoiseGlsl(bias, str);
        if (useStandard) {
          roughnessPatch += 'roughnessFactor = mix( roughnessFactor, 0.90, lnSnowMask );\n';
        }
      } else if (isCarWheel) {
        needsHelpers = true;
        extraUniforms.uLayeredNoiseMap = { value: tex.layeredNoiseMap };
        colorPatch += TIRE_NOISE_GLSL;
        if (useStandard) {
          roughnessPatch += 'roughnessFactor = mix( roughnessFactor, 0.90, lnSnowMask );\n';
        }
      } else if (isDeodarFoliage && !pbrPro) {
        needsHelpers = true;
        extraUniforms.uLayeredNoiseMap = { value: tex.layeredNoiseMap };
        colorPatch += DEODAR_FOLIAGE_NOISE_GLSL;
      } else if (role === 'deodarTrunk') {
        needsHelpers = true;
        extraUniforms.uLayeredNoiseMap = { value: tex.layeredNoiseMap };
        colorPatch += DEODAR_TRUNK_NOISE_GLSL;
      }
    }

    // 3. Material Roughness & Ice patches (ice ~0.2 catching sky, loose snow 0.9, rubber 0.95)
    if (materialRoughness) {
      if (isRoad) {
        needsHelpers = true;
        extraUniforms.uLayeredNoiseMap = { value: tex.layeredNoiseMap };
        extraUniforms.uSunDir = sharedUniforms.uSunDir;
        extraUniforms.uSunColor = sharedUniforms.uSunColor;
        extraUniforms.uRealisticSky = sharedUniforms.uRealisticSky;
        extraUniforms.uEveningSky = sharedUniforms.uEveningSky;
        colorPatch += ROAD_ICE_PATCH_GLSL;
        roughnessPatch += pbrPro
          ? 'roughnessFactor = mix( mix( roughnessFactor, 0.90, lnSnowMask ), 0.20, lnIceMask );\n'
          : 'roughnessFactor = mix( mix( 0.86, 0.90, lnSnowMask ), 0.20, lnIceMask );\n';
        iceSkyPatch += ICE_SKY_CATCH_GLSL;
      } else if (role === 'roadShoulder') {
        needsHelpers = true;
        extraUniforms.uLayeredNoiseMap = { value: tex.layeredNoiseMap };
        extraUniforms.uSunDir = sharedUniforms.uSunDir;
        extraUniforms.uSunColor = sharedUniforms.uSunColor;
        extraUniforms.uRealisticSky = sharedUniforms.uRealisticSky;
        extraUniforms.uEveningSky = sharedUniforms.uEveningSky;
        colorPatch += SHOULDER_ICE_PATCH_GLSL;
        roughnessPatch += 'roughnessFactor = mix( 0.90, 0.20, lnIceMask );\n';
        iceSkyPatch += ICE_SKY_CATCH_GLSL;
      } else if (
        role === 'snowBank' ||
        role === 'snowBankNoisy' ||
        role === 'snowTerrain' ||
        role === 'snowTerrainNoisy' ||
        role === 'snowRoof'
      ) {
        needsHelpers = true;
        extraUniforms.uLayeredNoiseMap = { value: tex.layeredNoiseMap };
        extraUniforms.uSunDir = sharedUniforms.uSunDir;
        extraUniforms.uSunColor = sharedUniforms.uSunColor;
        extraUniforms.uRealisticSky = sharedUniforms.uRealisticSky;
        extraUniforms.uEveningSky = sharedUniforms.uEveningSky;
        colorPatch += SNOW_ICE_PATCH_GLSL;
        roughnessPatch += 'roughnessFactor = mix( 0.90, 0.20, lnIceMask );\n';
        iceSkyPatch += ICE_SKY_CATCH_GLSL;
      }
    }

    // 4. Snow Fine Grain normal perturbation + low-light crystalline sparkle
    const roleCanHaveSnow =
      isFullSnow ||
      isRoad ||
      role === 'peakVertex' ||
      ((layeredNoise || pbrPro) && isDeodarFoliage) ||
      (layeredNoise && (isCarBody || isCarWheel || role === 'deodarTrunk'));

    if (snowGrain && roleCanHaveSnow) {
      needsHelpers = true;
      extraUniforms.uSnowGrainMap = { value: tex.snowGrainMap };
      extraUniforms.uSunDir = sharedUniforms.uSunDir;
      extraUniforms.uSunColor = sharedUniforms.uSunColor;
      normalPatch += SNOW_GRAIN_NORMAL_GLSL;
      sparklePatch += SNOW_GRAIN_SPARKLE_GLSL;
    }

    // 5. Snow Subsurface Glow (warm pink backlit thin bank crests + wrapped diffuse past shadow edges)
    const roleGetsSSS =
      isFullSnow ||
      role === 'peakVertex' ||
      ((layeredNoise || pbrPro) && isDeodarFoliage);

    if (snowSubsurface && roleGetsSSS) {
      needsHelpers = true;
      extraUniforms.uLayeredNoiseMap = { value: tex.layeredNoiseMap };
      extraUniforms.uSunDir = sharedUniforms.uSunDir;
      extraUniforms.uSunColor = sharedUniforms.uSunColor;
      if (isSnowBank) {
        usesThinnessAttr = true;
      } else if (role === 'snowRoof') {
        baseThinnessVal = 0.45;
      } else if (role === 'deodarSnow' || isDeodarFoliage) {
        baseThinnessVal = 0.34;
      } else if (role === 'snowTerrain' || role === 'snowTerrainNoisy') {
        baseThinnessVal = 0.22;
      } else {
        baseThinnessVal = 0.16;
      }
      sssPatch += SNOW_SSS_GLSL;
    }

    // 6. Height-Stratified Ground Haze (thicker near valley/road floor, clearer high up)
    if (volumetricHaze) {
      needsHelpers = true;
      extraUniforms.uLayeredNoiseMap = { value: tex.layeredNoiseMap };
      extraUniforms.uSunDir = sharedUniforms.uSunDir;
      extraUniforms.uRealisticSky = sharedUniforms.uRealisticSky;
      extraUniforms.uEveningSky = sharedUniforms.uEveningSky;
      extraUniforms.uHazeBaseY = sharedUniforms.uHazeBaseY;
      extraUniforms.uHazeTime = sharedUniforms.uHazeTime;
      groundHazePatch += GROUND_HAZE_GLSL;
    }

    const needsShaderPatch = Boolean(
      colorPatch ||
        normalPatch ||
        sparklePatch ||
        roughnessPatch ||
        physicalPatch ||
        iceSkyPatch ||
        sssPatch ||
        groundHazePatch ||
        pcssShadows
    );
    if (!needsShaderPatch) {
      return mat;
    }

    const cacheKey = `${role}|n${layeredNoise ? 1 : 0}|g${snowGrain ? 1 : 0}|r${realistic ? 1 : 0}|m${materialRoughness ? 1 : 0}|e${eveningSky ? 1 : 0}|p${pcssShadows ? 1 : 0}|s${snowSubsurface ? 1 : 0}|v${volumetricHaze ? 1 : 0}|b${pbrPro ? 1 : 0}`;
    mat.customProgramCacheKey = () => `kashmir-mat-${cacheKey}`;

    mat.onBeforeCompile = (shader) => {
      for (const [k, u] of Object.entries(extraUniforms)) {
        shader.uniforms[k] = u;
      }

      const uniformDecls = Object.entries(extraUniforms)
        .map(([k, u]) => {
          const v = u.value;
          if (v instanceof THREE.Matrix4) return `uniform mat4 ${k};`;
          if (v instanceof THREE.Vector3) return `uniform vec3 ${k};`;
          if (v instanceof THREE.Color) return `uniform vec3 ${k};`;
          if (v instanceof THREE.Texture) return `uniform sampler2D ${k};`;
          return `uniform float ${k};`;
        })
        .join('\n');

      const thinnessAttrDecl = usesThinnessAttr ? 'attribute float aSnowThinness;' : '';
      const thinnessAssign = usesThinnessAttr
        ? 'vSnowThinness = aSnowThinness;'
        : `vSnowThinness = ${baseThinnessVal.toFixed(2)};`;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          ${thinnessAttrDecl}
          varying vec3 vLnWorldPos;
          varying vec3 vLnWorldNormal;
          varying vec3 vLnLocalPos;
          varying vec3 vLnLocalNormal;
          varying float vSnowThinness;`
        )
        .replace(
          '#include <beginnormal_vertex>',
          `#include <beginnormal_vertex>
          vLnLocalNormal = normalize( objectNormal );
          vLnWorldNormal = normalize( mat3( modelMatrix ) * objectNormal );
          ${thinnessAssign}`
        )
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
          vLnLocalPos = transformed;
          vLnWorldPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vLnWorldPos;
          varying vec3 vLnWorldNormal;
          varying vec3 vLnLocalPos;
          varying vec3 vLnLocalNormal;
          varying float vSnowThinness;
          ${uniformDecls}
          ${needsHelpers ? GLSL_FAST_HELPERS : ''}`
        )
        .replace(
          'void main() {',
          `void main() {
          float lnSnowMask = 0.0;
          float lnIceMask = 0.0;
          float lnMudMask = 0.0;`
        );

      if (pcssShadows) {
        patchShaderWithPCSS(shader);
      }

      if (colorPatch) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          {
            ${colorPatch}
          }`
        );
      }

      if (roughnessPatch) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
          {
            ${roughnessPatch}
          }`
        );
      }

      if (normalPatch) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          {
            ${normalPatch}
          }`
        );
      }

      if (physicalPatch) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <lights_physical_fragment>',
          `#include <lights_physical_fragment>
          {
            ${physicalPatch}
          }`
        );
      }

      const postLightPatch = `${sssPatch}\n${sparklePatch}\n${iceSkyPatch}\n${groundHazePatch}`.trim();
      if (postLightPatch) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <opaque_fragment>',
          `{
            ${postLightPatch}
          }
          #include <opaque_fragment>`
        );
      }
    };

    return mat;
  }

  function resolveMaterial(role) {
    const key = `${role}|${featureFlags.layeredNoise ? 1 : 0}|${featureFlags.snowGrain ? 1 : 0}|${featureFlags.realistic ? 1 : 0}|${featureFlags.materialRoughness ? 1 : 0}|${featureFlags.eveningSky ? 1 : 0}|${featureFlags.pcssShadows ? 1 : 0}|${featureFlags.snowSubsurface ? 1 : 0}|${featureFlags.volumetricHaze ? 1 : 0}|${featureFlags.pbrPro ? 1 : 0}`;
    if (!variantCache.has(key)) {
      variantCache.set(key, buildComposedMaterial(role, featureFlags));
    }
    return variantCache.get(key);
  }

  function syncMaterials() {
    sharedUniforms.uRealisticSky.value = featureFlags.realistic || featureFlags.pbrPro ? 1.0 : 0.0;
    sharedUniforms.uEveningSky.value = featureFlags.eveningSky ? 1.0 : 0.0;
    for (const mesh of trackedMeshes) {
      const role = mesh.userData.materialRole;
      if (role) {
        mesh.material = resolveMaterial(role);
      }
    }
    for (const mesh of dynamicMeshes) {
      const role = mesh.userData.materialRole;
      if (role) {
        mesh.material = resolveMaterial(role);
      }
    }
  }

  function setFeature(name, enabled) {
    if (featureFlags[name] === enabled) return;
    featureFlags[name] = Boolean(enabled);
    syncMaterials();
  }

  function setRenderer(renderer) {
    rendererRef = renderer;
  }

  function refreshCachedEnvMaps() {
    for (const [key, mat] of variantCache.entries()) {
      if (mat && mat.isMeshStandardMaterial) {
        const [role, nF, gF, rF, mF, eF, _pF, _sF, _vF, bF] = key.split('|');
        const nextEnv = getActiveEnvMap(role, {
          layeredNoise: nF === '1',
          snowGrain: gF === '1',
          realistic: rF === '1',
          materialRoughness: mF === '1',
          eveningSky: eF === '1',
          pbrPro: bF === '1',
        });
        if (mat.envMap !== nextEnv) {
          mat.envMap = nextEnv;
          mat.needsUpdate = true;
        }
      }
    }
  }

  function setEnvMap(envMap) {
    envMapRef = envMap;
    refreshCachedEnvMaps();
  }

  function setEveningEnvMap(envMap) {
    eveningEnvMapRef = envMap;
    refreshCachedEnvMaps();
  }

  function setPbrEnvMap(envMap) {
    pbrEnvMapRef = envMap;
    refreshCachedEnvMaps();
  }

  function updateSunUniforms(directionVec3, colorObj) {
    sharedUniforms.uSunDir.value.copy(directionVec3).normalize();
    if (colorObj) {
      sharedUniforms.uSunColor.value.copy(colorObj);
    }
  }

  function getProceduralTextures() {
    return ensureProceduralTextures();
  }

  function restoreBaselineMaterials() {
    featureFlags.layeredNoise = false;
    featureFlags.snowGrain = false;
    featureFlags.realistic = false;
    featureFlags.materialRoughness = false;
    featureFlags.eveningSky = false;
    featureFlags.pcssShadows = false;
    featureFlags.snowSubsurface = false;
    featureFlags.volumetricHaze = false;
    featureFlags.pbrPro = false;
    syncMaterials();
  }

  return {
    materials,
    trackedMeshes,
    dynamicMeshes,
    featureFlags,
    sharedUniforms,
    registerMesh,
    registerDynamicMesh,
    resolveMaterial,
    setFeature,
    setRenderer,
    setEnvMap,
    setEveningEnvMap,
    setPbrEnvMap,
    updateSunUniforms,
    getProceduralTextures,
    syncMaterials,
    restoreBaselineMaterials,
  };
}
