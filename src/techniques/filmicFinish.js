import * as THREE from 'three';

const FULLSCREEN_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4( position.xy, 0.0, 1.0 );
  }
`;

/**
 * Pass 1: Soft-knee HDR bright-pass extraction for cinematic light bloom.
 */
const BLOOM_PREFILTER_FRAG = /* glsl */ `
  uniform sampler2D tInput;
  uniform float uThreshold;
  uniform float uKnee;
  varying vec2 vUv;

  void main() {
    vec3 col = texture2D( tInput, vUv ).rgb;
    float br = max( col.r, max( col.g, col.b ) );
    float rq = clamp( br - uThreshold + uKnee, 0.0, 2.0 * uKnee );
    rq = ( rq * rq ) / max( 4.0 * uKnee, 0.0001 );
    float weight = max( rq, br - uThreshold ) / max( br, 0.0001 );
    // Clamp extreme specular spikes so bloom stays silky and controlled
    vec3 bright = min( col * weight, vec3( 4.5 ) );
    gl_FragColor = vec4( bright, 1.0 );
  }
`;

/**
 * Pass 2 & 3: Separable 9-tap Gaussian blur for silky cinema halation.
 */
const BLOOM_BLUR_FRAG = /* glsl */ `
  uniform sampler2D tInput;
  uniform vec2 uDirection;
  varying vec2 vUv;

  void main() {
    vec3 sum = texture2D( tInput, vUv ).rgb * 0.227027;
    sum += texture2D( tInput, vUv + uDirection * 1.384615 ).rgb * 0.316216;
    sum += texture2D( tInput, vUv - uDirection * 1.384615 ).rgb * 0.316216;
    sum += texture2D( tInput, vUv + uDirection * 3.230769 ).rgb * 0.070270;
    sum += texture2D( tInput, vUv - uDirection * 3.230769 ).rgb * 0.070270;
    gl_FragColor = vec4( sum, 1.0 );
  }
`;

/**
 * Pass 4: Final Filmic Finish composite:
 *   - Light bloom halation
 *   - Filmic ACES roll-off + gentle contrast S-curve
 *   - Split-toning: warm golden highlights + cool blue shadows
 *   - Soft optical vignette
 *   - Fine 35mm photographic luminance grain
 */
const FILMIC_COMPOSITE_FRAG = /* glsl */ `
  uniform sampler2D tHdr;
  uniform sampler2D tBloom;
  uniform float uExposure;
  uniform float uBloomStrength;
  uniform float uAspect;
  uniform float uTime;
  varying vec2 vUv;

  // Narkowicz ACES Filmic curve for smooth highlight roll-off
  vec3 acesFilmic( vec3 x ) {
    const float a = 2.51;
    const float b = 0.03;
    const float c = 2.43;
    const float d = 0.59;
    const float e = 0.14;
    return clamp( ( x * ( a * x + b ) ) / ( x * ( c * x + d ) + e ), 0.0, 1.0 );
  }

  vec3 linearToSrgb( vec3 c ) {
    vec3 lo = c * 12.92;
    vec3 hi = 1.055 * pow( max( c, vec3( 0.0 ) ), vec3( 1.0 / 2.4 ) ) - 0.055;
    return mix( lo, hi, step( vec3( 0.0031308 ), c ) );
  }

  float filmGrainNoise( vec2 fragCoord, float timeSeed ) {
    vec3 p3 = fract( vec3( fragCoord.xyx ) * 0.1031 + vec3( timeSeed * 0.37, timeSeed * 0.71, timeSeed * 0.53 ) );
    p3 += dot( p3, p3.yzx + 33.33 );
    float n1 = fract( ( p3.x + p3.y ) * p3.z );
    // Triangular distribution (two-tap sum) mimics organic silver-halide film grain better than uniform noise
    vec3 p4 = fract( vec3( ( fragCoord + vec2( 17.3, 41.7 ) ).xyx ) * 0.1031 + vec3( timeSeed * 0.61, timeSeed * 0.29, timeSeed * 0.83 ) );
    p4 += dot( p4, p4.yzx + 33.33 );
    float n2 = fract( ( p4.x + p4.y ) * p4.z );
    return ( n1 + n2 ) - 1.0;
  }

  void main() {
    vec3 hdr = texture2D( tHdr, vUv ).rgb;
    vec3 bloom = texture2D( tBloom, vUv ).rgb;

    // 1. Add soft warm-kissed light bloom in linear HDR space
    hdr += bloom * vec3( 1.05, 0.99, 0.93 ) * uBloomStrength;

    // 2. Smooth filmic tone compression + linear -> display sRGB
    vec3 col = acesFilmic( hdr * uExposure );
    col = linearToSrgb( col );

    // 3. Gentle filmic contrast S-curve with subtle velvety black toe lift
    vec3 sCurve = col * col * ( 3.0 - 2.0 * col );
    col = mix( col, sCurve, 0.24 );
    col = col * 0.985 + 0.011;

    // 4. Split-toning: cool blue shadows + warm golden highlights
    float lum = dot( col, vec3( 0.2126, 0.7152, 0.0722 ) );
    float shadowMask = pow( 1.0 - smoothstep( 0.0, 0.58, lum ), 1.45 );
    float highMask   = pow( smoothstep( 0.36, 0.96, lum ), 1.25 );

    // Blue shadows (cool alpine depth in darks & mid-shadows)
    col *= mix( vec3( 1.0 ), vec3( 0.88, 0.95, 1.12 ), shadowMask * 0.52 );
    col += vec3( -0.018, 0.008, 0.044 ) * shadowMask;

    // Warm highlights (golden-apricot cinema glow in bright snow, sunset & lamps)
    col *= mix( vec3( 1.0 ), vec3( 1.09, 1.02, 0.90 ), highMask * 0.64 );
    col += vec3( 0.028, 0.014, -0.014 ) * highMask;

    // 5. Soft optical lens vignette
    vec2 centered = vUv - 0.5;
    float radial = length( vec2( centered.x * mix( 1.0, uAspect, 0.38 ), centered.y ) ) * 1.45;
    float vig = 1.0 - smoothstep( 0.44, 1.24, radial ) * 0.35;
    col *= mix( vec3( 0.92, 0.95, 1.02 ), vec3( 1.0 ), vig );
    col *= vig;

    // 6. Fine animated 35mm photographic grain (strongest in shadows/midtones, subtle in bright sky)
    float grainVal = filmGrainNoise( gl_FragCoord.xy, uTime );
    float grainWeight = ( 1.0 - smoothstep( 0.62, 1.0, lum ) ) * 0.82 + 0.18;
    col += vec3( grainVal ) * ( 0.024 * grainWeight );

    gl_FragColor = vec4( clamp( col, 0.0, 1.0 ), 1.0 );
  }
