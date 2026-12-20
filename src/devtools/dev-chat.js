/**
 * Development-only developer chat. F1 takes a picture of the game, then opens a small window to write a note about it; Send
 * (or Enter) saves both to .devnotes/ through the dev server (tools/devnotes), where the /devnotes command picks them up.
 * Solo rounds stand still while it is open; online rooms cannot, so there only this player's input is blocked.
 * Imported only from the DEV branch of src/app/main.js.
 */
import { toCanvas } from 'html-to-image';

const ENDPOINT = '/__devnotes', MAX_NOTE_CHARS = 4000, HUD_TIMEOUT_MS = 6000;
const STYLE = `
.pp-devchat{--ink:#0a0718;width:min(440px,calc(100vw - 28px));margin:auto 14px 14px auto;padding:14px;border:2px solid var(--ink);border-radius:18px;background:linear-gradient(180deg,#2a2160,#1a1438);box-shadow:5px 5px 0 var(--ink);color:#ece8ff;font:600 14px/1.4 Nunito,"Trebuchet MS",system-ui,sans-serif}
.pp-devchat::backdrop{background:rgba(10,7,24,.35)}
.pp-devchat *{box-sizing:border-box}
.pp-devchat h2{margin:0 0 10px;color:#ffd23f;font:400 24px/1 "Jersey 10 PP","Arial Black",system-ui,sans-serif;letter-spacing:1.5px;text-shadow:2px 2px 0 var(--ink)}
.pp-devchat img{display:block;width:100%;max-height:200px;object-fit:contain;border:2px solid var(--ink);border-radius:10px;background:#0a0718}
.pp-devchat textarea{display:block;width:100%;min-height:76px;margin:10px 0 6px;padding:9px 11px;resize:vertical;border:1px solid rgba(255,255,255,.2);border-radius:10px;background:rgba(0,0,0,.3);color:#fff;font:inherit}
.pp-devchat small{color:#a9a2c8}
.pp-devchat [role=alert]{margin:6px 0 0;color:#ff7a95}
.pp-devchat-row{display:flex;gap:8px;align-items:center;justify-content:flex-end;margin-top:8px}
.pp-devchat-row small{flex:1}
.pp-devchat button{margin:0;padding:9px 16px;border:2px solid var(--ink);border-radius:10px;background:rgba(255,255,255,.14);color:#fff;font-family:inherit;font-size:14px;font-weight:800;line-height:1;cursor:pointer}
.pp-devchat button[type=submit]{background:#ffd23f;color:var(--ink);box-shadow:2px 2px 0 var(--ink)}
.pp-devchat button:disabled{opacity:.5;cursor:progress}
.pp-devchat :focus-visible{outline:2px solid #ffd23f;outline-offset:2px}
.pp-devchat-saved{position:fixed;right:14px;bottom:70px;z-index:2147483001;padding:9px 14px;border:2px solid #0a0718;border-radius:12px;background:#5ee59a;color:#0a0718;font:800 14px/1.2 Nunito,system-ui,sans-serif}
`;

const nextFrame = win => new Promise(resolve => win.requestAnimationFrame(resolve));
function withTimeout(win, promise, ms) {
  let timer;
  const late = new Promise((_, reject) => { timer = win.setTimeout(() => reject(new Error('timed out')), ms); });
  return Promise.race([promise, late]).finally(() => win.clearTimeout(timer));
}

/**
 * The visible page as a PNG data URL: 3D canvases plus the HTML over them. WebGL pixels are only readable in the frame that drew
 * them, so every canvas is copied in an animation frame that runs after the game's own; `onFrame` then lets the caller pause.
 * When the HTML cannot be drawn, the largest canvas alone is used and `hud` is false.
 */
