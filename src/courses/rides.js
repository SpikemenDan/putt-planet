/**
 * Course data for Rapier rides (#448 spike): physical loops, half-pipes and banked curves.
 * The simulation side lives in src/simulation/rides.js; this validates the data at the boundary.
 *
 * A ride record: { id, kind: 'loop' | 'halfpipe' | 'bank', at: [x, y, z], heading (radians, default 0),
 * radius, width, lead?, offset? (loop only), rise? (halfpipe only), wallAngle? (degrees),
 * turn? (bank only, degrees, positive is left, default 90), bank? (bank only, degrees, default 30) }.
 * All lengths are world units. The ground under a ride's box must be flat at at[2], with no
 * walls or cup inside the box.
 */

import { rideBank, rideWallAngle } from '../simulation/rides.js';

const object = v => v && typeof v === 'object' && !Array.isArray(v);
const inRange = (v, min, max) => Number.isFinite(v) && v >= min && v <= max;

/** Validation errors for a course's `rides` list (empty when valid). */
export function validateCourseRides(list) {
  if (list === undefined) return [];
  if (!Array.isArray(list) || list.length > 16) return ['rides must be an array of at most 16 records'];
  const errors = [];
  list.forEach((ride, i) => {
    const bad = message => errors.push(`rides[${i}] ${message}`);
    if (!object(ride)) return bad('must be an object');
    if (typeof ride.id !== 'string' || !/^[a-z0-9-]{1,64}$/.test(ride.id)) bad('id must be 1-64 lowercase letters, digits or dashes');
    if (!['loop', 'halfpipe', 'bank'].includes(ride.kind)) bad('kind must be loop, halfpipe or bank');
    if (!Array.isArray(ride.at) || ride.at.length !== 3 || !ride.at.every(v => inRange(v, -100000, 100000))) bad('at must be [x, y, z]');
    if (ride.heading !== undefined && !inRange(ride.heading, -2 * Math.PI, 2 * Math.PI)) bad('heading must be radians within ±2π');
    if (!inRange(ride.radius, 20, 400)) bad('radius must be 20..400 units');
    if (!inRange(ride.width, 8, 60)) bad('width must be 8..60 units');
    if (ride.lead !== undefined && !inRange(ride.lead, 10, 400)) bad('lead must be 10..400 units');
    if (ride.offset !== undefined && !inRange(ride.offset, 0, 400)) bad('offset must be 0..400 units');
    if (ride.rise !== undefined && !inRange(ride.rise, 0, 200)) bad('rise must be 0..200 units');
    if (ride.wallAngle !== undefined && !inRange(ride.wallAngle, 30, 170)) bad('wallAngle must be 30..170 degrees');
    if (ride.turn !== undefined && !(inRange(ride.turn, -180, 180) && Math.abs(ride.turn) >= 20)) bad('turn must be 20..180 degrees either way');
    if (ride.bank !== undefined && !inRange(ride.bank, 0, 60)) bad('bank must be 0..60 degrees');
    // The trough must keep touching the ground under the ball, and its inner edge must fit inside the bend.
    if (ride.kind === 'bank' && rideBank(ride) > rideWallAngle(ride)) bad('bank must not exceed wallAngle');
    if (ride.kind === 'bank' && ride.width >= ride.radius) bad('radius must be larger than width');
    if (ride.kind === 'loop' && inRange(ride.width, 8, 60) && ride.offset !== undefined && ride.offset < ride.width * 2 + 2) bad('offset must clear the entry trough (at least 2 x width + 2)');
  });
  if (new Set(list.map(r => r?.id)).size !== list.length) errors.push('rides ids must be unique');
  return errors;
}
