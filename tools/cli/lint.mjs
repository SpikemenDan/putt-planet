/**
 * Course-design lint (#256): a report on the measurable level-revamp principles in
 * docs/reviews/LEVEL_AUDIT.md ("Design principles"). It reads course data and the recorded
 * par evidence; it runs no solver search. It is a report only and always exits 0 on valid input.
 *
 *  - Principle 2: at most two robust hole-in-ones per level, and no minimum-power ace.
 *  - Principle 3: on Ares and Luna, enough recorded routes must stop sinking at Gaia gravity.
 *  - Principle 7: no interior wall rectangles or tee/cup pairs shared with another level.
 *  - Principle 9: at least 40 units of run-up behind each tee.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SHOT_POWER } from '../../src/shared/constants.js';
import { SimulationEventTypes } from '../../src/shared/simulation.js';
import { SimulationEngine } from '../../src/simulation/index.js';
import { resolvePuttCourse } from '../../src/simulation/engine.js';
import { courseWorld, worldGravity } from '../../src/shared/worlds.js';
import { createCourseData, createCourseDocument } from '../../src/courses/index.js';
import { PAR_SOLVER_CONFIG } from './par-solver.mjs';
import { assessDifficultyResult, createDifficultyProvenance, hashSimulationSources } from './provenance.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const DEFAULT_EVIDENCE = 'tests/fixtures/world-maps/par-routes.json';

/** Review thresholds from the audit's design principles (not gameplay tuning). */
export const LINT_RULES = Object.freeze({
  maxRobustAces: 2,
  // The solver's lowest grid power; an ace at this power means the course does the shot.
  minPower: PAR_SOLVER_CONFIG.powerStart,
  gaiaFailures: Object.freeze({ ares: 3, luna: 4 }),
  minRunUp: 40,
  // A wall whose long side covers this share of the playable extent is island structure
  // (perimeter or chamber divider), not an interior wall.
  structuralShare: 0.9,
});

const sameNumbers = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const puttCount = definition => Math.max(1, definition.putts?.length ?? 0);

