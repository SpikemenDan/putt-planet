/**
 * Development-only dev menu (#475): one launcher at the bottom right that opens one panel with a tab per dev tool (tuning,
 * power-ups, loading screen, sound board and, with ?world, world gravity), replacing the separate buttons each tool used to float
 * on the game page. The tools are unchanged; each mounts into its tab through its `host` option. The temporary-override badges
 * live on the launcher so they stay visible while the menu is closed. Which tab is open, and whether the menu is, is remembered
 * for this browser tab only (sessionStorage). Plain DOM, text only. Imported only from the DEV branch of src/app/main.js.
 */

export const DEV_MENU_STORAGE_KEY = 'putt-planet.dev-menu';

const STYLE = `
.pp-devmenu{--ink:#0a0718;--txt:#ece8ff;--mute:#a9a2c8;--line:rgba(255,255,255,.1);--card:rgba(255,255,255,.045);--accent:#ffd23f;position:fixed;right:14px;bottom:14px;z-index:2147483000;display:flex;flex-direction:column;align-items:flex-end;gap:10px;font:600 12px/1.45 Nunito,"Trebuchet MS","Segoe UI",system-ui,sans-serif;color:var(--txt)}
.pp-devmenu *{box-sizing:border-box}
.pp-devmenu-launch{display:flex;gap:8px;align-items:center;margin:0;padding:5px 14px 5px 6px;border:2px solid var(--ink);border-radius:999px;background:linear-gradient(180deg,#2a2160,#1a1438);box-shadow:3px 3px 0 var(--ink);color:#ffd23f;font:400 18px/1 "Jersey 10 PP","Arial Black",system-ui,sans-serif;letter-spacing:1px;cursor:pointer;transition:transform .15s cubic-bezier(.3,1.6,.5,1),box-shadow .15s}
.pp-devmenu-launch:hover{transform:translateY(-2px) rotate(-2deg);box-shadow:4px 5px 0 var(--ink)}
.pp-devmenu-launch:active{transform:translate(2px,2px);box-shadow:1px 1px 0 var(--ink)}
.pp-devmenu-launch[aria-expanded=true]{background:linear-gradient(180deg,#ffe066,#ffc21a);color:var(--ink)}
.pp-devmenu-chip{display:grid;place-items:center;width:26px;height:26px;border-radius:50%;background:#ffd23f;color:var(--ink);border:2px solid var(--ink);font:900 13px/1 system-ui,sans-serif}
.pp-devmenu-launch[aria-expanded=true] .pp-devmenu-chip{background:var(--ink);color:#ffd23f;transform:rotate(90deg)}
.pp-devmenu-chip{transition:transform .25s}
.pp-devmenu-badges{display:contents}
.pp-devmenu .pp-tune-badge{padding:2px 7px;border:2px solid var(--ink);border-radius:999px;background:#ff8a1f;color:var(--ink);font:900 10px/1 "Arial Black",system-ui,sans-serif;letter-spacing:.5px;animation:ppdm-glow 1.6s ease-in-out infinite}
.pp-devmenu .pp-tune-badge[hidden]{display:none}
.pp-devmenu-panel{display:flex;flex-direction:column;width:392px;max-width:calc(100vw - 28px);max-height:min(80vh,700px);border:2px solid var(--ink);border-radius:18px;background:radial-gradient(120% 60% at 100% 0,rgba(124,92,255,.22),transparent 60%),linear-gradient(180deg,#1d1745,#120d2b);box-shadow:4px 4px 0 var(--ink),0 18px 40px rgba(0,0,0,.45);overflow:hidden;transform-origin:100% 100%;animation:ppdm-in .22s cubic-bezier(.2,1.3,.4,1)}
.pp-devmenu-panel[hidden]{display:none}
.pp-devmenu-head{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:12px 14px 4px}
.pp-devmenu-head h2{display:flex;align-items:center;gap:8px;margin:0;color:#ffd23f;font:400 24px/1 "Jersey 10 PP","Arial Black",system-ui,sans-serif;letter-spacing:1.5px;text-shadow:2px 2px 0 var(--ink)}
.pp-devmenu-head small{padding:3px 8px;border-radius:999px;background:rgba(255,255,255,.08);color:var(--mute);font:700 10px/1 Nunito,system-ui,sans-serif;letter-spacing:.6px;text-transform:uppercase;text-shadow:none}
.pp-devmenu-live{width:8px;height:8px;border-radius:50%;background:#5ee59a;animation:ppdm-pulse 2s ease-in-out infinite}
.pp-devmenu-close{display:grid;place-items:center;width:28px;height:28px;margin:0;padding:0;border:0;border-radius:50%;background:rgba(255,255,255,.08);color:var(--txt);font:700 16px/1 system-ui,sans-serif;cursor:pointer;transition:background .15s,transform .2s}
.pp-devmenu-close:hover{background:#ff4f9a;color:#fff;transform:rotate(90deg)}
.pp-devmenu-tabs{display:grid;grid-template-columns:repeat(auto-fit,minmax(62px,1fr));gap:6px;padding:10px 14px 12px;border-bottom:1px solid var(--line)}
.pp-devmenu-tab{display:flex;flex-direction:column;align-items:center;gap:5px;margin:0;padding:8px 4px 6px;border:2px solid transparent;border-radius:12px;background:rgba(255,255,255,.06);color:var(--txt);font:400 14px/1 "Jersey 10 PP","Arial Black",system-ui,sans-serif;white-space:nowrap;letter-spacing:1px;text-transform:uppercase;cursor:pointer;transition:transform .15s cubic-bezier(.3,1.6,.5,1),background .15s,box-shadow .15s}
.pp-devmenu-tab i{display:grid;place-items:center;width:28px;height:28px;border-radius:9px;background:var(--tab);color:var(--ink);font:700 15px/1 system-ui,sans-serif;font-style:normal;box-shadow:inset 0 -3px 0 rgba(0,0,0,.18);transition:transform .2s cubic-bezier(.3,1.6,.5,1)}
.pp-devmenu-tab:hover i{transform:scale(1.12) rotate(-6deg)}
.pp-devmenu-tab:hover{background:rgba(255,255,255,.12);transform:translateY(-2px)}
.pp-devmenu-tab[aria-selected=true]{background:var(--tab);border-color:var(--ink);box-shadow:2px 2px 0 var(--ink);color:var(--ink);transform:rotate(-1.5deg)}
.pp-devmenu-tab[aria-selected=true] i{background:var(--ink);color:var(--tab)}
.pp-devmenu-pane{padding:12px 14px 14px;overflow-y:auto;overscroll-behavior:contain;font-weight:500;scrollbar-width:thin;scrollbar-color:rgba(255,255,255,.22) transparent;animation:ppdm-pane .2s ease-out}
.pp-devmenu-pane[hidden]{display:none}
.pp-devmenu button:focus-visible,.pp-devmenu input:focus-visible,.pp-devmenu select:focus-visible,.pp-devmenu textarea:focus-visible,.pp-devmenu summary:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.pp-devmenu .pp-devmenu-pane,.pp-devmenu .pp-devmenu-pane .pp-tune,.pp-devmenu .pp-devmenu-pane .pp-world,.pp-devmenu .pp-devmenu-pane [data-ui]{color:var(--txt);font-family:Nunito,"Trebuchet MS",system-ui,sans-serif}
.pp-devmenu .pp-devmenu-pane small,.pp-devmenu .pp-devmenu-pane .none,.pp-devmenu .pp-devmenu-pane .note,.pp-devmenu .pp-devmenu-pane .status{color:var(--mute)}
.pp-devmenu .pp-devmenu-pane .readby{color:#8fb4ff}
.pp-devmenu .pp-devmenu-pane h2,.pp-devmenu .pp-devmenu-pane h4,.pp-devmenu .pp-devmenu-pane summary{color:var(--accent);font:400 16px/1.1 "Jersey 10 PP","Arial Black",system-ui,sans-serif;letter-spacing:1px;text-transform:uppercase}
.pp-devmenu .pp-devmenu-pane h2{margin:14px 0 8px}
.pp-devmenu .pp-devmenu-pane .pp-tune-note{padding:9px 11px;border:1px solid rgba(160,140,255,.35);border-radius:12px;background:rgba(124,92,255,.14);color:var(--txt)}
.pp-devmenu .pp-devmenu-pane .pp-tune-note.temp{border-color:rgba(255,138,31,.5);background:rgba(255,138,31,.14)}
.pp-devmenu .pp-devmenu-pane .pp-tune-diff,.pp-devmenu .pp-devmenu-pane .pp-tune-row{padding:9px 11px;border:1px solid var(--line);border-radius:12px;background:var(--card);transition:border-color .15s,background .15s}
.pp-devmenu .pp-devmenu-pane .pp-tune-row{margin:0 0 8px}
.pp-devmenu .pp-devmenu-pane .pp-tune-row:hover{border-color:rgba(255,255,255,.22);background:rgba(255,255,255,.07)}
.pp-devmenu .pp-devmenu-pane .pp-tune-row label{color:#fff;font-weight:800}
.pp-devmenu .pp-devmenu-pane .pp-tune-row label span:last-child{color:var(--accent);font-variant-numeric:tabular-nums}
.pp-devmenu .pp-devmenu-pane details,.pp-devmenu .pp-devmenu-pane .pp-tune-group{border-color:var(--line)}
.pp-devmenu .pp-devmenu-pane .pp-tune-status,.pp-devmenu .pp-devmenu-pane .dead,.pp-devmenu .pp-devmenu-pane .pp-world .status{color:#ff7a95}
.pp-devmenu .pp-devmenu-pane .pp-tune-status.ok,.pp-devmenu .pp-devmenu-pane .pp-world .status.ok{color:#5ee59a}
.pp-devmenu .pp-devmenu-pane button.pp-small,.pp-devmenu .pp-devmenu-pane .pp-world button,.pp-devmenu .pp-devmenu-pane [data-ui=loading-preview] button,.pp-devmenu .pp-devmenu-pane .cue,.pp-devmenu .pp-devmenu-pane .pill{margin:2px 0;padding:5px 10px;border:1px solid rgba(255,255,255,.16);border-radius:10px;background:rgba(255,255,255,.08);box-shadow:none;color:var(--txt);font:700 11px/1.2 Nunito,"Trebuchet MS",system-ui,sans-serif;text-transform:none;cursor:pointer;transition:background .12s,color .12s,transform .12s,border-color .12s}
.pp-devmenu .pp-devmenu-pane button.pp-small:hover,.pp-devmenu .pp-devmenu-pane .pp-world button:hover,.pp-devmenu .pp-devmenu-pane [data-ui=loading-preview] button:hover,.pp-devmenu .pp-devmenu-pane .cue:hover,.pp-devmenu .pp-devmenu-pane .pill:hover{background:var(--accent);border-color:var(--accent);color:var(--ink);transform:translateY(-1px)}
.pp-devmenu .pp-devmenu-pane .cue:active,.pp-devmenu .pp-devmenu-pane .pill:active,.pp-devmenu .pp-devmenu-pane button.pp-small:active{transform:scale(.95)}
.pp-devmenu .pp-devmenu-pane .cue.all{border-color:var(--accent);background:transparent;color:var(--accent);font-size:10px;padding:3px 9px}
.pp-devmenu .pp-devmenu-pane .pill[aria-pressed=true],.pp-devmenu .pp-devmenu-pane .pp-world .worlds button[aria-pressed=true],.pp-devmenu .pp-devmenu-pane .pp-world .row button.primary{background:var(--accent);border-color:var(--accent);color:var(--ink)}
.pp-devmenu .pp-devmenu-pane .card{border:0;border-radius:12px;background:rgba(255,255,255,.9);box-shadow:0 3px 0 rgba(0,0,0,.35);transition:transform .15s cubic-bezier(.3,1.6,.5,1),box-shadow .15s,background .15s}
.pp-devmenu .pp-devmenu-pane .card:hover{background:#fff;transform:translateY(-3px) rotate(-3deg);box-shadow:0 0 0 2px var(--accent),0 6px 0 rgba(0,0,0,.35)}
.pp-devmenu .pp-devmenu-pane button:disabled{opacity:.5;cursor:progress;transform:none}
.pp-devmenu .pp-devmenu-pane input[type=range]{accent-color:var(--accent)}
.pp-devmenu .pp-devmenu-pane textarea,.pp-devmenu .pp-devmenu-pane select,.pp-devmenu .pp-devmenu-pane input[type=number]{border:1px solid rgba(255,255,255,.16);border-radius:10px;background:rgba(0,0,0,.3);color:var(--txt);padding:5px 7px;font-family:ui-monospace,monospace}
.pp-devmenu .pp-devmenu-pane select{font-family:inherit}
.pp-devmenu .pp-devmenu-pane [data-ui=loading-preview] select{flex:1;max-width:220px}
.pp-devmenu .pp-devmenu-pane select option{background:#1a1438}
.pp-devmenu .pp-devmenu-pane [data-ui=loading-preview]{display:flex;flex-direction:column;align-items:stretch;gap:10px}
.pp-devmenu .pp-devmenu-pane [data-ui=loading-preview] label{display:flex;justify-content:space-between;gap:10px;align-items:center;white-space:nowrap;padding:9px 11px;border:1px solid var(--line);border-radius:12px;background:var(--card);font-weight:800}
.pp-devmenu .pp-devmenu-pane [data-ui=loading-preview] button{padding:9px 12px;font-size:12px}
@keyframes ppdm-in{from{opacity:0;transform:translateY(12px) scale(.94)}to{opacity:1;transform:none}}
@keyframes ppdm-pane{from{opacity:0;transform:translateY(5px)}to{opacity:1;transform:none}}
@keyframes ppdm-pulse{0%,100%{box-shadow:0 0 0 0 rgba(94,229,154,.6)}60%{box-shadow:0 0 0 6px rgba(94,229,154,0)}}
@keyframes ppdm-glow{0%,100%{filter:none}50%{filter:brightness(1.25)}}
@media (prefers-reduced-motion:reduce){.pp-devmenu *,.pp-devmenu-panel{animation:none!important;transition:none!important}}
`;

