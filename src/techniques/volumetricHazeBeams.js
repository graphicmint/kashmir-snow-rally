import * as THREE from 'three';

// 12 frustum-aligned depth-tested volumetric slices spanning 6m..74m ahead of the camera
// (each slice takes 2 jittered shadow-map samples -> 24 smooth raymarch steps across the deodar forest!)
const SLICE_DISTANCES = [6.5, 10.0, 14.0, 18.5, 23.5, 29.0, 35.0, 41.5, 48.5, 56.0, 64.5, 74.0];

const HEADLIGHT_BEAM_VERTEX = /* glsl */ `
  uniform float uBeamLength;
  varying float vAlong;
  varying vec3 vViewNormal;
  varying vec3 vViewDir;
  varying vec3 vWorldPos;

  void main() {
    vAlong = clamp( position.z / max( uBeamLength, 0.001 ), 0.0, 1.0 );
    vec4 wp = modelMatrix * vec4( position, 1.0 );
    vWorldPos = wp.xyz;
    vec4 mvPos = viewMatrix * wp;
    vViewNormal = normalize( normalMatrix * normal );
    vViewDir = normalize( -mvPos.xyz );
    gl_Position = projectionMatrix * mvPos;
  }
`;

const HEADLIGHT_BEAM_FRAGMENT = /* glsl */ `
  uniform vec3 uBeamColor;
  uniform float uIntensity;
  uniform float uTime;
  uniform sampler2D uNoiseMap;

  varying float vAlong;
  varying vec3 vViewNormal;
  varying vec3 vViewDir;
  varying vec3 vWorldPos;

  void main() {
    // Soft Fresnel edge fade so volumetric headlight cones never show hard geometry edges
    float facing = abs( dot( normalize( vViewNormal ), normalize( vViewDir ) ) );
    float edgeSoft = pow( clamp( facing * 1.35, 0.0, 1.0 ), 1.2 );

    // Crisp near-lens fade-in + smooth inverse-distance attenuation through cold air
    float nearFade = smoothstep( 0.0, 0.045, vAlong );
    float farFade = pow( max( 0.0, 1.0 - vAlong ), 1.35 );

    // Subtle drifting cold-air snow mist swirling inside the beam
    vec2 nUvA = vWorldPos.xz * 0.075 + vec2( uTime * 0.14, -uTime * 0.09 );
    vec2 nUvB = vWorldPos.xy * 0.12 - vec2( uTime * 0.08, uTime * 0.05 );
    float coldMist = 0.70 + 0.60 * ( texture2D( uNoiseMap, nUvA ).r * 0.65 + texture2D( uNoiseMap, nUvB ).g * 0.35 );

    // Warm bright core near lens transitioning to softer pale cold-air scatter further out
    vec3 col = mix( uBeamColor * 1.3, uBeamColor * vec3( 0.94, 0.96, 1.0 ), vAlong * 0.42 );
    float alpha = edgeSoft * nearFade * farFade * coldMist * uIntensity;

    gl_FragColor = vec4( col * alpha, alpha );
  }
`;

