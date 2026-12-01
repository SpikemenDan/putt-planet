/**
 * DX2: development-only editing of the gameplay settings (TUNING: physics, dimensions, shot mapping, hazards, scoring).
 *
 * Unlike DISPLAY, nothing here applies live: the simulation reads TUNING when its modules load, and changing physics
 * mid-putt would leave the running state inconsistent. Edits are staged and validated as a whole; "Apply and reload"
 * stores them for this tab and reloads with ?tune, so the game restarts with them (src/devtools/tuning-boot.js).
 * While they are active the app refuses party rooms (src/app/app.js), because every player must simulate the same
 * physics. Shipped defaults stay in src/shared/tuning.js and are never changed here: export the overrides and have them
 * made defaults deliberately, then re-run the affected solver checks (docs/TUNING.md).
 * Before reloading, the courses are checked with the staged values (checkCoursesInWorker), because values inside their
 * ranges can still break every course (a ball too big for the tees), and the game would then fail to start.
 */

import { DEFAULT_TUNING, TUNING, TUNING_FIELDS, TUNING_STARTUP, createTuning, isRetiredTuningValue } from '../shared/tuning.js';
import { GAMEPLAY_OVERRIDES_PARAM, GAMEPLAY_OVERRIDES_STORAGE_KEY, GAMEPLAY_OVERRIDES_VERSION, readStoredOverrides } from './tuning-boot.js';

const FIELDS = new Map(TUNING_FIELDS.map(([path, min, max]) => [path, { min, max }]));
const read = (obj, path) => path.split('.').reduce((o, k) => o?.[k], obj);
function write(obj, path, value) {
  const keys = path.split('.');
  let target = obj;
  for (const k of keys.slice(0, -1)) target = target[k] ??= {};
  target[keys.at(-1)] = value;
}
const nest = flat => { const out = {}; for (const [path, value] of Object.entries(flat)) write(out, path, value); return out; };
function leaves(obj, prefix = '', out = []) {
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? prefix + '.' + k : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) leaves(v, path, out); else out.push([path, v]);
  }
  return out;
}

/** Flat overrides from a nested object. Throws on unknown fields or invalid values, naming them. */
function flatten(nested) {
  const flat = {};
  for (const [path, value] of leaves(nested)) {
    if (!FIELDS.has(path) && isRetiredTuningValue(path, value)) continue; // an older export: accepted, no longer applies
    if (!FIELDS.has(path)) throw new Error('Invalid tuning: unknown field ' + path);
    if (value !== read(DEFAULT_TUNING, path)) flat[path] = value;
  }
  createTuning(nest(flat)); // range and cross-field checks, every problem listed
  return flat;
}

const COURSE_CHECK_TIMEOUT_MS = 30000;

/**
 * Loads the courses with nested gameplay overrides in a fresh module worker (src/devtools/course-check-worker.js) and
 * resolves to the problems found, empty when every course loads. Browser only.
 */
