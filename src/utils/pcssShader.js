import * as THREE from 'three';

/**
 * Genuine Percentage-Closer Soft Shadows (PCSS) for orthographic DirectionalLight
 * depth maps (BasicShadowMap sampler2D):
 *  1) Blocker search with rotated Vogel disk -> finds average blocker depth.
 *  2) Penumbra width grows linearly with (receiverDepth - avgBlockerDepth),
 *     keeping edges razor-sharp near contact and smoothly softer far from the caster.
 *  3) Variable-radius Vogel-disk PCF filter with interleaved gradient noise.
 */
const PCSS_BASIC_GET_SHADOW = /* glsl */ `
	#else
		float pcssIGN( vec2 pos ) {
			return fract( 52.9829189 * fract( dot( pos, vec2( 0.06711056, 0.00583715 ) ) ) );
		}

		vec2 pcssVogel( int idx, int count, float phi ) {
			const float golden = 2.399963229728653;
			float r = sqrt( ( float( idx ) + 0.5 ) / float( count ) );
			float theta = float( idx ) * golden + phi;
			return vec2( cos( theta ), sin( theta ) ) * r;
		}

		float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
			float shadow = 1.0;
			shadowCoord.xyz /= shadowCoord.w;
			#ifdef USE_REVERSED_DEPTH_BUFFER
				shadowCoord.z -= shadowBias;
			#else
				shadowCoord.z += shadowBias;
			#endif
			bool inFrustum = shadowCoord.x >= 0.0 && shadowCoord.x <= 1.0 && shadowCoord.y >= 0.0 && shadowCoord.y <= 1.0;
			bool frustumTest = inFrustum && shadowCoord.z <= 1.0;
			if ( frustumTest ) {
				float zReceiver = shadowCoord.z;
				float phi = pcssIGN( gl_FragCoord.xy ) * 6.28318530718;

				// 1. Blocker search across angular light footprint in shadow UV space
				const int BLOCKER_SAMPLES = 10;
				float searchRadius = 0.017;
				float blockerSum = 0.0;
				float blockerCount = 0.0;

				for ( int i = 0; i < BLOCKER_SAMPLES; i++ ) {
					vec2 uv = shadowCoord.xy + pcssVogel( i, BLOCKER_SAMPLES, phi ) * searchRadius;
					float d = textureLod( shadowMap, uv, 0.0 ).r;
					if ( d < zReceiver ) {
						blockerSum += d;
						blockerCount += 1.0;
					}
				}

				if ( blockerCount < 0.5 ) {
					return 1.0;
				}

				// 2. Distance-dependent penumbra width: tight near contact, much softer further from caster
				float avgBlocker = blockerSum / blockerCount;
				float distFromCaster = max( 0.0, zReceiver - avgBlocker );
				float filterRadius = clamp( 0.00055 + distFromCaster * 0.24, 0.00065, 0.026 );

				// 3. Variable-radius PCF filter
				const int PCF_SAMPLES = 14;
				float lit = 0.0;
				float phi2 = phi + 1.6180339;
				for ( int i = 0; i < PCF_SAMPLES; i++ ) {
					vec2 uv = shadowCoord.xy + pcssVogel( i, PCF_SAMPLES, phi2 ) * filterRadius;
					float d = textureLod( shadowMap, uv, 0.0 ).r;
					lit += step( zReceiver, d );
				}
				shadow = lit / float( PCF_SAMPLES );
			}
			return mix( 1.0, shadow, shadowIntensity );
		}
	#endif`;

let cachedPcssChunk = null;

function getPcssShadowChunk() {
  if (cachedPcssChunk) return cachedPcssChunk;

  const base = THREE.ShaderChunk.shadowmap_pars_fragment;
  const startMarker =
    '\n\t#else\n\t\tfloat getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {';
  const startIdx = base.indexOf(startMarker);
  if (startIdx === -1) {
    throw new Error('Could not locate BasicShadowMap getShadow block in Three.js shadowmap_pars_fragment');
  }
  const endMarker = '\n\t#endif';
  const endIdx = base.indexOf(endMarker, startIdx);
  if (endIdx === -1) {
    throw new Error('Could not locate closing #endif for BasicShadowMap getShadow block');
  }

  cachedPcssChunk = base.slice(0, startIdx) + '\n' + PCSS_BASIC_GET_SHADOW + base.slice(endIdx + endMarker.length);
  return cachedPcssChunk;
}

/**
 * Replaces #include <shadowmap_pars_fragment> inside a material's fragment shader
 * with the PCSS distance-softening shadow implementation.
 */
export function patchShaderWithPCSS(shader) {
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <shadowmap_pars_fragment>',
    getPcssShadowChunk()
  );
}

/**
 * Safely switches renderer.shadowMap.type at runtime and disposes the light's
 * existing shadow map render target so WebGL2 recreates the matching sampler type
 * (sampler2D for BasicShadowMap/PCSS vs sampler2DShadow for PCFShadowMap).
 */
export function setShadowMapTypeSafe(renderer, directionalLight, nextType) {
  if (renderer.shadowMap.type === nextType) return false;
  renderer.shadowMap.type = nextType;
  if (directionalLight.shadow && directionalLight.shadow.map) {
    directionalLight.shadow.map.dispose();
    directionalLight.shadow.map = null;
  }
  if (directionalLight.shadow && directionalLight.shadow.mapPass) {
    directionalLight.shadow.mapPass.dispose();
    directionalLight.shadow.mapPass = null;
  }
  renderer.shadowMap.needsUpdate = true;
  return true;
}
