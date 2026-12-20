/**
 * Rapier ride test chambers (#448 Phase 0 spike).
 *
 * - Putt 0, Loop: a flat lane runs into a vertical loop that steps sideways as it climbs,
 *   so the exit misses the entry. Too soft a shot fails at the top and drops back; a firm
 *   shot carries round and rolls on to the cup.
 * - Putt 1, Half-pipe: an open U-turn trough. A sensible shot rides round the bend and comes
 *   back up the other lane to the cup; a hard shot climbs the outer wall and flies out.
 * - Putt 2, Banked curve: a left-hand corner that leans over. A sensible shot is carried round to
 *   the cup; a soft one stops on the bend and a hard one runs up the bank and over the outer edge.
 */

const LOOP = { id: 'loop-1', kind: 'loop', at: [200, 200, 0], heading: 0, radius: 40, width: 12, lead: 60, offset: 32, color: 0xff7a3d };
const HALFPIPE = { id: 'halfpipe-1', kind: 'halfpipe', at: [220, 170, 0], heading: 0, radius: 100, width: 24, lead: 40, wallAngle: 100, color: 0x3db8ff };
const BANK = { id: 'bank-1', kind: 'bank', at: [230, 170, 0], heading: 0, radius: 120, width: 60, lead: 50, turn: 90, bank: 30, wallAngle: 40, color: 0x8f6bff };

/** The chambers as one course-document record (src/courses/document.js), for tools and the development route. */
export function rideChamberRecord(index, starter = false) {
  const { id, name, desc, tee, hole, par, penalty, cup, cupRadius, limit, putts, ...geometry } = createRideChamberCourse();
  return { id, name, description: desc, index, starter, geometry, putts };
}

const empty = () => ({ sand: [], ice: [], slime: [], pit: [], q: [], pl: [], rp: [], pd: [], tp: [], fan: [], tornado: [], movers: [] });

export function createRideChamberCourse() {
  const loopTiles = [[20, 140, 440, 120]];
  const loopWalls = [[10, 130, 10, 140], [460, 130, 10, 140], [10, 130, 460, 10], [10, 260, 460, 10]];
  const pipeTiles = [[20, 90, 420, 360]];
  const pipeWalls = [[10, 80, 10, 380], [440, 80, 10, 380], [10, 80, 440, 10], [10, 450, 440, 10], [20, 265, 130, 10]];
  const bankTiles = [[20, 80, 480, 400]];
  const bankWalls = [[10, 70, 10, 420], [500, 70, 10, 420], [10, 70, 500, 10], [10, 480, 500, 10], [20, 215, 145, 10], [155, 225, 10, 145], [155, 360, 145, 10], [290, 370, 10, 110]];
  return {
    id: 'ride-chambers',
    name: 'Rapier Ride Chambers',
    desc: 'Spike chambers for #448: a physical loop, an open half-pipe and a banked curve ridden with Rapier',
    rides: [LOOP],
    tiles: loopTiles,
    w: loopWalls,
    ...empty(),
    tee: [60, 200],
    hole: [400, 232],
    par: 2,
    penalty: 3,
    cup: 15,
    cupRadius: 15,
    limit: 120,
    putts: [
      { id: 'ride-chambers-putt-1', index: 0, tee: [60, 200], hole: [400, 232], par: 2, penalty: 3, limitSeconds: 120, cupRadius: 15, rides: [LOOP], tiles: loopTiles, w: loopWalls },
      { id: 'ride-chambers-putt-2', index: 1, tee: [60, 170], hole: [110, 370], par: 2, penalty: 3, limitSeconds: 120, cupRadius: 15, rides: [HALFPIPE], tiles: pipeTiles, w: pipeWalls },
      { id: 'ride-chambers-putt-3', index: 2, tee: [60, 170], hole: [350, 430], par: 2, penalty: 3, limitSeconds: 120, cupRadius: 15, rides: [BANK], tiles: bankTiles, w: bankWalls },
    ],
  };
}