const GODRAY_SLICE_VERTEX_GLSL3 = /* glsl */ `
  out vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4( position, 1.0 );
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

function makeGodraySliceFragmentGLSL3(shadowMode) {
  const samplerDecl =
    shadowMode === 'pcf'
      ? 'uniform sampler2DShadow uSunShadowMap;'
      : 'uniform sampler2D uSunShadowMap;';

  const sampleExpr =
    shadowMode === 'pcf'
      ? 'texture( uSunShadowMap, vec3( sc.xy, sc.z - 0.0012 ) )'
      : 'step( sc.z - 0.0012, texture( uSunShadowMap, sc.xy ).r )';

  return /* glsl */ `
    precision highp float;
    precision highp sampler2DShadow;

    ${samplerDecl}
    uniform mat4 uSunShadowMatrix;
    uniform vec3 uSunDir;
    uniform vec3 uSunColor;
    uniform float uEveningSky;
    uniform float uRealisticSky;
    uniform float uHazeBaseY;
    uniform float uTime;
    uniform float uSliceStep;
    uniform float uHasShadow;
    uniform sampler2D uNoiseMap;

    in vec3 vWorldPos;
    out vec4 fragColor;

    float ignNoise( vec2 p ) {
      return fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) );
    }

    float evalSliceSunlit( vec3 p ) {
      if ( uHasShadow < 0.5 ) return 1.0;
      vec4 sc = uSunShadowMatrix * vec4( p, 1.0 );
      sc.xyz /= sc.w;
      if ( sc.x <= 0.002 || sc.x >= 0.998 || sc.y <= 0.002 || sc.y >= 0.998 || sc.z <= 0.0 || sc.z >= 1.0 ) {
        return 0.65;
      }
      return ${sampleExpr};
    }

    void main() {
      vec3 toFrag = vWorldPos - cameraPosition;
      float fragDist = length( toFrag );
      vec3 rayDir = toFrag / max( fragDist, 0.0001 );

      // Henyey-Greenstein Mie forward-scattering phase toward the low sun
      float cosTheta = dot( rayDir, normalize( uSunDir ) );
      float g = 0.64;
      float g2 = g * g;
      float hg = ( 1.0 - g2 ) / ( 4.0 * 3.14159 * pow( max( 0.12, 1.0 + g2 - 2.0 * g * cosTheta ), 1.5 ) );
      float phase = clamp( hg * 1.05 + 0.18, 0.14, 3.0 );

      // Two jittered sub-steps strictly in front of the hardware depth-tested slice
      float j0 = ignNoise( gl_FragCoord.xy + vec2( 0.0, uSliceStep * 3.7 ) );
      float j1 = fract( j0 + 0.5 );

      float accumLit = 0.0;
      for ( int k = 0; k < 2; k++ ) {
        float jitter = ( k == 0 ? j0 : j1 );
        float sampleDist = max( 1.5, fragDist - jitter * uSliceStep );
        vec3 sp = cameraPosition + rayDir * sampleDist;

        // Height-stratified cold-air mist density: thick near ground/road, fading cleanly higher up
        float relH = max( sp.y - uHazeBaseY, 0.0 );
        float heightDensity = exp( -0.105 * relH ) * smoothstep( -1.8, 0.2, sp.y - uHazeBaseY );

        // Gentle drifting alpine valley mist variation
        float wisp = 0.72 + 0.56 * texture(
          uNoiseMap,
          sp.xz * 0.024 + vec2( uTime * 0.015, -uTime * 0.009 )
        ).r;

        float lit = evalSliceSunlit( sp );
        accumLit += lit * heightDensity * wisp;
      }

      accumLit *= 0.5;

      // Soft near-camera fade so beams don't wash out the immediate rear of the 4x4
      float nearFade = smoothstep( 5.0, 14.0, fragDist );
      float farFade = 1.0 - smoothstep( 58.0, 78.0, fragDist );

      vec3 beamTint;
      if ( uEveningSky > 0.5 ) {
        beamTint = mix( vec3( 1.00, 0.64, 0.48 ), vec3( 1.00, 0.82, 0.62 ), smoothstep( 0.15, 0.88, cosTheta ) );
      } else if ( uRealisticSky > 0.5 ) {
        beamTint = vec3( 1.00, 0.92, 0.78 );
      } else {
        beamTint = vec3( 0.92, 0.95, 1.00 );
      }

      // Additive sunlit shaft contribution (0 inside deodar tree shadows -> dark shadow cuts!)
      float strength = accumLit * phase * nearFade * farFade * ( uSliceStep * 0.0155 );
      vec3 finalCol = beamTint * strength;
      fragColor = vec4( finalCol, clamp( strength, 0.0, 1.0 ) );
    }
  `;
}

/**
 * Builds an open volumetric beam cone oriented from z = 0 (lens) to z = +length (far beam).
 */
function buildHeadlightConeMesh(rNear, rFar, length, material, name) {
  const geo = new THREE.CylinderGeometry(rFar, rNear, length, 24, 1, true);
  geo.translate(0, length * 0.5, 0);
  geo.rotateX(Math.PI / 2);

  const mesh = new THREE.Mesh(geo, material);
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.renderOrder = 9;
  return mesh;
}

export const volumetricHazeBeamsTechnique = {
  id: 'volumetric-haze-beams',
  name: 'Volumetric Haze & Beams',
  description: 'Visible headlight beams in cold air, thicker ground-hugging valley haze, and deodar tree shadows cutting through sunlit shafts.',
  defaultEnabled: true,

  enable(ctx, state) {
    const { scene, renderer, car, materialBank, lighting } = ctx;
    materialBank.setRenderer(renderer);

    if (!state.built) {
      const tex = materialBank.getProceduralTextures();
      const noiseMap = tex.layeredNoiseMap;

      // 1. Visible volumetric headlight & fog-lamp cones attached to car.chassis
      state.beamUniformsCore = {
        uBeamLength: { value: 28.0 },
        uBeamColor: { value: new THREE.Color(0xfff1cf) },
        uIntensity: { value: 0.45 },
        uTime: { value: 0.0 },
        uNoiseMap: { value: noiseMap },
      };
      state.beamUniformsOuter = {
        uBeamLength: { value: 24.0 },
        uBeamColor: { value: new THREE.Color(0xffdfa6) },
        uIntensity: { value: 0.27 },
        uTime: { value: 0.0 },
        uNoiseMap: { value: noiseMap },
      };
      state.beamUniformsFog = {
        uBeamLength: { value: 14.0 },
        uBeamColor: { value: new THREE.Color(0xffb84d) },
        uIntensity: { value: 0.30 },
        uTime: { value: 0.0 },
        uNoiseMap: { value: noiseMap },
      };

      const makeBeamMat = (uniforms) =>
        new THREE.ShaderMaterial({
          vertexShader: HEADLIGHT_BEAM_VERTEX,
          fragmentShader: HEADLIGHT_BEAM_FRAGMENT,
          uniforms,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.FrontSide,
          fog: false,
        });

      const coreMat = makeBeamMat(state.beamUniformsCore);
      const outerMat = makeBeamMat(state.beamUniformsOuter);
      const fogMat = makeBeamMat(state.beamUniformsFog);

      state.headlightGroup = new THREE.Group();
      state.headlightGroup.name = 'volumetric-headlight-beams';

      // Twin main round headlights (fanned slightly outward & pitched slightly toward road so clearly visible from chase cam)
      for (const side of [-1, 1]) {
        const lx = side * 0.62;
        const innerCone = buildHeadlightConeMesh(0.14, 2.55, 28.0, coreMat, `headlight-core-${side}`);
        innerCone.position.set(lx, 0.92, 1.98);
        innerCone.rotation.set(0.055, side * 0.095, 0);
        state.headlightGroup.add(innerCone);

        const outerCone = buildHeadlightConeMesh(0.18, 4.4, 24.0, outerMat, `headlight-halo-${side}`);
        outerCone.position.set(lx, 0.92, 1.98);
        outerCone.rotation.set(0.05, side * 0.125, 0);
        state.headlightGroup.add(outerCone);

        // Compact warm amber fog-lamp beams on bull bar
        const fogCone = buildHeadlightConeMesh(0.10, 1.9, 14.0, fogMat, `foglight-beam-${side}`);
        fogCone.position.set(side * 0.28, 0.72, 2.14);
        fogCone.rotation.set(0.08, side * 0.10, 0);
        state.headlightGroup.add(fogCone);
      }

      // Fallback subtle warm road-pool SpotLight used only when Realistic Scene is OFF
      state.fallbackHeadlight = new THREE.SpotLight(0xffe6b3, 42, 46, Math.PI * 0.28, 0.65, 1.35);
      state.fallbackHeadlight.position.set(0, 0.98, 2.08);
      const spotTarget = new THREE.Object3D();
      spotTarget.position.set(0, -0.45, 24.0);
      state.headlightGroup.add(spotTarget);
      state.fallbackHeadlight.target = spotTarget;
      state.headlightGroup.add(state.fallbackHeadlight);

      car.chassis.add(state.headlightGroup);

      // 2. Depth-tested frustum-aligned volumetric sunbeam slices (tree shadows cut through sunlight!)
      state.sliceGroup = new THREE.Group();
      state.sliceGroup.name = 'volumetric-sunbeam-slices';

      const baseSliceGeo = new THREE.PlaneGeometry(1, 1);

      state.sliceUniformBase = {
        uSunShadowMap: { value: null },
        uSunShadowMatrix: { value: lighting.mainLight.shadow.matrix },
        uSunDir: materialBank.sharedUniforms.uSunDir,
        uSunColor: materialBank.sharedUniforms.uSunColor,
        uEveningSky: materialBank.sharedUniforms.uEveningSky,
        uRealisticSky: materialBank.sharedUniforms.uRealisticSky,
        uHazeBaseY: materialBank.sharedUniforms.uHazeBaseY,
        uTime: materialBank.sharedUniforms.uHazeTime,
        uHasShadow: { value: 0.0 },
        uNoiseMap: { value: noiseMap },
      };

      state.slices = [];
      for (let i = 0; i < SLICE_DISTANCES.length; i++) {
        const dist = SLICE_DISTANCES[i];
        const prevDist = i === 0 ? 3.5 : SLICE_DISTANCES[i - 1];
        const sliceStep = dist - prevDist;

        const matBasic = new THREE.ShaderMaterial({
          glslVersion: THREE.GLSL3,
          vertexShader: GODRAY_SLICE_VERTEX_GLSL3,
          fragmentShader: makeGodraySliceFragmentGLSL3('basic'),
          uniforms: {
            ...state.sliceUniformBase,
            uSliceStep: { value: sliceStep },
          },
          transparent: true,
          depthTest: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          fog: false,
        });

        const matPcf = new THREE.ShaderMaterial({
          glslVersion: THREE.GLSL3,
          vertexShader: GODRAY_SLICE_VERTEX_GLSL3,
          fragmentShader: makeGodraySliceFragmentGLSL3('pcf'),
          uniforms: {
            ...state.sliceUniformBase,
            uSliceStep: { value: sliceStep },
          },
          transparent: true,
          depthTest: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          fog: false,
        });

        const mesh = new THREE.Mesh(baseSliceGeo, matBasic);
        mesh.name = `volumetric-slice-${i}`;
        mesh.frustumCulled = false;
        mesh.renderOrder = 5;

        // Sync live shadow map texture & sampler-compatible shader right before drawing
        mesh.onBeforeRender = (rnd) => {
          const sun = lighting.mainLight;
          const mapTex = sun.shadow && sun.shadow.map ? sun.shadow.map.texture : null;
          state.sliceUniformBase.uSunShadowMap.value = mapTex;
          state.sliceUniformBase.uHasShadow.value = mapTex && rnd.shadowMap.enabled ? 1.0 : 0.0;
        };

        state.sliceGroup.add(mesh);
        state.slices.push({ mesh, dist, matBasic, matPcf });
      }

      scene.add(state.sliceGroup);
      state.tmpForward = new THREE.Vector3();
      state.built = true;
    }

    // Ensure shadows exist if running standalone so tree shadows still cut through sunlight
    if (!renderer.shadowMap.enabled) {
      state.ownedShadowEnable = true;
      renderer.shadowMap.enabled = true;
      lighting.mainLight.castShadow = true;
      if (!lighting.mainLight.target.parent) {
        scene.add(lighting.mainLight.target);
      }
      ctx.environment.deodarGroup.traverse((o) => {
        if (o.isMesh) o.castShadow = true;
      });
      ctx.car.root.traverse((o) => {
        if (o.isMesh) o.castShadow = true;
      });
    } else {
      state.ownedShadowEnable = false;
    }

    state.headlightGroup.visible = true;
    state.sliceGroup.visible = true;
    syncSliceTransformsAndMode(ctx, state);

    materialBank.sharedUniforms.uHazeBaseY.value = car.state.pos.y - 0.85;
    materialBank.setFeature('volumetricHaze', true);
  },

  disable(ctx, state) {
    if (!state.built) return;
    const { renderer, lighting, materialBank } = ctx;

    state.headlightGroup.visible = false;
    state.sliceGroup.visible = false;

    if (state.ownedShadowEnable && !materialBank.featureFlags.realistic && !materialBank.featureFlags.pcssShadows) {
      renderer.shadowMap.enabled = false;
      lighting.mainLight.castShadow = false;
      ctx.environment.deodarGroup.traverse((o) => {
        if (o.isMesh) o.castShadow = false;
      });
      ctx.car.root.traverse((o) => {
        if (o.isMesh) o.castShadow = false;
      });
    }
    state.ownedShadowEnable = false;

    materialBank.setFeature('volumetricHaze', false);
  },

  update(ctx, _dt, elapsed, state) {
    if (!state.built || !state.headlightGroup.visible) return;
    const { car, materialBank } = ctx;

    // Update animated cold-air mist & local ground-haze elevation
    state.beamUniformsCore.uTime.value = elapsed;
    state.beamUniformsOuter.uTime.value = elapsed;
    state.beamUniformsFog.uTime.value = elapsed;
    materialBank.sharedUniforms.uHazeTime.value = elapsed;
    materialBank.sharedUniforms.uHazeBaseY.value = car.state.pos.y - 0.85;

    // Boost beam contrast slightly during twilight evening sky vs bright daytime
    const isEvening = materialBank.featureFlags.eveningSky;
    state.beamUniformsCore.uIntensity.value = isEvening ? 0.48 : 0.32;
    state.beamUniformsOuter.uIntensity.value = isEvening ? 0.28 : 0.18;
    state.beamUniformsFog.uIntensity.value = isEvening ? 0.30 : 0.19;

    // Use fallback headlight SpotLight only when Realistic Scene isn't already providing one
    state.fallbackHeadlight.visible = !materialBank.featureFlags.realistic;

    syncSliceTransformsAndMode(ctx, state);
  },

  onResize(ctx, _w, _h, state) {
    if (!state.built || !state.sliceGroup.visible) return;
    syncSliceTransformsAndMode(ctx, state);
  },
};

function syncSliceTransformsAndMode(ctx, state) {
  const { camera, renderer, lighting } = ctx;
  camera.updateMatrixWorld();

  // Pick the WebGL2-safe shadow sampler material matching renderer.shadowMap.type
  const usePcfSampler = renderer.shadowMap.type === THREE.PCFShadowMap;
  const sun = lighting.mainLight;
  const mapTex = sun.shadow && sun.shadow.map ? sun.shadow.map.texture : null;
  state.sliceUniformBase.uSunShadowMap.value = mapTex;
  state.sliceUniformBase.uHasShadow.value = mapTex && renderer.shadowMap.enabled ? 1.0 : 0.0;

  const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
  const aspect = camera.aspect;
  camera.getWorldDirection(state.tmpForward);

  for (let i = 0; i < state.slices.length; i++) {
    const s = state.slices[i];
    const targetMat = usePcfSampler ? s.matPcf : s.matBasic;
    if (s.mesh.material !== targetMat) {
      s.mesh.material = targetMat;
    }

    const h = 2.0 * s.dist * tanHalfFov * 1.06;
    const w = h * aspect;
    s.mesh.position.copy(camera.position).addScaledVector(state.tmpForward, s.dist);
    s.mesh.quaternion.copy(camera.quaternion);
    s.mesh.scale.set(w, h, 1.0);
  }
}
