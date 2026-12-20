/** Development-only: keeps the latest errors so a developer note can carry them. main.js installs it before the app starts. */
const MAX_ENTRIES = 20, MAX_CHARS = 2000;
const text = value => {
  if (value?.stack) return String(value.stack);
  if (typeof value === 'string') return value;
  try { return JSON.stringify(value) ?? String(value); } catch { return String(value); }
};

export function createErrorLog(win, { now = () => new Date() } = {}) {
  const entries = [];
  const add = (source, values) => { entries.push({ at: now().toISOString(), source, message: values.map(text).join(' ').slice(0, MAX_CHARS) }); if (entries.length > MAX_ENTRIES) entries.shift(); };
  const original = win.console.error;
  const logged = function (...values) { add('console', values); return original.apply(this, values); };
  win.console.error = logged;
  const onError = event => { if (event.error || event.message) add('uncaught', [event.error ?? event.message]); };
  const onRejection = event => add('rejection', [event.reason]);
  win.addEventListener('error', onError);
  win.addEventListener('unhandledrejection', onRejection);
  return {
    recent: () => entries.map(e => ({ ...e })),
    dispose() { if (win.console.error === logged) win.console.error = original; win.removeEventListener('error', onError); win.removeEventListener('unhandledrejection', onRejection); },
  };
}
