// Loading Rapier for rides (#448 Phase 1): only courses with rides ask for it, a failed load can be tried again, and the
// CLI and solver run the ride chambers. Child processes run the real tools with a loader hook that records every request
// for the Rapier package, so "never loaded" is observed and not inferred. The game's side is in tests/app.test.cjs.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '..');
const hook = pathToFileURL(path.join(__dirname, 'support/register-rapier-probe.mjs')).href;
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'putt-rides-'));
const chambersFile = path.join(temp, 'chambers.json');

/** Runs a tool; `rapier` is whether the process asked for the Rapier package. */
const tool = (script, args, env = {}) => new Promise(resolve => {
  execFile(process.execPath, ['--import', hook, path.join(root, script), ...args], { encoding: 'utf8', maxBuffer: 1 << 26, env: { ...process.env, ...env } },
    (error, stdout, stderr) => resolve({ status: error ? error.code : 0, stdout, stderr, rapier: stderr.includes('RAPIER-REQUESTED') }));
});
const cli = (...args) => tool('tools/cli/main.mjs', args);

(async () => {
  const rides = await import('../src/simulation/rides.js');
  const { createRideChamberCourse } = await import('../src/courses/ride-chambers.js');
  const { createCourseData } = await import('../src/courses/index.js');
  const { createRideChamberDocument } = await import('../tools/cli/export-ride-chambers.mjs');
  const { createRideRoute } = await import('../src/devtools/ride-route.js');
  const { createPutt } = await import('../src/app/putt.js');

  // 1. Which courses need Rapier
  const chambers = createRideChamberCourse();
  assert.equal(rides.courseHasRides(chambers), true);
  assert.equal(rides.courseHasRides({ putts: [{}, { rides: chambers.putts[1].rides }] }), true, 'a ride on one putt is enough');
  for (const course of [undefined, {}, { rides: [] }, { putts: [{ rides: [] }] }]) assert.equal(rides.courseHasRides(course), false);
  const shipped = createCourseData().definitions;
  assert.equal(await rides.loadRidesFor(...shipped.filter(course => !rides.courseHasRides(course))), false);
  assert.equal(rides.ridesReady(), false, 'courses without rides leave Rapier unloaded');

  // 2. A putt with rides waits for its physics: no shot, no movement, but the hole timer still runs out
  let now = 0;
  const makePutt = puttIndex => createPutt({ definition: chambers, rule: { par: 2, penalty: 3 }, puttIndex, id: 'me', name: 'Me', playing: true, timed: true, roundStartTime: 0, limitSeconds: 120, roomNow: () => now, now: () => now });
  const waiting = makePutt(0);
  assert.equal(waiting.waitingForRides, true);
  assert.equal(waiting.shoot(0, 0.9), null);
  assert.equal(waiting.player.strokes, 0, 'a refused shot costs no stroke');
  waiting.player.moving = true; waiting.player.vx = 500; // something pushed the ball: it must hold, not run into an unloaded ride
  for (let i = 0; i < 100; i++) { now += 50; waiting.frame(now, 0.05); }
  assert.deepEqual([waiting.player.x, waiting.player.y], chambers.putts[0].tee);
  now = 120001;
  assert.equal(waiting.frame(now, 0.05).completed?.timedOut, true, 'the room never waits forever');
  assert.equal(waiting.waitingForRides, false);
  waiting.dispose();
  const plain = createPutt({ definition: { ...chambers, rides: [], putts: undefined }, rule: { par: 2, penalty: 3 }, puttIndex: 0, id: 'me', name: 'Me', playing: true, timed: false, roundStartTime: 0, limitSeconds: 0, roomNow: () => 0, now: () => 0 });
  assert.equal(plain.waitingForRides, false);
  assert.ok(plain.shoot(0, 0.5), 'a putt without rides never waits');
  plain.dispose();

  // 3. A failed load rejects, then a later call loads; concurrent calls share one load
  let attempts = 0;
  const broken = () => { attempts++; return Promise.reject(new Error('offline')); };
  const both = await Promise.allSettled([rides.initRides(broken), rides.initRides(broken)]);
  assert.deepEqual(both.map(r => r.reason?.message), ['offline', 'offline']);
  assert.equal(attempts, 1, 'concurrent calls share one load');
  assert.equal(rides.ridesReady(), false);
  await assert.rejects(rides.initRides(async () => ({ init: async () => { throw new Error('bad wasm'); } })), /bad wasm/);
  assert.equal(rides.ridesReady(), false, 'a failed WASM start is not ready either');
  assert.equal(await rides.loadRidesFor(shipped[0], chambers), true);
  assert.equal(rides.ridesReady(), true, 'a later call succeeds after failures');
  await rides.initRides(broken);
  assert.equal(attempts, 1, 'once loaded, nothing is loaded again');

  // 4. The development route plays the chambers in slot 0 and leaves every other map alone
  const route = createRideRoute();
  assert.equal(route.data.definitions[0].name, chambers.name);
  assert.equal(route.courses[0].putts.length, route.data.rules[0].putts.length, 'session and app agree on the putts');
  assert.deepEqual(route.data.definitions.slice(1), shipped.slice(1));
  assert.notEqual(createCourseData().definitions[0].name, chambers.name, 'the shipped data is untouched');

  // 5. CLI and solver: Rapier loads for the chambers and only for them
  const document = createRideChamberDocument();
  fs.writeFileSync(chambersFile, JSON.stringify(document));
  const map = String(document.courses.length - 1);
  const mechanicsFile = path.join(temp, 'mechanics report.json'); // the space also covers the Windows path handling
  const [check, loopShot, pipeShot, bankShot, loopSolve, plainShot, plainSolve, badMap, exported, mechanics, par] = await Promise.all([
    cli('check', '--courses', chambersFile),
    cli('shot', '--courses', chambersFile, map, '0', '0', '0.9'),
    cli('shot', '--courses', chambersFile, map, '1', '0', '0.8'),
    cli('shot', '--courses', chambersFile, map, '2', '0', '0.55'),
    cli('solve', '--courses', chambersFile, map, '0'),
    cli('shot', '--courses', chambersFile, '0', '0', '0', '0.5'),
    cli('solve', '0', '0'),
    cli('shot', '999', '0', '0', '0.5'),
    tool('tools/cli/export-ride-chambers.mjs', []),
    tool('tools/cli/measure-mechanics.mjs', ['--out', mechanicsFile]),
    tool('tools/cli/measure-par.mjs', ['--only', '0/0', '--jobs', '1', '--out', path.join(temp, 'par.json')]),
  ]);
  assert.equal(check.status, 0, check.stdout + check.stderr);
  for (const shot of [loopShot, pipeShot, bankShot]) {
    assert.equal(shot.status, 0, shot.stdout + shot.stderr);
    assert.match(shot.stdout, /SUNK/);
    assert.equal(shot.rapier, true, 'the probe sees Rapier when a ride needs it');
  }
  assert.equal(loopSolve.status, 0, loopSolve.stdout + loopSolve.stderr);
  const solved = JSON.parse(loopSolve.stdout);
  assert.deepEqual([solved.status, solved.verified, solved.provenance.courseId], ['route', true, 'ride-chambers']);
  for (const [label, run] of Object.entries({ plainShot, plainSolve, mechanics, par })) {
    assert.equal(run.status, 0, label + ': ' + run.stdout + run.stderr);
    assert.equal(run.rapier, false, label + ' has no rides, so it never asks for Rapier');
  }
  assert.equal(check.rapier, false, 'checking data steps nothing');
  assert.equal(badMap.status, 1);
  assert.match(badMap.stdout, /map must be an integer/);
  assert.deepEqual(JSON.parse(exported.stdout), JSON.parse(JSON.stringify(document)), 'the export tool prints the document on every platform');
  assert.deepEqual(JSON.parse(fs.readFileSync(mechanicsFile, 'utf8')), JSON.parse(mechanics.stdout), 'measure-mechanics --out writes its report');

  console.log('rides loading: lazy for ride courses only, retryable after a failure, and used by the CLI, solver and development route');
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => fs.rmSync(temp, { recursive: true, force: true }));
