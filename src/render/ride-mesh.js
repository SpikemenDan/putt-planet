/**
 * How a Rapier ride (loop or half-pipe) is drawn. The ball rides on `rideGeometry` (src/simulation/rides.js); everything here is
 * built from those same points, so the drawn bed stays on the surface the ball touches. Presentation only.
 *
 * A ride is a thick inked shell, a lighter liner inside it, arrows along the bed, rounded rims along both lips and a collar at
 * each end. Owner, 2026-12-19: the first version, one thin sheet with no outline, looked ugly.
 */

import { rideGeometry } from '../simulation/rides.js';

/** World units. The liner and arrows sit just above the shell so they never fight it for depth. */
export const RIDE_LOOK = Object.freeze({ shell: 3, liner: 0.35, arrowLift: 0.7, rimRadius: 2.4, collarRadius: 3.2, arrowEvery: 34, arrowLength: 11, arrowBand: 5, arrowHalfAngle: 0.5 });
const DEFAULT_COLOR = 0xff7a3d, TRIM = 0xfff4d6, COLLAR = 0xffd23f;

/** Cross-section frames of the trough in scene space: bed point, unit side and unit "into the trough" vectors, distance along. */
function frames(THREE, ride, at) {
  const { positions } = rideGeometry(ride);
  const ring = 14, row = ring + 1, rows = positions.length / 3 / row;
  const point = i => new THREE.Vector3(...at(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]));
  const out = [];
  for (let i = 0; i < rows; i++) {
    const a = point(i * row), bed = point(i * row + ring / 2), b = point(i * row + ring);
    const side = b.clone().sub(a).normalize(), up = a.clone().add(b).multiplyScalar(0.5).sub(bed).normalize();
    out.push({ bed, side, up, s: i ? out[i - 1].s + bed.distanceTo(out[i - 1].bed) : 0 });
  }
  return out;
}

/** The trough's surface at a frame and an angle from the bed, moved `lift` units into the trough (negative is outwards). */
function surfacePoint(frame, width, phi, lift = 0) {
  const r = width - lift;
  return frame.bed.clone().addScaledVector(frame.side, r * Math.sin(phi)).addScaledVector(frame.up, width - r * Math.cos(phi));
}

function frameAt(list, s) {
  let i = 1;
  while (i < list.length - 1 && list[i].s < s) i++;
  const a = list[i - 1], b = list[i], t = Math.max(0, Math.min(1, (s - a.s) / (b.s - a.s || 1)));
  return { bed: a.bed.clone().lerp(b.bed, t), side: a.side.clone().lerp(b.side, t).normalize(), up: a.up.clone().lerp(b.up, t).normalize() };
}

function meshGeometry(THREE, points, indices) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points.flatMap(p => [p.x, p.y, p.z]), 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** Grid of quads over frames x angles; `flip` turns it to face the other way. */
function sheet(list, angles, width, lift, flip, points, indices) {
  const base = points.length, n = angles.length;
  for (const f of list) for (const phi of angles) points.push(surfacePoint(f, width, phi, lift));
  for (let i = 0; i < list.length - 1; i++) for (let j = 0; j < n - 1; j++) {
    const a = base + i * n + j, b = a + 1, c = a + n, d = c + 1;
    indices.push(...(flip ? [a, b, c, b, d, c] : [a, c, b, b, c, d]));
  }
  return base;
}

/**
 * Builds one ride as a group of meshes.
 * @param {object} options
 * @param {object} options.THREE
 * @param {object} options.ride Ride record (src/courses/rides.js)
 * @param {(x: number, y: number, z: number) => number[]} options.at Simulation to scene coordinates
 * @param {(color: number, params?: object) => object} options.material Material for the active render style
 * @param {(mesh: object) => object} options.ink Registers a mesh for an ink outline
 */
