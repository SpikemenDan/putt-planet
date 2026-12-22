/**
 * Rapier rides (spike for #448, Phase 0).
 *
 * A ride is a physical 3D track piece: a loop, an open half-pipe or a
 * banked curve. While the ball is inside a ride's box, Rapier moves it against the track's triangle
 * mesh, so the ball can fail a loop, roll back or fly out over a lip. When the
 * ball leaves the box or stops, the custom golf simulation takes over again.
 * Courses without `rides` never touch Rapier and behave exactly as before.
 *
 * Rapier is WebAssembly and loads asynchronously, so `await loadRidesFor(course)`
 * must finish before a course with rides is stepped. The module is imported
 * lazily and only for a course with rides, so pages and tools that never
 * simulate a ride never download it.
 *
 * Units: game units (100 per metre) with x/y horizontal and z vertical. The
 * Rapier world runs in metres. `player.z` is the bottom of the ball, as in the
 * rest of the simulation.
 */

import { TUNING } from '../shared/tuning.js';

/** Game units per Rapier metre. */
const UNITS_PER_METRE = 100;
const S = 1 / UNITS_PER_METRE;
const ENTRY_MARGIN = 2;
const EXIT_MARGIN = 8;

let RAPIER = null;
let loading = null;

const importRapier = () => import('@dimforge/rapier3d-compat');

/**
 * Loads and initialises Rapier once. Safe to call repeatedly: calls share one load, and a call after a
 * failed load tries again.
 *
 * @param {() => Promise<object>} [load] Module loader seam (tests)
 */
export function initRides(load = importRapier) {
  if (RAPIER) return Promise.resolve(RAPIER);
  loading ??= (async () => {
    try {
      const module = await load();
      const api = module.default ?? module;
      await api.init();
      RAPIER = api;
      return api;
    } finally { loading = null; }
  })();
  return loading;
}

/** True when the course, or any of its putts, has a ride and so needs Rapier. */
export const courseHasRides = course => !!(course?.rides?.length || course?.putts?.some(putt => putt?.rides?.length));

/** Loads Rapier when any of these courses has a ride; otherwise does nothing. Resolves to whether it was needed. */
export async function loadRidesFor(...courses) {
  if (!courses.some(courseHasRides)) return false;
  await initRides();
  return true;
}

/** True once `initRides()` has finished. */
export const ridesReady = () => RAPIER !== null;

/** Half-angle of a ride's trough in degrees, and how far a banked curve leans (defaults shared with validation and the renderer). */
export const rideWallAngle = ride => ride.wallAngle ?? ({ loop: 110, bank: 40 }[ride.kind] ?? 90);
export const rideBank = ride => ride.kind === 'bank' ? ride.bank ?? 30 : 0;

const smooth = t => { const c = Math.max(0, Math.min(1, t)); return c * c * (3 - 2 * c); };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = a => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/**
 * The ride's centre line as local samples: f (forward), lat (left), u (up),
 * plus the inward surface normal in the same local frame (nf, nu). A banked curve adds
 * `bank` (radians): how far the trough's arc is shifted towards the outside of the bend.
 */
function ridePath(ride) {
  const out = [];
  const lead = ride.lead ?? 60;
  const leadSteps = 12;
  if (ride.kind === 'loop') {
    const R = ride.radius;
    const offset = ride.offset ?? (ride.width * 2 + 8);
    for (let i = 0; i < leadSteps; i++) out.push({ f: -lead + (lead * i) / leadSteps, lat: 0, u: 0, nf: 0, nu: 1 });
    const steps = 96;
    for (let i = 0; i <= steps; i++) {
      const th = (2 * Math.PI * i) / steps;
      out.push({ f: R * Math.sin(th), lat: offset * smooth(i / steps), u: R * (1 - Math.cos(th)), nf: -Math.sin(th), nu: Math.cos(th) });
    }
    for (let i = 1; i <= leadSteps; i++) out.push({ f: (lead * i) / leadSteps, lat: offset, u: 0, nf: 0, nu: 1 });
  } else if (ride.kind === 'bank') {
    // Banked curve: lean over on the way in, hold the bank round the bend, level out on the way out.
    const R = ride.radius;
    const turn = ((ride.turn ?? 90) * Math.PI) / 180;
    const side = Math.sign(turn), sweep = Math.abs(turn);
    const bank = side * (rideBank(ride) * Math.PI) / 180;
    for (let i = 0; i < leadSteps; i++) out.push({ f: -lead + (lead * i) / leadSteps, lat: 0, u: 0, nf: 0, nu: 1, bank: bank * smooth(i / leadSteps) });
    const steps = Math.max(12, Math.ceil((sweep * 48) / Math.PI));
    for (let i = 0; i <= steps; i++) {
      const a = (sweep * i) / steps;
      out.push({ f: R * Math.sin(a), lat: side * R * (1 - Math.cos(a)), u: 0, nf: 0, nu: 1, bank });
    }
    for (let i = 1; i <= leadSteps; i++) {
      const d = (lead * i) / leadSteps;
      out.push({ f: R * Math.sin(sweep) + d * Math.cos(sweep), lat: side * (R * (1 - Math.cos(sweep)) + d * Math.sin(sweep)), u: 0, nf: 0, nu: 1, bank: bank * smooth(1 - i / leadSteps) });
    }
  } else {
    // Half-pipe U-turn: climb `rise` on the way in, turn left around a bend of `radius`, come back down.
    const R = ride.radius;
    const rise = ride.rise ?? 0;
    for (let i = 0; i < leadSteps; i++) out.push({ f: -lead + (lead * i) / leadSteps, lat: 0, u: rise * smooth(i / leadSteps), nf: 0, nu: 1 });
    const steps = 48;
    for (let i = 0; i <= steps; i++) {
      const a = (Math.PI * i) / steps;
      out.push({ f: R * Math.sin(a), lat: R * (1 - Math.cos(a)), u: rise, nf: 0, nu: 1 });
    }
    for (let i = 1; i <= leadSteps; i++) out.push({ f: -(lead * i) / leadSteps, lat: 2 * R, u: rise * smooth(1 - i / leadSteps), nf: 0, nu: 1 });
  }
  return out;
}

