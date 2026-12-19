/**
 * Tornado funnel (owner reference 2026-12-05): a white, streaky, semi-transparent funnel of ribbon bands that spiral up,
 * narrow at the ground and wide at the top. Shared by the course `tornado` element (course-scene.js) and the Tornado
 * power-up (global-hazards.js).
 *
 * Presentation only. The shape is a unit open cylinder bent in the vertex shader, so every DISPLAY `tornado.*` setting is a
 * uniform written by update() each frame: the dev tuner changes it live, with nothing rebuilt. Two shells (an outer one and a
 * fainter inner one turning a little faster, half a band out of step) give the layered, wind-torn look. Original art: only
 * the feel comes from the reference.
 */

const VERTEX = `
  uniform float uTime, uHeight, uBottom, uTop, uSway, uShell;
  varying vec2 vUv;
  void main() {
    float u = position.y + 0.5; // 0 at the ground, 1 at the top
    float r = mix(uBottom, uTop, pow(u, 1.7)) * uShell;
    vec2 dir = normalize(position.xz + vec2(1e-6));
    vec2 lean = vec2(sin(uTime * 0.9 + u * 2.6), cos(uTime * 0.7 + u * 2.1)) * uSway * u; // the funnel snakes, more toward the top
    vec3 p = vec3(dir.x * r + lean.x, u * uHeight, dir.y * r + lean.y);
    vUv = vec2(uv.x, u);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }`;

const FRAGMENT = `
  uniform float uTime, uBands, uTwist, uSpin, uOpacity, uStreaks, uInk, uPhase;
  varying vec2 vUv;
  float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }
  void main() {
    float n = floor(uBands + 0.5), u = vUv.y;
    float phase = vUv.x + uTwist * u - uSpin * uTime + uPhase / n; // whole turns around the funnel, so the seam never shows
    float b = fract(phase * n), id = mod(floor(phase * n), n); // the same band keeps its number across the seam
    float body = smoothstep(0.0, 0.06, b) * (1.0 - smoothstep(0.62, 0.74, b)); // a broad ribbon: soft edges, a narrow gap between bands
    // Streaks: each band breaks into wisps that race up along it, and fine lines run with the wind across it.
    float wisp = 0.5 + 0.5 * sin(u * (9.0 + 5.0 * hash(id + 3.0)) - uTime * (3.0 + 2.0 * hash(id)) + hash(id + 7.0) * 6.28);
    float lines = 0.85 + 0.15 * sin(b * 30.0 + u * 6.0);
    float a = body * mix(1.0, (0.35 + 0.65 * smoothstep(0.1, 0.7, wisp)) * lines, uStreaks);
    a *= smoothstep(0.0, 0.1, u) * (1.0 - smoothstep(0.82, 1.0, u)); // frays out at the ground and the top
    float edge = smoothstep(0.52, 0.64, b) * (1.0 - smoothstep(0.64, 0.72, b)); // trailing edge of the band
    vec3 white = gl_FrontFacing ? vec3(1.0) : vec3(0.78, 0.82, 0.9); // the inside of the far wall is in shade
    vec3 c = mix(white, vec3(0.05, 0.04, 0.09), edge * uInk);
    a *= uOpacity;
    if (a < 0.01) discard;
    gl_FragColor = vec4(c, a);
  }`;

/** Shells: [radius multiplier, opacity multiplier, spin multiplier, band phase]. */
const SHELLS = [[1, 1, 1, 0], [0.62, 0.55, 1.35, 0.5]];

/**
 * @param {object} THREE
 * @param {{height:number, bottom:number, top:number, spin?:number}} shape World units; spin is +1 or -1 (turn direction)
 * @param {(resource:object)=>object} [own] Records geometries and materials for the caller to dispose
 * @returns {{root:object, update:(t:number, look:object, k?:number)=>void, uniforms:object[]}} update takes the DISPLAY `tornado` group and a 0..1 fade
 */
export function createTornadoFunnel(THREE, { height, bottom, top, spin = 1 }, own = r => r) {
  const root = new THREE.Group();
  root.name = 'tornado-funnel';
  const geometry = own(new THREE.CylinderGeometry(1, 1, 1, 48, 28, true));
  const uniforms = SHELLS.map(([shell, , , phase], i) => {
    const u = {
      uTime: { value: 0 }, uHeight: { value: height }, uBottom: { value: bottom }, uTop: { value: top }, uSway: { value: 0 }, uShell: { value: shell },
      uBands: { value: 6 }, uTwist: { value: 1 }, uSpin: { value: 0 }, uOpacity: { value: 0 }, uStreaks: { value: 0 }, uInk: { value: 0 }, uPhase: { value: phase },
    };
    const material = own(new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: u, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false; // the shape is made in the vertex shader, so the unit cylinder's bounds are wrong
    mesh.renderOrder = 4 - i; // the inner shell first, the outer one over it
    root.add(mesh);
    return u;
  });
  return {
    root,
    uniforms,
    update(t, look, k = 1) {
      uniforms.forEach((u, i) => {
        const [, alpha, turn] = SHELLS[i];
        u.uTime.value = t;
        u.uHeight.value = height * k;
        u.uBottom.value = bottom * look.baseWidth * k;
        u.uTop.value = top * look.topWidth * k;
        u.uSway.value = look.sway * 6;
        u.uBands.value = look.bands;
        u.uTwist.value = look.twist * spin;
        u.uSpin.value = look.spinSpeed * turn * spin;
        u.uOpacity.value = look.opacity * alpha * Math.min(1, k * 1.5);
        u.uStreaks.value = look.streaks;
        u.uInk.value = look.ink;
      });
    },
  };
}
