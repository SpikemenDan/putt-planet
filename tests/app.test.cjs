// I1 integration tests: the composed app (UI, input, renderer, simulation, session, transports, audio)
// runs in jsdom clients on one virtual clock. WebGL output and audio are recorded stubs; rooms use the
// Legacy in-memory transport seam for app composition. Browser room evidence is covered by Playwright.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const { buildApp } = require('./support/build-ui.cjs');
const { createScheduler, createStubRenderers, createAudioRecorder, createWindow } = require('./support/app-harness.cjs');

const root = path.resolve(__dirname, '..');
const solver = JSON.parse(fs.readFileSync(path.join(root, 'tests/fixtures/cup-capture/solutions.json'), 'utf8'));
const best = (map, putt) => solver.results.find(r => r.map === map && r.putt === putt).best;

let passed = 0;
async function scenario(name, fn) { await fn(); passed++; console.log('PASS ' + name); }

(async () => {
  const host = new JSDOM('<!doctype html><html><body></body></html>', { pretendToBeVisual: true });
  Object.assign(globalThis, { window: host.window, document: host.window.document, HTMLElement: host.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });
  const { modulePath, moduleUrl } = await buildApp();
  const appModule = await import(moduleUrl);
  const { createApp } = appModule;
  const { act } = (await import('react')).default;
  let rapierLoads = 0; // every client counts requests for the ride physics; only a map with rides may make one
  const THREE = await import('three');
  const { MemoryRoomHub } = await import('../src/network/index.js');

  /** A test world: one clock, one network hub, any number of clients. */
  function world() {
    const scheduler = createScheduler({ frameMs: 50 });
    const hub = new MemoryRoomHub();
    const renderers = createStubRenderers();
    const clients = [];
    // VIS-M3: only a Create makes a party, under a code the room picks. Scenarios name their party ('duo', 'crowd'); the
    // first client to join a name creates it, and later ones join it by the code it was given.
    const codes = new Map();
    let seed = 7;
    const random = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    async function settle() { for (let i = 0; i < 5; i++) await act(async () => { await Promise.resolve(); }); }
    async function run(ms) { for (let t = 0; t < ms; t += 500) { await act(async () => { scheduler.advance(Math.min(500, ms - t)); }); await settle(); } }
    async function until(fn, ms = 60000, label = 'condition') { for (let t = 0; t <= ms; t += 100) { if (fn()) return; await run(100); } assert.fail('timed out waiting for ' + label); }
    async function client(name, { url, createWebGLRenderer = renderers.factory, memoryTransport = true, storage = {}, local = {}, appOptions = {} } = {}) {
      const win = createWindow(scheduler, { url });
      for (const [k, v] of Object.entries(local)) win.w.localStorage.setItem(k, v);
      for (const [k, v] of Object.entries(storage)) win.w.sessionStorage.setItem(k, v); // a reloaded tab keeps its sessionStorage
      const audio = createAudioRecorder();
      let app;
      await act(async () => { app = createApp({ root: win.w.document.getElementById('root'), THREE, window: win.w, random, soloBoardingMs: 30, createWebGLRenderer, createAudio: () => audio, importRapier: () => { rapierLoads++; return import('@dimforge/rapier3d-compat'); }, createTransport: memoryTransport ? options => hub.create(options) : undefined, ...appOptions }); });
      await settle();
      const doc = win.w.document;
      const shown = el => !!el && !el.closest('[hidden]');
      const c = {
        name, app, win, audio, doc,
        $: sel => doc.querySelector(sel),
        text: sel => doc.querySelector(sel)?.textContent ?? '',
        shown: sel => shown(doc.querySelector(sel)),
        button: label => [...doc.querySelectorAll('button')].find(b => b.textContent === label && shown(b)),
        async click(target) { const el = typeof target === 'string' ? c.button(target) : target; assert.ok(el, `${name}: button ${target}`); await act(async () => { el.click(); }); await settle(); },
        async fill(input, value) {
          const setter = Object.getOwnPropertyDescriptor(win.w.HTMLInputElement.prototype, 'value').set;
          await act(async () => { setter.call(input, value); input.dispatchEvent(new win.w.Event('input', { bubbles: true })); });
        },
        async select(value) {
          const tile = () => doc.querySelector(`[data-ui=room-lobby] [data-ui=mode-picker] [data-mode=${value}]`);
          await act(async () => { tile().click(); });
          await until(() => tile()?.getAttribute('aria-checked') === 'true', 3000, name + ' mode vote ' + value); // a party vote travels to the room and back
        },
        /** Main menu (VIS-M2): open Solo, Party, Custom or Settings, stepping back first from another sub-menu. */
        async menu(id) {
          const view = doc.querySelector('[data-ui=landing]')?.dataset.view;
          if (view === id) return;
          if (view && view !== 'home') await c.click(doc.querySelector('[data-ui=menu-back]'));
          await c.click(doc.querySelector(`[data-menu=${id}]`));
        },
        /** Solo lobby (owner, 2026-11-18): pick the mode on the bar (Gaia is the default planet), name, Play Solo; lands on the map select. */
        async solo(mode = 'standard') {
          await c.menu('solo');
          await c.click(doc.querySelector(`[data-ui=solo-modes] [data-mode=${mode}]`));
          await c.fill(doc.querySelector('[data-ui=ticket-name]'), name);
          await c.click('Play Solo');
          await until(() => c.shown('[data-ui=map-select]'), 2000, name + ' map select');
        },
        /** Party menu: Create; the party opens straight on the lobby. Returns the code the party was given. */
        /** The Party menu asks for no name (owner, 2026-11-19): it goes in on the Solo pass, which opens no room until Play Solo. */
        async named() {
          await c.menu('solo');
          await c.fill(doc.querySelector('[data-ui=ticket-name]'), name);
          await c.click(doc.querySelector('[data-ui=menu-back]'));
        },
        async create() {
          await c.named();
          await c.menu('party');
          await c.click('Create party');
          await c.enter();
          return app.room.roomCode;
        },
        /** Party menu: type the code in the Join box and Join. */
        async joinCode(code) {
          await c.named();
          await c.menu('party');
          await c.fill(doc.querySelector('[data-ui=party-join] input'), code); await c.click('Join');
          await c.enter();
        },
        async enter() {
          await until(() => c.shown('[data-ui=room-lobby]') || c.shown('[data-ui=map-select]') || c.shown('[data-ui=game]'), 3000, name + ' joined');
        },
        /** The named party: created by the first client to ask, joined by everyone after. */
        async join(party) {
          if (codes.has(party)) await c.joinCode(codes.get(party));
          else codes.set(party, await c.create());
        },
        get snapshot() { return app.room?.snapshot; },
        get putt() { return app.putt; },
        ready: () => app.putt && app.putt.player.mode === 'play' && !app.putt.player.moving && !app.view.rig.transitioning && c.shown('[data-ui=game]'),
        async shoot(deg, power) { await act(async () => { app.dispatch({ type: 'shot', angle: deg * Math.PI / 180, power }); }); },
        async useItem(index) { await act(async () => { app.dispatch({ type: 'use-item', index }); }); },
        async dispose() { await act(async () => { await app.dispose(); }); },
      };
      clients.push(c);
      return c;
    }
    /** Every listed client shoots the recorded robust route for the current putt once it can. */
    async function playPutt(list, { skip = [] } = {}) {
      const s = list[0].snapshot;
      const { mapIndex, puttIndex, roundNumber } = s;
      const entry = solver.results.find(r => r.map === mapIndex && r.putt === puttIndex);
      const route = entry.route || [entry.best];
      for (const shot of route) {
        for (const c of list) {
          if (skip.includes(c)) continue;
          await until(() => c.ready() && c.snapshot.roundNumber === roundNumber, 20000, `${c.name} ready for putt ${puttIndex}`);
          await c.shoot(shot.deg, shot.power);
        }
      }
      return { mapIndex, puttIndex, roundNumber };
    }
    return { scheduler, hub, renderers, client, run, until, settle, clients, playPutt, code: party => codes.get(party) };
  }

  const tracked = c => c.audio.log.map(e => e.type + (e.kind ? ':' + e.kind : '') + (e.hazardType ? ':' + e.hazardType : '') + (e.remote ? ':remote' : ''));

  // ---------------------------------------------------------------------------------------------
  await scenario('cosmetics (F1): the picked style is saved locally, restored on reload and junk storage falls back to defaults', async () => {
    const W = world();
    // Skins menu (owner, 2026-11-16): one tab per kind; each tab's cards are radios carrying the catalog id.
    const tab = async (c, kind) => act(async () => { c.doc.querySelector(`[data-ui=skins] [role=tab][data-kind=${kind}]`).click(); });
    const chosen = async c => { const out = []; for (const kind of ['ball', 'trail', 'celebration']) { await tab(c, kind); out.push(c.doc.querySelector('[data-ui=cosmetics] [aria-checked=true]')?.dataset.id); } return out; };
    const pick = async (c, kind, id) => { await tab(c, kind); await act(async () => { c.doc.querySelector(`[data-ui=cosmetics] [data-id=${id}]`).click(); }); };
    const first = await W.client('Pat');
    await first.menu('skins');
    assert.deepEqual(await chosen(first), ['classic', 'classic', 'confetti']);
    await pick(first, 'ball', 'frost');
    await pick(first, 'celebration', 'gold');
    const saved = first.win.w.localStorage.getItem('pp_cosmetics');
    assert.deepEqual(JSON.parse(saved), { ball: 'frost', trail: 'classic', celebration: 'gold' });
    const reloaded = await W.client('Pat2', { local: { pp_cosmetics: saved } });
    await reloaded.menu('skins');
    assert.deepEqual(await chosen(reloaded), ['frost', 'classic', 'gold']);
    const junk = await W.client('Pat3', { local: { pp_cosmetics: '{"ball":"<img src=x>","trail":"comet"}' } });
    await junk.menu('skins');
    assert.deepEqual(await chosen(junk), ['classic', 'comet', 'confetti'], 'unknown ids fall back, valid ones are kept');
    await first.dispose(); await reloaded.dispose(); await junk.dispose();
  });

  await scenario('preferences: camera and Reduce motion are saved locally, applied to the camera rig and the page, and junk falls back', async () => {
    const W = world();
    const c = await W.client('Cam');
    await c.menu('settings');
    const rig = c.app.view.rig;
    assert.deepEqual([rig.state.view, rig.state.orbitSpeed, rig.state.invertY], [0, 1, false], 'shipped camera feel by default');
    assert.equal(c.doc.documentElement.dataset.motion, undefined, 'motion follows the system by default');
    await c.click(c.doc.querySelectorAll('[data-ui=set-camera-view] [role=radio]')[1]);
    await c.click(c.doc.querySelector('[data-ui=set-invert]'));
    await c.fill(c.doc.querySelector('[data-ui=set-orbit]'), '1.8');
    await c.click(c.doc.querySelectorAll('[data-ui=set-motion] [role=radio]')[1]);
    assert.deepEqual([rig.state.view, rig.state.orbitSpeed, rig.state.invertY], [1, 1.8, true], 'the rig follows the settings at once');
    assert.equal(c.doc.documentElement.dataset.motion, 'reduce', 'Reduce motion marks the page');
    const store = c.win.w.localStorage;
    assert.deepEqual(JSON.parse(store.getItem('pp_camera')), { view: 1, orbitSpeed: 1.8, invertY: true });
    assert.equal(JSON.parse(store.getItem('pp_motion')), 'reduce');
    const again = await W.client('Cam2', { local: { pp_camera: store.getItem('pp_camera'), pp_motion: store.getItem('pp_motion') } });
    assert.deepEqual([again.app.view.rig.state.view, again.app.view.rig.state.orbitSpeed, again.app.view.rig.state.invertY], [1, 1.8, true], 'restored on reload');
    assert.equal(again.doc.documentElement.dataset.motion, 'reduce');
    const junk = await W.client('Cam3', { local: { pp_camera: '{"view":5,"orbitSpeed":"fast"}', pp_motion: '"<b>"' } });
    assert.deepEqual([junk.app.view.rig.state.view, junk.app.view.rig.state.orbitSpeed, junk.app.view.rig.state.invertY], [0, 1, false], 'junk storage falls back');
    assert.equal(junk.doc.documentElement.dataset.motion, undefined);
    await c.dispose(); await again.dispose(); await junk.dispose();
  });

  await scenario('start screen: the planet is the backdrop of the menu, and leaves with it', async () => {
    const W = world();
    const ana = await W.client('Ana');
    await W.run(1000);
    assert.ok(ana.shown('[data-ui=landing]') && ana.$('[data-ui=planet-stage]'), 'the planet stands behind the menu');
    assert.equal(ana.$('[data-ui=planet-stage]').getAttribute('aria-hidden'), 'true');
    assert.ok(!ana.shown('[data-ui=game]'), 'the game screen stays hidden');
    assert.equal(ana.app.putt, null, 'no putt or input is involved');
    await ana.solo();
    assert.ok(ana.shown('[data-ui=map-select]') && !ana.shown('[data-ui=landing]'), 'the menu is gone');
    while (ana.$('[data-ui=loading]')) await act(async () => { await new Promise(r => setTimeout(r, 50)); });
    assert.equal(ana.$('[data-ui=planet-stage]'), null, 'and the planet with it, once loading has closed');
  });

  await scenario('solo steps (VIS-M4): Play solo with Tournament 3 opens a tournament_3 room straight onto the map select, never the lobby', async () => {
    const W = world();
    const ana = await W.client('Ana');
    let lobbySeen = false;
    const watch = new ana.win.w.MutationObserver(() => { if (ana.shown('[data-ui=room-lobby]')) lobbySeen = true; });
    watch.observe(ana.doc.body, { childList: true, subtree: true, attributes: true });
    await ana.solo('tournament_3');
    watch.disconnect();
    assert.ok(ana.shown('[data-ui=map-select]'), 'on the map select');
    assert.ok(!ana.shown('[data-ui=room-lobby]') && !lobbySeen, 'the lobby never showed');
    assert.equal(ana.snapshot.mode, 'tournament_3');
    assert.equal(ana.snapshot.phase, 'select');
    await ana.dispose();
  });

  await scenario('feedback cues: a resting ball pulses the ring cue; disabled buttons and sinks stay silent', async () => {
    const { frameSounds } = await import('../src/app/rules.js');
    const state = o => ({ round: 1, strokes: 1, mode: 'play', moving: false, x: 10, y: 10, z: 0, vx: 0, vy: 0, vz: 0, over: false, ...o });
    const types = (prev, cur) => frameSounds(prev, cur).map(e => e.event.type);
    assert.ok(types(state({ moving: true, vx: 20 }), state()).includes('ring'), 'ball came to rest');
    assert.ok(!types(state(), state()).includes('ring'), 'still resting: no repeat');
    assert.ok(!types(state({ moving: true }), state({ mode: 'sunk' })).includes('ring'), 'a sunk ball is not ready');
    assert.ok(!types(state({ moving: true }), state({ x: 200 })).includes('ring'), 'a teleport or reset is not a rest');
    const W = world();
    const ana = await W.client('Ana');
    await ana.menu('party');
    const before = ana.audio.log.length;
    ana.button('Create party').disabled = true;
    await ana.click(ana.button('Create party'));
    assert.ok(!tracked(ana).slice(before).includes('ui:click'), 'a disabled button is silent');
  });

  await scenario('DX2: while development gameplay overrides are active, party rooms are refused and Solo still plays', async () => {
    const W = world();
    const ana = await W.client('Ana', { appOptions: { devTuningActive: true } });
    await act(async () => { ana.app.dispatch({ type: 'create-party', name: 'Ana' }); });
    await W.run(300);
    assert.equal(ana.win.alerts.length, 1);
    assert.match(ana.win.alerts[0], /Party rooms are disabled so every player simulates the same physics/);
    assert.equal(ana.app.room, null, 'no party room was opened');
    await act(async () => { ana.app.dispatch({ type: 'join', name: 'Ana', roomCode: 'ABCD' }); });
    assert.equal(ana.win.alerts.length, 2, 'joining a party is refused too');
    await ana.solo();
    assert.ok(ana.app.room, 'Solo opens a room');
    const ben = await W.client('Ben');
    await ben.menu('party');
    await ben.click('Create party');
    await ben.enter();
    assert.deepEqual(ben.win.alerts, [], 'without overrides a party opens normally');
  });

  await scenario('No Power-Ups (GM1, a Custom rule since 2026-11-11): a party created with power-ups off plays without power-up boxes for everyone', async () => {
    const W = world();
    const { DEFAULT_RULES } = await import('../src/shared/rules.js');
    const ana = await W.client('Ana');
    await act(async () => { ana.app.dispatch({ type: 'create-party', name: 'Ana', rules: { ...DEFAULT_RULES, powerups: false } }); });
    await ana.enter();
    const ben = await W.client('Ben'); await ben.joinCode(ana.app.room.roomCode);
    await W.run(300);
    for (const c of [ana, ben]) assert.equal(c.$('[data-ui=no-powerups]'), null, c.name + ': no lobby toggle, the rule was fixed at Create');
    assert.equal(ana.snapshot.powerups, false); assert.equal(ben.snapshot.powerups, false, 'the rule reaches the joiner');
    assert.match(ben.text('[data-ui=room-lobby]'), /Power-ups are off/);
    await ana.click('Start Game');
    await W.until(() => ben.shown('[data-ui=map-select]'), 15000, 'voting');
    assert.match(ana.text('[data-ui=map-select] p'), /Vote/);
    for (const c of [ana, ben]) await c.click([...c.doc.querySelectorAll('[data-ui=map-select] button[data-v]')][0]);
    await W.until(() => [ana, ben].every(c => c.ready()), 10000, 'map start');
    for (const c of [ana, ben]) {
      const picked = c.app.putt.player.collectedPickups;
      assert.equal(Object.keys(picked).length, c.app.putt.course.q.length, c.name + ': every box counts as collected, none is drawn (the first putt of this map has no boxes; the box case is covered in gameplay.test)');
    }
  });

  await scenario('party flow (VIS-M3): Create shows a code only afterwards, Join by code, unknown codes fail clearly, colours change from my own badge in the lobby', async () => {
    const W = world();
    const ana = await W.client('Ana');
    await ana.named();
    await ana.menu('party');
    assert.equal(W.hub.rooms.size, 0, 'opening the Party menu creates no room');
    assert.equal(ana.$('[data-ui=party-code]'), null, 'and shows no code');
    assert.equal(ana.$('[data-ui=landing] [data-ui=color-picker]'), null, 'no colour choice on the way in (owner, 2026-11-14)');
    assert.equal(ana.doc.querySelectorAll('[data-ui=landing] input').length, 1, 'the Party menu asks for no name, only the code (owner, 2026-11-19)');
    await ana.click('Create party');
    await W.until(() => ana.shown('[data-ui=room-lobby]'), 3000, 'straight to the lobby');
    assert.equal(ana.$('[data-ui=party-colour]'), null, 'no colour step');
    const code = ana.app.room.roomCode;
    assert.match(code, /^[a-hj-km-np-z2-9]{8}$/, 'a fresh eight-character code');
    assert.equal(ana.text('[data-ui=room-lobby] [data-ui=party-code] strong'), code.toUpperCase(), 'the host sees the code after Create');
    const anaId = ana.app.room.localId;
    // A wrong code fails on the Party menu with a clear message, and creates nothing.
    const cy = await W.client('Cy');
    await cy.named(); await cy.menu('party');
    await cy.fill(cy.$('[data-ui=party-join] input'), 'nosuchparty'); await cy.click('Join');
    await W.run(200);
    assert.equal(cy.app.room, null);
    assert.equal(cy.text('[data-ui=connect-error]'), 'No party has that code. Check it with your host, or create a party.');
    assert.equal(cy.shown('[data-ui=landing]'), true);
    assert.equal(W.hub.rooms.size, 1, 'a Join never creates a party');
    // Ben joins by code and gets a free colour automatically.
    const ben = await W.client('Ben');
    await ben.named(); await ben.menu('party');
    await ben.fill(ben.$('[data-ui=party-join] input'), code.toUpperCase()); await ben.click('Join');
    await W.until(() => ben.shown('[data-ui=room-lobby]'), 3000, 'Ben lobby');
    const benId = ben.app.room.localId;
    await W.until(() => ana.snapshot.players[benId], 3000, 'Ana sees Ben');
    const colorOf = id => ana.snapshot.players[id].color;
    assert.notEqual(colorOf(anaId), colorOf(benId), 'arrivals get distinct colours');
    // Ben opens the picker from his own badge: Ana's colour is crossed out; his pick reaches the room and Ana's picker live.
    const badges = c => [...c.doc.querySelectorAll('[data-ui=room-lobby] [data-ui=my-color-badge]')];
    assert.equal(badges(ben).length, 1, 'only my own badge, on my ticket, is a button');
    await ben.click(ben.$('[data-ui=my-color-badge]'));
    const swatch = (c, i) => c.$(`[data-ui=lobby-color-picker] [data-ui=color-picker] button[data-color="${i}"]`);
    assert.equal(swatch(ben, colorOf(anaId)).disabled, true, "Ana's colour is crossed out");
    await ana.click(ana.$('[data-ui=my-color-badge]'));
    const before = colorOf(benId);
    const pick = [...ben.doc.querySelectorAll('[data-ui=lobby-color-picker] [data-ui=color-picker] button')].findIndex((b, i) => !b.disabled && i !== before);
    await ben.click(swatch(ben, pick));
    await W.until(() => colorOf(benId) === pick, 3000, 'Ben colour reaches the room');
    await W.until(() => swatch(ana, pick)?.disabled === true, 3000, "Ana's open picker crosses out Ben's new colour");
    assert.equal(swatch(ana, before).disabled, false, "Ben's old colour is free again for Ana");
    for (const c of [ana, ben]) {
      const balls = [...c.doc.querySelectorAll('[data-ui=lobby-passengers] [role=listitem]')].map(b => Number(b.dataset.color));
      assert.deepEqual(balls.sort((a, b) => a - b), [colorOf(anaId), pick].sort((a, b) => a - b), c.name + ': both balls on the plane, in their colours');
    }
    assert.ok([...ana.doc.querySelectorAll('[data-ui=room-lobby] [data-ui=mode-picker] [data-mode]')].some(b => b.dataset.mode === 'pong'), 'two players: Putt Pong is offered');
    await cy.joinCode(code);
    assert.ok(![...ana.doc.querySelectorAll('[data-ui=room-lobby] [data-ui=mode-picker] [data-mode]')].some(b => b.dataset.mode === 'pong'), 'three players: it is not');
    const colors = Object.values(ana.snapshot.players).map(p => p.color);
    assert.equal(new Set(colors).size, 3, 'colours are unique in the party');
    for (const c of [ana, ben, cy]) await c.dispose();
  });

  await scenario('solo: a full six-putt map through the real UI scores six holes in one with transitions, banners and audio', async () => {
    const W = world();
    const ana = await W.client('Ana');
    assert.ok(ana.shown('[data-ui=landing]'));
    await ana.solo();
    assert.ok(!ana.shown('[data-ui=room-lobby]'), 'solo skips the lobby');
    assert.equal(ana.button('Copy invite'), undefined, 'no invite in solo');
    assert.ok(ana.shown('[data-ui=map-select]'));
    await ana.click(ana.$('[data-ui=map-select] button[data-v]'));
    await W.run(100);
    assert.equal(ana.text('[data-ui=room-lobby] [data-ui=lobby-status]'), 'Switchback Garden · putt 1/6 starts in 3…');
    await W.until(() => ana.shown('[data-ui=game]'), 5000, 'game screen');
    assert.equal(ana.text('[data-ui=hud-info]'), 'Switchback Garden · PUTT 1/6 · PAR 2 · STROKES 0 · 2:00');
    assert.equal(W.renderers.instances.length, 1, 'one WebGL renderer for the app');
    let transitions = 0;
    for (let k = 0; k < 6; k++) {
      await W.until(() => ana.putt?.puttIndex === k, 10000, 'putt ' + k);
      if (k > 0) { assert.equal(ana.app.view.rig.transitioning, true, 'putt-to-putt arc'); transitions++; }
      const before = ana.app.renderer.course;
      await W.playPutt([ana]);
      assert.equal(ana.app.renderer.course, before, 'shooting does not rebuild the course');
      // The session records the putt, then (solo) advances at once, so watch the recorded scores.
      await W.until(() => ana.snapshot.players.solo.scores.length > k, 30000, 'sink ' + k);
      const expected = k < 2 ? 1 : 2;
      assert.equal(ana.snapshot.players.solo.scores[k].score, expected, `putt ${k + 1} scores ${expected}`);
      if (k === 0) {
        assert.equal(ana.text('[data-ui=game] [role=status]'), 'Hole in one!');
        assert.equal(ana.app.store.getSnapshot().cardOpen, true, 'scorecard opens on sinking (legacy)');
        await W.run(1300);
        assert.equal(ana.putt.mode, 'wait', 'sunk → waiting after 1.2 s');
        assert.equal(ana.app.view.rig.state.freeRoam, true, 'waiting players fly free');
      }
    }
    await W.until(() => ana.shown('[data-ui=results]'), 10000, 'results');
    assert.equal(ana.text('[data-ui=results] p'), 'Switchback Garden: Ana 10 (-7). Map winner: Ana.');
    assert.equal(ana.text('[data-ui=results] button'), 'Back to lobby');
    assert.equal(transitions, 5);
    await W.run(20000);
    const sounds = tracked(ana);
    const count = t => sounds.filter(s => s === t).length;
    assert.equal(count('shot'), 10); assert.equal(count('sink'), 6); assert.equal(count('putt_change'), 5);
    assert.equal(count('banner:hio'), 2, 'hole-in-one fanfare for the two aces');
    assert.ok(count('ui:click') >= 3, 'menu buttons click');
    assert.equal(count('turn_ready'), 1, 'one your-turn cue at the start of the map, none between its putts');
    assert.ok(count('banner:event') >= 7, 'putt banners and the map winner banner');
    assert.ok(W.renderers.instances[0].renders > 100, 'frames rendered');
    await ana.click('Back to lobby');
    assert.ok(ana.shown('[data-ui=room-lobby]'));
    await ana.click('Leave room');
    assert.ok(ana.shown('[data-ui=landing]'));
    await ana.dispose();
  });

  // ---------------------------------------------------------------------------------------------
  await scenario('input: a real drag through the canvas shoots through the input adapter and counts the stroke', async () => {
    const W = world();
    const ana = await W.client('Ana');
    await ana.solo();
    await ana.click(ana.$('[data-ui=map-select] button[data-v]'));
    await W.until(() => ana.ready(), 10000, 'ready');
    await W.run(500);
    const canvas = ana.$('canvas:not([data-ui=loading-planet])');
    const ev = (type, x, y) => canvas.dispatchEvent(new ana.win.w.PointerEvent(type, { bubbles: true, pointerId: 1, button: 0, clientX: x, clientY: y }));
    await act(async () => { ev('pointerdown', 400, 250); ev('pointermove', 330, 300); });
    await W.run(100);
    assert.ok(ana.$('[role=meter] i').style.width.endsWith('%') && ana.$('[role=meter] i').style.width !== '0%', 'power meter follows the pull');
    await act(async () => { ev('pointerup', 330, 300); });
    assert.equal(ana.putt.player.strokes, 1);
    assert.equal(ana.putt.player.moving, true);
    await W.run(200);
    assert.match(ana.text('[data-ui=hud-info]'), /STROKES 1/);
    assert.ok(tracked(ana).includes('shot'));
    // Keyboard: C cycles the camera view, K toggles the scorecard.
    await act(async () => { ana.doc.body.dispatchEvent(new ana.win.w.KeyboardEvent('keydown', { key: 'c', bubbles: true })); });
    assert.equal(ana.button('View: Hole view')?.textContent, 'View: Hole view');
    await act(async () => { ana.doc.body.dispatchEvent(new ana.win.w.KeyboardEvent('keydown', { key: 'k', bubbles: true })); });
    assert.equal(ana.app.store.getSnapshot().cardOpen, true);
    await ana.dispose();
  });

  // ---------------------------------------------------------------------------------------------
  await scenario('practice: a timeout scores par + penalty, the rest of the map finishes, results offer another map', async () => {
    const W = world();
    const ana = await W.client('Ana');
    await ana.solo('practice');
    assert.equal(ana.text('[data-ui=map-select] p'), 'Practice · pick any map to start. No voting, no opponents.');
    await ana.click(ana.$('[data-ui=map-select] button[data-v]'));
    await W.until(() => ana.ready(), 10000, 'ready');
    await W.run(110000);
    assert.equal(ana.app.store.getSnapshot().hud.warn, true, 'last ten seconds warning');
    await W.until(() => ana.snapshot.players.solo.scores.length > 0, 15000, 'timeout');
    assert.deepEqual(ana.snapshot.players.solo.scores[0], { score: 5, timedOut: true, par: 2, penalty: 3 }, 'timeout scores par 2 + penalty 3');
    assert.ok(tracked(ana).includes('sink'), 'timeout sink cue');
    assert.equal(ana.audio.log.find(e => e.type === 'sink').timedOut, true);
    for (let k = 1; k < 6; k++) {
      await W.until(() => ana.putt?.puttIndex === k, 10000, 'putt ' + k);
      await W.playPutt([ana]);
      await W.until(() => ana.snapshot.players.solo.scores.length > k, 30000, 'sink');
    }
    await W.until(() => ana.shown('[data-ui=results]'), 10000, 'results');
    assert.equal(ana.text('[data-ui=results] p'), 'Switchback Garden: Ana 14 (-3). Practice round finished.');
    // Cells 5* 1 2 2 2 2, total 14, −3 against par 17, one hole in one, one timeout.
    assert.equal(ana.$('[data-ui=results] table tbody tr').textContent.replace(/\s/g, ''), '1.Ana(you)5*1222214-311');
    await ana.click('Pick another map');
    assert.ok(ana.shown('[data-ui=map-select]'));
    await ana.dispose();
  });

  // ---------------------------------------------------------------------------------------------
  await scenario('putt practice: the picker starts a putt, completion replays it, the bar steps putts and returns to maps', async () => {
    const W = world();
    const ana = await W.client('Ana');
    await ana.solo('putt_practice');
    await ana.click(ana.$('[data-ui=map-select] button[data-v]'));
    await ana.click('Putt 3 · Par 3');
    await W.until(() => ana.ready() && ana.putt.puttIndex === 2, 10000, 'putt 3');
    assert.equal(ana.text('[data-ui=hud-info]'), 'Switchback Garden · PUTT 3/6 · PAR 3 · STROKES 0 · PRACTICE');
    assert.equal(ana.app.view.rig.transitioning, false, 'no arc in putt practice');
    const round = ana.snapshot.roundNumber;
    await W.playPutt([ana]);
    await W.until(() => ana.putt.player.mode === 'sunk', 30000, 'sink');
    assert.equal(ana.app.store.getSnapshot().cardOpen, false, 'no scorecard in putt practice');
    await W.until(() => ana.snapshot.roundNumber === round + 1, 10000, 'replay');
    await W.until(() => ana.ready(), 5000, 'ready again');
    assert.equal(ana.putt.puttIndex, 2); assert.equal(ana.putt.player.strokes, 0, 'replay starts fresh at the tee');
    await ana.click('Next putt ›');
    await W.until(() => ana.putt?.puttIndex === 3, 5000, 'next putt');
    await ana.click('Maps');
    await W.until(() => ana.shown('[data-ui=map-select]'), 5000, 'maps');
    assert.equal(ana.putt, null, 'leaving play ends the putt');
    await ana.dispose();
  });

  // ---------------------------------------------------------------------------------------------
  await scenario('deployables (G1e): a guest places a Bumper by clicking the course; the slot is spent only after the host accepts, and right-click cancels', async () => {
    const W = world();
    const ana = await W.client('Ana');
    await ana.join('duo');
    const ben = await W.client('Ben'); await ben.join('duo');
    await W.run(300);
    await ana.select('tournament_3');
    await ana.click('Start Game');
    await W.until(() => ben.shown('[data-ui=map-select]'), 15000, 'guest voting');
    for (const c of [ana, ben]) await c.click([...c.doc.querySelectorAll('[data-ui=map-select] button[data-v]')][0]);
    await W.until(() => ana.ready() && ben.ready(), 10000, 'putt start');
    const canvas = ben.$('canvas:not([data-ui=loading-planet])');
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 500, right: 800, bottom: 500 });
    const click = async (c, button) => act(async () => { c.dispatchEvent(new ben.win.w.MouseEvent('pointerdown', { bubbles: true, cancelable: true, clientX: 400, clientY: 300, button })); });
    ben.putt.player.inventory.push('bumper');
    await ben.useItem(0);
    assert.deepEqual(ben.putt.player.inventory, ['bumper'], 'activating only asks for a spot');
    assert.doesNotMatch(ben.text('[data-ui=game]'), /place the Bumper|Right-click/, 'no placement explanation is shown');
    await click(canvas, 2);
    assert.deepEqual(ben.putt.player.inventory, ['bumper'], 'right-click cancels and keeps the item');
    assert.equal(ben.app.renderer.deployableDots().size, 0);
    assert.equal(ana.app.room.deployables.length, 0);
    await ben.useItem(0);
    await click(canvas, 0);
    await W.until(() => ana.app.room.deployables.length === 1, 3000, 'host holds the bumper');
    await W.until(() => ben.putt.player.inventory.length === 0, 3000, 'slot spent after the host accepted');
    const [d] = ana.app.room.deployables;
    assert.equal(d.kind, 'bumper'); assert.equal(d.owner, ben.app.room.localId); assert.equal(d.impacts, 0);
    await W.until(() => ben.app.room.deployables.length === 1, 3000, 'guest snapshot carries it');
    await W.run(300);
    assert.doesNotMatch(ben.text('[data-ui=hud-info]'), /HITS LEFT/, 'the top bar no longer shows bumper lives');
    assert.deepEqual([...ben.app.renderer.deployableDots().values()], [3], 'three dots over a fresh bumper');
    assert.deepEqual([...ana.app.renderer.deployableDots().values()], [3], 'every player sees the same dots');
    await act(async () => { ben.app.room.deployHit(d.id); }); await W.run(400);
    await W.until(() => [...ana.app.renderer.deployableDots().values()].join() === '2', 3000, 'dots drop to two after a hit');
    await act(async () => { ben.app.room.deployHit(d.id); }); await W.run(400);
    await W.until(() => [...ben.app.renderer.deployableDots().values()].join() === '1', 3000, 'dots drop to one after the second hit');
    await act(async () => { ben.app.room.deployHit(d.id); }); await W.run(400);
    await W.until(() => ana.app.renderer.deployableDots().size === 0, 3000, 'no dots once it has broken');
    await W.until(() => ana.app.room.deployables.length === 0 && ben.app.room.deployables.length === 0, 3000, 'broken after three hits');
    await W.run(300);
    for (const c of [ana, ben]) assert.ok(tracked(c).includes('deployable_break:bumper'), c.name + ' hears the bumper break');
    // A physical hit makes the hit sound, including the third hit, which removes the object on the host at once.
    const me = ana.putt.player;
    assert.equal(ana.app.room.deploy('bumper', me.x + 50, me.y), true, 'host places a bumper in its own ball path');
    const before = tracked(ana).filter(e => e === 'deployable_hit:bumper').length;
    for (let k = 0; k < 3; k++) {
      await W.until(() => ana.ready(), 20000, 'ball at rest');
      await ana.shoot(0, 0.55);
      await W.until(() => tracked(ana).filter(e => e === 'deployable_hit:bumper').length >= before + k + 1 || ana.app.room.deployables.length === 0, 20000, 'hit sound ' + (k + 1));
      await W.run(600);
    }
    assert.ok(tracked(ana).filter(e => e === 'deployable_hit:bumper').length - before >= 3, 'every hit is audible, the last one too (the pop can send the ball back for a second contact)');
    assert.ok(tracked(ana).lastIndexOf('deployable_break:bumper') > tracked(ana).lastIndexOf('deployable_hit:bumper') - 1, 'the break follows the last hit');
    await ana.dispose(); await ben.dispose();
  });

  // ---------------------------------------------------------------------------------------------
  await scenario('four clients: a three-map tournament with an attack, a guest leaving and rejoining into an open hole, and host loss', async () => {
    const W = world();
    const ana = await W.client('Ana');
    await ana.join('party');
    assert.equal(ana.app.room.isHost, true);
    const guests = [];
    for (const n of ['Ben', 'Cy', 'Dee']) { const g = await W.client(n); await g.join('party'); guests.push(g); }
    const [ben, cy, dee] = guests;
    await W.run(300);
    assert.equal(ana.text('[data-ui=room-lobby] p'), 'Room ' + W.code('party').toUpperCase() + ' · 4 players · You are the host');
    assert.equal(ben.text('[data-ui=room-lobby] p'), 'Room ' + W.code('party').toUpperCase() + ' · 4 players · Waiting for host');
    assert.ok(ben.$('[data-ui=room-lobby] [data-ui=mode-picker]'), 'guests vote for the mode too');
    assert.equal(ben.$('[data-ui=room-lobby] [data-ui=start-game]'), null, 'only the host starts');
    await ana.select('tournament_3');
    await ana.click('Start Game');
    await W.until(() => guests.every(g => g.shown('[data-ui=map-select]')), 15000, 'guests voting');
    const vote = async (c, i) => c.click([...c.doc.querySelectorAll('[data-ui=map-select] button[data-v]')][i]);
    const all = [ana, ben, cy, dee];
    for (const c of all) await vote(c, 0);
    await W.until(() => all.every(c => c.ready()), 10000, 'map 1 start');
    // Remote balls and live scoreboards.
    await W.run(500);
    assert.ok(ana.app.renderer.remoteCount >= 3, 'host renders the three guests');
    assert.ok(dee.app.renderer.remoteCount >= 3, 'guests render each other');
    assert.equal([...dee.$('[data-ui=scoreboard]').children].length, 5, 'four players on the scoreboard');
    // Ben arms Steady Aim from his inventory; the activation toast and aura show locally.
    ben.putt.player.inventory.push('steady');
    await ben.useItem(0);
    assert.equal(ben.text('[data-ui=game] [role=status]'), 'Your next shot has no wobble.');
    assert.equal(ben.putt.effect, 'steady');
    assert.deepEqual(ben.putt.player.inventory, []);
    await W.run(200);
    assert.ok(ana.app.renderer.remoteCount >= 3);
    // Map 1: everyone holes out.
    await W.playPutt(all);
    await W.until(() => ana.snapshot.puttIndex === 1, 160000, 'putt 2 after Cy finishes');
    assert.equal(ana.snapshot.players[cy.app.room.localId].scores[0].score >= 1, true);
    assert.ok(tracked(dee).includes('shot:remote'), 'remote shots are audible');
    for (let k = 1; k < 6; k++) { await W.playPutt(all); await W.until(() => ana.snapshot.puttIndex === k + 1 || ana.snapshot.phase === 'results', 60000, 'advance'); }
    await W.until(() => all.every(c => c.shown('[data-ui=results]')), 10000, 'map 1 results');
    assert.match(ben.text('[data-ui=results] p'), /^Switchback Garden: .*Standings after map 1\/3: .*\. Waiting for the host to return to the lobby\.$/);
    assert.equal(ben.$('[data-ui=results] button').hidden, true);
    assert.equal(ana.text('[data-ui=results] button'), 'Next map vote');
    // Dee leaves from map selection (as in legacy, Leave room is on the lobby and voting cards); the others play map 2 without her.
    await ana.click('Next map vote');
    await W.until(() => dee.shown('[data-ui=map-select]'), 3000, 'Dee voting');
    await dee.click('Leave room');
    assert.ok(dee.shown('[data-ui=landing]'));
    for (const c of [ana, ben, cy]) await vote(c, 1);
    await W.until(() => [ana, ben, cy].every(c => c.ready() && c.snapshot.mapIndex === 8), 10000, 'map 2 start');
    // Dee stays on the tournament roster while away, so every hole she misses is scored (#445).
    const away = ana.snapshot.roster.filter(id => !ana.snapshot.players[id].connected);
    assert.deepEqual(away.map(id => ana.snapshot.players[id].name), ['Dee'], 'Dee is rostered but away');
    // Dee rejoins mid-map into the open hole (VIS-D #162).
    await dee.join('party');
    await W.until(() => dee.shown('[data-ui=game]'), 10000, 'Dee joins open hole');
    assert.equal(dee.putt.player.mode, 'play');
    for (let k = 0; k < 6; k++) { await W.playPutt(all); await W.until(() => ana.snapshot.puttIndex === k + 1 || ana.snapshot.phase === 'results', 60000, 'advance'); }
    await W.until(() => ana.shown('[data-ui=results]'), 10000, 'map 2 results');
    assert.match(dee.text('[data-ui=results] p'), /^Dune Serpent: .*Standings after map 2\/3: .*\. Waiting for the host to return to the lobby\.$/);
    // Map 3 with all four, then the champion.
    await ana.click('Next map vote');
    for (const c of all) await vote(c, 2);
    await W.until(() => all.every(c => c.ready() && c.snapshot.mapIndex === 20), 10000, 'map 3 start');
    for (let k = 0; k < 6; k++) { await W.playPutt(all); await W.until(() => ana.snapshot.puttIndex === k + 1 || ana.snapshot.phase === 'results', 60000, 'advance'); }
    await W.until(() => all.every(c => c.shown('[data-ui=results]')), 10000, 'final results');
    assert.match(ana.text('[data-ui=results] p'), /OVERALL CHAMPION: .+!$/);
    assert.equal(ana.text('[data-ui=results] button'), 'Back to lobby');
    const totals = ana.snapshot.totals;
    // Dee rejoined with a new peer identity, so she has two totals entries (resume identity is N2's scope).
    assert.equal(Object.keys(totals).length, 5);
    assert.equal(Object.values(totals).filter(t => t.name === 'Dee').length, 2);
    for (const c of [ben, cy, dee]) assert.deepEqual(c.snapshot.totals, totals, `${c.name} sees the same totals`);
    // Host loss: guests first try to reconnect (as guests only), then get the explicit disconnect notice.
    await ana.click('Back to lobby');
    await ana.click('Leave room');
    await W.run(300);
    for (const g of guests) {
      assert.equal(g.$('[role=alert]').hidden, false, `${g.name} sees the reconnecting notice`);
      assert.equal(g.text('[role=alert]'), 'Connection dropped. Reconnecting… your place is reserved while the room allows recovery.');
    }
    await W.run(32000);
    for (const g of guests) {
      assert.equal(g.$('[role=alert]').hidden, false, `${g.name} sees the disconnect notice`);
      assert.equal(g.text('[role=alert]'), 'The host closed the connection before you got into the room. Try joining again; if it keeps happening, ask the host to reopen the room.');
      assert.equal(g.app.room.isHost, false, 'no guest took over as host');
    }
    assert.equal(W.hub.rooms.has('puttpals-circuit-v6-party'), false, 'nobody claimed the host ID');
    for (const c of all) await c.dispose();
    assert.equal(W.hub.rooms.size, 0, 'every transport left the hub');
  });

  // ---------------------------------------------------------------------------------------------
  await scenario('cleanup: ten join/leave cycles keep one loop, no leaked listeners, timers or rooms; dispose releases everything', async () => {
    const W = world();
    const ana = await W.client('Ana');
    const baseListeners = ana.win.listenerCount(), baseTimers = W.scheduler.timerCount();
    assert.equal(W.scheduler.frameCount(), 1, 'one animation loop');
    for (let i = 0; i < 10; i++) {
      await ana.solo();
      await ana.click(ana.$('[data-ui=map-select] button[data-v]'));
      await W.until(() => ana.ready(), 10000, 'ready');
      const shot = best(0, 0);
      await ana.shoot(shot.deg, shot.power);
      await W.run(1000);
      await ana.click('Card');
      await ana.click(ana.button('×') || ana.$('[aria-label="Close scorecard"]'));
      await act(async () => { ana.app.dispatch({ type: 'leave' }); });
      await W.settle();
      while (ana.$('[data-ui=loading]')) await act(async () => { await new Promise(r => setTimeout(r, 50)); }); // the loading screen closes on a real timer; its scene must leave no loop behind
      assert.ok(ana.shown('[data-ui=landing]'));
      assert.equal(ana.app.room, null);
      assert.equal(ana.app.putt, null);
      assert.equal(W.hub.rooms.size, 0, `cycle ${i}: transport closed`);
      assert.equal(W.scheduler.frameCount(), 1, `cycle ${i}: still one animation loop`);
      assert.equal(ana.win.listenerCount(), baseListeners, `cycle ${i}: no extra window/canvas listeners`);
      assert.equal(W.scheduler.timerCount(), baseTimers, `cycle ${i}: no leftover timers`);
    }
    assert.equal(ana.audio.resets, 10, 'audio voices reset on every leave');
    assert.equal(W.renderers.instances.length, 1, 'the renderer is reused, not recreated');
    await ana.dispose();
    assert.equal(ana.win.listenerCount(), 0, 'dispose removes every window/document/canvas listener');
    assert.equal(W.scheduler.frameCount(), 0, 'animation loop stopped');
    assert.equal(W.scheduler.timerCount(), 0, 'no timers left');
    assert.equal(W.renderers.instances[0].disposed, true, 'WebGL renderer disposed');
    assert.equal(ana.audio.disposed, true); assert.equal(ana.audio.bound, 0, 'audio gesture bindings removed');
    assert.equal(ana.$('#root').children.length, 0, 'UI unmounted');
  });

  // ---------------------------------------------------------------------------------------------
  await scenario('runtime: the app bundle imports modules directly; no legacy source extraction, VM or HTML markers', async () => {
    // Code only: doc comments may name the legacy page they were ported from.
    const bundle = fs.readFileSync(modulePath, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    for (const marker of ['runInContext', 'node:vm', 'legacy-adapter', "'putt-pals.html'", '"putt-pals.html"', "'tools.js'", '<script id="game">', 'CLI_BOUNDARY', 'readFileSync', 'new Function(']) {
      assert.equal(bundle.includes(marker), false, `bundle code contains ${marker}`);
    }
    const sources = fs.readdirSync(path.join(root, 'src/app')).map(f => fs.readFileSync(path.join(root, 'src/app', f), 'utf8')).join('\n');
    assert.equal(/from ['"]\.\.\/\.\.\/tools|legacy-adapter|readFileSync/.test(sources), false, 'app sources read no legacy files');
  });

  // ---------------------------------------------------------------------------------------------
  await scenario('library: pinned Three.js preserves the recorded legacy (r128) course object topology and transforms', async () => {
    // Recorded from the legacy page's inlined Three.js r128 (scene description hashes per map).
    const recorded = require('./fixtures/legacy-reference/three-r128-course-topology.json');
    assert.equal(recorded.three, '128');
    const pinned = require('../package.json').dependencies.three;
    assert.equal(THREE.REVISION, pinned.split('.')[1], 'runtime uses the pinned Three.js revision');
    const { buildCourseScene, createMaterialLibrary } = await import('../src/render/index.js');
    const { createCourseData } = await import('../src/courses/index.js');
    const { definitions } = createCourseData();
    const ctx = new Proxy(function () {}, { get: (_, k) => (k === 'measureText' ? () => ({ width: 10 }) : ctx), set: () => true, apply: () => ctx });
    const canvas = () => ({ width: 0, height: 0, getContext: () => ctx });
    // Current TorusGeometry exposes tube-angle defaults that r128 did not record.
    const dimensions = geometry => ({
      ...(geometry.type === 'TorusGeometry' ? { thetaStart: 0, thetaLength: Math.PI * 2 } : {}),
      ...Object.fromEntries(Object.entries(geometry.parameters || {}).filter(([key]) => !/Segments$/.test(key))),
    });
    // R2c #57: displayColor() materials hold raw sRGB components, so read them back unconverted.
    const describe = o => ({
      type: o.type, p: o.position.toArray(), r: o.rotation.toArray().slice(0, 3), s: o.scale.toArray(),
      // Segment defaults can change between Three.js releases; authored dimensions must not.
      g: o.geometry && !o.isSprite ? { type: o.geometry.type, dimensions: dimensions(o.geometry) } : null,
      m: o.material ? { t: o.material.type, c: o.material.color?.getHex(o.material.userData.displayColor ? 'srgb-linear' : undefined), tr: o.material.transparent, side: o.material.side, shader: !!o.material.isShaderMaterial } : null,
      c: o.children.map(describe),
    });
    let builds = 0;
    // The r128 recording exists only for the 22 legacy maps; maps added after them (22+) have no legacy page to record.
    const legacyMaps = Object.keys(recorded.sha256ByMap).length;
    assert.equal(legacyMaps, 22);
    assert.ok(definitions.length >= legacyMaps);
    for (let map = 0; map < legacyMaps; map++) {
      const scenes = [THREE].map(T => {
        // V1a #58: the legacy style, as on r128; the toon layout is compared with it in render-modern.test.cjs.
        const library = createMaterialLibrary({ THREE: T, createCanvas: canvas, random: () => 0.5, style: 'legacy' });
        const course = map === 0 ? require('./support/legacy-reference.cjs').arenas()['Switchback Garden'].course : definitions[map];
        const build = buildCourseScene({ library, course, puttIndex: 0 });
        const d = describe(build.group);
        build.dispose(); library.dispose();
        return JSON.parse(JSON.stringify(d)); // same-realm plain data (the embedded build lives in a jsdom realm)
      });
      assert.equal(require('node:crypto').createHash('sha256').update(JSON.stringify(scenes[0])).digest('hex'), recorded.sha256ByMap[map], `course ${map}: object topology and transforms match the r128 recording`);
      builds++;
    }
    assert.equal(builds, 22);
  });

  await scenario('webgl unavailable: a throwing renderer factory leaves the start screen usable, shows the notice and solo play does not crash', async () => {
    const w = world();
    const c = await w.client('Ana', { createWebGLRenderer: () => { throw new Error('Error creating WebGL context.'); } });
    assert.equal(c.shown('[data-ui=landing]'), true);
    assert.equal(c.shown('[data-ui=webgl-notice]'), true);
    const text = c.text('[data-ui=webgl-notice]');
    assert.equal(text.includes('WebGL'), true);
    assert.equal(text.includes('hardware acceleration'), true);
    assert.equal(text.includes('another desktop browser'), true);
    assert.equal(c.app.renderer, null);
    assert.equal(c.app.view, null);
    assert.equal(c.app.input, null);
    await c.solo();
    await c.click(c.$('[data-ui=map-select] button[data-v]'));
    await w.until(() => c.shown('[data-ui=game]'), 5000, 'game screen');
    assert.equal(c.text('[data-ui=hud-info]'), 'Switchback Garden · PUTT 1/6 · PAR 2 · STROKES 0 · 2:00');
    assert.ok(c.putt, 'the round starts without a 3D view');
    await c.shoot(0, 0.5);
    for (const label of ['View: Ball cam', 'Settings', 'Quality: High']) await c.click(label);
    await w.run(2000);
    assert.equal(c.shown('[data-ui=webgl-notice]'), true, 'the notice stays visible in game');
    assert.equal(w.renderers.instances.length, 0);
    const ok = await world().client('Ok');
    assert.equal(ok.shown('[data-ui=webgl-notice]'), false);
    assert.equal(ok.text('[data-ui=webgl-notice]'), '');
    assert.equal(Boolean(ok.app.renderer), true);
    await c.dispose();
    await ok.dispose();
  });

  await scenario('guest recovery: a dropped guest reconnects to the same seat mid-round, and a reload resumes it with its scores', async () => {
    const W = world();
    const ana = await W.client('Ana'); await ana.join('resume');
    const ben = await W.client('Ben'); await ben.join('resume');
    const benId = ben.app.room.localId, hostId = ana.app.room.localId;
    await ana.click('Start Game');
    await W.until(() => ben.shown('[data-ui=map-select]'), 15000, 'voting');
    for (const c of [ana, ben]) await c.click(c.$('[data-ui=map-select] button[data-v]'));
    await W.until(() => ana.ready() && ben.ready(), 10000, 'map start');
    // Network loss (no LEAVE): Ben sees a reconnecting notice, the host keeps his seat.
    await act(async () => { W.hub.rooms.get(hostId).detach(benId); });
    await W.settle();
    assert.equal(ben.text('[role=alert]'), 'Connection dropped. Reconnecting… your place is reserved while the room allows recovery.');
    assert.equal(ana.snapshot.players[benId].connected, true, 'the seat is held during grace');
    await W.until(() => ben.app.room.connected, 5000, 'automatic reconnect');
    assert.equal(ben.app.room.localId, benId, 'same identity'); assert.equal(ben.$('[role=alert]').hidden, true);
    assert.equal(ben.snapshot.players[benId].connected, true); assert.equal(ben.snapshot.roster.includes(benId), true);
    await W.playPutt([ana, ben]);
    await W.until(() => ana.snapshot.players[benId].scores.length === 1, 30000, 'putt recorded for both');
    assert.equal(ana.snapshot.players[benId].scores[0].score, 1, "Ben's hole in one after reconnecting counts");
    // Reload: pagehide disposes the app (sending LEAVE), sessionStorage survives in the tab.
    const code = W.code('resume');
    const stored = ben.win.w.sessionStorage.getItem('putt-planet:server-resume:' + code);
    assert.ok(stored && JSON.parse(stored).peerId === benId, 'identity stored per room code');
    await ben.dispose();
    await W.run(100);
    assert.equal(ana.snapshot.players[benId].connected, false);
    const reloaded = await W.client('Ben3', { url: 'http://localhost/#room=' + code, storage: { ['putt-planet:server-resume:' + code]: stored } });
    assert.equal(reloaded.$('[data-ui=landing]').dataset.view, 'party', 'a #room= link opens the menu on Party');
    const rs = reloaded.doc.querySelectorAll('[data-ui=landing] input');
    assert.equal(rs.length, 1, 'no name field: the room remembers Ben'); assert.equal(rs[0].value, code);
    await reloaded.click('Join');
    await W.until(() => reloaded.app.room?.connected && reloaded.snapshot?.players[benId]?.connected, 5000, 'resumed seat');
    assert.equal(reloaded.app.room.localId, benId);
    assert.equal(reloaded.snapshot.players[benId].scores[0].score, 1, 'scores survive the reload');
    // An explicit Leave forgets the identity: the next join is a fresh seat.
    await act(async () => { reloaded.app.dispatch({ type: 'leave' }); });
    assert.equal(reloaded.win.w.sessionStorage.getItem('putt-planet:server-resume:' + code), null);
    for (const c of [ana, reloaded]) await c.dispose();
  });

  await scenario('capacity: eight clients fill a room and play; a ninth is told the room is full; no WebRTC is explained up front', async () => {
    const W = world();
    const names = ['Ana', 'Ben', 'Cy', 'Dee', 'Eve', 'Fin', 'Gus', 'Hal'];
    const all = [];
    for (const n of names) { const c = await W.client(n); await c.join('crowd'); all.push(c); }
    await W.run(300);
    const crowd = W.code('crowd');
    assert.equal(all[0].text('[data-ui=room-lobby] p'), 'Room ' + crowd.toUpperCase() + ' · 8 players · You are the host');
    assert.equal(all[7].text('[data-ui=room-lobby] p'), 'Room ' + crowd.toUpperCase() + ' · 8 players · Waiting for host');
    const late = await W.client('Ivy');
    await late.named(); await late.menu('party');
    await late.fill(late.$('[data-ui=party-join] input'), crowd); await late.click('Join');
    await W.run(200);
    assert.equal(late.shown('[data-ui=landing]'), true, 'the ninth player stays on the start screen');
    assert.equal(late.text('[data-ui=connect-error]'), 'That room is full. Ask someone to leave, or use a different room code.');
    assert.equal(late.app.room, null);
    assert.equal(late.button('Join').disabled, false, 'the player can try again');
    await all[0].click('Start Game');
    await W.until(() => all.slice(1).every(c => c.shown('[data-ui=map-select]')), 15000, 'guests voting');
    for (const c of all) await c.click(c.$('[data-ui=map-select] button[data-v]'));
    await W.until(() => all.every(c => c.ready()), 10000, 'eight-player map start');
    await W.run(500);
    assert.equal([...all[3].$('[data-ui=scoreboard]').children].length, 9, 'eight players on the scoreboard');
    assert.ok(all[0].app.renderer.remoteCount >= 7, 'the host renders seven guests');
    const offline = await W.client('Joe', { memoryTransport: false });
    await offline.named(); await offline.menu('party');
    await offline.fill(offline.$('[data-ui=party-join] input'), crowd); await offline.click('Join');
    assert.match(offline.text('[data-ui=connect-error]'), /Could not reach the room service/);
    assert.equal(offline.shown('[data-ui=landing]'), true);
    for (const c of [...all, late, offline]) await c.dispose();
  });

  await scenario('protocol: presence carries validated, optional aura and attack fields', async () => {
    const { validPresence, PRESENCE_EFFECTS } = await import('../src/network/protocol.js');
    const base = { x: 1, y: 2, z: 0, mode: 'play', strokes: 1 };
    assert.equal(validPresence(base), true, 'fields stay optional');
    for (const effect of PRESENCE_EFFECTS) assert.equal(validPresence({ ...base, effect }), true);
    assert.equal(validPresence({ ...base, effect: 'nuke' }), false);
    for (const t of ['rev', 'zany', 'rew']) assert.equal(validPresence({ ...base, effect: t }), false, 'removed power-up ' + t);
    for (const fx of [{ id: 3, t: 'zany' }, { id: 3, t: 'rev' }, { id: 3, t: 'mag' }, { id: -1, t: 'mag' }, { id: 1, t: 'steady', extra: 1 }, 'mag', null]) assert.equal(validPresence({ ...base, fx }), false, JSON.stringify(fx));
    assert.equal(validPresence({ ...base, colour: 1 }), false, 'unknown fields are still rejected');
  });

  await scenario('ball reset: manual reset after 5s without significant movement, auto stall reset remains active at 25s', async () => {
    const { createPutt } = await import('../src/app/putt.js');
    const { createCourseData } = await import('../src/courses/index.js');
    const data = createCourseData();
    let mockTime = 1000;
    const putt = createPutt({
      definition: data.definitions[0],
      rule: data.rules[0].putts[0],
      puttIndex: 0,
      id: 'p1',
      name: 'Player',
      playing: true,
      timed: false,
      roundStartTime: 0,
      limitSeconds: 120,
      roomNow: () => mockTime,
      now: () => mockTime,
    });
    // On the tee before any shots
    for (let i = 0; i < 60; i++) { mockTime += 100; putt.frame(mockTime, 0.05); }
    assert.equal(putt.canResetBall, false, 'cannot reset on tee before any shot is taken');

    // Shoot
    putt.shoot(0, 0.5);
    assert.equal(putt.player.strokes, 1);
    assert.equal(putt.canResetBall, false, 'cannot reset immediately after shooting');

    // High speed movement for 2s
    for (let i = 0; i < 20; i++) { mockTime += 100; putt.frame(mockTime, 0.05); }
    assert.equal(putt.canResetBall, false, 'cannot reset during first 2 seconds');

    // Simulate ball coming to rest or stuck vibrating in a corner
    putt.player.vx = 0;
    putt.player.vy = 0;
    for (let i = 0; i < 55; i++) { mockTime += 100; putt.frame(mockTime, 0.05); }
    assert.equal(putt.canResetBall, true, 'can reset ball after 5s without significant movement');

    // Execute manual reset
    const resetOut = putt.resetBall();
    assert.match(resetOut.toasts[0], /Ball reset to last spot/);
    assert.equal(putt.player.moving, false);
    assert.equal(putt.canResetBall, false, 'cannot reset immediately after reset');
    assert.deepEqual([putt.player.x, putt.player.y], data.definitions[0].putts[0].tee, 'restores previous shot location');

    // Auto reset remains active after 25s of moving stall
    putt.player.x = 120;
    putt.player.y = 100;
    putt.player.prevPosition = [120, 100, 0];
    putt.player.mode = 'play';
    putt.player.moving = true;
    let autoResetToast = null;
    for (let i = 0; i < 550; i++) {
      mockTime += 50;
      putt.player.vx = 10;
      putt.player.moving = true; // keep moving to simulate stall
      const res = putt.frame(mockTime, 0.05);
      if (res.toasts.length) autoResetToast = res.toasts[0];
    }
    assert.match(autoResetToast, /Splash! Back to your last spot/);
  });

  await scenario('ride physics (#448): no map without rides loads it; a ride map waits for it, explains a failure, retries and plays', async () => {
    assert.equal(rapierLoads, 0, 'every earlier scenario played maps without rides and never asked for Rapier');
    const { createRideRoute } = await import('../src/devtools/ride-route.js');
    const W = world();
    const loads = [];
    const errors = [];
    const importRapier = () => new Promise((resolve, reject) => { loads.push({ resolve, reject }); });
    const ana = await W.client('Ana', { appOptions: { devCourses: createRideRoute(), importRapier } });
    ana.win.w.console.error = (...args) => errors.push(args);
    await act(async () => { ana.app.dispatch({ type: 'create-party', name: 'Ana' }); });
    assert.match(ana.win.alerts[0] ?? '', /Development courses are on/, 'party rooms are refused: friends would have other courses');
    assert.equal(ana.app.room, null);

    const notice = () => (ana.shown('[data-ui=rides-notice]') ? ana.text('[data-ui=rides-notice]') : '');
    await ana.solo('practice');
    assert.equal(loads.length, 0, 'choosing a map loads nothing');
    await act(async () => { ana.app.dispatch({ type: 'session', event: { type: 'CAST_VOTE', mapIndex: 0 } }); });
    await W.run(200);
    assert.equal(loads.length, 1, 'loading starts during the countdown');
    await W.until(() => ana.shown('[data-ui=game]') && ana.putt, 10000, 'the loop putt');
    await W.run(1000);

    // Slow: the tee says why, and a shot is refused without costing a stroke
    assert.match(notice(), /Loading the ride physics/);
    await ana.shoot(0, 0.9);
    await W.run(500);
    assert.deepEqual([ana.putt.player.strokes, ana.putt.player.moving], [0, false]);

    // Failed: an explanation and a button, and the ball still waits
    await act(async () => { loads[0].reject(new Error('offline')); });
    await W.run(200);
    assert.match(notice(), /could not load/);
    assert.equal(errors.length, 1, 'the cause goes to the console');
    await ana.shoot(0, 0.9);
    assert.equal(ana.putt.player.strokes, 0);
    assert.equal(loads.length, 1, 'it does not retry by itself in a loop');

    // Try again: it loads, the notice leaves and the loop plays through to the cup
    await ana.click('Try again');
    assert.equal(loads.length, 2);
    assert.match(notice(), /Loading the ride physics/);
    await act(async () => { loads[1].resolve(await import('@dimforge/rapier3d-compat')); await new Promise(r => setTimeout(r, 0)); });
    await act(async () => { while (ana.putt.waitingForRides) await new Promise(r => setTimeout(r, 10)); });
    await W.run(200);
    assert.equal(notice(), '');
    await ana.shoot(0, 0.9);
    await W.until(() => ana.putt?.puttIndex === 1, 20000, 'the loop sinks and the half-pipe putt starts');
    assert.equal(ana.snapshot.players[ana.app.room.localId].scores[0].score, 1);
    assert.equal(notice(), '');
    await W.until(() => ana.ready(), 10000, 'the half-pipe tee');
    await ana.shoot(0, 0.8);
    await W.until(() => ana.putt?.puttIndex === 2, 20000, 'the half-pipe sinks and the next putt starts');
    assert.equal(ana.snapshot.players[ana.app.room.localId].scores[1].score, 1);
    assert.equal(loads.length, 2, 'once loaded it is never loaded again');
    await ana.dispose();
  });

  console.log(`App: ${passed} scenarios passed (jsdom clients with stub WebGL/audio and the in-memory transport; real-browser evidence is separate).`);
  process.exit(0);
})().catch(error => { console.error(error); process.exit(1); });