const geometryCache = new WeakMap();

/**
 * Triangle mesh of a ride's open trough, in game units (z up), shared by the
 * physics and the renderer so what the player sees is what the ball hits.
 * Returns { positions: Float32Array, indices: Uint32Array, bounds, base }.
 */
export function rideGeometry(ride) {
  const cached = geometryCache.get(ride);
  if (cached) return cached;
  const h = ride.heading ?? 0;
  const F = [Math.cos(h), Math.sin(h), 0];
  const L = [-Math.sin(h), Math.cos(h), 0];
  const U = [0, 0, 1];
  const [ax, ay, az] = ride.at;
  const world = (f, lat, u) => [ax + F[0] * f + L[0] * lat, ay + F[1] * f + L[1] * lat, az + u];
  const path = ridePath(ride);
  const centres = path.map(p => world(p.f, p.lat, p.u));
  const w = ride.width;
  const wall = (rideWallAngle(ride) * Math.PI) / 180;
  const ring = 14;
  const positions = [];
  const indices = [];
  for (let i = 0; i < path.length; i++) {
    const prev = centres[Math.max(0, i - 1)];
    const next = centres[Math.min(path.length - 1, i + 1)];
    const T = norm(sub(next, prev));
    const n0 = [F[0] * path[i].nf + U[0] * path[i].nu, F[1] * path[i].nf + U[1] * path[i].nu, path[i].nu];
    const along = dot(n0, T);
    const N = norm([n0[0] - along * T[0], n0[1] - along * T[1], n0[2] - along * T[2]]);
    const B = norm(cross(T, N));
    for (let j = 0; j <= ring; j++) {
      const phi = -wall + (2 * wall * j) / ring + (path[i].bank ?? 0);
      const s = w * Math.sin(phi);
      const r = w * (1 - Math.cos(phi));
      const c = centres[i];
      positions.push(c[0] + B[0] * s + N[0] * r, c[1] + B[1] * s + N[1] * r, c[2] + B[2] * s + N[2] * r);
    }
  }
  const row = ring + 1;
  for (let i = 0; i < path.length - 1; i++) {
    for (let j = 0; j < ring; j++) {
      const a = i * row + j, b = a + 1, c = a + row, d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const bounds = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity };
  for (let i = 0; i < positions.length; i += 3) {
    bounds.minX = Math.min(bounds.minX, positions[i]); bounds.maxX = Math.max(bounds.maxX, positions[i]);
    bounds.minY = Math.min(bounds.minY, positions[i + 1]); bounds.maxY = Math.max(bounds.maxY, positions[i + 1]);
    bounds.minZ = Math.min(bounds.minZ, positions[i + 2]); bounds.maxZ = Math.max(bounds.maxZ, positions[i + 2]);
  }
  const result = { positions: new Float32Array(positions), indices: new Uint32Array(indices), bounds, base: az };
  geometryCache.set(ride, result);
  return result;
}

function box(ride, margin, R) {
  const { bounds } = rideGeometry(ride);
  return { minX: bounds.minX - margin - R, maxX: bounds.maxX + margin + R, minY: bounds.minY - margin - R, maxY: bounds.maxY + margin + R, maxZ: bounds.maxZ + 2 * R };
}
const within = (b, x, y, z) => x >= b.minX && x <= b.maxX && y >= b.minY && y <= b.maxY && z <= b.maxZ;

/** The ride whose box the ball has just entered, or null. */
export function rideAt(course, x, y, z, R) {
  if (!course.rides?.length) return null;
  for (const ride of course.rides) if (within(box(ride, ENTRY_MARGIN, R), x, y, z)) return ride;
  return null;
}

/** Live Rapier worlds, kept off the player record so player state stays plain data. */
const worlds = new WeakMap();

/** Frees a player's ride world, if any, and clears the ride state. */
export function releaseRide(player) {
  const live = worlds.get(player);
  if (live) { live.world.free(); worlds.delete(player); }
  player.rideState = null;
}

/** The ride feel settings from the shared tuning, with optional live overrides (dev preview only). */
let feelOverride = null;
export function setRideFeelOverride(feel) { feelOverride = feel ? { ...feel } : null; }
export const rideFeel = () => ({ ...TUNING.rides, ...(feelOverride ?? {}) });

function buildWorld(ride, player, R, gravity) {
  if (!RAPIER) throw new Error('Rapier is not loaded: await loadRidesFor(course) or initRides() before simulating a course with rides');
  const feel = rideFeel();
  const geometry = rideGeometry(ride);
  const world = new RAPIER.World({ x: 0, y: 0, z: -gravity * S });
  world.timestep = 1 / 240;
  const scaled = geometry.positions.map(v => v * S);
  const flags = RAPIER.TriMeshFlags?.FIX_INTERNAL_EDGES_TWO_SIDED;
  world.createCollider(RAPIER.ColliderDesc.trimesh(scaled, geometry.indices, flags).setFriction(feel.friction).setRestitution(feel.restitution));
  const b = box(ride, EXIT_MARGIN + 40, R);
  world.createCollider(RAPIER.ColliderDesc.cuboid((b.maxX - b.minX) / 2 * S, (b.maxY - b.minY) / 2 * S, 0.5)
    .setTranslation((b.maxX + b.minX) / 2 * S, (b.maxY + b.minY) / 2 * S, geometry.base * S - 0.5)
    .setFriction(feel.friction).setRestitution(feel.restitution));
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
    .setTranslation(player.x * S, player.y * S, (player.z + R) * S)
    .setLinvel(player.vx * S, player.vy * S, player.vz * S)
    .setAngvel({ x: -player.vy / R, y: player.vx / R, z: 0 })
    .setLinearDamping(feel.linearDamping)
    .setAngularDamping(feel.angularDamping)
    .setCcdEnabled(true)
    .setCanSleep(false));
  const ball = world.createCollider(RAPIER.ColliderDesc.ball(R * S).setDensity(1).setFriction(feel.friction).setRestitution(feel.restitution), body);
  const live = { world, body, ball, rideId: ride.id };
  worlds.set(player, live);
  return live;
}