export async function captureGame(win, { onFrame = () => {}, draw = toCanvas } = {}) {
  const doc = win.document;
  await nextFrame(win);
  const copies = [];
  for (const canvas of doc.querySelectorAll('canvas')) {
    if (!canvas.width || !canvas.height || !canvas.getClientRects().length) continue;
    try { copies.push({ canvas, url: canvas.toDataURL('image/png'), area: canvas.width * canvas.height }); } catch { /* unreadable canvas: leave it out */ }
  }
  onFrame();
  for (const { canvas, url } of copies) canvas.toDataURL = () => url; // the drawing library reads canvases later, when WebGL's are already blank
  try {
    const page = await withTimeout(win, draw(doc.body, {
      width: win.innerWidth, height: win.innerHeight, pixelRatio: 1, skipAutoScale: true,
      style: { margin: '0', ...(win.scrollX || win.scrollY ? { transform: `translate(${-win.scrollX}px,${-win.scrollY}px)` } : {}) },
      filter: node => !node.classList?.contains('pp-devmenu') && !node.classList?.contains('pp-devchat-saved'),
    }), HUD_TIMEOUT_MS);
    return { url: page.toDataURL('image/png'), hud: true };
  } catch (error) {
    const largest = copies.sort((a, b) => b.area - a.area)[0];
    if (!largest) throw error;
    win.console?.warn('Developer note: the HUD could not be drawn, so the picture shows the 3D view only', error);
    return { url: largest.url, hud: false };
  } finally {
    for (const { canvas } of copies) delete canvas.toDataURL;
  }
}

const round = n => (Number.isFinite(n) ? Math.round(n * 10) / 10 : null);
const isSolo = app => !!app.room?.isHost && !app.room.roomCode;

/** Where the player was: screen, map, putt and ball. Plain data, read at the moment of the picture. */
export function describeGame(app, win) {
  const { screens = {} } = app.store.getSnapshot(), s = app.room?.snapshot, player = app.putt?.player;
  return {
    screen: s ? Object.keys(screens).filter(k => screens[k]).join(', ') : `menu: ${win.document.querySelector('[data-ui=landing]')?.dataset.view ?? 'unknown'}`,
    mode: s?.mode ?? null, phase: s?.phase ?? null, online: !!s && !isSolo(app),
    map: player && s ? { index: s.mapIndex, name: app.courses?.[s.mapIndex]?.name ?? null } : null,
    putt: player && s ? s.puttIndex + 1 : null,
    ball: player ? { x: round(player.x), y: round(player.y), z: round(player.z), vx: round(player.vx), vy: round(player.vy), vz: round(player.vz), moving: !!player.moving, mode: player.mode, strokes: player.strokes, items: [...(player.inventory ?? [])] } : null,
    page: win.location.pathname + win.location.search,
    window: [win.innerWidth, win.innerHeight],
  };
}