export function buildRideMesh({ THREE, ride, at, material, ink }) {
  const list = frames(THREE, ride, at), width = ride.width, base = ride.color ?? DEFAULT_COLOR;
  const wall = ((ride.wallAngle ?? (ride.kind === 'loop' ? 110 : 90)) * Math.PI) / 180;
  const angles = Array.from({ length: 21 }, (_, j) => -wall + (2 * wall * j) / 20), n = angles.length;
  const lighter = t => new THREE.Color(base).lerp(new THREE.Color(0xffffff), t).getHex();
  // Which way the quads face depends on the scene's handedness; aim the liner into the trough.
  const probe = [list[0], list[1]], mid = Math.floor(n / 2);
  const p = (f, j) => surfacePoint(f, width, angles[j]);
  const facing = p(probe[1], mid).sub(p(probe[0], mid)).cross(p(probe[0], mid + 1).sub(p(probe[0], mid))).dot(probe[0].up) > 0;
  const group = new THREE.Group();
  group.userData.rideGroup = ride.id;

  const points = [], indices = [];
  const inner = sheet(list, angles, width, 0, !facing, points, indices);
  const outer = sheet(list, angles, width, -RIDE_LOOK.shell, facing, points, indices);
  const quad = (a, b, c, d, flip) => indices.push(...(flip ? [a, c, b, b, c, d] : [a, b, c, b, d, c]));
  for (let i = 0; i < list.length - 1; i++) {
    quad(inner + i * n, inner + (i + 1) * n, outer + i * n, outer + (i + 1) * n, facing);
    quad(inner + i * n + n - 1, inner + (i + 1) * n + n - 1, outer + i * n + n - 1, outer + (i + 1) * n + n - 1, !facing);
  }
  const last = (list.length - 1) * n;
  for (let j = 0; j < n - 1; j++) {
    quad(inner + j, inner + j + 1, outer + j, outer + j + 1, !facing);
    quad(inner + last + j, inner + last + j + 1, outer + last + j, outer + last + j + 1, facing);
  }
  const shell = new THREE.Mesh(meshGeometry(THREE, points, indices), material(base, { roughness: 0.35 }));
  shell.castShadow = shell.receiveShadow = true;
  shell.userData.ride = ride.id;
  group.add(ink(shell));

  const linerPoints = [], linerIndices = [];
  sheet(list, angles, width, RIDE_LOOK.liner, !facing, linerPoints, linerIndices);
  const liner = new THREE.Mesh(meshGeometry(THREE, linerPoints, linerIndices), material(lighter(0.3), { roughness: 0.35 }));
  liner.userData.rideLiner = true;
  group.add(liner);

  // Arrows along the bed show which way the track runs.
  const arrowPoints = [], arrowIndices = [], half = RIDE_LOOK.arrowHalfAngle, length = list.at(-1).s;
  for (let s = RIDE_LOOK.arrowEvery / 2; s + RIDE_LOOK.arrowLength + RIDE_LOOK.arrowBand < length; s += RIDE_LOOK.arrowEvery) {
    const start = arrowPoints.length, steps = 8;
    for (let j = 0; j <= steps; j++) {
      const phi = -half + (2 * half * j) / steps, tip = s + RIDE_LOOK.arrowLength * (1 - Math.abs(phi) / half);
      arrowPoints.push(surfacePoint(frameAt(list, tip), width, phi, RIDE_LOOK.arrowLift), surfacePoint(frameAt(list, tip + RIDE_LOOK.arrowBand), width, phi, RIDE_LOOK.arrowLift));
    }
    for (let j = 0; j < steps; j++) {
      const a = start + j * 2;
      arrowIndices.push(...(facing ? [a, a + 1, a + 2, a + 1, a + 3, a + 2] : [a, a + 2, a + 1, a + 1, a + 2, a + 3]));
    }
  }
  if (arrowPoints.length) {
    const arrows = new THREE.Mesh(meshGeometry(THREE, arrowPoints, arrowIndices), material(TRIM, { roughness: 0.4 }));
    arrows.userData.rideArrows = true;
    group.add(arrows);
  }

  const pipe = (curvePoints, radius, color) => {
    const trim = material(color, { roughness: 0.4 });
    const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(curvePoints), curvePoints.length * 2, radius, 8, false), trim);
    tube.castShadow = true;
    group.add(ink(tube));
    for (const end of [curvePoints[0], curvePoints.at(-1)]) {
      const cap = new THREE.Mesh(new THREE.SphereGeometry(radius * 1.15, 12, 8), trim);
      cap.position.copy(end);
      group.add(ink(cap));
    }
  };
  for (const phi of [-wall, wall]) pipe(list.map(f => surfacePoint(f, width, phi, -RIDE_LOOK.shell / 2)), RIDE_LOOK.rimRadius, TRIM);
  // The collars sit outside the surface, so their tops are level with the bed and the ball rolls straight in.
  for (const f of [list[0], list.at(-1)]) pipe(angles.map(phi => surfacePoint(f, width, phi, -RIDE_LOOK.collarRadius)), RIDE_LOOK.collarRadius, COLLAR);
  return group;
}
