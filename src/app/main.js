// Browser entry for the modular game (index.html).
import '../devtools/tuning-boot.js'; // DX2: must stay first, so development gameplay overrides (?tune) reach TUNING before it is built
import * as THREE from 'three';
import { createApp } from './app.js';
import { createDisplayTuner } from '../devtools/display-tuner.js';
import { createWorldPreview } from '../devtools/world-preview.js';
import { createErrorLog } from '../devtools/error-log.js';
import { createPausableClock } from '../devtools/pausable-clock.js';
import { createRideRoute } from '../devtools/ride-route.js';
import { TUNING_STARTUP } from '../shared/tuning.js';

// Optional loopback service origin for development; normal hosting uses same-origin WSS.
// Development builds (vite dev only; the flag is false in production builds) get a live, tunable DISPLAY and a panel.
const devStorage = () => { try { return window.sessionStorage; } catch { return null; } };
const errorLog = import.meta.env.DEV ? createErrorLog(window) : null;
const devClock = import.meta.env.DEV ? createPausableClock(window) : null; // lets the developer chat (F1) hold a solo round
const tuner = import.meta.env.DEV ? createDisplayTuner({ storage: devStorage() }) : null;
// ?world: VIS-W gravity playtest box; without it no preview exists, so stored preview state can never apply unseen. Solo rooms only.
const worldPreview = import.meta.env.DEV && new URLSearchParams(window.location.search).has('world') ? createWorldPreview({ storage: devStorage() }) : null;
// ?rides: the Rapier ride chambers (#448) in place of the first map, played through the real solo flow. Solo rooms only.
const devCourses = import.meta.env.DEV && new URLSearchParams(window.location.search).has('rides') ? createRideRoute() : null;
const app = createApp({ root: document.getElementById('root'), THREE,
  serverEndpoint: window.__PP_ROOM_ENDPOINT,
  ...(tuner ? { appClock: devClock, display: tuner.display, soloHazards: true, worldPreview, devCourses, devTuningActive: TUNING_STARTUP.overridden } : {}), // development only: lets the preview try weather without a second player
});
if (tuner) {
  window.__ppTuner = tuner;
  // F1: a screenshot and a note into .devnotes/, for the /devnotes command (docs/DEVNOTES.md).
  import('../devtools/dev-chat.js').then(({ mountDevChat }) => mountDevChat(document, app, { clock: devClock, errors: errorLog,
    overrides: () => ({ display: tuner.overrides, gameplayTuning: !!TUNING_STARTUP.overridden, worldGravity: worldPreview?.active ? worldPreview.gravity : null }),
  })).catch(error => console.error('Dev tool failed to load (developer chat)', error));
  if (['map', 'rides'].some(key => new URLSearchParams(window.location.search).has(key))) setTimeout(() => { // ?map or ?rides: straight to the level select, through the real solo flow; ?map=ares or ?map=luna lands on that planet
    const press = text => [...document.querySelectorAll('button')].find(b => b.textContent === text)?.click();
    const step = (k, fn) => setTimeout(fn, 60 * k); // Solo opens its lobby (owner, 2026-11-18): the planet, then Play Solo
    const turns = { luna: 1, ares: 2 }[new URLSearchParams(window.location.search).get('map')] ?? 0; // left arrow order: Gaia, Luna, Ares
    step(0, () => document.querySelector('[data-menu=solo]')?.click());
    for (let k = 0; k < turns; k++) step(1 + k, () => document.querySelector('[data-ui=planet-picker] [data-ui=world-left]')?.click());
    step(1 + turns, () => press('Play Solo'));
  }, 300);
  if (new URLSearchParams(window.location.search).has('art')) import('../devtools/map-art.js').then(({ mountMapArt }) => mountMapArt(document)).catch(error => console.error('Dev tool failed to load (?art)', error)); // ?art: the flat master map on its own
  if (new URLSearchParams(window.location.search).has('gallery')) import('../devtools/planet-gallery.js').then(({ mountPlanetGallery }) => mountPlanetGallery(document)).catch(error => console.error('Dev tool failed to load (?gallery)', error)); // ?gallery: live close-ups of the loading-screen city, ship and plane
  // #475: one dev menu with a tab per tool; the tabs are made up front so their order never depends on which module loads first.
  import('../devtools/dev-menu.js').then(({ mountDevMenu }) => {
    const menu = mountDevMenu(document, { storage: devStorage() });
    const tab = { tuning: menu.addTab('tuning', 'Tuning'), powerups: menu.addTab('powerups', 'Power-ups'), loading: menu.addTab('loading', 'Loading'), sound: menu.addTab('sound', 'Sound'), world: worldPreview ? menu.addTab('world', 'World') : null };
    Promise.all([import('../devtools/panel.js'), import('../devtools/sources.js'), import('../devtools/gameplay-tuner.js')]).then(([{ mountTuningPanel }, { sources, tuning }, { createGameplayTuner, checkCoursesInWorker }]) => mountTuningPanel(document, tuner, { sources, tuning, gameplay: createGameplayTuner({ storage: devStorage(), location: window.location, checkCourses: checkCoursesInWorker }), host: tab.tuning, badgeHost: menu.badgeHost })).catch(error => console.error('Dev tool failed to load (tuning)', error));
    import('../devtools/powerup-catalog.js').then(({ mountPowerupCatalog }) => mountPowerupCatalog(document, app, undefined, { host: tab.powerups })).catch(error => console.error('Dev tool failed to load (power-ups)', error));
    import('../devtools/loading-preview.js').then(({ mountLoadingPreview }) => mountLoadingPreview(document, app, { host: tab.loading })).catch(error => console.error('Dev tool failed to load (loading)', error));
    import('../devtools/audio-board.js').then(({ mountAudioBoard }) => mountAudioBoard(document, app, { host: tab.sound })).catch(error => console.error('Dev tool failed to load (sound board)', error)); // A1: every game sound, grouped by its DISPLAY audio level
    if (worldPreview) import('../devtools/world-preview.js').then(({ mountWorldPreview }) => mountWorldPreview(document, worldPreview, app, { host: tab.world })).catch(error => console.error('Dev tool failed to load (?world)', error));
  }).catch(error => console.error('Dev menu failed to load', error));
}
// Development/test hook, inert in normal play: lets browser checks inspect the running app.
if (window.__PP_APP_HOOK) window.__ppApp = app;
window.addEventListener('pagehide', () => { app.dispose(); });