`;

function createFilmicTargets(width, height) {
  const w = Math.max(1, Math.floor(width));
  const h = Math.max(1, Math.floor(height));
  const bw = Math.max(1, Math.floor(w / 4));
  const bh = Math.max(1, Math.floor(h / 4));

  const hdrRT = new THREE.WebGLRenderTarget(w, h, {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
    stencilBuffer: false,
  });

  const bloomOpts = {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
    stencilBuffer: false,
  };
  const bloomA = new THREE.WebGLRenderTarget(bw, bh, bloomOpts);
  const bloomB = new THREE.WebGLRenderTarget(bw, bh, bloomOpts);

  return { hdrRT, bloomA, bloomB, w, h, bw, bh };
}

export const filmicFinishTechnique = {
  id: 'filmic-finish',
  name: 'Filmic Finish',
  description: 'Cinema color grade with warm highlights, blue shadows, gentle contrast S-curve, light bloom, soft lens vignette, and fine 35mm film grain.',
  defaultEnabled: true,

  enable(ctx, state) {
    const { renderer } = ctx;

    if (!state.built) {
      const size = new THREE.Vector2();
      renderer.getDrawingBufferSize(size);
      const t = createFilmicTargets(size.x, size.y);

      state.hdrRT = t.hdrRT;
      state.bloomA = t.bloomA;
      state.bloomB = t.bloomB;
      state.rtWidth = t.w;
      state.rtHeight = t.h;
      state.bloomW = t.bw;
      state.bloomH = t.bh;

      state.postScene = new THREE.Scene();
      state.postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

      state.prefilterMat = new THREE.ShaderMaterial({
        vertexShader: FULLSCREEN_VERT,
        fragmentShader: BLOOM_PREFILTER_FRAG,
        uniforms: {
          tInput: { value: state.hdrRT.texture },
          uThreshold: { value: 0.86 },
          uKnee: { value: 0.45 },
        },
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      });

      state.blurMat = new THREE.ShaderMaterial({
        vertexShader: FULLSCREEN_VERT,
        fragmentShader: BLOOM_BLUR_FRAG,
        uniforms: {
          tInput: { value: state.bloomA.texture },
          uDirection: { value: new THREE.Vector2(1 / t.bw, 0) },
        },
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      });

      state.compositeMat = new THREE.ShaderMaterial({
        vertexShader: FULLSCREEN_VERT,
        fragmentShader: FILMIC_COMPOSITE_FRAG,
        uniforms: {
          tHdr: { value: state.hdrRT.texture },
          tBloom: { value: state.bloomA.texture },
          uExposure: { value: 1.06 },
          uBloomStrength: { value: 0.34 },
          uAspect: { value: t.w / Math.max(1, t.h) },
          uTime: { value: 0.0 },
        },
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      });

      state.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), state.compositeMat);
      state.quad.frustumCulled = false;
      state.postScene.add(state.quad);

      state.elapsed = 0;
      state.built = true;
    }

    state.active = true;
  },

  disable(_ctx, state) {
    if (!state.built) return;
    state.active = false;
  },

  update(_ctx, dt, elapsed, state) {
    if (!state.built || !state.active) return;
    if (dt > 0) {
      state.elapsed = elapsed;
    }
  },

  onResize(ctx, _w, _h, state) {
    if (!state.built) return;
    const size = new THREE.Vector2();
    ctx.renderer.getDrawingBufferSize(size);
    const w = Math.max(1, Math.floor(size.x));
    const h = Math.max(1, Math.floor(size.y));
    if (w === state.rtWidth && h === state.rtHeight) return;

    state.hdrRT.dispose();
    state.bloomA.dispose();
    state.bloomB.dispose();

    const t = createFilmicTargets(w, h);
    state.hdrRT = t.hdrRT;
    state.bloomA = t.bloomA;
    state.bloomB = t.bloomB;
    state.rtWidth = t.w;
    state.rtHeight = t.h;
    state.bloomW = t.bw;
    state.bloomH = t.bh;

    state.prefilterMat.uniforms.tInput.value = state.hdrRT.texture;
    state.compositeMat.uniforms.tHdr.value = state.hdrRT.texture;
    state.compositeMat.uniforms.tBloom.value = state.bloomA.texture;
    state.compositeMat.uniforms.uAspect.value = t.w / Math.max(1, t.h);
  },

  render(ctx, state) {
    if (!state.built || !state.active) return;
    const { renderer, scene, camera } = ctx;

    const drawSize = new THREE.Vector2();
    renderer.getDrawingBufferSize(drawSize);
    if (Math.floor(drawSize.x) !== state.rtWidth || Math.floor(drawSize.y) !== state.rtHeight) {
      this.onResize(ctx, drawSize.x, drawSize.y, state);
    }

    // 1. Acquire linear HDR frame (chained cleanly after Motion Blur if active, or direct scene render)
    if (ctx.renderMotionBlurToTarget) {
      ctx.renderMotionBlurToTarget(state.hdrRT);
    } else {
      renderer.setRenderTarget(state.hdrRT);
      renderer.clear();
      renderer.render(scene, camera);
    }

    // 2. Light Bloom: quarter-res soft-knee bright-pass + 2x separable Gaussian blur passes
    state.quad.material = state.prefilterMat;
    state.prefilterMat.uniforms.tInput.value = state.hdrRT.texture;
    renderer.setRenderTarget(state.bloomA);
    renderer.render(state.postScene, state.postCamera);

    const invBW = 1 / state.bloomW;
    const invBH = 1 / state.bloomH;
    state.quad.material = state.blurMat;

    // Blur pass 1 (tight glow around LEDs, windows & glints)
    state.blurMat.uniforms.tInput.value = state.bloomA.texture;
    state.blurMat.uniforms.uDirection.value.set(invBW * 1.2, 0);
    renderer.setRenderTarget(state.bloomB);
    renderer.render(state.postScene, state.postCamera);

    state.blurMat.uniforms.tInput.value = state.bloomB.texture;
    state.blurMat.uniforms.uDirection.value.set(0, invBH * 1.2);
    renderer.setRenderTarget(state.bloomA);
    renderer.render(state.postScene, state.postCamera);

    // Blur pass 2 (soft wide cinema halation)
    state.blurMat.uniforms.tInput.value = state.bloomA.texture;
    state.blurMat.uniforms.uDirection.value.set(invBW * 2.4, 0);
    renderer.setRenderTarget(state.bloomB);
    renderer.render(state.postScene, state.postCamera);

    state.blurMat.uniforms.tInput.value = state.bloomB.texture;
    state.blurMat.uniforms.uDirection.value.set(0, invBH * 2.4);
    renderer.setRenderTarget(state.bloomA);
    renderer.render(state.postScene, state.postCamera);

    // 3. Final Filmic Grade + Bloom + Vignette + Fine Film Grain to screen
    const exposure = renderer.toneMapping === THREE.NoToneMapping ? 0.92 : renderer.toneMappingExposure || 1.05;
    state.compositeMat.uniforms.tHdr.value = state.hdrRT.texture;
    state.compositeMat.uniforms.tBloom.value = state.bloomA.texture;
    state.compositeMat.uniforms.uExposure.value = exposure;
    state.compositeMat.uniforms.uTime.value = (state.elapsed * 24.0) % 100.0;

    state.quad.material = state.compositeMat;
    renderer.setRenderTarget(null);
    renderer.render(state.postScene, state.postCamera);
  },
};
