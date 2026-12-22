const assert = require('node:assert/strict');

// Rapier rides (#448): a physical loop, an open half-pipe and a banked curve.
(async () => {
  const { validateCourseRides, validateCourseGeometry } = await import('../src/courses/index.js');
  const { createRideChamberCourse } = await import('../src/courses/ride-chambers.js');
  const rides = await import('../src/simulation/rides.js');
  const { SimulationEngine, resolvePuttCourse } = await import('../src/simulation/index.js');
  const { SimulationEventTypes } = await import('../src/shared/simulation.js');
  const { solvePar } = await import('../tools/cli/par-solver.mjs');
  const THREE = await import('three');
  const { buildCourseScene, createMaterialLibrary, createWorldTransform } = await import('../src/render/index.js');
  const { JSDOM } = require('jsdom');

  const course = createRideChamberCourse();
  const loop = course.putts[0].rides[0];
  const pipe = course.putts[1].rides[0];
  const bank = course.putts[2].rides[0];

  // 1. Schema
  assert.deepEqual(validateCourseRides(undefined), []);
  assert.deepEqual(validateCourseRides([loop, pipe, bank]), []);
  assert.ok(validateCourseRides([{ ...loop, kind: 'corkscrew' }]).length, 'unknown kind rejected');
  assert.ok(validateCourseRides([{ ...loop, id: 'Bad Id' }]).length, 'bad id rejected');
  assert.ok(validateCourseRides([{ ...loop, at: [0, 0] }]).length, '2D position rejected');
  assert.ok(validateCourseRides([{ ...loop, radius: 5 }]).length, 'tiny radius rejected');
  assert.ok(validateCourseRides([{ ...loop, offset: 10 }]).length, 'a loop exit that overlaps its entry is rejected');
  for (const [change, why] of [[{ turn: 10 }, 'a turn too slight to be a bend'], [{ turn: 270 }, 'a turn past a U-turn'], [{ bank: 75 }, 'too steep a bank'], [{ bank: 45 }, 'a bank past the wall angle, which would lift the bed off the ground'], [{ width: 60, radius: 60 }, 'a trough as wide as its bend']]) {
    assert.ok(validateCourseRides([{ ...bank, ...change }]).length, why + ' is rejected');
  }
  assert.deepEqual(validateCourseRides([{ ...bank, turn: -90 }]), [], 'a right-hand bend is allowed');
  assert.ok(validateCourseRides([loop, loop]).length, 'duplicate ids rejected');
  for (const index of [0, 1, 2]) {
    const check = validateCourseGeometry(resolvePuttCourse(course, index));
    assert.ok(check.valid, `chamber putt ${index + 1} geometry is valid: ${check.errors.join('; ')}`);
  }

  // 2. Geometry: one mesh shared by physics and renderer
  const g = rides.rideGeometry(loop);
  assert.equal(g.positions.length % 3, 0);
  assert.ok(g.indices.every(i => i < g.positions.length / 3), 'indices stay inside the vertex list');
  assert.ok(g.bounds.maxZ >= 2 * loop.radius - 1, 'the loop reaches its full height');
  assert.equal(rides.rideGeometry(loop), g, 'geometry is cached per ride record');
  {
    // Banked curve: 15 points across each frame, from the inside of a left bend to the outside. Mid-bend, heading up and to the right.
    const { positions, bounds } = rides.rideGeometry(bank), rows = positions.length / 45;
    const at = (row, j) => [...positions.slice((row * 15 + j) * 3, (row * 15 + j) * 3 + 3)];
    const middle = (rows - 1) / 2, [inside, outside] = [at(middle, 0), at(middle, 14)];
    const fromCentre = p => Math.hypot(p[0] - 230, p[1] - 290); // the bend turns about (230, 290)
    assert.ok(fromCentre(outside) > 120 && fromCentre(inside) < 120, 'the trough straddles the bend');
    assert.ok(outside[2] > 35 && inside[2] < 2, `the outside is raised and the inside is nearly level (${outside[2].toFixed(1)}, ${inside[2].toFixed(1)})`);
    for (const row of [0, rows - 1]) assert.ok(Math.abs(at(row, 0)[2] - at(row, 14)[2]) < 1e-3 && Math.abs(at(row, 7)[2]) < 1e-3, 'both ends are level, with the bed on the ground');
    assert.ok(bounds.minZ > -1e-3, 'no part of the track is below the ground');
    const right = rides.rideGeometry({ ...bank, turn: -90 }).bounds;
    assert.ok(Math.abs(right.minX - bounds.minX) < 1e-3 && Math.abs((right.minY - 170) + (bounds.maxY - 170)) < 1e-3 && Math.abs(right.maxZ - bounds.maxZ) < 1e-3, 'a right-hand bend mirrors the left-hand one');
  }

  // 3. Stepping a ride before Rapier is loaded fails loudly instead of silently ignoring the track
  assert.equal(rides.ridesReady(), false);
  {
    const engine = new SimulationEngine(course, 0, { hazardTime: 0 });
    engine.addPlayer('a', 'A', 0);
    engine.launch('a', 0, 0.9);
    assert.throws(() => { for (let t = 0; t < 400; t++) engine.step(); }, /initRides/);
    engine.dispose();
  }
  await rides.initRides();
  assert.equal(rides.ridesReady(), true);

  const shoot = (putt, deg, power) => {
    const engine = new SimulationEngine(course, putt, { hazardTime: 0 });
    const player = engine.addPlayer('a', 'A', 0);
    engine.launch('a', (deg * Math.PI) / 180, power);
    const events = [];
    let maxZ = 0;
    for (let t = 0; t < 240 * 30 && player.moving && player.mode !== 'sunk'; t++) {
      events.push(...engine.step().events);
      maxZ = Math.max(maxZ, player.z);
    }
    const result = { mode: player.mode, moving: player.moving, x: player.x, y: player.y, z: player.z, maxZ, events, rideState: player.rideState };
    engine.dispose();
    return result;
  };
  const rideEvents = r => r.events.filter(e => e.type === SimulationEventTypes.HAZARD && e.hazardType === 'ride').map(e => e.action);

  // 4. Loop: a soft shot fails at the top and drops back; a firm one goes round and sinks
  const soft = shoot(0, 0, 0.7);
  assert.equal(soft.mode, 'play');
  assert.ok(soft.maxZ > 30 && soft.maxZ < 2 * loop.radius - 20,`soft shot climbs but does not carry the loop (max z ${soft.maxZ.toFixed(1)})`);
  assert.ok(soft.x < loop.at[0], 'soft shot falls back towards the tee');
  const firm = shoot(0, 0, 0.9);
  assert.equal(firm.mode, 'sunk', 'firm shot carries the loop and sinks');
  assert.ok(firm.maxZ >= 2 * loop.radius - 16,`firm shot reaches the top of the loop (max z ${firm.maxZ.toFixed(1)})`);
  assert.deepEqual(rideEvents(firm), ['enter', 'exit']);
  assert.equal(firm.rideState, null, 'ride state is cleared after the putt');

  // 5. Half-pipe: a measured shot rides the bend back to the cup; a full-power one flies out over the outer wall
  const measured = shoot(1, 0, 0.8);
  assert.equal(measured.mode, 'sunk', 'measured shot rides the U-turn and sinks');
  const hard = shoot(1, 0, 1);
  assert.notEqual(hard.mode, 'sunk');
  assert.ok(hard.events.some(e => e.type === SimulationEventTypes.BOUNCE || e.type === 'bounce') || hard.y > 380, 'full-power shot leaves the trough over the outer wall');

  // 5b. Banked curve: soft stops on the bend, measured is carried round to the cup, hard goes over the outer edge
  const slow = shoot(2, 0, 0.35);
  assert.equal(slow.mode, 'play');
  assert.deepEqual(rideEvents(slow), ['enter'], 'soft shot never leaves the curve');
  assert.ok(slow.y < 290, `soft shot stops before the end of the bend (y ${slow.y.toFixed(0)})`);
  const carried = shoot(2, 0, 0.55);
  assert.equal(carried.mode, 'sunk', 'measured shot is carried round and sinks');
  assert.deepEqual(rideEvents(carried), ['enter', 'exit']);
  assert.ok(carried.maxZ > 8 && carried.maxZ < 39, `measured shot climbs the bank but stays inside it (max z ${carried.maxZ.toFixed(1)})`);
  const over = shoot(2, 0, 0.8);
  assert.equal(over.mode, 'play');
  assert.ok(over.maxZ > rides.rideGeometry(bank).bounds.maxZ && over.x > rides.rideGeometry(bank).bounds.maxX, 'hard shot goes over the outer edge and lands beyond it');
  const carriedAgain = shoot(2, 0, 0.55);
  assert.deepEqual([carriedAgain.x, carriedAgain.y, carriedAgain.z, carriedAgain.events.length], [carried.x, carried.y, carried.z, carried.events.length]);

  // 6. Determinism within one runtime: the same shot gives the same result bit for bit
  const again = shoot(0, 0, 0.9);
  assert.deepEqual([again.x, again.y, again.z, again.events.length], [firm.x, firm.y, firm.z, firm.events.length]);

  // 7. Par solver finds a robust par-2 route on every chamber
  for (const index of [0, 1, 2]) {
    const solved = solvePar(resolvePuttCourse(course, index), { maxStrokes: 2 });
    assert.ok(solved?.strokes <= 2, `ride chamber putt ${index + 1} solved within par 2 (status ${solved?.status}, ${solved?.strokes} strokes)`);
  }

  // 8. Rendering: the ride track is in the scene
  const dom = new JSDOM('<canvas></canvas>');
  const canvas = dom.window.document.querySelector('canvas');
  const ctx = new Proxy({}, { get: (_, key) => key === 'measureText' ? () => ({ width: 10 }) : key === 'createRadialGradient' ? () => ({ addColorStop() {} }) : () => {}, set: () => true });
  dom.window.HTMLCanvasElement.prototype.getContext = () => ctx;
  const library = createMaterialLibrary({ THREE, createCanvas: () => canvas, random: () => 0.5, style: 'toon' });
  for (const index of [0, 1, 2]) {
    const scene = buildCourseScene({ library, course, puttIndex: index });
    let found = null;
    scene.group.traverse(obj => { if (obj.isMesh && obj.userData?.ride) found = obj.userData.ride; });
    assert.equal(found, course.putts[index].rides[0].id, `putt ${index + 1} scene contains its ride mesh`);
    // The drawn shell is one closed solid facing outwards, and its bed passes through the points the ball rides on.
    const ride = course.putts[index].rides[0];
    let shell = null;
    scene.group.traverse(obj => { if (obj.userData?.ride) shell = obj; });
    const pos = shell.geometry.attributes.position, idx = shell.geometry.index, edges = new Map();
    let volume = 0;
    const v = i => new THREE.Vector3().fromBufferAttribute(pos, i);
    for (let k = 0; k < idx.count; k += 3) {
      const t = [idx.getX(k), idx.getX(k + 1), idx.getX(k + 2)];
      volume += v(t[0]).dot(v(t[1]).cross(v(t[2]))) / 6;
      for (let e = 0; e < 3; e++) { const key = t[e] + ">" + t[(e + 1) % 3]; edges.set(key, (edges.get(key) || 0) + 1); }
    }
    assert.ok([...edges].every(([key, count]) => count === 1 && edges.get(key.split(">").reverse().join(">")) === 1), `putt ${index + 1}: the ride shell is closed with consistent faces`);
    assert.ok(volume > 0, `putt ${index + 1}: the ride shell faces outwards`);
    const drawn = new Set(Array.from({ length: pos.count }, (_, i) => v(i).toArray().map(n => n.toFixed(1)).join()));
    const ridden = rides.rideGeometry(ride).positions, transform = createWorldTransform([0, 0]);
    for (let i = 7; i < ridden.length / 3; i += 15) assert.ok(drawn.has(transform.local(ridden[i * 3], ridden[i * 3 + 1], ridden[i * 3 + 2]).map(n => n.toFixed(1)).join()), `putt ${index + 1}: bed point ${i} is drawn where the ball rides`);
    scene.dispose();
  }
  library.dispose();

  console.log('rides: loop, half-pipe and banked-curve chambers ride on Rapier, hand back to golf rules and solve within par');
})().catch(error => { console.error(error); process.exitCode = 1; });
