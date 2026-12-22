/**
 * Development only (?rides, src/app/main.js): the Rapier ride chambers (#448) played in the real game.
 *
 * The chambers take the place of the first map (index 0) for this page, so they go through the real solo flow:
 * level select, countdown, putt, scoring and results. A playable map has six putts, so the loop, the half-pipe
 * and the banked curve come round twice. Shipped courses are not changed, and the app refuses party
 * rooms while this is on (every player must have the same courses).
 */
import { createCourseData, createCourseDocument, validateCourseDocument } from '../courses/index.js';
import { createRideChamberCourse, rideChamberRecord } from '../courses/ride-chambers.js';

/** Course data for the app, and the matching document courses for its session. */
export function createRideRoute() {
  const data = createCourseData();
  const { courses } = createCourseDocument();
  const chambers = createRideChamberCourse();
  const putts = Array.from({ length: 6 }, (_, index) => ({ ...structuredClone(chambers.putts[index % chambers.putts.length]), id: `${chambers.id}-putt-${index + 1}`, index }));
  const definition = { ...chambers, putts, par: putts.reduce((sum, putt) => sum + putt.par, 0) };
  courses[0] = { ...rideChamberRecord(0, true), putts: structuredClone(putts) };
  const checked = validateCourseDocument({ schemaVersion: 1, courses });
  if (!checked.valid) throw new Error(`Invalid ride chambers: ${checked.errors.join('; ')}`);
  data.definitions[0] = definition;
  data.rules[0] = { index: 0, name: definition.name, putts: definition.putts };
  return { data, courses };
}
