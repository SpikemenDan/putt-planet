// #256: course-design lint. Each principle rule is checked against small hand-built courses with
// known answers, then the command is run once against the shipped data and recorded par evidence.
const assert = require('node:assert/strict');

(async () => {
  const { LINT_RULES, findReskins, formatLevel, interiorWalls, lintLevel, replaySinks, runLint, teeRunUp } = await import('../tools/cli/lint.mjs');
  const evidence = require('./fixtures/world-maps/par-routes.json');

  // A 200 x 100 island with perimeter walls and one full-height divider: those are structure.
  const frame = [[-6, -6, 212, 6], [-6, 100, 212, 6], [-6, 0, 6, 100], [200, 0, 6, 100], [100, 0, 6, 100]];
  const course = (name, extra, putts, world) => ({ name, world, tiles: [[0, 0, 200, 100]], w: [...frame, ...extra], tee: putts[0].tee, hole: putts[0].hole, putts });

  // Interior walls exclude the frame and divider but keep a long-ish wall that stops short of the edges.
  assert.deepEqual(interiorWalls(course('a', [[20, 40, 30, 6], [10, 70, 170, 6]], [{ tee: [10, 10], hole: [90, 10] }])), [[20, 40, 30, 6], [10, 70, 170, 6]]);
  assert.deepEqual(interiorWalls(course('b', [[0, 50, 195, 6]], [{ tee: [10, 10], hole: [90, 10] }])), [], 'a wall across 97% of the island is structure');

  // Principle 7: shared interior walls and identical tee/cup pairs, never the shared frame.
  const levels = [
    course('One', [[20, 40, 30, 6], [140, 20, 6, 30]], [{ tee: [30, 20], hole: [80, 80] }, { tee: [130, 20], hole: [180, 80] }]),
    course('Two', [[20, 40, 30, 6], [150, 60, 20, 6]], [{ tee: [30, 80], hole: [80, 20] }, { tee: [130, 20], hole: [180, 80] }]),
    course('Three', [[60, 60, 10, 10]], [{ tee: [30, 20], hole: [80, 81] }]),
  ];
  const one = findReskins(levels, 0);
  assert.equal(one.interior, 2);
  assert.deepEqual(one.walls, [{ map: 1, name: 'Two', shared: 1, of: 2 }]);
  assert.deepEqual(one.pairs, [{ putt: 1, map: 1, name: 'Two', otherPutt: 1 }], 'only an exact tee and cup match counts');
  assert.deepEqual(findReskins(levels, 2), { interior: 1, walls: [], pairs: [] });

  // Principle 9: room behind the tee, measured away from the cup, to the first wall or tile edge.
  const room = (tee, hole, w = []) => teeRunUp({ tee, hole, w, tiles: [[0, 0, 200, 100]] });
  assert.equal(room([60, 50], [150, 50], [[20, 0, 5, 100]]), 34, 'wall face at x 25 leaves 35 units, last clear step 34');
  assert.equal(room([30, 50], [150, 50]), 30, 'the open tile edge at x 0 stops the run-up');
  assert.equal(room([150, 50], [190, 50]), LINT_RULES.minRunUp, 'plenty of room is reported as the minimum');
  assert.equal(room([50, 90], [50, 10]), 10, 'direction follows the cup: cup above, run-up goes down to y 100');

  // Principles 2 and 3, with an injected replay so the counts are known without simulation.
  const ares = course('Red', [], Array.from({ length: 6 }, (_, p) => ({ tee: [20 + p * 30, 20], hole: [20 + p * 30, 80] })), 'ares');
  const result = (putt, route, extra = {}) => ({ map: 0, putt, status: 'route', route, ...extra });
  const shot = power => [{ deg: 90, power, to: 'cup' }];
  const two = [{ deg: 0, power: 0.6, to: [40, 40] }, { deg: 90, power: 0.5, to: 'cup' }];
  const results = [result(0, shot(0.3)), result(1, shot(0.35)), result(2, shot(1)), result(3, two), result(4, two), result(5, two)];
  const sinksAtGaia = putts => (definition, putt, route, gravity) => { assert.equal(gravity, 700); return putts.includes(putt); };

  let report = lintLevel([ares], 0, results, { replay: sinksAtGaia([0, 1, 2, 3]) });
  assert.deepEqual(report.aces, [0, 1, 2]);
  assert.deepEqual(report.minPowerAces, [0], 'power 0.35 is above the minimum grid power');
  assert.deepEqual(report.gravity, { routes: 6, fail: 2, need: 3, sinkPutts: [0, 1, 2, 3] });
  assert.deepEqual(report.findings.filter(f => ['aces', 'min-power', 'gravity'].includes(f)), ['aces', 'min-power', 'gravity']);

  report = lintLevel([ares], 0, results.map(r => (r.putt === 0 ? { ...r, route: two } : r)), { replay: sinksAtGaia([1, 2, 3]) });
  assert.deepEqual(report.aces, [1, 2], 'two aces are allowed');
  assert.equal(report.gravity.fail, 3);
  assert.ok(!report.findings.some(f => ['aces', 'min-power', 'gravity'].includes(f)), 'two aces, none at minimum power, three Gaia failures pass');

  // Stale evidence is reported and left out of the rule counts.
  report = lintLevel([ares], 0, results.map(r => (r.putt < 2 ? { ...r, current: false } : r)), { replay: sinksAtGaia([]) });
  assert.deepEqual(report.evidence.stale, [0, 1]);
  assert.deepEqual(report.aces, [2]);
  assert.equal(report.gravity.routes, 4);

  // Gaia levels have no gravity rule; a level with no evidence has no ace findings.
  const gaia = lintLevel([{ ...ares, world: 'gaia' }], 0, [], { replay: () => assert.fail('no replay on Gaia') });
  assert.equal(gaia.gravity, null);
  assert.ok(!gaia.findings.includes('aces'));
  assert.ok(formatLevel(gaia).some(line => line.includes('no recorded par evidence')));
  assert.ok(formatLevel(report).some(line => line.includes('stale for putt 1, 2')), '1-based putt numbers in the text report');

  // The real replay through the shared simulation: recorded routes are robust at their own world's gravity,
  // so the nominal replay must sink them (world-maps.test allows a few edge-of-robust rounding misses).
  const { createCourseData } = await import('../src/courses/index.js');
  const { definitions } = createCourseData();
  const misses = evidence.results.filter(r => !replaySinks(definitions[r.map], r.putt, r.route, r.gravity));
  assert.ok(misses.length <= 12, `recorded routes replay at their own gravity (${misses.length} misses)`);

  // The command: arguments, one level, and the all-level report. Level data changes during the revamp,
  // so these check the shape, not today's findings.
  assert.equal(runLint(['nope']).code, 1);
  assert.equal(runLint([String(definitions.length)]).code, 1);
  const single = runLint(['24']);
  assert.equal(single.code, 0, 'report only: findings do not fail the command');
  assert.match(single.lines[0], new RegExp(`^24 ${definitions[24].name} \\(\\w+\\)$`));
  assert.match(single.lines.at(-1), /^LINT REPORT: 1 level, [01] with findings/);
  const reports = JSON.parse(runLint(['--json']).lines[0]).reports;
  assert.deepEqual(reports.map(r => r.map), definitions.map((_, i) => i));
  for (const r of reports) assert.equal(r.gravity === null, !['ares', 'luna'].includes(r.world), `${r.name}: gravity rule only off Gaia`);
  console.log('PASS: course-design lint rules, real replay and command output');
})().catch(error => { console.error(error); process.exitCode = 1; });