function touching(live) {
  let contact = false;
  live.world.contactPairsWith(live.ball, other => {
    live.world.contactPair(live.ball, other, manifold => { if (manifold.numContacts() > 0) contact = true; });
  });
  return contact;
}

/** Starts a ride for a ball that has entered its box. Returns the enter event. */
export function enterRide(player, ride, R, gravity) {
  releaseRide(player);
  buildWorld(ride, player, R, gravity);
  player.rideState = { rideId: ride.id, slowTime: 0 };
  return { hazardType: 'ride', action: 'enter', target: ride.id, position: [player.x, player.y, player.z] };
}

/**
 * Advances a riding ball one tick. Returns { events, done }, where done is
 * 'exit' (left the box, golf rules resume), 'rest' (stopped; the caller stops
 * the ball) or null (still riding).
 */
export function stepRide(player, course, dt, R, gravity, rest) {
  const ride = course.rides?.find(r => r.id === player.rideState.rideId);
  if (!ride) { releaseRide(player); return { events: [], done: 'exit' }; }
  const live = worlds.get(player) ?? buildWorld(ride, player, R, gravity);
  const feel = rideFeel();
  live.world.timestep = dt;
  live.world.step();
  const contact = touching(live);
  // Rolling drag: the same constant deceleration the turf applies, so speed carries smoothly across the handoff.
  if (contact && feel.rollingDrag > 0) {
    const v = live.body.linvel();
    const speed = Math.hypot(v.x, v.y, v.z);
    if (speed > 0) {
      const k = Math.max(0, speed - feel.rollingDrag * S * dt) / speed;
      live.body.setLinvel({ x: v.x * k, y: v.y * k, z: v.z * k }, true);
      const w = live.body.angvel();
      live.body.setAngvel({ x: w.x * k, y: w.y * k, z: w.z * k }, true);
    }
  }
  const p = live.body.translation();
  const v = live.body.linvel();
  player.x = p.x / S; player.y = p.y / S; player.z = p.z / S - R;
  player.vx = v.x / S; player.vy = v.y / S; player.vz = v.z / S;
  if (!within(box(ride, EXIT_MARGIN, R), player.x, player.y, player.z)) {
    releaseRide(player);
    return { events: [{ hazardType: 'ride', action: 'exit', target: ride.id, position: [player.x, player.y, player.z], velocity: [player.vx, player.vy, player.vz] }], done: 'exit' };
  }
  const slow = contact && Math.hypot(player.vx, player.vy) < rest.maxSpeed && Math.abs(player.vz) < rest.maxVertical;
  player.rideState.slowTime = slow ? player.rideState.slowTime + dt : 0;
  if (player.rideState.slowTime >= 0.15) {
    releaseRide(player);
    return { events: [], done: 'rest' };
  }
  return { events: [], done: null };
}
