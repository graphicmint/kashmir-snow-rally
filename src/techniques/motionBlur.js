import * as THREE from 'three';

const CAR_MASK_LAYER = 2;

const MOTION_BLUR_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4( position.xy, 0.0, 1.0 );
  }
`;

const MOTION_BLUR_FRAGMENT_BODY = /* glsl */ `
  uniform sampler2D tColor;
  uniform sampler2D tDepth;
  uniform sampler2D tCarMask;
  uniform sampler2D tCarDepth;

  uniform mat4 uInvViewProj;
  uniform mat4 uPrevViewProj;
  uniform mat4 uCarCurrToPrev;
  uniform float uShutterScale;
  uniform float uMaxBlurRadius;
  uniform vec2 uTexelSize;

  varying vec2 vUv;

  float ignBlur( vec2 p ) {
    return fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) );
  }

  vec3 reconstructWorldPos( vec2 uv, float depth ) {
    vec4 clip = vec4( uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0 );
    vec4 wp = uInvViewProj * clip;
    return wp.xyz / wp.w;
  }

  bool isLeadCarPixel( vec2 uv, float sceneDepth ) {
    float mask = texture2D( tCarMask, uv ).r;
    if ( mask < 0.5 ) return false;
    float carDepth = texture2D( tCarDepth, uv ).r;
    return carDepth <= sceneDepth + 0.0018;
  }

  vec2 computeVelocity( vec2 uv, float sceneDepth, bool isCar ) {
    // Sky dome at far plane: keep subtle camera-rotation velocity only
    float clampedDepth = min( sceneDepth, 0.99992 );
    vec3 worldPos = reconstructWorldPos( uv, clampedDepth );

    vec3 prevWorldPos = isCar
      ? ( uCarCurrToPrev * vec4( worldPos, 1.0 ) ).xyz
      : worldPos;

    vec4 prevClip = uPrevViewProj * vec4( prevWorldPos, 1.0 );
    if ( prevClip.w <= 0.0001 ) {
      return vec2( 0.0 );
    }
    vec2 prevUv = ( prevClip.xy / prevClip.w ) * 0.5 + 0.5;

    // Velocity along the path the pixel moved since last frame, normalized to cinematic shutter
    vec2 vel = ( uv - prevUv ) * uShutterScale;

    // Slight radial attenuation near far sky/peaks so distant peaks stay composed while foreground road/trees streak
    if ( sceneDepth > 0.9995 ) {
      vel *= 0.25;
    }

    float speed = length( vel );
    if ( speed > uMaxBlurRadius ) {
      vel *= uMaxBlurRadius / speed;
    }
    return vel;
  }

  void main() {
    vec4 centerCol = texture2D( tColor, vUv );
    float centerDepth = texture2D( tDepth, vUv ).r;
    bool centerIsCar = isLeadCarPixel( vUv, centerDepth );

    vec2 vel = computeVelocity( vUv, centerDepth, centerIsCar );
    float velLen = length( vel );

    // Skip blur on stationary pixels or on the chase-locked sharp lead car
    vec3 finalRgb = centerCol.rgb;
    if ( velLen > 0.0006 ) {
      const int SAMPLES = 15;
      float jitter = ( ignBlur( gl_FragCoord.xy ) - 0.5 ) / float( SAMPLES );

      vec3 accum = centerCol.rgb * 1.15;
      float weightSum = 1.15;

      for ( int i = 0; i < SAMPLES; i++ ) {
        float t = ( ( float( i ) + 0.5 ) / float( SAMPLES ) ) - 0.5 + jitter;
        vec2 sampleUv = clamp( vUv + vel * t, vec2( 0.001 ), vec2( 0.999 ) );
        float sampleDepth = texture2D( tDepth, sampleUv ).r;
        bool sampleIsCar = isLeadCarPixel( sampleUv, sampleDepth );

        // Strict foreground isolation:
        // - Background streaks (road/snow/trees) never pull pixels from the sharp lead car
        // - Lead car pixels never pull streaked background pixels across the car silhouette
        if ( sampleIsCar != centerIsCar ) {
          continue;
        }

        // Gentle center-weighted Gaussian profile along the motion path
        float w = 1.0 - abs( t ) * 0.65;
        accum += texture2D( tColor, sampleUv ).rgb * w;
        weightSum += w;
      }

      finalRgb = accum / weightSum;
    }

    gl_FragColor = vec4( finalRgb, 1.0 );
`;

const MOTION_BLUR_FRAGMENT = `${MOTION_BLUR_FRAGMENT_BODY}
    // Apply Three.js active tone mapping & linear->sRGB output encoding for 100% parity with direct rendering
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const MOTION_BLUR_HDR_FRAGMENT = `${MOTION_BLUR_FRAGMENT_BODY}
  }
`;

function createRenderTargets(width, height) {
  const w = Math.max(1, Math.floor(width));
  const h = Math.max(1, Math.floor(height));

  const sceneDepth = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
  sceneDepth.format = THREE.DepthFormat;
  sceneDepth.minFilter = THREE.NearestFilter;
  sceneDepth.magFilter = THREE.NearestFilter;

  const colorRT = new THREE.WebGLRenderTarget(w, h, {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
    stencilBuffer: false,
    depthTexture: sceneDepth,
  });

  const carDepth = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
  carDepth.format = THREE.DepthFormat;
  carDepth.minFilter = THREE.NearestFilter;
  carDepth.magFilter = THREE.NearestFilter;

  const carMaskRT = new THREE.WebGLRenderTarget(w, h, {
    type: THREE.UnsignedByteType,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    depthBuffer: true,
    stencilBuffer: false,
    depthTexture: carDepth,
  });

  return { colorRT, carMaskRT, width: w, height: h };
}

function tagLeadCarMeshes(car) {
  car.root.traverse((obj) => {
    if (!obj.isMesh) return;
    // Tag only the solid 4x4 vehicle meshes (exclude volumetric headlight cones and ground contact AO decal)
    if (obj.userData && obj.userData.materialRole && obj.userData.materialRole.startsWith('car')) {
      obj.layers.enable(CAR_MASK_LAYER);
    }
  });
}

/**
 * Synthesizes a realistic previous-frame camera + car transform (~1/60s earlier along the road)
 * so frame 1 and paused inspections immediately reflect the vehicle's true motion velocity.
 */
function seedPreviousFrame(ctx, state) {
  const { road, car, camera, cameraController } = ctx;
  camera.updateMatrixWorld();
  car.root.updateMatrixWorld(true);

  const currVP = state.currViewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const speed = car.state.speed;

  if (Math.abs(speed) < 0.4) {
    state.prevViewProj.copy(currVP);
    state.prevCarMatrix.copy(car.root.matrixWorld);
    state.lastStepDt = 1 / 60;
    state.seeded = true;
    return;
  }

  const synthDt = 1 / 60;
  const distBack = speed * synthDt;
  const prevT = (((car.state.t - distBack / road.totalLength) % 1) + 1) % 1;
  const prevSample = road.getSampleAt(prevT);

  const prevCarPos = prevSample.point.clone().addScaledVector(prevSample.right, car.state.lateralOffset);
  prevCarPos.y += 0.04;

  // Approximate previous car world matrix along the road tangent
  const localX = new THREE.Vector3().crossVectors(prevSample.normal, prevSample.tangent).normalize();
  const localY = new THREE.Vector3().crossVectors(prevSample.tangent, localX).normalize();
  state.tmpMat.makeBasis(localX, localY, prevSample.tangent);
  state.prevCarMatrix.copy(state.tmpMat);
  state.prevCarMatrix.setPosition(prevCarPos);

  if (cameraController.state.mode === 'chase') {
    const camOffset = camera.position.clone().sub(car.state.pos);
    const prevCamPos = prevCarPos.clone().add(camOffset);
    const prevLook = prevCarPos
      .clone()
      .addScaledVector(prevSample.tangent, cameraController.state.lookAhead)
      .add(new THREE.Vector3(0, cameraController.state.lookHeight, 0));

    state.tmpCam.position.copy(prevCamPos);
    state.tmpCam.up.copy(camera.up);
    state.tmpCam.lookAt(prevLook);
    state.tmpCam.updateMatrixWorld();
    state.tmpViewInv.copy(state.tmpCam.matrixWorld).invert();
    state.prevViewProj.multiplyMatrices(camera.projectionMatrix, state.tmpViewInv);
  } else {
    // In Free Orbit, camera stayed stationary while the car moved
    state.prevViewProj.copy(currVP);
  }

  state.lastStepDt = synthDt;
  state.lastCarPos.copy(car.state.pos);
  state.seeded = true;
}

export const motionBlurTechnique = {
  id: 'motion-blur',
  name: 'Motion Blur',
  description: 'Blurs every pixel along its frame-to-frame motion path so the road and deodars streak past while the lead 4x4 stays sharp.',
  defaultEnabled: true,

  enable(ctx, state) {
    const { renderer, car } = ctx;

    if (!state.built) {
      const size = new THREE.Vector2();
      renderer.getDrawingBufferSize(size);
      const targets = createRenderTargets(size.x, size.y);

      state.colorRT = targets.colorRT;
      state.carMaskRT = targets.carMaskRT;
      state.rtWidth = targets.width;
      state.rtHeight = targets.height;

      state.carMaskMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        side: THREE.FrontSide,
      });

      state.postScene = new THREE.Scene();
      state.postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

      state.blurUniforms = {
        tColor: { value: state.colorRT.texture },
        tDepth: { value: state.colorRT.depthTexture },
        tCarMask: { value: state.carMaskRT.texture },
        tCarDepth: { value: state.carMaskRT.depthTexture },
        uInvViewProj: { value: new THREE.Matrix4() },
        uPrevViewProj: { value: new THREE.Matrix4() },
        uCarCurrToPrev: { value: new THREE.Matrix4() },
        uShutterScale: { value: 2.0 },
        uMaxBlurRadius: { value: 0.055 },
        uTexelSize: { value: new THREE.Vector2(1 / targets.width, 1 / targets.height) },
      };

      state.blurMat = new THREE.ShaderMaterial({
        vertexShader: MOTION_BLUR_VERTEX,
        fragmentShader: MOTION_BLUR_FRAGMENT,
        uniforms: state.blurUniforms,
        depthTest: false,
        depthWrite: false,
        toneMapped: true,
      });

      state.blurHdrMat = new THREE.ShaderMaterial({
        vertexShader: MOTION_BLUR_VERTEX,
        fragmentShader: MOTION_BLUR_HDR_FRAGMENT,
        uniforms: state.blurUniforms,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      });

      const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), state.blurMat);
      quad.frustumCulled = false;
      state.postQuad = quad;
      state.postScene.add(quad);

      state.currViewProj = new THREE.Matrix4();
      state.prevViewProj = new THREE.Matrix4();
      state.prevCarMatrix = new THREE.Matrix4();
      state.carCurrInv = new THREE.Matrix4();
      state.lastRenderedVP = new THREE.Matrix4();
      state.tmpMat = new THREE.Matrix4();
      state.tmpViewInv = new THREE.Matrix4();
      state.tmpCam = new THREE.PerspectiveCamera();
      state.lastCarPos = new THREE.Vector3();
      state.lastStepDt = 1 / 60;
      state.pendingStepDt = 0;
      state.lastToneMapping = renderer.toneMapping;
      state.seeded = false;

      state.built = true;
    }

    tagLeadCarMeshes(car);
    seedPreviousFrame(ctx, state);
    state.active = true;
    ctx.renderMotionBlurToTarget = (targetRT) => this.render(ctx, state, targetRT);
  },

  disable(ctx, state) {
    if (!state.built) return;
    state.active = false;
    ctx.renderMotionBlurToTarget = null;
  },

  update(ctx, dt, _elapsed, state) {
    if (!state.built || !state.active) return;

    // Detect car reset / teleport (> 12m jump) and re-seed velocity cleanly
    if (ctx.car.state.pos.distanceTo(state.lastCarPos) > 12.0) {
      seedPreviousFrame(ctx, state);
      state.pendingStepDt = 0;
      return;
    }

    state.pendingStepDt = dt;
    if (dt > 0) {
      state.lastStepDt = dt;
    }
  },

  onResize(ctx, _w, _h, state) {
    if (!state.built) return;
    const size = new THREE.Vector2();
    ctx.renderer.getDrawingBufferSize(size);
    const w = Math.max(1, Math.floor(size.x));
    const h = Math.max(1, Math.floor(size.y));
    if (w === state.rtWidth && h === state.rtHeight) return;

    state.colorRT.depthTexture?.dispose();
    state.colorRT.dispose();
    state.carMaskRT.depthTexture?.dispose();
    state.carMaskRT.dispose();

    const targets = createRenderTargets(w, h);
    state.colorRT = targets.colorRT;
    state.carMaskRT = targets.carMaskRT;
    state.rtWidth = targets.width;
    state.rtHeight = targets.height;

    state.blurUniforms.tColor.value = state.colorRT.texture;
    state.blurUniforms.tDepth.value = state.colorRT.depthTexture;
    state.blurUniforms.tCarMask.value = state.carMaskRT.texture;
    state.blurUniforms.tCarDepth.value = state.carMaskRT.depthTexture;
    state.blurUniforms.uTexelSize.value.set(1 / w, 1 / h);
  },

  render(ctx, state, targetRT = null) {
    if (!state.built || !state.active) return;
    const { renderer, scene, camera, car } = ctx;

    // Keep drawing-buffer dimensions in sync with DPR/resizes
    const drawSize = new THREE.Vector2();
    renderer.getDrawingBufferSize(drawSize);
    if (Math.floor(drawSize.x) !== state.rtWidth || Math.floor(drawSize.y) !== state.rtHeight) {
      this.onResize(ctx, drawSize.x, drawSize.y, state);
    }

    // Recompile post shader if tone mapping switched (e.g. Realistic/Evening Sky toggled)
    if (state.lastToneMapping !== renderer.toneMapping) {
      state.lastToneMapping = renderer.toneMapping;
      state.blurMat.needsUpdate = true;
    }

    camera.updateMatrixWorld();
    car.root.updateMatrixWorld(true);

    // Current view-projection matrix
    state.currViewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);

    if (!state.seeded) {
      seedPreviousFrame(ctx, state);
    }

    // If paused AND user dragged Free Orbit camera, keep camera pan crisp instead of dragging stale trail
    const isStepping = state.pendingStepDt > 0;
    if (!isStepping && ctx.cameraController.state.mode === 'orbit') {
      if (!state.currViewProj.equals(state.lastRenderedVP)) {
        state.prevViewProj.copy(state.currViewProj);
        state.prevCarMatrix.copy(car.root.matrixWorld);
      }
    }

    // Normalize shutter exposure so motion streaks look identically crisp across 1 FPS, 60 FPS, and 144 FPS
    // Target cinematic rally shutter ~ 1/26s (~0.038s integration window)
    const effectiveDt = Math.max(state.lastStepDt, 0.004);
    const shutterScale = THREE.MathUtils.clamp(0.044 / effectiveDt, 0.35, 3.2);

    state.blurUniforms.uInvViewProj.value.copy(state.currViewProj).invert();
    state.blurUniforms.uPrevViewProj.value.copy(state.prevViewProj);
    state.carCurrInv.copy(car.root.matrixWorld).invert();
    state.blurUniforms.uCarCurrToPrev.value.multiplyMatrices(state.prevCarMatrix, state.carCurrInv);
    state.blurUniforms.uShutterScale.value = shutterScale;

    // --- Pass 1: Render full scene into HDR colorRT + scene depthTexture ---
    renderer.setRenderTarget(state.colorRT);
    renderer.clear();
    renderer.render(scene, camera);

    // --- Pass 2: Render ONLY the solid lead vehicle silhouette into carMaskRT + carDepth ---
    const prevLayerMask = camera.layers.mask;
    const prevOverride = scene.overrideMaterial;
    const prevBackground = scene.background;
    const prevFog = scene.fog;
    const prevAutoClear = renderer.autoClear;
    const prevShadowAuto = renderer.shadowMap.autoUpdate;
    const prevClearCol = new THREE.Color();
    renderer.getClearColor(prevClearCol);
    const prevClearAlpha = renderer.getClearAlpha();

    camera.layers.set(CAR_MASK_LAYER);
    scene.overrideMaterial = state.carMaskMat;
    scene.background = null;
    scene.fog = null;
    renderer.setClearColor(0x000000, 0);
    renderer.autoClear = true;
    renderer.shadowMap.autoUpdate = false;

    renderer.setRenderTarget(state.carMaskRT);
    renderer.clear();
    renderer.render(scene, camera);

    camera.layers.mask = prevLayerMask;
    scene.overrideMaterial = prevOverride;
    scene.background = prevBackground;
    scene.fog = prevFog;
    renderer.setClearColor(prevClearCol, prevClearAlpha);
    renderer.autoClear = prevAutoClear;
    renderer.shadowMap.autoUpdate = prevShadowAuto;

    // --- Pass 3: Per-pixel velocity motion blur (linear HDR to targetRT, or screen-encoded to null) ---
    state.postQuad.material = targetRT ? state.blurHdrMat : state.blurMat;
    renderer.setRenderTarget(targetRT);
    renderer.render(state.postScene, state.postCamera);

    state.lastRenderedVP.copy(state.currViewProj);

    // Advance history ONLY when simulation actually stepped a frame (preserves motion streaks when paused!)
    if (isStepping) {
      state.prevViewProj.copy(state.currViewProj);
      state.prevCarMatrix.copy(car.root.matrixWorld);
      state.lastCarPos.copy(car.state.pos);
      state.pendingStepDt = 0;
    }
  },
};
