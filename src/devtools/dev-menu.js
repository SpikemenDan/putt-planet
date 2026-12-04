/**
 * Development-only dev menu (#475): one launcher at the bottom right that opens one panel with a tab per dev tool (tuning,
 * power-ups, loading screen, sound board and, with ?world, world gravity), replacing the separate buttons each tool used to float
 * on the game page. The tools are unchanged; each mounts into its tab through its `host` option. The temporary-override badges
 * live on the launcher so they stay visible while the menu is closed. Which tab is open, and whether the menu is, is remembered
 * for this browser tab only (sessionStorage). Plain DOM, text only. Imported only from the DEV branch of src/app/main.js.
 */

export const DEV_MENU_STORAGE_KEY = 'putt-planet.dev-menu';

const STYLE = `
.pp-devmenu{position:fixed;right:12px;bottom:12px;z-index:2147483000;display:flex;flex-direction:column;align-items:flex-end;gap:8px;font:700 12px/1.35 "Trebuchet MS","Segoe UI",system-ui,sans-serif;color:#14102a}
.pp-devmenu *{box-sizing:border-box}
.pp-devmenu-launch{display:flex;gap:6px;align-items:center;margin:0;padding:5px 10px 5px 5px;border:2px solid #14102a;border-radius:999px;background:#fff8e4;box-shadow:2px 2px 0 #14102a;color:#14102a;font:900 11px "Arial Black",system-ui,sans-serif;letter-spacing:.5px;cursor:pointer}
.pp-devmenu-launch:hover{background:#ffd23f}
.pp-devmenu-launch[aria-expanded=true]{background:#14102a;color:#fff8e4}
.pp-devmenu-chip{padding:2px 7px;border-radius:999px;background:#ffd23f;color:#14102a;border:2px solid #14102a}
.pp-devmenu-badges{display:contents}
.pp-devmenu .pp-tune-badge{padding:1px 6px;border:2px solid #14102a;border-radius:6px;background:#ff8a1f;color:#14102a;font:900 10px "Arial Black",system-ui,sans-serif}
.pp-devmenu .pp-tune-badge[hidden]{display:none}
.pp-devmenu-panel{display:flex;flex-direction:column;width:380px;max-width:calc(100vw - 24px);max-height:min(78vh,680px);border:2px solid #14102a;border-radius:14px;background:#fff8e4;box-shadow:4px 4px 0 #14102a;overflow:hidden}
.pp-devmenu-panel[hidden]{display:none}
.pp-devmenu-head{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px 10px;background:#14102a;color:#fff8e4}
.pp-devmenu-head h2{margin:0;font:900 12px "Arial Black",system-ui,sans-serif;letter-spacing:1px;text-transform:uppercase}
.pp-devmenu-head small{font-weight:400;opacity:.8}
.pp-devmenu-close{margin:0;padding:0 7px;border:2px solid #fff8e4;border-radius:8px;background:none;color:#fff8e4;font:900 13px system-ui,sans-serif;cursor:pointer}
.pp-devmenu-close:hover{background:#ffd23f;color:#14102a;border-color:#ffd23f}
.pp-devmenu-tabs{display:flex;flex-wrap:wrap;gap:5px;padding:8px 10px;border-bottom:2px solid #14102a}
.pp-devmenu-tab{margin:0;padding:4px 9px;border:2px solid #14102a;border-radius:999px;background:#fff;box-shadow:2px 2px 0 #14102a;color:#14102a;font:900 10px "Arial Black",system-ui,sans-serif;letter-spacing:.5px;text-transform:uppercase;cursor:pointer}
.pp-devmenu-tab:hover{background:#ffe98f}
.pp-devmenu-tab[aria-selected=true]{background:#ffd23f;transform:translate(1px,1px);box-shadow:1px 1px 0 #14102a}
.pp-devmenu-pane{padding:10px;overflow-y:auto;overscroll-behavior:contain;font-weight:400}
.pp-devmenu-pane[hidden]{display:none}
.pp-devmenu button:focus-visible,.pp-devmenu input:focus-visible,.pp-devmenu select:focus-visible,.pp-devmenu textarea:focus-visible,.pp-devmenu summary:focus-visible{outline:3px solid #2d5bd8;outline-offset:1px}
.pp-devmenu .pp-devmenu-pane button.pp-small,.pp-devmenu .pp-devmenu-pane .pp-world button,.pp-devmenu .pp-devmenu-pane [data-ui=loading-preview] button{margin:2px 0;padding:3px 8px;border:2px solid #14102a;border-radius:8px;background:#fff;box-shadow:2px 2px 0 #14102a;color:#14102a;font:700 11px "Trebuchet MS",system-ui,sans-serif;cursor:pointer}
.pp-devmenu .pp-devmenu-pane button.pp-small:hover,.pp-devmenu .pp-devmenu-pane .pp-world button:hover,.pp-devmenu .pp-devmenu-pane [data-ui=loading-preview] button:hover{background:#ffd23f}
.pp-devmenu .pp-devmenu-pane .pp-world .worlds button[aria-pressed=true],.pp-devmenu .pp-devmenu-pane .pp-world .row button.primary{background:#14102a;color:#fff8e4}
.pp-devmenu .pp-devmenu-pane button:disabled{opacity:.5;cursor:progress}
.pp-devmenu .pp-devmenu-pane input[type=range]{accent-color:#e5398f}
.pp-devmenu .pp-devmenu-pane textarea,.pp-devmenu .pp-devmenu-pane select,.pp-devmenu .pp-devmenu-pane input[type=number]{border:2px solid #14102a;border-radius:8px;background:#fff;color:#14102a;padding:3px 5px}
.pp-devmenu .pp-devmenu-pane .pp-tune-note{border:2px solid #14102a;border-radius:8px;background:#e8e2ff}
.pp-devmenu .pp-devmenu-pane .pp-tune-note.temp{background:#ffe0b8}
.pp-devmenu .pp-devmenu-pane .pp-tune-diff,.pp-devmenu .pp-devmenu-pane details{border-color:#d9cfae}
.pp-devmenu .pp-devmenu-pane h4,.pp-devmenu .pp-devmenu-pane summary{font-weight:700}
.pp-devmenu .pp-devmenu-pane [data-ui=loading-preview]{display:flex;flex-direction:column;align-items:flex-start;gap:8px}
.pp-devmenu .pp-devmenu-pane [data-ui=loading-preview] label{display:flex;gap:6px;align-items:center;font-weight:700}
`;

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
    el('span', { className: 'pp-devmenu-chip', textContent: 'DEV' }), el('span', { textContent: 'Tools' }), badgeHost);
  launch.setAttribute('aria-expanded', 'false');
  const close = el('button', { type: 'button', className: 'pp-devmenu-close', textContent: '×', title: 'Close (Esc)' });
  close.setAttribute('aria-label', 'Close developer tools');
  const tabs = el('div', { className: 'pp-devmenu-tabs', role: 'tablist' });
  const panel = el('section', { className: 'pp-devmenu-panel', hidden: true, ariaLabel: 'Developer tools' },
    el('div', { className: 'pp-devmenu-head' }, el('h2', {}, 'Dev tools ', el('small', { textContent: 'not shipped' })), close), tabs);
  panel.id = 'pp-devmenu-panel';
  launch.setAttribute('aria-controls', panel.id);
  root.append(panel, launch);

  const entries = new Map();
  let current = null;
  const save = () => { try { storage?.setItem(DEV_MENU_STORAGE_KEY, JSON.stringify({ open: !panel.hidden, tab: current })); } catch { /* storage full or blocked */ } };
  const select = id => {
    if (!entries.has(id)) return;
    current = id;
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
    const tab = el('button', { type: 'button', className: 'pp-devmenu-tab', role: 'tab', textContent: label });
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
