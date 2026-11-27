/** Small seeded noise helpers shared by the loading-screen planet and moons (planet-data.js, worlds.js). */

/** Seeded generator so the same load always paints the same worlds. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (x, lo = 0, hi = 1) => (x < lo ? lo : x > hi ? hi : x);
export const mix = (a, b, t) => a + (b - a) * t;

/** Hermite step: 0 at or beyond `a`, 1 at or beyond `b` (works when a > b too). */
export function smooth(a, b, x) {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

const ease = t => t * t * (3 - 2 * t);

/** One value-noise lookup on a wrapping grid. PERF: shared by makeNoise and makeFbm so the per-pixel call stays monomorphic; the
 *  arithmetic is the original's, so every value is identical. */
function sample(grid, cellsX, cellsY, u, v) {
  const x = u * cellsX, y = clamp(v, 0, 0.999999) * cellsY;
  const ix = Math.floor(x), iy = Math.floor(y), fx = ease(x - ix), fy = ease(y - iy);
  let c0 = ix % cellsX;
  if (c0 < 0) c0 += cellsX;
  const c1 = c0 + 1 === cellsX ? 0 : c0 + 1, r0 = iy * cellsX, r1 = r0 + cellsX;
  const top = grid[r0 + c0] * (1 - fx) + grid[r0 + c1] * fx;
  const bottom = grid[r1 + c0] * (1 - fx) + grid[r1 + c1] * fx;
  return top * (1 - fy) + bottom * fy;
}
const makeGrid = (random, cellsX, cellsY) => Float64Array.from({ length: (cellsY + 1) * cellsX }, () => random());

/** Smooth value noise on a grid that wraps horizontally (u in [0,1)), so a sphere texture has no seam. Returns f(u, v) in [0,1]. */
export function makeNoise(random, cellsX, cellsY) {
  const grid = makeGrid(random, cellsX, cellsY);
  return (u, v) => sample(grid, cellsX, cellsY, u, v);
}

/** Sum of noise octaves (each twice as fine, half as strong), normalised to 0..1. */
export function makeFbm(random, cellsX, cellsY, octaves = 4) {
  const grids = [], xs = [], ys = [], weights = [];
  for (let i = 0; i < octaves; i++) { xs.push(cellsX * 2 ** i); ys.push(cellsY * 2 ** i); grids.push(makeGrid(random, xs[i], ys[i])); weights.push(0.5 ** i); }
  const total = weights.reduce((s, w) => s + w, 0);
  return (u, v) => {
    let s = 0;
    for (let i = 0; i < octaves; i++) s += sample(grids[i], xs[i], ys[i], u, v) * weights[i];
    return s / total;
  };
}
