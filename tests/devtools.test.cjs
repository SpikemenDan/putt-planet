// Development display tuner and panel (src/devtools): validation, import/export, live effect on consumers, and the DOM panel.
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');

async function run() {
  const THREE = await import('three');
  const { createDisplayTuner, OVERRIDES_STORAGE_KEY } = await import('../src/devtools/display-tuner.js');
  const { mountTuningPanel } = await import('../src/devtools/panel.js');
  const { DEFAULT_DISPLAY, DISPLAY, DISPLAY_FIELDS } = await import('../src/shared/display.js');
  const { createAimGuide } = await import('../src/render/actors.js');

  // Defaults: no overrides, the live object equals DEFAULT_DISPLAY, and DEFAULT_DISPLAY is never mutated.
  const tuner = createDisplayTuner();
  assert.deepEqual(tuner.display, DEFAULT_DISPLAY);
  assert.equal(tuner.active, false);

  // A live change reaches an existing consumer without recreating it.
  const guide = createAimGuide(THREE, tuner.display);
  const bp = new THREE.Vector3(0, 0, 0);
  const headWidth = () => { guide.show(bp, { charge: 1, angle: 0 }); return Math.abs(guide.arrow.geometry.attributes.position.getZ(6)); };
  assert.ok(Math.abs(headWidth() - 7) < 1e-4);
  tuner.set('aim.arrowHeadHalfWidth', 9);
  assert.ok(Math.abs(headWidth() - 9) < 1e-4, 'the existing guide follows the tuner');
  assert.equal(tuner.active, true);
  assert.deepEqual(tuner.overrides, { 'aim.arrowHeadHalfWidth': 9 });
  assert.equal(DEFAULT_DISPLAY.aim.arrowHeadHalfWidth, 7, 'shipped defaults are untouched');
  assert.equal(DISPLAY.aim.arrowHeadHalfWidth, 7);

  // Invalid values change nothing: out of range, cross-field, unknown path.
  assert.throws(() => tuner.set('aim.arrowOpacity', 5), /arrowOpacity/);
  assert.throws(() => tuner.set('aim.arrowShaftHalfWidth', 20), /must not exceed/);
  assert.throws(() => tuner.set('aim.arrowOpacty', 0.5), /unknown field/);
  assert.deepEqual(tuner.overrides, { 'aim.arrowHeadHalfWidth': 9 });
  assert.equal(tuner.get('aim.arrowOpacity'), 0.92);

  // Setting a value back to its default clears the override; reset restores defaults.
  tuner.set('aim.arrowHeadHalfWidth', 7);
  assert.equal(tuner.active, false);
  tuner.set('ball.visualScale', 1.5);
  tuner.set('aim.arrowMaxLength', 120);
  tuner.reset('ball.visualScale');
  assert.deepEqual(tuner.overrides, { 'aim.arrowMaxLength': 120 });
  const exported = tuner.exportJson();
  assert.deepEqual(JSON.parse(exported), { version: 1, display: { aim: { arrowMaxLength: 120 } } });
  tuner.reset();
  assert.deepEqual(tuner.display, DEFAULT_DISPLAY);

  // Import round-trips, and rejects bad input without partially applying it.
  tuner.importJson(exported);
  assert.equal(tuner.get('aim.arrowMaxLength'), 120);
  const before = tuner.exportJson();
  for (const bad of ['not json', '[]', '{"version":2,"display":{}}', '{"version":1}',
    '{"version":1,"display":{"aim":{"arrowMaxLength":50,"arrowOpacty":1}}}',
    '{"version":1,"display":{"aim":{"arrowMaxLength":50,"arrowOpacity":7}}}',
    '{"version":1,"display":{"aim":5}}',
    '{"version":1,"display":{"ball":{"radius":9}}}']) {
    assert.throws(() => tuner.importJson(bad), Error, bad);
    assert.equal(tuner.exportJson(), before, 'a rejected import changes nothing: ' + bad);
    assert.equal(tuner.get('aim.arrowMaxLength'), 120);
  }

  // Storage: overrides survive a reload; corrupt stored values are discarded.
  const store = new Map();
  const storage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) };
  const first = createDisplayTuner({ storage });
  first.set('ball.visualScale', 2);
  assert.equal(createDisplayTuner({ storage }).get('ball.visualScale'), 2);
  store.set(OVERRIDES_STORAGE_KEY, '{"version":1,"display":{"ball":{"visualScale":99}}}');
  const recovered = createDisplayTuner({ storage });
  assert.equal(recovered.active, false);
  assert.equal(store.has(OVERRIDES_STORAGE_KEY), false, 'a bad stored value is dropped');

  // Panel: one slider per field with range and unit, input drives the tuner, the badge tracks overrides.
  const dom = new JSDOM('<!doctype html><body></body>');
  const doc = dom.window.document;
  const live = createDisplayTuner();
  const panel = mountTuningPanel(doc, live);
  const sliders = [...doc.querySelectorAll('input[type=range]')];
  assert.equal(sliders.length, DISPLAY_FIELDS.length);
  sliders.forEach((s, i) => { assert.equal(+s.min, DISPLAY_FIELDS[i][1]); assert.equal(+s.max, DISPLAY_FIELDS[i][2]); assert.equal(+s.value, live.get(DISPLAY_FIELDS[i][0])); });
  const badge = doc.querySelector('.pp-tune-badge');
  assert.equal(badge.hidden, true, 'no badge on shipped defaults');
  const slider = path => sliders[DISPLAY_FIELDS.findIndex(f => f[0] === path)];
  const opacity = slider('aim.arrowOpacity');
  opacity.value = '0.5';
  opacity.dispatchEvent(new dom.window.Event('input'));
  assert.equal(live.get('aim.arrowOpacity'), 0.5);
  assert.equal(badge.hidden, false, 'badge shows while overrides are active');
  assert.match(doc.querySelector('.pp-tune-note').textContent, /not shipped defaults/);
  // An invalid slider move (shaft wider than head) is refused and the slider snaps back.
  const shaft = slider('aim.arrowShaftHalfWidth');
  shaft.value = '30';
  shaft.dispatchEvent(new dom.window.Event('input'));
  assert.equal(live.get('aim.arrowShaftHalfWidth'), 2.6);
  assert.equal(+shaft.value, 2.6);
  assert.match(doc.querySelector('.pp-tune-status').textContent, /must not exceed/);
  // Export, import and reset through the buttons.
  const button = text => [...doc.querySelectorAll('button')].find(b => b.textContent === text);
  const area = doc.querySelector('textarea');
  button('Export').click();
  assert.deepEqual(JSON.parse(area.value), { version: 1, display: { aim: { arrowOpacity: 0.5 } } });
  button('Reset all to defaults').click();
  assert.equal(live.active, false);
  assert.equal(+opacity.value, 0.92);
  assert.equal(badge.hidden, true);
  button('Import').click();
  assert.equal(live.get('aim.arrowOpacity'), 0.5, 'import applies the exported overrides');
  area.value = '{"version":1,"display":{"aim":{"arrowOpacty":1}}}';
  button('Import').click();
  assert.match(doc.querySelector('.pp-tune-status').textContent, /unknown field aim\.arrowOpacty/);
  assert.equal(live.get('aim.arrowOpacity'), 0.5, 'a rejected import leaves the panel state alone');
  panel.dispose();
  assert.equal(doc.querySelector('.pp-tune'), null);
  dom.window.close();

  // Dev menu (#475): one launcher, a tab per tool, the tools mounted inside their tabs, and TEMP badges on the launcher.
  {
    const { mountDevMenu, DEV_MENU_STORAGE_KEY } = await import('../src/devtools/dev-menu.js');
    const { mountPowerupCatalog } = await import('../src/devtools/powerup-catalog.js');
    const { mountLoadingPreview } = await import('../src/devtools/loading-preview.js');
    const menuDom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { url: 'http://localhost/' });
    const mdoc = menuDom.window.document;
    const store = new Map(), storage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
    const menu = mountDevMenu(mdoc, { storage });
    const tuningPane = menu.addTab('tuning', 'Tuning'), powerPane = menu.addTab('powerups', 'Power-ups'), loadPane = menu.addTab('loading', 'Loading');
    const menuTuner = createDisplayTuner();
    mountTuningPanel(mdoc, menuTuner, { host: tuningPane, badgeHost: menu.badgeHost });
    const fakeApp = { grantItem: () => true, store: { getSnapshot: () => ({ landing: { connecting: false } }), setLocal() {}, announce() {} } };
    mountPowerupCatalog(mdoc, fakeApp, undefined, { host: powerPane });
    mountLoadingPreview(mdoc, fakeApp, { host: loadPane });
    // Nothing floats on its own any more: the only direct child of <body> is the menu, and the tools' own toggles are gone.
    assert.deepEqual([...mdoc.body.children].map(n => n.dataset.ui), ['dev-menu']);
    assert.equal(mdoc.querySelector('.pp-tune-toggle'), null, 'the tuning panel has no toggle of its own in the menu');
    assert.equal(mdoc.querySelector('[data-ui=powerup-catalog] .tab'), null, 'the power-up catalog has no edge tab in the menu');
    assert.equal(mdoc.querySelector('[data-ui=powerup-catalog] .drawer').hidden, false);
    assert.equal(mdoc.querySelector('[data-ui=loading-preview]').style.position, '', 'the loading controls are not fixed to the corner');
    // Closed by default; the launcher opens it on the first tab, and choosing a tab shows only its pane.
    const panelEl = mdoc.querySelector('.pp-devmenu-panel'), launcher = mdoc.querySelector('.pp-devmenu-launch');
    assert.equal(panelEl.hidden, true);
    launcher.click();
    assert.equal(panelEl.hidden, false); assert.equal(launcher.getAttribute('aria-expanded'), 'true');
    assert.deepEqual([tuningPane, powerPane, loadPane].map(p => p.hidden), [false, true, true]);
    mdoc.querySelector('[data-tab=powerups]').click();
    assert.deepEqual([tuningPane, powerPane, loadPane].map(p => p.hidden), [true, false, true]);
    assert.deepEqual(JSON.parse(store.get(DEV_MENU_STORAGE_KEY)), { open: true, tab: 'powerups' }, 'remembered for this tab');
    // The TEMP badge sits on the launcher, so an active override shows even with the menu closed.
    launcher.click(); assert.equal(panelEl.hidden, true);
    const tempBadge = launcher.querySelector('.pp-tune-badge');
    assert.ok(tempBadge, 'badge lives on the launcher'); assert.equal(tempBadge.hidden, true);
    menuTuner.set(DISPLAY_FIELDS[0][0], DISPLAY_FIELDS[0][2]);
    assert.equal(tempBadge.hidden, false, 'an override lights the launcher badge');
    // A reload restores the open state and tab.
    launcher.click();
    menu.dispose();
    assert.equal(mdoc.querySelector('[data-ui=dev-menu]'), null);
    const again = mountDevMenu(mdoc, { storage });
    const t2 = again.addTab('tuning', 'Tuning'), p2 = again.addTab('powerups', 'Power-ups');
    assert.equal(mdoc.querySelector('.pp-devmenu-panel').hidden, false);
    assert.deepEqual([t2.hidden, p2.hidden], [true, false]);
    again.dispose();
    menuDom.window.close();
  }
  console.log('ALL DEVTOOLS TESTS PASSED');
}
run().catch(e => { console.error('FAILED with error:', e); process.exitCode = 1; });
