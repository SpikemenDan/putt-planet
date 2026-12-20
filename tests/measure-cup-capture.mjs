// Explicit S2 measurement command: writes NEW evidence, never the legacy fixtures.
import fs from "node:fs";
import {
  createCourseData,
  createCourseDocument,
} from "../src/courses/index.js";
import { solveCourse, SOLVER_CONFIG } from "../tools/cli/solver.mjs";
import { createParSolver } from "../tools/cli/par-solver.mjs";
import {
  createDifficultyProvenance,
  hashSimulationSources,
} from "../tools/cli/provenance.mjs";
import { loadRidesFor, SimulationEngine } from "../src/simulation/index.js";
import { runShot } from "../tools/cli/commands.mjs";
function findNominal(map, putt) {
  for (let deg = 0; deg < 360; deg += 0.5)
    for (let power = 0.3; power <= 1.001; power += 0.05) {
      const out = runShot(definitions, map, putt, deg, Math.min(1, power));
      if (out.result.mode === "sunk")
        return { deg, power: +Math.min(1, power).toFixed(2) };
    }
  return null;
}
const { definitions } = createCourseData(),
  document = createCourseDocument();
await loadRidesFor(...definitions); // Rapier only when a map has rides (#448)
const old = JSON.parse(
  fs.readFileSync(new URL("./fixtures/solver-baseline.json", import.meta.url)),
);
const output = new URL("./fixtures/cup-capture/solutions.json", import.meta.url);
const previous = JSON.parse(fs.readFileSync(output)).results;
/**
 * Multi-stroke routes (map 0) come from the par solver, not from this one-stroke search. A recorded
 * route is kept only if it still replays on the current simulation with a robust final stroke.
 */
function recordedRoute(map, putt) {
  const route = previous.find((r) => r.map === map && r.putt === putt)?.route;
  if (!route) return {};
  const solver = createParSolver(definitions[map], putt);
  const [x, y] = definitions[map].putts[putt].tee;
  const strokes = route.map((s) => ({ from: { x, y }, angle: (s.deg * Math.PI) / 180, power: s.power }));
  if (solver.verifyRoute(strokes)) return { route };
  console.error(`${map}/${putt}: recorded route no longer works; find a new one with tools/cli/measure-par.mjs`);
  process.exitCode = 1;
  return {};
}
const results = [];
for (const ref of old.results) {
  const engine = new SimulationEngine(definitions[ref.map], ref.putt);
  const player = engine.addPlayer("p", "Probe");
  engine.launch("p", (ref.best.deg * Math.PI) / 180, ref.best.power);
  for (
    let t = 0;
    t < SOLVER_CONFIG.trialTicks && player.moving && player.mode !== "sunk";
    t++
  )
    engine.step();
  const oldShot = {
    best: ref.best,
    mode: player.mode,
    position: [player.x, player.y, player.z],
  };
  engine.dispose();
  const start = performance.now(),
    result = solveCourse(definitions[ref.map], ref.putt);
  results.push({
    map: ref.map,
    putt: ref.putt,
    name: ref.name,
    oldShot,
    ...result,
    nominal: result.best || findNominal(ref.map, ref.putt),
    elapsedMs: performance.now() - start,
    // S2 probe: record its own grid config (v2 provenance also pins gravity and par-solver.mjs).
    provenance: createDifficultyProvenance(document.courses[ref.map], ref.putt, { configuration: SOLVER_CONFIG }),
    ...recordedRoute(ref.map, ref.putt),
  });
  fs.writeFileSync(
    output,
    JSON.stringify(
      {
        schemaVersion: 1,
        generatedAt: new Date().toISOString(),
        simulationSha256: hashSimulationSources(),
        configuration: SOLVER_CONFIG,
        description:
          "S2 first robust solutions, not full-grid difficulty counts. Legacy baselines retained unchanged.",
        results,
      },
      null,
      2,
    ) + "\n",
  );
  console.log(
    `${ref.map}/${ref.putt}: old=${oldShot.mode}, new=${JSON.stringify(result.best)} (${Math.round(results.at(-1).elapsedMs)}ms)`,
  );
}
if (results.some((r) => !r.best)) process.exitCode = 1;