export function checkCoursesInWorker(tuning) {
  return new Promise(resolve => {
    let worker;
    const done = problems => { clearTimeout(timer); worker?.terminate(); resolve(problems); };
    const timer = setTimeout(() => done(['The course check did not finish in time']), COURSE_CHECK_TIMEOUT_MS);
    try {
      worker = new Worker(new URL('./course-check-worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }) => done(Array.isArray(data?.problems) ? data.problems.map(String) : ['The course check failed']);
      worker.onerror = event => { event.preventDefault?.(); done(['The course check failed: ' + (event.message || 'worker error')]); };
      worker.postMessage({ tuning });
    } catch (error) { done(['The course check could not start: ' + error.message]); }
  });
}

/** One readable sentence for course problems: each integrity rule with how many courses break it, then the first problem. */
export function summarizeCourseProblems(problems) {
  const rules = new Map();
  for (const line of problems) {
    const rule = /\[([a-z0-9-]+)\]/.exec(line)?.[1];
    if (!rule) continue;
    if (!rules.has(rule)) rules.set(rule, new Set());
    rules.get(rule).add(/^Course (\d+)/.exec(line)?.[1] ?? line);
  }
  const counts = [...rules].map(([rule, courses]) => rule + ' on ' + courses.size + (courses.size === 1 ? ' course' : ' courses'));
  return 'Not applied: the courses fail their checks with these values' + (counts.length ? ' (' + counts.join(', ') + ')' : '') + '. First problem: ' + problems[0];
}

/**
 * @param {{storage?: Storage|null, location?: {href: string, assign: (url: string) => void}|null, running?: object, startup?: {overridden: boolean, problem: string|null}, checkCourses?: ((tuning: object) => Promise<string[]>)|null}} [options]
 *   `running` and `startup` are what this page loaded with (TUNING and TUNING_STARTUP); tests inject them.
 *   `checkCourses` loads the courses with nested overrides and resolves to their problems (checkCoursesInWorker in the
 *   browser); without it the courses are not checked before reloading.
 */
export function createGameplayTuner({ storage = null, location = null, running = TUNING, startup = TUNING_STARTUP, checkCourses = null } = {}) {
  const listeners = new Set();
  let staged = {};
  try { const stored = readStoredOverrides(storage); if (stored) staged = flatten(stored); } catch { staged = {}; }
  // Without ?tune the stored values did not apply, so the editor starts from what is running.
  if (!startup.overridden) staged = {};

  const notify = () => { for (const l of [...listeners]) l(api); };
  function commit(flat) { flatten(nest(flat)); staged = flat; notify(); }

  const api = {
    fields: TUNING_FIELDS,
    defaults: DEFAULT_TUNING,
    running,
    /** True when this page is running with development overrides (party rooms are refused). */
    get active() { return startup.overridden; },
    /** Why stored overrides were refused at startup, or null. */
    get problem() { return startup.problem; },
    get overrides() { return { ...staged }; },
    isOverridden: path => path in staged,
    /** Staged value (what applies after reload). */
    get: path => (path in staged ? staged[path] : read(DEFAULT_TUNING, path)),
    /** Value the running game uses. */
    current: path => read(running, path),
    /** Paths whose staged value differs from what is running: they need "Apply and reload". */
    get pending() { return TUNING_FIELDS.map(([p]) => p).filter(p => api.get(p) !== api.current(p)); },
    /** Stages one field. A value equal to its default clears it. Throws and changes nothing when invalid. */
    set(path, value) {
      const field = FIELDS.get(path);
      if (!field) throw new Error('Invalid tuning: unknown field ' + path);
      if (typeof value !== 'number' || !Number.isFinite(value) || value < field.min || value > field.max) throw new Error(path + ' must be within [' + field.min + ', ' + field.max + '], got ' + value);
      const flat = { ...staged };
      if (value === read(DEFAULT_TUNING, path)) delete flat[path]; else flat[path] = value;
      commit(flat);
    },
    reset(path) {
      if (path === undefined) return commit({});
      const flat = { ...staged };
      delete flat[path];
      return commit(flat);
    },
    exportJson: () => JSON.stringify({ version: GAMEPLAY_OVERRIDES_VERSION, tuning: nest(staged) }, null, 2),
    /** Replaces the staged overrides from exported JSON. Validated first; throws and changes nothing when invalid. */
    importJson(text) {
      let parsed;
      try { parsed = JSON.parse(text); } catch { throw new Error('Import is not valid JSON'); }
      if (!parsed || typeof parsed !== 'object' || parsed.version !== GAMEPLAY_OVERRIDES_VERSION || !parsed.tuning || typeof parsed.tuning !== 'object' || Array.isArray(parsed.tuning)) {
        throw new Error('Import must be {"version": ' + GAMEPLAY_OVERRIDES_VERSION + ', "tuning": {...}}');
      }
      staged = flatten(parsed.tuning);
      notify();
    },
    /**
     * Restarts the game with the staged overrides: checks the courses with them, stores them for this tab and reloads
     * with ?tune. Rejects, storing nothing and not reloading, when a course would fail to load. With nothing staged it
     * clears them and reloads without ?tune, back to shipped values.
     */
    async applyAndReload() {
      if (!location) throw new Error('Reload is not available here');
      const url = new URL(location.href);
      const flat = { ...staged };
      const any = Object.keys(flat).length > 0;
      if (any && checkCourses) {
        const problems = await checkCourses(nest(flat));
        if (problems.length) throw new Error(summarizeCourseProblems(problems));
      }
      try {
        if (any) storage?.setItem(GAMEPLAY_OVERRIDES_STORAGE_KEY, JSON.stringify({ version: GAMEPLAY_OVERRIDES_VERSION, tuning: nest(flat) }, null, 2)); else storage?.removeItem(GAMEPLAY_OVERRIDES_STORAGE_KEY);
      } catch { throw new Error('Could not store the overrides (storage is blocked)'); }
      if (any) url.searchParams.set(GAMEPLAY_OVERRIDES_PARAM, ''); else url.searchParams.delete(GAMEPLAY_OVERRIDES_PARAM);
      location.assign(url.toString());
    },
    onChange(listener) { listeners.add(listener); return () => listeners.delete(listener); },
  };
  return api;
}
