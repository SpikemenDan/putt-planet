/**
 * Development-only sound board (A1 #442): a tab at the bottom left that opens a drawer with one button per game sound, grouped by
 * the DISPLAY audio family that sets its level, so every cue can be heard on real speakers without hunting for it in play. Each
 * button plays the cue through the app's own audio adapter at the volume the game uses, so the family sliders in the tuning panel
 * (display > audio) change what is heard here exactly as in a match. Nothing here changes a setting or a rule. Plain DOM, text only.
 */
import { AUDIO_GROUPS } from '../audio/index.js';

const STYLE = `
[data-ui=audio-board]{position:fixed;left:12px;bottom:12px;z-index:2147483000;display:flex;flex-direction:column-reverse;align-items:flex-start;gap:6px;font:700 12px "Trebuchet MS","Segoe UI",system-ui,sans-serif;color:#14102a}
[data-ui=audio-board] .tab{margin:0;padding:6px 10px;border:2px solid #14102a;border-radius:10px;background:#ffd23f;box-shadow:2px 2px 0 #14102a;font:900 11px "Arial Black",system-ui,sans-serif;letter-spacing:1px;cursor:pointer}
[data-ui=audio-board] .drawer{width:320px;max-height:70vh;overflow-y:auto;padding:10px;border:2px solid #14102a;border-radius:12px;background:#fff8e4;box-shadow:3px 3px 0 #14102a}
[data-ui=audio-board] h2{display:flex;justify-content:space-between;align-items:center;margin:10px 0 5px;font:900 11px "Arial Black",system-ui,sans-serif;letter-spacing:1px;text-transform:uppercase;color:#4b4466}
[data-ui=audio-board] h2:first-of-type{margin-top:0}
[data-ui=audio-board] .row{display:flex;flex-wrap:wrap;gap:5px}
[data-ui=audio-board] .cue{margin:0;padding:4px 7px;border:2px solid #14102a;border-radius:8px;background:#fff;box-shadow:2px 2px 0 #14102a;font:700 11px "Trebuchet MS",system-ui,sans-serif;cursor:pointer}
[data-ui=audio-board] .cue:hover{background:#ffd23f}
[data-ui=audio-board] .all{background:#e8e2ff}
[data-ui=audio-board] .note,[data-ui=audio-board] .status{margin:6px 0 0;font-weight:400;line-height:1.35}
[data-ui=audio-board].hosted{position:static;z-index:auto;display:block}
[data-ui=audio-board].hosted .drawer{width:auto;max-height:none;overflow:visible;padding:0;border:0;box-shadow:none;background:none}
`;

/**
 * [family, heading, [[cue, label, in-game volume], ...]] in the order of the owner's listening list. The volumes are the ones
 * src/audio/adapter.js handleEvent uses; a putt is loudest at full power and quietest at a tap.
 */
export const BOARD = Object.freeze([
  ['menu', 'Menus', [['menu_hover', 'Hover', .5], ['menu_click', 'Click', .8]]],
  ['turn', 'Turn cues', [['ready', 'Your turn', .8], ['ring', 'Ready ring', .6], ['warp', 'Next hole warp', 1]]],
  ['stroke', 'Strokes', [['putt', 'Putt (tap)', .4], ['putt', 'Putt (half)', .7], ['putt', 'Putt (full)', 1], ['bounce', 'Wall bounce (soft)', .6], ['bounce', 'Wall bounce (hard)', 1]]],
  ['cup', 'Cups', [['sink', 'Holed', 1], ['sinkover', 'Time out sink', 1]]],
  ['celebration', 'Celebrations', [['hio', 'Hole in one', .9], ['event', 'Banner chime', .9]]],
  ['powerup', 'Power-ups', [['power', 'Pickup sweep', .9],
    ['pu_mag', 'Magnet', .7], ['pu_steady', 'Steady', .7], ['pu_chip', 'Chip', .7], ['pu_ghost', 'Ghost', .7], ['pu_small', 'Small Ball', .7],
    ['pu_tall', 'Tall', .7], ['pu_sticky', 'Sticky', .7], ['pu_aim360', 'Aim 360', .7], ['pu_aim180', 'Aim 180', .7], ['pu_love', 'Love', .7], ['pu_hate', 'Hate', .7],
    ['pu_bumper', 'Bumper placed', 1], ['pu_orbital', 'Orbital placed', 1],
    ['pu_rain', 'Precipitation', .7], ['pu_snow', 'Snow', .7], ['pu_wind', 'Wind', .7], ['pu_lightning', 'Lightning (cast)', .7], ['pu_tornado', 'Tornado', .7], ['pu_hurricane', 'Hurricane', .7]]],
  ['hazard', 'Hazards', [['splash', 'Water splash', 1], ['boing', 'Bounce pad', .8], ['teleport', 'Teleporter', .8], ['lightning', 'Lightning strike', .9],
    ['bumper_hit', 'Bumper hit', .9], ['orbital_hit', 'Orbital hit', .9], ['bumper_break', 'Bumper break', 1], ['orbital_break', 'Orbital break', 1]]],
]);