function tileExtent(tiles) {
  const xs = tiles.flatMap(([x, , w]) => [x, x + w]);
  const ys = tiles.flatMap(([, y, , h]) => [y, y + h]);
  return { width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
}

/** Walls that are not island structure: the long side spans less than 90% of the playable extent. */
export function interiorWalls(definition, rules = LINT_RULES) {
  const tiles = definition.tiles ?? [];
  if (!tiles.length) return [...(definition.w ?? [])];
  const extent = tileExtent(tiles);
  return (definition.w ?? []).filter(([, , w, h]) => (w >= h
    ? w < rules.structuralShare * extent.width
    : h < rules.structuralShare * extent.height));
}

/** Principle 7: interior walls and tee/cup pairs this level shares with any other level. */
export function findReskins(definitions, map, rules = LINT_RULES) {
  const own = interiorWalls(definitions[map], rules);
  const walls = [];
  const pairs = [];
  const ownPutts = Array.from({ length: puttCount(definitions[map]) }, (_, p) => resolvePuttCourse(definitions[map], p));
  definitions.forEach((other, index) => {
    if (index === map) return;
    const theirs = interiorWalls(other, rules);
    const shared = own.filter(wall => theirs.some(t => sameNumbers(t, wall))).length;
    if (shared) walls.push({ map: index, name: other.name, shared, of: own.length });
    for (let q = 0; q < puttCount(other); q++) {
      const them = resolvePuttCourse(other, q);
      ownPutts.forEach((mine, p) => {
        if (sameNumbers(mine.tee, them.tee) && sameNumbers(mine.hole, them.hole)) pairs.push({ putt: p, map: index, name: other.name, otherPutt: q });
      });
    }
  });
  return { interior: own.length, walls, pairs };
}

const inside = ([x, y, w, h], px, py) => px >= x && px <= x + w && py >= y && py <= y + h;

/**
 * Principle 9: straight-line room behind the tee, measured away from the cup, until the
 * first wall or the edge of the playable tiles. Capped at the rule minimum (enough is enough).
 */
export function teeRunUp(course, rules = LINT_RULES) {
  const [tx, ty] = course.tee;
  const [hx, hy] = course.hole;
  const length = Math.hypot(hx - tx, hy - ty) || 1;
  const dx = (tx - hx) / length;
  const dy = (ty - hy) / length;
  for (let d = 1; d <= rules.minRunUp; d++) {
    const px = tx + dx * d;
    const py = ty + dy * d;
    if ((course.w ?? []).some(wall => inside(wall, px, py)) || !(course.tiles ?? []).some(tile => inside(tile, px, py))) return d - 1;
  }
  return rules.minRunUp;
}

/** Nominal replay (no perturbations) of a recorded route at the given gravity; true when it sinks. */
export function replaySinks(definition, putt, route, gravity) {
  let state;
  for (let i = 0; i < route.length; i++) {
    const engine = new SimulationEngine(definition, putt, { hazardTime: PAR_SOLVER_CONFIG.hazardTime, gravity });
    try {
      const player = engine.addPlayer('lint', 'Lint', 0, state);
      engine.launch('lint', route[i].deg * Math.PI / 180, 1, Math.min(1, route[i].power) * SHOT_POWER);
      let outside = false;
      for (let tick = 0; tick < PAR_SOLVER_CONFIG.trialTicks && player.moving && player.mode !== 'sunk'; tick++) {
        if (engine.step().events.some(event => event.type === SimulationEventTypes.OUT_OF_BOUNDS)) { outside = true; break; }
      }
      if (player.mode === 'sunk') return i === route.length - 1 && !player.over;
      if (outside || player.moving) return false;
      state = { x: player.x, y: player.y, z: player.z };
    } finally { engine.dispose(); }
  }
  return false;
}

/**
 * Lints one level. `results` are its recorded par results (possibly none); `replay(definition,
 * putt, route, gravity)` is injected so the rules can be tested without the simulation.
 */
export function lintLevel(definitions, map, results, { replay = replaySinks, rules = LINT_RULES } = {}) {
  const definition = definitions[map];
  const world = courseWorld(definition);
  const current = results.filter(r => r.current !== false);
  const aces = current.filter(r => r.status === 'route' && r.route.length === 1);
  const minPowerAces = aces.filter(r => r.route[0].power <= rules.minPower + 1e-9);
  const threshold = rules.gaiaFailures[world];
  let gravity = null;
  if (threshold !== undefined) {
    const routes = current.filter(r => r.status === 'route');
    const sinkAtGaia = routes.filter(r => replay(definition, r.putt, r.route, worldGravity('gaia')));
    gravity = { routes: routes.length, fail: routes.length - sinkAtGaia.length, need: threshold, sinkPutts: sinkAtGaia.map(r => r.putt) };
  }
  const runUps = Array.from({ length: puttCount(definition) }, (_, p) => ({ putt: p, room: teeRunUp(resolvePuttCourse(definition, p), rules) }));
  const reskin = findReskins(definitions, map, rules);
  const findings = [];
  if (results.length) {
    if (aces.length > rules.maxRobustAces) findings.push('aces');
    if (minPowerAces.length) findings.push('min-power');
  }
  if (gravity && gravity.routes && gravity.fail < gravity.need) findings.push('gravity');
  if (reskin.walls.length || reskin.pairs.length) findings.push('reskin');
  if (runUps.some(r => r.room < rules.minRunUp)) findings.push('run-up');
  return {
    map, name: definition.name, world,
    evidence: { putts: puttCount(definition), recorded: results.length, stale: results.filter(r => r.current === false).map(r => r.putt) },
    aces: aces.map(r => r.putt), minPowerAces: minPowerAces.map(r => r.putt),
    gravity, reskin, runUps, findings,
  };
}

const list = putts => putts.map(p => p + 1).join(', ');

export function formatLevel(report, rules = LINT_RULES) {
  const mark = key => (report.findings.includes(key) ? '!!' : 'ok');
  const lines = [`${String(report.map).padStart(2)} ${report.name} (${report.world})`];
  const { evidence } = report;
  if (!evidence.recorded) lines.push('   -- aces: no recorded par evidence for this level');
  else {
    if (evidence.stale.length) lines.push(`   !! evidence: stale for putt ${list(evidence.stale)} (excluded; regenerate with measure-par)`);
    lines.push(`   ${mark('aces')} aces: ${report.aces.length} robust${report.aces.length ? ` (putt ${list(report.aces)})` : ''}, at most ${rules.maxRobustAces}`);
    lines.push(`   ${mark('min-power')} min-power aces: ${report.minPowerAces.length ? `putt ${list(report.minPowerAces)}` : 'none'}`);
  }
  if (report.gravity) {
    const g = report.gravity;
    lines.push(g.routes
      ? `   ${mark('gravity')} gravity: ${g.fail} of ${g.routes} routes fail at Gaia gravity, need ${g.need}${g.sinkPutts.length ? ` (still sink: putt ${list(g.sinkPutts)})` : ''}`
      : '   -- gravity: no recorded routes to replay');
  }
  const { reskin } = report;
  if (!reskin.walls.length && !reskin.pairs.length) lines.push(`   ok reskin: no shared interior walls (${reskin.interior}) or tee/cup pairs`);
  for (const w of reskin.walls) lines.push(`   !! reskin: ${w.shared} of ${w.of} interior walls also in ${w.map} ${w.name}`);
  for (const p of reskin.pairs) lines.push(`   !! reskin: putt ${p.putt + 1} tee/cup equals ${p.map} ${p.name} putt ${p.otherPutt + 1}`);
  const short = report.runUps.filter(r => r.room < rules.minRunUp);
  lines.push(short.length
    ? `   !! tee run-up under ${rules.minRunUp}: ${short.map(r => `putt ${r.putt + 1} ${r.room}`).join(', ')}`
    : `   ok tee run-up: at least ${rules.minRunUp} on every putt`);
  return lines;
}

/** Marks each recorded result current or stale against the present course, simulation and solver. */
export function markCurrent(evidence, document) {
  const simulationHash = hashSimulationSources();
  return evidence.results.map(result => {
    const provenance = createDifficultyProvenance(document.courses[result.map], result.putt, { full: evidence.mode === 'full', simulationHash, gravity: result.gravity });
    return { ...result, current: assessDifficultyResult(result, provenance).current };
  });
}

const USAGE = 'Usage: node tools/cli/main.mjs lint [map ...] [--routes <par-report.json>] [--json]';

export function runLint(argv, { definitions, document, evidence } = {}) {
  const maps = [];
  let json = false;
  let routesFile = DEFAULT_EVIDENCE;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--json') json = true;
    else if (argv[i] === '--routes' && argv[i + 1] !== undefined) routesFile = argv[++i];
    else if (/^\d+$/.test(argv[i])) maps.push(Number(argv[i]));
    else return { code: 1, lines: [`ERROR: unexpected argument ${argv[i]}`, USAGE] };
  }
  definitions ??= createCourseData().definitions;
  const bad = maps.find(m => m >= definitions.length);
  if (bad !== undefined) return { code: 1, lines: [`ERROR: map must be 0..${definitions.length - 1}`, USAGE] };
  if (!evidence) {
    const file = path.resolve(root, routesFile);
    evidence = JSON.parse(fs.readFileSync(file, 'utf8'));
    evidence = { ...evidence, results: markCurrent(evidence, document ?? createCourseDocument()) };
  }
  const selected = maps.length ? maps : definitions.map((_, i) => i);
  const reports = selected.map(map => lintLevel(definitions, map, evidence.results.filter(r => r.map === map)));
  if (json) return { code: 0, lines: [JSON.stringify({ rules: LINT_RULES, reports }, null, 2)] };
  const flagged = reports.filter(r => r.findings.length).length;
  return {
    code: 0,
    lines: [...reports.flatMap(r => formatLevel(r)),
      `LINT REPORT: ${reports.length} level${reports.length === 1 ? '' : 's'}, ${flagged} with findings (report only; see docs/reviews/LEVEL_AUDIT.md "Design principles")`],
  };
}
