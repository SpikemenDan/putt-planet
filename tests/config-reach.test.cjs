// Non-default settings reach the code that reads them. DISPLAY: every setting, measured on its real consumers (the aim guide and
// the renderer; the input adapter's use of arrowMaxLength is covered in input.test.cjs). TUNING: representative settings, run in
// child processes whose TUNING is built with overrides by a test-only loader hook, measured on the real simulation, input and
// effects code. The static "read by" evidence for every TUNING setting is in config-meta.test.cjs.
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { JSDOM } = require('jsdom');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '..');
const url = rel => pathToFileURL(path.join(root, rel)).href;
let passed = 0;
async function scenario(name, fn) { await fn(); passed++; console.log('PASS ' + name); }

(async () => {
  const THREE = await import('three');
  const { createDisplay, DEFAULT_DISPLAY, DISPLAY_FIELDS } = await import(url('src/shared/display.js'));
  const { createAimGuide } = await import(url('src/render/actors.js'));
  const { createGameRenderer, createGameView } = await import(url('src/render/index.js'));
  const { createCourseData } = await import(url('src/courses/index.js'));

  const guideMeasure = display => {
    const guide = createAimGuide(THREE, display);
    guide.show(new THREE.Vector3(0, 5, 0), { charge: 1, angle: 0 }); // no explicit length: the guide uses display.aim.arrowMaxLength
    const p = guide.arrow.geometry.attributes.position;
    return {
      length: +p.getX(7).toFixed(4), shaft: +Math.abs(p.getZ(0)).toFixed(4), head: +Math.abs(p.getZ(6)).toFixed(4),
      headLength: +(p.getX(7) - p.getX(6)).toFixed(4), opacity: +guide.arrow.material.opacity.toFixed(4),
    };
  };

  const { definitions } = createCourseData();
  const ballScale = display => {
    const dom = new JSDOM('<canvas></canvas>');
    const canvas = dom.window.document.querySelector('canvas');
    const ctx = new Proxy({}, { get: (_, key) => key === 'measureText' ? () => ({ width: 10 }) : key === 'createRadialGradient' ? () => ({ addColorStop() {} }) : () => {}, set: () => true });
    dom.window.HTMLCanvasElement.prototype.getContext = () => ctx;
    const env = new THREE.Texture();
    const namespace = { ...THREE, PMREMGenerator: class { fromScene() { return { texture: env, dispose() {} }; } dispose() {} } };
    const backend = { capabilities: { getMaxAnisotropy: () => 4 }, shadowMap: {}, info: { memory: { geometries: 0, textures: 0 }, programs: [], render: { calls: 0, triangles: 0 } }, setSize() {}, setPixelRatio() {}, render() {}, dispose() {} };
    const renderer = createGameRenderer({ THREE: namespace, canvas, random: () => 0.37, createWebGLRenderer: () => backend, display });
    const view = createGameView({ renderer });
    view.setCourse(definitions[0], 0);
    view.frame({ now: 16, dt: 0.016, local: { x: 10, y: 20, z: 0, vx: 0, vy: 0, moving: false, mode: 'play', color: 0 } });
    const out = { scale: renderer.localBall.scale.x, y: renderer.localBall.position.y };
    view.dispose();
    dom.window.close();
    return out;
  };
  // The ribbon funnel (2026-12-05) of a course tornado and of a placed Tornado power-up, read from the real scene after a frame.
  const tornadoMeasure = display => {
    const dom = new JSDOM('<canvas></canvas>');
    const canvas = dom.window.document.querySelector('canvas');
    const ctx = new Proxy({}, { get: (_, key) => key === 'measureText' ? () => ({ width: 10 }) : key === 'createRadialGradient' ? () => ({ addColorStop() {} }) : () => {}, set: () => true });
    dom.window.HTMLCanvasElement.prototype.getContext = () => ctx;
    const backend = { capabilities: { getMaxAnisotropy: () => 4 }, shadowMap: {}, info: { memory: { geometries: 0, textures: 0 }, programs: [], render: { calls: 0, triangles: 0 } }, setSize() {}, setPixelRatio() {}, render() {}, dispose() {} };
    const renderer = createGameRenderer({ THREE, canvas, random: () => 0.37, createWebGLRenderer: () => backend, display });
    const view = createGameView({ renderer });
    view.setCourse({ ...definitions[0], tornado: [[200, 150, 60, -240]] }, 0);
    const hazard = { id: 1, kind: 'tornado', seed: 7, startTime: 0, endTime: 20, x: 300, y: 200 };
    view.frame({ now: 2000, dt: 0.016, hazardTime: 5, globalHazards: [hazard], local: { x: 10, y: 20, z: 0, vx: 0, vy: 0, moving: false, mode: 'play', color: 0 } });
    const funnels = [];
    renderer.scene.traverse(o => { if (o.name === 'tornado-funnel') funnels.push(o.children[0].material.uniforms); });
    const pick = u => ({ bands: u.uBands.value, opacity: u.uOpacity.value, twist: Math.abs(u.uTwist.value), spin: Math.abs(u.uSpin.value), bottom: u.uBottom.value, top: u.uTop.value, streaks: u.uStreaks.value, sway: u.uSway.value, ink: u.uInk.value });
    const out = funnels.map(pick);
    view.dispose();
    dom.window.close();
    return out;
  };
  // VIS-E: the world atmosphere on a course tagged Ares or Luna, measured over a stretch of frames (gusts and flares vary with time).
  const atmosphereMeasure = (display, world) => {
    const dom = new JSDOM('<canvas></canvas>');
    const canvas = dom.window.document.querySelector('canvas');
    const ctx = new Proxy({}, { get: (_, key) => key === 'measureText' ? () => ({ width: 10 }) : key === 'createRadialGradient' ? () => ({ addColorStop() {} }) : () => {}, set: () => true });
    dom.window.HTMLCanvasElement.prototype.getContext = () => ctx;
    const backend = { capabilities: { getMaxAnisotropy: () => 4 }, shadowMap: {}, info: { memory: { geometries: 0, textures: 0 }, programs: [], render: { calls: 0, triangles: 0 } }, setSize() {}, setPixelRatio() {}, render() {}, dispose() {} };
    const renderer = createGameRenderer({ THREE, canvas, random: () => 0.37, createWebGLRenderer: () => backend, display });
    const view = createGameView({ renderer });
    view.setCourse({ ...definitions[0], world }, 0);
    const out = { aresStreaks: 0, aresDust: 0, lunaDust: 0, lunaSolar: 0, wash: 0 };
    for (let t = 0; t < 30; t += 0.25) {
      view.frame({ now: t * 1000, dt: 0.25, local: { x: 10, y: 20, z: 0, vx: 0, vy: 0, moving: false, mode: 'play', color: 0 } });
      const a = renderer.atmosphere;
      for (const k of ['aresStreaks', 'aresDust', 'lunaDust', 'lunaSolar']) out[k] = Math.max(out[k], a.drawn[k]);
      out.wash = Math.max(out.wash, a.wash);
    }
    view.dispose();
    dom.window.close();
    return out;
  };

  await scenario('DISPLAY: each setting changes exactly its own measurement on the aim guide and the renderer', async () => {
    const base = guideMeasure(DEFAULT_DISPLAY);
    assert.deepEqual(base, { length: 100, shaft: 2.6, head: 7, headLength: 14, opacity: 0.92 });
    const expectations = {
      'aim.arrowMaxLength': ['length', 140, { length: 140, headLength: 14 }],
      'aim.arrowShaftHalfWidth': ['shaft', 4, { shaft: 4 }],
      'aim.arrowHeadHalfWidth': ['head', 9, { head: 9 }],
      'aim.arrowHeadLength': ['headLength', 20, { headLength: 20 }],
      'aim.arrowOpacity': ['opacity', 0.5, { opacity: 0.5 }],
    };
    for (const [pathName, [, value, expected]] of Object.entries(expectations)) {
      const [group, key] = pathName.split('.');
      const measured = guideMeasure(createDisplay({ [group]: { [key]: value } }));
      assert.deepEqual(measured, { ...base, ...expected }, `${pathName} reaches the aim guide and nothing else changes`);
    }
    const normal = ballScale(DEFAULT_DISPLAY);
    const big = ballScale(createDisplay({ ball: { visualScale: 2 } }));
    assert.equal(normal.scale, 1);
    assert.equal(big.scale, 2, 'ball.visualScale reaches the renderer');
    assert.ok(Math.abs((big.y - normal.y) - 5) < 1e-9, 'and its resting height');
    // Loading screen (src/render/planet-scene.js): each setting changes exactly its own measurement.
    const THREE = await import(url('node_modules/three/build/three.module.js'));
    const { createPlanetScene } = await import(url('src/render/planet-scene.js'));
    const { buildPlanet, mulberry32 } = await import(url('src/render/planet-data.js'));
    const sharedPlanet = buildPlanet(mulberry32(9));
    const loadingMeasure = display => {
      const dom = new JSDOM('<canvas></canvas>', { pretendToBeVisual: true });
      dom.window.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: (_, k) => (k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : () => {}), set: () => true });
      const canvas = dom.window.document.querySelector('canvas');
      canvas.getBoundingClientRect = () => ({ width: 1280, height: 720 });
      let seen = null;
      const createWebGLRenderer = () => ({ render(scene) { seen = scene; }, setPixelRatio() {}, getPixelRatio: () => 1, setSize() {}, setClearColor() {}, dispose() {}, capabilities: { getMaxAnisotropy: () => 1 } });
      const scene = createPlanetScene({ THREE, canvas, display, random: mulberry32(9), planet: sharedPlanet, win: dom.window, createWebGLRenderer });
      scene.start();
      scene.step(0.5);
      seen.updateMatrixWorld(true);
      const axis = new THREE.Vector3(0, 1, 0).applyQuaternion(seen.children.find(o => o.isGroup).quaternion);
      let glow = null, gate = null, dim = null;
      seen.traverse(o => { const u = o.material?.uniforms; if (u?.atmosphere && glow === null) glow = u.atmosphere.value; if (u?.cloudGate && gate === null) gate = u.cloudGate.value; if (u?.dim && dim === null) dim = u.dim.value; });
      const cloudLead = seen.children.find(o => o.isGroup).children.map(g => g.rotation.y);
      const out = { spin: scene.spin, axisX: axis.x, glow, gate, dim, cloudLead: cloudLead[1] - cloudLead[0], traffic: scene.traffic, stats: scene.stats, camera: scene.cameraPosition };
      scene.dispose(); dom.window.close();
      return out;
    };
    const lbase = loadingMeasure(DEFAULT_DISPLAY);
    const changed = (key, value) => loadingMeasure(createDisplay({ loading: { [key]: value } }));
    assert.ok(Math.abs(changed('spinSpeed', 40).spin - 20) < 1e-9 && Math.abs(lbase.spin - 2) < 1e-9, 'loading.spinSpeed turns the planet');
    assert.ok(changed('horizonHeight', 0.8).stats.limb < lbase.stats.limb && changed('horizonHeight', 0.8).stats.cameraHeight > lbase.stats.cameraHeight, 'loading.horizonHeight moves the horizon down the screen');
    assert.ok(changed('axisTilt', -40).axisX < lbase.axisX - 0.01 || changed('axisTilt', -40).axisX > lbase.axisX + 0.01, 'loading.axisTilt reorients the planet');
    assert.ok(changed('cloudCover', 1).stats.deckClouds > lbase.stats.deckClouds && changed('cloudCover', 0).stats.deckClouds === 0, 'loading.cloudCover sets the high clouds');
    assert.ok(changed('cloudCover', 1).gate < lbase.gate, 'and the cloud layer on the planet');
    assert.ok(changed('cloudDrift', 4).cloudLead > lbase.cloudLead, 'loading.cloudDrift slides the clouds ahead of the ground');
    assert.deepEqual(lbase.traffic, { planes: 3, boats: 9, satellites: 2 });
    assert.ok(changed('atmosphere', 0.1).glow < lbase.glow && changed('atmosphere', 1).glow > lbase.glow, 'loading.atmosphere sets the air glow');
    assert.ok(changed('atmosphereHeight', 0.8).stats.airTop > lbase.stats.airTop && Math.abs(lbase.stats.airTop - 162) < 1e-9, 'loading.atmosphereHeight lifts the top of the air');
    assert.ok(changed('citySize', 3).stats.tallestCity > lbase.stats.tallestCity * 1.5 && lbase.stats.tallestCity > 5 && lbase.stats.tallestCity < 10, 'loading.citySize makes the skylines taller; by default the tallest stands clear of the ground but below the big mountains');
    assert.ok(Math.abs(changed('outlineWidth', 3).stats.ink - 3) < 1e-9 && Math.abs(lbase.stats.ink - 1.6) < 1e-9, 'loading.outlineWidth sets the ink width in pixels at 1280 wide');
    assert.ok(Math.abs(lbase.dim - 0.72) < 1e-9 && Math.abs(changed('backgroundDim', 0.3).dim - 0.3) < 1e-9, 'loading.backgroundDim dims Luna and Ares in the horizon sky');
    assert.ok(Math.abs(changed('lunaSize', 1).stats.lunaPixels * 2 - lbase.stats.lunaPixels) < 1e-6 && changed('lunaSize', 1).stats.lunaPixels > 5 && changed('lunaSize', 1).stats.lunaPixels < 16, 'loading.lunaSize scales Luna, and 1 is its true size at the real distance');
    assert.equal(changed('planes', 2).traffic.planes, 2, 'loading.planes sets the number of planes');
    assert.equal(changed('boats', 5).traffic.boats, 5, 'loading.boats sets the number of boats');
    assert.equal(changed('satellites', 6).traffic.satellites, 6, 'loading.satellites sets the number of satellites');
    { // loading.paintedMaps: the painted maps replace the procedural surfaces once loaded, and 0 brings the procedural ones back.
      const live = structuredClone(DEFAULT_DISPLAY);
      const dom = new JSDOM('<canvas></canvas>', { pretendToBeVisual: true });
      dom.window.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: (_, k) => (k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : () => {}), set: () => true });
      const canvas = dom.window.document.querySelector('canvas');
      canvas.getBoundingClientRect = () => ({ width: 1280, height: 720 });
      let seen = null;
      const createWebGLRenderer = () => ({ render(s) { seen = s; }, setPixelRatio() {}, getPixelRatio: () => 1, setSize() {}, setClearColor() {}, dispose() {}, capabilities: { getMaxAnisotropy: () => 1 } });
      const loaded = {}, loadMap = ({ name, flipY = true }) => Promise.resolve(loaded[name] = Object.assign(new THREE.DataTexture(new Uint8Array(4), 1, 1), { flipY, mapName: name }));
      const scene = createPlanetScene({ THREE, canvas, display: live, random: mulberry32(9), planet: sharedPlanet, win: dom.window, createWebGLRenderer, loadMap });
      await new Promise(resolve => setTimeout(resolve, 0));
      scene.start(); scene.step(0.1);
      const surfaces = () => { const out = { gaia: null, maps: [] }; seen.traverse(o => { const u = o.material?.uniforms; if (u?.mapOn) out.gaia = u.mapOn.value; if (o.material?.map?.image?.width === 512) out.maps.push('procedural'); if (o.material?.map?.mapName) out.maps.push(o.material.map.mapName); }); return out; };
      const on = surfaces();
      assert.deepEqual(scene.stats.paintedMaps, ['gaia', 'ares', 'luna'], 'all three painted maps are in use by default');
      assert.ok(on.gaia === 1 && on.maps.includes('ares') && on.maps.includes('luna'), 'Gaia samples its painting; Ares and Luna wear theirs');
      assert.equal(loaded.gaia.flipY, false, 'Gaia keeps row 0 at the north, as the shader samples the flat master map');
      live.loading.paintedMaps = 0; scene.step(0.1);
      const off = surfaces();
      assert.ok(off.gaia === 0 && !off.maps.includes('ares') && !off.maps.includes('luna') && off.maps.filter(m => m === 'procedural').length === on.maps.filter(m => m === 'procedural').length + 2 && scene.stats.paintedMaps.length === 0, 'loading.paintedMaps 0 brings back the procedural surfaces');
      scene.dispose(); dom.window.close();
    }
    { // atlas (the 3D level select): the painted map, the close-up detail, the course flags and the camera flight.
      const { createAtlasScene, PAINTED_SEA } = await import(url('src/render/atlas-scene.js'));
      const { GAIA_REGIONS } = await import(url('src/shared/gaia-map.js'));
      const polarSites = GAIA_REGIONS.find(r => r.id === 'polar').maps.slice(0, 3);
      const live = structuredClone(DEFAULT_DISPLAY);
      const dom = new JSDOM('<canvas></canvas>', { pretendToBeVisual: true });
      dom.window.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: (_, k) => (k === 'createRadialGradient' || k === 'createLinearGradient' || k === 'createPattern' ? () => ({ addColorStop() {} }) : k === 'getImageData' || k === 'createImageData' ? (x, y, w = 1, h = 1) => ({ data: new Uint8ClampedArray(Math.max(1, w * h) * 4), width: w, height: h }) : k === 'measureText' ? () => ({ width: 10 }) : () => {}), set: () => true });
      const canvas = dom.window.document.querySelector('canvas');
      canvas.getBoundingClientRect = () => ({ width: 1280, height: 720 });
      dom.window.requestAnimationFrame = () => 1; // flights are stepped by hand
      const createWebGLRenderer = () => ({ render() {}, setPixelRatio() {}, setSize() {}, setClearColor() {}, dispose() {}, capabilities: { getMaxAnisotropy: () => 1 } });
      const loadMap = ({ name }) => Promise.resolve(Object.assign(new THREE.DataTexture(new Uint8Array(4), 1, 1), { mapName: name }));
      const hadPath = 'Path2D' in globalThis; // the procedural map draws its coasts as Path2D outlines; the stub context ignores them
      if (!hadPath) globalThis.Path2D = class { constructor() { return new Proxy(this, { get: () => () => {} }); } };
      const atlas = createAtlasScene({ THREE, canvas, random: mulberry32(3), display: live, win: dom.window, createWebGLRenderer, loadMap });
      await new Promise(resolve => setTimeout(resolve, 0));
      atlas.start();
      assert.equal(atlas.stats.surface, 'painted', 'the atlas wears the painted Gaia map, as the menu globe does');
      assert.equal(atlas.stats.beyond, PAINTED_SEA, 'and the sea beyond the map is the painted sea');
      live.loading.paintedMaps = 0; atlas.step(0);
      assert.ok(atlas.stats.surface !== 'painted' && atlas.stats.beyond !== PAINTED_SEA, 'loading.paintedMaps 0 brings back the procedural map in the atlas too');
      live.loading.paintedMaps = 1; atlas.step(0);
      assert.equal(atlas.stats.detail, 0.8);
      live.atlas.detail = 0.2; atlas.step(0);
      assert.equal(atlas.stats.detail, 0.2, 'atlas.detail sets the close-up detail strength');
      const fly = (id, seconds) => { const go = atlas.openRegion(id); const heights = []; for (let t = 0; t < seconds + 1.5; t += 0.05) { atlas.step(0.05); heights.push(atlas.stats.eye[1]); } return go.then(() => heights); };
      const straight = Object.assign(live.atlas, { flightArc: 0, flightSeconds: 1 }) && await fly('desert', 1);
      atlas.openWorld(); for (let k = 0; k < 40; k++) atlas.step(0.05);
      live.atlas.flightArc = 0.5;
      const arced = await fly('desert', 1);
      assert.ok(Math.max(...arced) > Math.max(...straight) + 20, 'atlas.flightArc lifts the camera in the middle of the flight');
      const sizes = atlas.stats.flags;
      assert.ok(sizes.length === 4 && sizes.every(k => Math.abs(k - 1) < 1e-9), 'four flags stand on the course sites of the region at full size once they have risen');
      atlas.openWorld(); for (let k = 0; k < 40; k++) atlas.step(0.05);
      assert.deepEqual(atlas.stats.flags, [], 'no flags in the world view');
      live.atlas.flightSeconds = 2;
      const go = atlas.openRegion('polar', polarSites); for (let k = 0; k < 20; k++) atlas.step(0.05);
      assert.ok(atlas.moving, 'atlas.flightSeconds sets the flight time: still flying after a second of 2');
      for (let k = 0; k < 40; k++) atlas.step(0.05);
      await go;
      live.atlas.stagger = 0.3; live.atlas.flags = 1.5;
      atlas.openWorld(); for (let k = 0; k < 60; k++) atlas.step(0.05);
      const rise = atlas.openRegion('polar', polarSites); for (let k = 0; k < 40; k++) atlas.step(0.05);
      await rise;
      atlas.step(0.3);
      const early = atlas.stats.flags;
      assert.ok(early.length === 3 && early[0] > early[2], 'atlas.stagger: the flags rise one after another');
      for (let k = 0; k < 40; k++) atlas.step(0.05);
      assert.ok(atlas.stats.flags.every(k => Math.abs(k - 1.5) < 1e-9), 'atlas.flags sets the flag size');
      live.atlas.flags = 0; atlas.step(0);
      assert.deepEqual(atlas.stats.flags, [], 'atlas.flags 0 hides them');
      atlas.dispose(); dom.window.close();
      if (!hadPath) delete globalThis.Path2D;
    }
    const reach = m => Math.hypot(...m.camera) - 100;
    assert.ok(Math.abs(reach(lbase) - 40) < 1e-6 && Math.abs(reach(changed('cameraAltitude', 1.2)) - 120) < 1e-6, 'loading.cameraAltitude sets how high the camera flies (40 units by default, inside the air)');
    // environment (VIS-E #166): strength and density reach the Ares and Luna scenery, and only their own world's.
    const env = (values, world) => atmosphereMeasure(createDisplay({ environment: values }), world);
    const ares = env({}, 'ares'), luna = env({}, 'luna');
    assert.ok(ares.aresStreaks === 1100 && ares.aresDust === 2400 && ares.wash > 0 && ares.lunaDust === 0, 'an Ares course draws wind by default');
    assert.ok(luna.lunaDust === 2400 && luna.lunaSolar === 600 && luna.wash > 0 && luna.aresStreaks === 0, 'a Luna course draws dust and solar activity by default');
    assert.ok(env({ aresWind: 2 }, 'ares').wash > ares.wash && env({ aresWind: 0 }, 'ares').aresStreaks === 0, 'environment.aresWind sets the wind strength');
    assert.ok(env({ aresWindDensity: 0.5 }, 'ares').aresStreaks === 550 && env({ aresWindDensity: 0.5 }, 'ares').aresDust === 1200, 'environment.aresWindDensity sets the streak and grain count');
    assert.ok(env({ lunaDust: 0 }, 'luna').lunaDust === 0 && env({ lunaDust: 0 }, 'luna').lunaSolar === 600, 'environment.lunaDust hides the motes and leaves the sun particles');
    assert.ok(env({ lunaDustDensity: 2 }, 'luna').lunaDust === 4800 && env({ lunaDustDensity: 2 }, 'luna').lunaSolar === 1200, 'environment.lunaDustDensity sets the mote and particle count');
    assert.ok(env({ lunaSolar: 0 }, 'luna').wash === 0 && env({ lunaSolar: 2 }, 'luna').wash > luna.wash, 'environment.lunaSolar sets the solar flare strength');
    assert.deepEqual(env({ aresWind: 2, lunaDust: 0 }, 'gaia'), { aresStreaks: 0, aresDust: 0, lunaDust: 0, lunaSolar: 0, wash: 0 }, 'Gaia courses draw none of it');
    // tornado (2026-12-05): each setting reaches both funnels, the course tornado's and the Tornado power-up's.
    {
      const base = tornadoMeasure(DEFAULT_DISPLAY);
      assert.equal(base.length, 2, 'the course tornado and the placed Tornado both draw a ribbon funnel');
      assert.ok(base.every(f => f.bands === 5 && f.opacity > 0 && f.top > f.bottom), 'by default each funnel has 5 visible bands and widens upward');
      const tw = values => tornadoMeasure(createDisplay({ tornado: values }));
      const each = (values, test, message) => { const m = tw(values); assert.ok(m.length === 2 && m.every((f, i) => test(f, base[i])), message); };
      each({ bands: 11 }, f => f.bands === 11, 'tornado.bands sets the band count');
      each({ opacity: 0 }, f => f.opacity === 0, 'tornado.opacity 0 hides the funnel');
      each({ twist: 2.2 }, (f, b) => Math.abs(f.twist - 2 * b.twist) < 1e-9, 'tornado.twist sets the turns from ground to top');
      each({ spinSpeed: 1 }, (f, b) => Math.abs(f.spin - 2 * b.spin) < 1e-9 && f.spin > 0, 'tornado.spinSpeed sets the turning speed');
      each({ baseWidth: 2 }, (f, b) => Math.abs(f.bottom - 2 * b.bottom) < 1e-9 && f.top === b.top, 'tornado.baseWidth widens only the bottom');
      each({ topWidth: 2.4 }, (f, b) => Math.abs(f.top - 2 * b.top) < 1e-9 && f.bottom === b.bottom, 'tornado.topWidth widens only the top');
      each({ streaks: 0 }, f => f.streaks === 0, 'tornado.streaks 0 draws smooth ribbons');
      each({ sway: 0 }, f => f.sway === 0, 'tornado.sway 0 holds the funnel straight');
      each({ ink: 1 }, (f, b) => f.ink === 1 && b.ink < 1, 'tornado.ink sets the edge ink');
    }
    // Destination view (VIS-M4, the same scene in space): each `space` setting changes exactly its own measurement. One scene reads a
    // live display object, as the dev tuner's does, so the settings change between measurements without rebuilding the planet.
    {
      const live = structuredClone(DEFAULT_DISPLAY), reset = () => Object.assign(live.space, DEFAULT_DISPLAY.space);
      const dom = new JSDOM('<canvas></canvas>', { pretendToBeVisual: true });
      dom.window.HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: (_, k) => (k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : () => {}), set: () => true });
      const canvas = dom.window.document.querySelector('canvas');
      canvas.getBoundingClientRect = () => ({ width: 1280, height: 720 });
      const createWebGLRenderer = () => ({ render() {}, setPixelRatio() {}, getPixelRatio: () => 1, setSize() {}, setClearColor() {}, dispose() {}, capabilities: { getMaxAnisotropy: () => 1 } });
      const scene = createPlanetScene({ THREE, canvas, display: live, random: mulberry32(9), planet: sharedPlanet, win: dom.window, createWebGLRenderer });
      const run = seconds => { for (let i = 0; i < Math.round(seconds * 30); i++) scene.step(1 / 30); return scene.space; };
      const fly = (target, seconds) => { scene.setView({ space: true, target }); return run(seconds); };
      const fromGaia = s => Math.hypot(...s.camera);
      scene.step(0.1);
      assert.equal(scene.space.t, 0, 'the horizon view stays put until the menu asks for space');
      const base = fly('gaia', 3);
      assert.equal(base.t, 1, 'the camera reaches space');
      live.space.distance = 2;
      assert.ok(fromGaia(run(0.1)) > fromGaia(base) * 1.6, 'space.distance moves the camera further out');
      reset(); run(0.1);
      live.space.travelSeconds = 0.5;
      assert.equal(fly('luna', 0.6).travel, 1, 'a short travelSeconds finishes the flight sooner');
      reset(); fly('gaia', 4);
      const half = fly('luna', 0.6);
      assert.ok(half.travel < 1, 'space.travelSeconds sets the flight time');
      assert.equal(half.fov, 32, 'the short Gaia-Luna trip keeps the lens');
      fly('gaia', 6);
      assert.equal(fly('ares', 1).fov, 32, 'the long trip to Ares keeps the lens too: the planets never zoom (owner, 2026-11-18)');
      reset();
      // The arrival (owner, 2026-11-18: smooth and continuous, no loop and no jolt): measured from Luna, which keeps moving along its
      // orbit, the camera's step from frame to frame grows and shrinks gradually, never jumping, and comes to rest on the usual view.
      fly('gaia', 12);
      scene.setView({ space: true, target: 'luna', near: true });
      const seen = s => s.camera.map((v, i) => v - s.luna[i]);
      const steps = [];
      let before = seen(scene.space), done = null;
      for (let i = 0; i < 30 * 7; i++) {
        scene.step(1 / 30);
        const s = scene.space, now = seen(s);
        steps.push(Math.hypot(now[0] - before[0], now[1] - before[1], now[2] - before[2]));
        if (done === null && s.travel === 1) done = i;
        before = now;
      }
      const fastest = Math.max(...steps);
      assert.ok(done !== null && fastest > 1, 'the camera flies to Luna within the trip time');
      const kick = Math.max(...steps.slice(1).map((v, i) => Math.abs(v - steps[i])));
      assert.ok(kick < fastest * 0.08, `the camera's speed changes gradually, with no jolt (largest change ${kick.toFixed(3)} of ${fastest.toFixed(3)})`);
      assert.ok(steps[done] < fastest * 0.01 && Math.max(...steps.slice(done + 1)) < fastest * 0.01, 'it slows to a stop as the trip ends and then holds still: no loop after');
      assert.equal(scene.space.arrive, 1, 'and the turn into the view has finished with it');
      reset();
      assert.ok(run(0.1).nebula > 0, 'the nebula shows in space');
      live.space.nebula = 0;
      assert.equal(run(0.1).nebula, 0, 'space.nebula sets the nebula brightness');
      reset();
      const sunMove = () => { const a = run(0.1).sun; const b = run(3).sun; return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); };
      const slowSwing = sunMove();
      live.space.revolveSeconds = 30;
      assert.ok(sunMove() > slowSwing * 3, 'space.revolveSeconds sets how fast the planets swing around the sun');
      reset(); fly('gaia', 4);
      const farAres = fly('ares', 8);
      scene.setView({ space: true, target: 'ares', near: true });
      for (let k = 0; k < 80; k++) scene.step(0.1);
      const near = scene.space, dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
      assert.equal(near.near, 1, 'near brings the camera down to Ares');
      assert.ok(dist(near.camera, near.ares) < near.aresRadius * 1.2 && dist(near.camera, near.ares) > near.aresRadius, 'just above the ground, inside the air');
      assert.ok(dist(farAres.camera, farAres.ares) > near.aresRadius * 3, 'the far view stands well off');
      assert.ok(near.air > 0.99, 'Ares has its dusty air in space');
      scene.setView({ space: true, target: 'ares', near: false });
      for (let k = 0; k < 80; k++) scene.step(0.1);
      assert.equal(scene.space.near, 0, 'and back out again');
      scene.dispose(); dom.window.close();
    }
    // loading.finishTime, ballPulse and ballBounce are checked in tests/ui.test.cjs, where the screen really closes after the first
    // and the progress balls carry the other two as CSS variables, and so is the menu group
    // (VIS-M2), where each value lands on its own CSS variable on the real main menu, and the lobby group, on the lobby vehicle scene,
    // and space.hopZoom, space.hopWait, space.hopDelay and space.hopSlide, where the lobby vehicle hops between planets, and the lobbyLook group, where each value lands on its own CSS variable on the real Solo lobby.
    // The audio group is checked in tests/audio.test.cjs, where each level scales the real voice and master gains of the adapter the app creates.
    // The table covers every DISPLAY setting, so a new setting cannot be added without a reach check.
    assert.deepEqual([...Object.keys(expectations), 'ball.visualScale', ...['spinSpeed', 'axisTilt', 'horizonHeight', 'cameraAltitude', 'cloudCover', 'cloudDrift', 'finishTime', 'atmosphere', 'atmosphereHeight', 'citySize', 'lunaSize', 'backgroundDim', 'outlineWidth', 'planes', 'boats', 'satellites', 'paintedMaps', 'ballPulse', 'ballBounce'].map(k => 'loading.' + k), ...['travelSeconds', 'nebula', 'distance', 'revolveSeconds'].map(k => 'space.' + k), ...['buttonScale', 'stagger', 'bob', 'tilt', 'shineSeconds', 'cardTint'].map(k => 'menu.' + k), ...['zoom', 'sway', 'bob', 'spinSeconds'].map(k => 'lobby.' + k), ...['hopZoom', 'hopWait', 'hopDelay', 'hopSlide'].map(k => 'space.' + k), ...['glow', 'flipSeconds'].map(k => 'lobbyLook.' + k), ...['aresWind', 'aresWindDensity', 'lunaDust', 'lunaDustDensity', 'lunaSolar'].map(k => 'environment.' + k), ...['bands', 'opacity', 'twist', 'spinSpeed', 'baseWidth', 'topWidth', 'streaks', 'sway', 'ink'].map(k => 'tornado.' + k), ...['detail', 'flightSeconds', 'flightArc', 'flags', 'stagger'].map(k => 'atlas.' + k), ...['master', 'menu', 'turn', 'stroke', 'cup', 'celebration', 'powerup', 'hazard'].map(k => 'audio.' + k)].sort(), DISPLAY_FIELDS.map(f => f[0]).sort());
  });

  // ---- TUNING probes: [name, setting, value, code printing one number, expected default, expected with the override]
  const imports = `
    import { SimulationEngine } from '${url('src/simulation/index.js')}';
    import { cupOf } from '${url('src/simulation/physics.js')}';
    import { chargeFromDrag, SWAY_PERIOD } from '${url('src/input/aim.js')}';
    import { ballRadiusOf } from '${url('src/gameplay/effects.js')}';
  `;
  const rollDistance = `
    const course = { tiles: [[0, 0, 40000, 400]], w: [], pit: [], fan: [], tornado: [], movers: [], pl: [], rp: [], pd: [], tp: [], q: [], sand: [], ice: [], slime: [], tee: [100, 200], hole: [39900, 390] };
    const engine = new SimulationEngine(course, 0, { hazardTime: 0 }); const p = engine.addPlayer('p', 'P', 0);
    Object.assign(p, { vx: 300, vy: 0, moving: true });
    for (let i = 0; i < 24000 && p.moving; i++) engine.step();
    console.log(Math.round(p.x - 100));`;
  const probes = [
    ['surface.turf.friction slows the roll', { 'surface.turf.friction': 1.5 }, rollDistance, 416, v => v < 416 * 0.7],
    ['shotPower sets the launch speed', { shotPower: 450 }, `const e = new SimulationEngine({ tiles: [[0, 0, 4000, 400]], w: [], tee: [100, 200], hole: [3900, 390] }, 0, { hazardTime: 0 }); const p = e.addPlayer('p', 'P', 0); e.launch('p', 0, 1); console.log(Math.round(p.vx));`, 600, v => v === 450],
    ['cup.defaultRadius sets the default cup', { 'cup.defaultRadius': 12 }, 'console.log(cupOf({}));', 15, v => v === 12],
    ['aim.fullPullPx sets the drag for full power', { 'aim.fullPullPx': 200 }, 'console.log(chargeFromDrag(100, 0, 2000));', 100 / 380, v => v === 0.5],
    ['aim.swayPeriod sets the sway cycle', { 'aim.swayPeriod': 2.8 }, 'console.log(SWAY_PERIOD);', 1.4, v => v === 2.8],
    ['powerups.smallBallScale sets the Small Ball radius', { 'powerups.smallBallScale': 0.5 }, 'console.log(ballRadiusOf({ armedPowerups: { small: 1 } }));', null, v => v === 2.5],
  ];
  const nest = flat => { const out = {}; for (const [k, v] of Object.entries(flat)) { const parts = k.split('.'); let o = out; for (const q of parts.slice(0, -1)) o = o[q] ??= {}; o[parts.at(-1)] = v; } return out; };
  const runProbe = (code, overrides) => {
    const env = { ...process.env };
    delete env.PP_TUNING_OVERRIDES;
    if (overrides) env.PP_TUNING_OVERRIDES = JSON.stringify(nest(overrides));
    const result = spawnSync(process.execPath, ['--no-warnings', '--import', url('tests/support/register-tuning-overrides.mjs'), '--input-type=module', '-e', imports + code], { cwd: root, env, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return Number(result.stdout.trim());
  };

  await scenario('TUNING: representative non-default settings change the real simulation, input and effects code', async () => {
    for (const [name, overrides, code, expectedDefault, expectedOverride] of probes) {
      const baseline = runProbe(code, null);
      const changed = runProbe(code, overrides);
      if (expectedDefault !== null) assert.ok(Math.abs(baseline - expectedDefault) < 1e-9 || Math.abs(baseline - expectedDefault) <= 1, `${name}: shipped value ${baseline}`);
      assert.ok(expectedOverride(changed), `${name}: with the override the consumer reports ${changed} (shipped ${baseline})`);
      assert.notEqual(changed, baseline, `${name}: the value moved`);
    }
  });

  await scenario('the override hook only changes a child process: this process keeps the shipped TUNING, and a bad override is rejected by validation', async () => {
    const { TUNING } = await import(url('src/shared/tuning.js'));
    assert.equal(TUNING.surface.turf.friction, 0.5);
    const bad = spawnSync(process.execPath, ['--no-warnings', '--import', url('tests/support/register-tuning-overrides.mjs'), '--input-type=module', '-e', `import '${url('src/shared/tuning.js')}';`], { cwd: root, env: { ...process.env, PP_TUNING_OVERRIDES: JSON.stringify({ gravity: -5 }) }, encoding: 'utf8' });
    assert.notEqual(bad.status, 0);
    assert.match(bad.stderr, /gravity/);
  });

  console.log(`ALL CONFIG REACH TESTS PASSED (${passed} scenarios)`);
})().catch(error => { console.error('FAILED with error:', error); process.exitCode = 1; });