const GAP_MS = 900;

/** @param {Document} doc @param {{audio: {unlock(): Promise<boolean>, play(name: string, position: null, volume: number): boolean}, display?: object}} app */
/** `host` (src/devtools/dev-menu.js) shows the drawer inside the dev menu's Sound tab instead of the bottom-left tab. */
export function mountAudioBoard(doc, app, { setTimeout: later = (fn, ms) => doc.defaultView.setTimeout(fn, ms), host = null } = {}) {
  const style = doc.createElement('style'); style.textContent = STYLE;
  const box = doc.createElement('div'); box.dataset.ui = 'audio-board';
  const tab = doc.createElement('button'); tab.type = 'button'; tab.className = 'tab'; tab.textContent = 'Sound board'; tab.setAttribute('aria-expanded', 'false');
  const drawer = doc.createElement('div'); drawer.className = 'drawer'; drawer.hidden = !host;
  if (host) box.classList.add('hosted');
  const note = doc.createElement('p'); note.className = 'note';
  note.textContent = 'Each button plays a sound at its in-game volume. Set each family\'s level with the tuning panel (display > audio); a change applies to the next sound.';
  const status = doc.createElement('p'); status.className = 'status'; status.setAttribute('role', 'status');
  let timers = [];
  const stop = () => { for (const t of timers) doc.defaultView.clearTimeout(t); timers = []; };
  async function play(cue, label, volume) {
    if (!(await app.audio.unlock())) { status.textContent = 'Sound is unavailable or blocked in this browser.'; return false; }
    const ok = app.audio.play(cue, null, volume);
    status.textContent = ok ? `Playing ${label}.` : `${label} did not play (muted, or too many sounds at once).`;
    return ok;
  }
  for (const [family, title, cues] of BOARD) {
    const heading = doc.createElement('h2'); heading.textContent = title;
    const all = doc.createElement('button'); all.type = 'button'; all.className = 'cue all'; all.textContent = 'Play all';
    all.addEventListener('click', () => {
      stop();
      cues.forEach(([cue, label, volume], i) => timers.push(later(() => { void play(cue, label, volume); }, i * GAP_MS)));
    });
    heading.append(all);
    const row = doc.createElement('div'); row.className = 'row'; row.dataset.family = family;
    for (const [cue, label, volume] of cues) {
      const button = doc.createElement('button'); button.type = 'button'; button.className = 'cue'; button.textContent = label;
      button.dataset.cue = cue; button.title = `${cue} at ${volume}`;
      button.addEventListener('click', () => { stop(); void play(cue, label, volume); });
      row.append(button);
    }
    drawer.append(heading, row);
  }
  drawer.append(note, status);
  tab.addEventListener('click', () => { drawer.hidden = !drawer.hidden; tab.setAttribute('aria-expanded', String(!drawer.hidden)); if (drawer.hidden) stop(); });
  if (host) box.append(drawer); else box.append(tab, drawer);
  doc.head.append(style); (host ?? doc.body).append(box);
  return () => { stop(); box.remove(); style.remove(); };
}

/** Cues the board cannot play: every cue in AUDIO_GROUPS must have a button under its own family. */
export function boardGaps() {
  const listed = new Map(BOARD.flatMap(([family, , cues]) => cues.map(([cue]) => [cue, family])));
  return Object.entries(AUDIO_GROUPS).filter(([cue, family]) => listed.get(cue) !== family).map(([cue]) => cue);
}