export function mountDevChat(doc, app, { clock = null, errors = null, overrides = () => null, capture = captureGame } = {}) {
  const win = doc.defaultView;
  const el = (tag, props = {}, ...kids) => { const n = Object.assign(doc.createElement(tag), props); n.append(...kids); return n; };
  const style = el('style', { textContent: STYLE });
  doc.head.append(style);
  let state = 'closed'; // closed | capturing | open | sending
  let dialog = null, submit = null, saved = null, focused = null, disposed = false;

  async function send(body) {
    const response = await win.fetch(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error ?? `the dev server answered ${response.status}`);
  }

  function close() {
    dialog?.close?.(); dialog?.remove();
    dialog = null; submit = null; state = 'closed';
    app.input?.keys?.clear();
    clock?.resume();
    focused?.focus?.(); focused = null;
  }

  function showSaved() {
    saved?.remove();
    const message = saved = el('div', { className: 'pp-devchat-saved', textContent: 'Note saved. Run /devnotes in Claude Code to have it fixed.' });
    message.setAttribute('role', 'status');
    doc.body.append(message);
    win.setTimeout(() => message.remove(), 4000);
  }

  async function open() {
    state = 'capturing';
    focused = doc.activeElement;
    app.input?.cancel(); // a half-pulled shot is dropped, not fired
    app.input?.keys?.clear();
    let shot, context;
    try {
      shot = await capture(win, { onFrame: () => { context = describeGame(app, win); if (isSolo(app)) clock?.pause(); } });
    } catch (error) { win.console?.error('Developer note: no picture could be taken', error); close(); return; }
    if (disposed) return;
    context = { ...context, hudInScreenshot: shot.hud, errors: errors?.recent() ?? [], overrides: overrides() };

    const input = el('textarea', { placeholder: 'What is wrong here?', maxLength: MAX_NOTE_CHARS });
    input.setAttribute('aria-label', 'Note');
    const button = el('button', { type: 'submit', textContent: 'Send' }), cancel = el('button', { type: 'button', textContent: 'Cancel' });
    const problem = el('p', { hidden: true });
    problem.setAttribute('role', 'alert');
    const form = el('form', {}, el('h2', { textContent: 'Developer note' }), el('img', { src: shot.url, alt: 'Screenshot attached to this note' }), input, problem,
      el('div', { className: 'pp-devchat-row' }, el('small', { textContent: 'Enter sends · Shift+Enter new line · Esc closes' }), cancel, button));
    dialog = el('dialog', { className: 'pp-devchat' }, form);
    dialog.setAttribute('aria-label', 'Developer note');

    const fail = message => { problem.textContent = message; problem.hidden = false; input.focus(); };
    const setBusy = busy => { state = busy ? 'sending' : 'open'; button.disabled = cancel.disabled = input.readOnly = busy; };
    submit = async () => {
      if (state !== 'open') return;
      const note = input.value.trim();
      if (!note) { fail('Write a short note first.'); return; }
      setBusy(true); problem.hidden = true;
      try {
        await send({ note, screenshot: shot.url, context });
        if (!disposed) { close(); showSaved(); }
      } catch (error) { if (!disposed) { setBusy(false); fail(`Not saved: ${error.message}`); } }
    };
    dialog.addEventListener('cancel', event => { event.preventDefault(); if (state === 'open') close(); });
    cancel.addEventListener('click', close);
    form.addEventListener('submit', event => { event.preventDefault(); submit(); });
    doc.body.append(dialog);
    if (dialog.showModal) dialog.showModal(); else dialog.setAttribute('open', '');
    state = 'open';
    input.focus();
  }

  // Capture phase on the window, so no game shortcut sees a key while the chat is open. Typing itself is a default action and still works.
  const onKeyDown = event => {
    if (event.key === 'F1') { // also keeps the browser's own help page closed
      event.preventDefault(); event.stopImmediatePropagation();
      if (state === 'closed' && !event.repeat) open();
      return;
    }
    if (state === 'closed') return;
    event.stopImmediatePropagation();
    if (state === 'capturing') { event.preventDefault(); return; }
    if (event.isComposing) return;
    if (event.key === 'Escape') { event.preventDefault(); if (state === 'open') close(); }
    else if (event.key === 'Enter' && !event.shiftKey && event.target?.tagName === 'TEXTAREA') { event.preventDefault(); submit(); }
  };
  // The page is inert behind a modal dialog; this covers the moment the picture is being taken.
  const onPointer = event => { if (state === 'capturing') { event.preventDefault(); event.stopImmediatePropagation(); } };
  const POINTER = ['pointerdown', 'mousedown', 'click', 'wheel'];
  win.addEventListener('keydown', onKeyDown, true);
  for (const type of POINTER) win.addEventListener(type, onPointer, { capture: true, passive: false });
  return {
    get state() { return state; },
    dispose() {
      disposed = true;
      win.removeEventListener('keydown', onKeyDown, true);
      for (const type of POINTER) win.removeEventListener(type, onPointer, { capture: true });
      close(); saved?.remove(); style.remove();
    },
  };
}