/** Each tab's colour (the game's menu-button palette) and a small glyph; unknown ids fall back to yellow. */
const TAB_LOOK_FALLBACK = ['#ffd23f', '•'];
const TAB_LOOK = { tuning: ['#ff4f9a', '⚙'], powerups: ['#3c8cff', '★'], loading: ['#ff8a1f', '◔'], sound: ['#a46bff', '♪'], world: ['#2fbf71', '◍'] };

/**
 * Mounts the launcher and the (empty) panel. Add each tool with `addTab(id, label)`, which returns the element to mount it into;
 * `badgeHost` is where the tuning panel puts its TEMP badges.
 * @returns {{addTab: (id: string, label: string) => HTMLElement, badgeHost: HTMLElement, element: HTMLElement, dispose: () => void}}
 */
export function mountDevMenu(doc, { storage = null } = {}) {
  const el = (tag, props = {}, ...kids) => { const n = Object.assign(doc.createElement(tag), props); n.append(...kids); return n; };
  const saved = (() => { try { return JSON.parse(storage?.getItem(DEV_MENU_STORAGE_KEY) ?? 'null') ?? {}; } catch { return {}; } })();
  const style = el('style', { textContent: STYLE });
  const root = el('div', { className: 'pp-devmenu' });
  root.dataset.ui = 'dev-menu';
  const badgeHost = el('span', { className: 'pp-devmenu-badges' });
  const launch = el('button', { type: 'button', className: 'pp-devmenu-launch', title: 'Developer tools (development builds only)' },
    el('span', { className: 'pp-devmenu-chip', textContent: '⚙' }), el('span', { textContent: 'Dev tools' }), badgeHost);
  launch.setAttribute('aria-expanded', 'false');
  const close = el('button', { type: 'button', className: 'pp-devmenu-close', textContent: '×', title: 'Close (Esc)' });
  close.setAttribute('aria-label', 'Close developer tools');
  const tabs = el('div', { className: 'pp-devmenu-tabs', role: 'tablist' });
  const panel = el('section', { className: 'pp-devmenu-panel', hidden: true, ariaLabel: 'Developer tools' },
    el('div', { className: 'pp-devmenu-head' }, el('h2', {}, el('span', { className: 'pp-devmenu-live' }), 'Dev tools', el('small', { textContent: 'not shipped' })), close), tabs);
  panel.id = 'pp-devmenu-panel';
  launch.setAttribute('aria-controls', panel.id);
  root.append(panel, launch);

  const entries = new Map();
  let current = null;
  const save = () => { try { storage?.setItem(DEV_MENU_STORAGE_KEY, JSON.stringify({ open: !panel.hidden, tab: current })); } catch { /* storage full or blocked */ } };
  const select = id => {
    if (!entries.has(id)) return;
    current = id;
    root.style.setProperty('--accent', (TAB_LOOK[id] ?? TAB_LOOK_FALLBACK)[0]);
    for (const [key, { tab, pane }] of entries) { tab.setAttribute('aria-selected', String(key === id)); tab.tabIndex = key === id ? 0 : -1; pane.hidden = key !== id; }
    save();
  };
  const setOpen = open => { panel.hidden = !open; launch.setAttribute('aria-expanded', String(open)); save(); };
  launch.addEventListener('click', () => setOpen(panel.hidden));
  close.addEventListener('click', () => { setOpen(false); launch.focus(); });
  const onKey = event => { if (event.key === 'Escape' && !panel.hidden && root.contains(doc.activeElement)) { setOpen(false); launch.focus(); } };
  doc.addEventListener('keydown', onKey);
  tabs.addEventListener('keydown', event => {
    const ids = [...entries.keys()], step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    const next = ids[(ids.indexOf(current) + step + ids.length) % ids.length];
    select(next); entries.get(next).tab.focus(); event.preventDefault();
  });

  function addTab(id, label) {
    const [color, glyph] = TAB_LOOK[id] ?? TAB_LOOK_FALLBACK;
    const icon = el('i', { textContent: glyph }); icon.setAttribute('aria-hidden', 'true');
    const tab = el('button', { type: 'button', className: 'pp-devmenu-tab', role: 'tab' }, icon, label);
    tab.style.setProperty('--tab', color);
    const pane = el('div', { className: 'pp-devmenu-pane', role: 'tabpanel', hidden: true });
    tab.id = 'pp-devmenu-tab-' + id; pane.id = 'pp-devmenu-pane-' + id;
    tab.setAttribute('aria-controls', pane.id); pane.setAttribute('aria-labelledby', tab.id);
    tab.dataset.tab = id;
    tab.addEventListener('click', () => select(id));
    tabs.append(tab); panel.append(pane);
    entries.set(id, { tab, pane });
    if (current === null || id === saved.tab) select(id);
    return pane;
  }

  doc.head.append(style);
  doc.body.append(root);
  if (saved.open) setOpen(true);
  return { addTab, badgeHost, element: root, dispose() { doc.removeEventListener('keydown', onKey); root.remove(); style.remove(); } };
}
