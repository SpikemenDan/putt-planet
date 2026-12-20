/**
 * Presentation settings for Putt Planet: sizes and looks that change what a player sees, never how the ball moves.
 *
 * Unlike TUNING (src/shared/tuning.js), nothing here is read by the simulation, so a client may override these
 * values without desyncing a room or invalidating recorded difficulty. Defaults equal the values the renderer
 * used before they were parameterized. Every field is validated at load: finite numbers inside a sane range.
 *
 * Units: distances in world units (the ball radius is 5). Opacity is 0..1; scale is a multiplier. The `loading` group
 * (loading screen, src/render/planet-scene.js) uses degrees, seconds, CSS px and a screen-height fraction as listed per field;
 * the `menu` group (main menu, src/ui/Landing.jsx) uses a multiplier, seconds, CSS px and degrees; the `lobby` group (the 3D lobby
 * vehicles, src/render/lobby-flight.js in the planet sky) uses a multiplier, degrees, ball diameters and seconds; the `lobbyLook` group (the Solo lobby's pass,
 * src/ui/SoloSteps.jsx, as CSS variables) uses a multiplier and seconds; the `space` group (the Solo
 * destination view in src/render/planet-scene.js) uses seconds, fractions and a multiplier. The `atlas` group (the 3D level select,
 * src/render/atlas-scene.js and src/ui/WorldSelect.jsx) uses a multiplier, seconds and a fraction. The `environment` group (VIS-E
 * world atmosphere, src/render/atmosphere.js) holds multipliers for the Ares and Luna scenery.
 * The `tornado` group (the ribbon funnel of the course tornado and the Tornado power-up, src/render/tornado-funnel.js) uses a count, an opacity,
 * turns, turns per second and multipliers. The `audio` group (A1, src/audio/adapter.js)
 * holds the output level as a gain and one loudness multiplier per family of sounds; it is local to each player and never sent.
 */

/** Field spec: [dotted path, min, max, description]. Drives validation and docs/DISPLAY.md. */
export const DISPLAY_FIELDS = Object.freeze([
  ['ball.visualScale', 0.25, 4, 'Multiplier on the drawn ball size. Visual only: collision and cup fit use TUNING ball.radius.'],
  ['aim.arrowMaxLength', 1, 2000, 'World-unit length of the aim arrow at full power (no minimum).'],
  ['aim.arrowShaftHalfWidth', 0.1, 50, 'Half the width of the aim arrow shaft.'],
  ['aim.arrowHeadHalfWidth', 0.1, 100, 'Half the width of the aim arrow head.'],
  ['aim.arrowHeadLength', 1, 200, 'Length of the aim arrow head (capped at half the arrow so short arrows stay readable).'],
  ['aim.arrowOpacity', 0.05, 1, 'Opacity of the aim arrow.'],
  ['loading.spinSpeed', 0, 60, 'Loading screen: planet rotation speed (0 holds it still). Ignored when the player prefers reduced motion.'],
  ['loading.axisTilt', -60, 60, 'Loading screen: tilt of the planet axis away from the horizon line, so the poles lean up or down.'],
  ['loading.horizonHeight', 0.3, 0.9, 'Loading screen: where the top of the planet sits, as a fraction of the screen height measured from the top (higher number = lower planet).'],
  ['loading.cameraAltitude', 0.15, 1.5, 'Loading screen: how high the camera flies above the ground, as a fraction of the planet radius (below the top of the blue air, about 0.6, it flies in the atmosphere; about 1.2 is out in space).'],
  ['loading.cloudCover', 0, 1, 'Loading screen: how much of the planet the cloud layer covers (0 = clear, 1 = overcast).'],
  ['loading.cloudDrift', 0, 4, 'Loading screen: cloud layer speed relative to the planet spin (1 = clouds turn with the ground, above 1 they slide ahead of it).'],
  ['loading.finishTime', 0.1, 3, 'Loading screen: once the game is ready, seconds all three balls stay lit before the screen closes.'],
  ['loading.atmosphere', 0, 1, 'Loading screen: strength of the blue air around the planet, from thin (0) to thick (1).'],
  ['loading.atmosphereHeight', 0.1, 0.8, 'Loading screen: how high the blue air reaches above the ground, as a fraction of the planet radius.'],
  ['loading.citySize', 0.5, 3, 'Loading screen: size of cities, towns, villages, ports and mills as a multiplier of their audited sizes (docs/GAIA_MAP.md).'],
  ['loading.lunaSize', 1, 8, 'Loading screen: size of Luna in the sky: 1 is its true apparent size at the real Earth-Moon distance, higher is magnified.'],
  ['loading.backgroundDim', 0.2, 1, 'Loading screen: brightness of Luna and Ares in the horizon sky, so they sit behind Gaia. 1 is lit like Gaia; the space view always shows them at 1.'],
  ['loading.outlineWidth', 0, 4, 'Loading screen: ink outline width on cities, ships, planes and clouds, in pixels at 1280 wide; 0 turns outlines off.'],
  ['loading.planes', 0, 12, 'Loading screen: planes flying between cities, with contrails (rounded to whole planes; 0 hides them).'],
  ['loading.boats', 0, 20, 'Loading screen: boats on the sea (rounded to whole boats; 0 hides them).'],
  ['loading.satellites', 0, 8, 'Loading screen: satellites orbiting the planet (rounded to whole satellites; 0 hides them).'],
  ['loading.paintedMaps', 0, 1, 'Loading screen, destination view and level select: surfaces of Gaia, Ares and Luna. 1 shows the painted maps (src/render/planet-maps.js), 0 the older procedural surfaces (rounded to on or off).'],
  ['loading.ballPulse', 0.6, 4, 'Loading screen: seconds for the glow to run once across the three progress balls (lower is faster). Off under reduced motion.'],
  ['loading.ballBounce', 0, 10, 'Loading screen: how far each progress ball lifts while it glows, in CSS px (0 keeps them still).'],
  ['space.travelSeconds', 0.4, 8, 'Destination view: seconds the journey between Gaia and Luna takes, the camera riding behind the lobby vehicle and swinging round into the view of the planet as it arrives, in one continuous move; the long trips to and from Ares take 1.6 times as long.'],
  ['space.nebula', 0, 1, 'Destination view: brightness of the coloured nebula clouds behind the planets (0 hides them).'],
  ['space.distance', 0.6, 2, 'Destination view: how far the camera stands from the planet it shows, as a multiplier (higher shows more space around it).'],
  ['space.hopZoom', 0, 1.5, 'Destination view: on a hop (every trip between planets: owner, 2026-11-19), how far the camera pulls back on the way, as a fraction of its distance (0 flies straight in; much less than a view of all three planets).'],
  ['space.hopWait', 0, 3, 'Destination view: on a hop (every trip between planets, both ways: owner, 2026-11-19), how long the camera waits, once the lobby vehicle has flown off the left edge of the screen, before it starts to move.'],
  ['space.hopDelay', 0, 3, 'Destination view: on a hop, how long after the camera has zoomed in to the planet ahead the lobby vehicle starts to fly back in from the right edge of the screen. The hop runs in order: the vehicle flies off the left edge, the camera waits (space.hopWait), flies to the planet ahead, waits again (this) and the vehicle flies in (space.hopSlide).'],
  ['space.hopSlide', 0.3, 2, 'Destination view: on a hop, how long the lobby vehicle takes to fly in from the right edge of the screen to its parked spot, nose left, easing to rest.'],
  ['space.revolveSeconds', 30, 600, 'Destination view: seconds for one slow swing of the planets a few degrees around the sun and back (owner, 2026-11-17).'],
  ['menu.buttonScale', 0.7, 1.5, 'Main menu: size of the Solo, Party, Custom and Settings buttons as a multiplier.'],
  ['menu.stagger', 0, 0.3, 'Main menu: delay between each button dropping in, in seconds (0 brings them in together).'],
  ['menu.bob', 0, 8, 'Main menu: how far the big buttons bob up and down while idle, in CSS px (0 holds them still). Off under reduced motion.'],
  ['menu.tilt', 0, 8, 'Main menu: how far the buttons lean, alternating left and right, in degrees (0 keeps them straight).'],
  ['menu.shineSeconds', 0, 20, 'Main menu: seconds between shine sweeps across the Solo, Party and Custom buttons (0 turns the shine off). Off under reduced motion.'],
  ['menu.cardTint', 0, 1, 'Solo steps: how strongly each choice card is tinted with its own colour (0 is white, 1 is the full colour).'],
  ['lobby.zoom', 0.6, 1.6, 'Lobby vehicles: how big the helicopter, plane or rocket shows in its frame, as a multiplier (higher is closer).'],
  ['lobby.sway', 0, 25, 'Lobby vehicles: how far the vehicle turns back and forth as it flies, in degrees (0 holds it at one angle). Off under reduced motion.'],
  ['lobby.bob', 0, 0.6, 'Lobby vehicles: how far the vehicle rises and sinks, in ball diameters (0 holds it level). Off under reduced motion.'],
  ['lobbyLook.glow', 0, 2, 'Solo lobby look (owner, 2026-11-18: "make it look cool and color"): how strongly the pass glows in the destination colour (0 turns the glow off).'],
  ['lobbyLook.flipSeconds', 0, 1.5, 'Solo lobby look (owner, 2026-11-18: "make it look cool and color"): how long each letter of the destination code takes to flip into place on the pass (0 shows it at once).'],
  ['lobby.spinSeconds', 0, 2, 'Lobby vehicles: seconds for one turn of the helicopter rotor and the plane propellers (0 holds them still). Off under reduced motion.'],
  ['atlas.detail', 0, 2, 'Level select (atlas): strength of the fine strokes laid over the painted Gaia map in a region close-up, taken from the procedural map (0 shows the painted map alone). With `loading.paintedMaps` 0 the procedural close-up shows instead.'],
  ['atlas.flightSeconds', 0.3, 3, 'Level select (atlas): seconds the camera takes to fly between the world view and a region. Cut, not flown, under reduced motion.'],
  ['atlas.flightArc', 0, 0.6, 'Level select (atlas): how high the camera rises in the middle of a flight, as a fraction of the distance flown (0 flies straight).'],
  ['atlas.flags', 0, 2, 'Level select (atlas): size of the golf flags that mark the course sites of an open region, as a multiplier (0 hides them).'],
  ['atlas.stagger', 0, 0.3, 'Level select (atlas): seconds between one course flag and tag appearing and the next. Off under reduced motion.'],
  ['environment.aresWind', 0, 2, 'Ares courses: strength of the wind scenery: speed and opacity of the wind streaks and blown dust, and the rust haze (0 hides it). Visual only.'],
  ['environment.aresWindDensity', 0, 2, 'Ares courses: how many wind streaks and dust grains fill the air, as a multiplier of 1100 streaks and 2400 grains (plus 140 and 360 close around the camera). Visual only.'],
  ['environment.lunaDust', 0, 2, 'Luna courses: brightness of the floating dust motes (0 hides them). Visual only.'],
  ['environment.lunaDustDensity', 0, 2, 'Luna courses: how many dust motes and sun particles fill the air, as a multiplier of 2400 motes and 600 particles (plus 420 and 60 close around the camera). Visual only.'],
  ['environment.lunaSolar', 0, 2, 'Luna courses: strength of solar activity: the sun particles and the gold wash of each solar flare (0 hides them). Visual only.'],
  ['tornado.bands', 2, 16, 'Tornado (course element and power-up): ribbon bands spiralling round the funnel (rounded to whole bands).'],
  ['tornado.opacity', 0, 1, 'Tornado: opacity of the white ribbon funnel (0 hides it; the course tornado keeps its debris).'],
  ['tornado.twist', 0, 4, 'Tornado: turns each band makes round the funnel from the ground to the top (0 runs them straight up).'],
  ['tornado.spinSpeed', 0, 3, 'Tornado: how fast the bands turn round the funnel, in turns per second (0 holds them still).'],
  ['tornado.baseWidth', 0.2, 3, 'Tornado: width of the funnel at the ground, as a multiplier of its usual size.'],
  ['tornado.topWidth', 0.3, 2.5, 'Tornado: width of the funnel at the top, as a multiplier of its usual size (the course tornado is 0.6 of its reach there).'],
  ['tornado.streaks', 0, 1, 'Tornado: how far the bands break into wisps and streaks (0 draws smooth solid ribbons).'],
  ['tornado.sway', 0, 3, 'Tornado: how far the funnel snakes from side to side, as a multiplier of 6 world units at the top (0 holds it straight).'],
  ['tornado.ink', 0, 1, 'Tornado: strength of the dark comic ink line along the trailing edge of each band (0 leaves pure white ribbons).'],
  ['audio.master', 0, 1, 'Output level of all game sound before each player sets their own volume, as a gain (0 is silent). Was a fixed 0.7.'],
  ['audio.menu', 0, 2, 'Loudness of the menu hover and click sounds, as a multiplier (0 silences them).'],
  ['audio.turn', 0, 2, 'Loudness of the turn cues: the your-turn sting, the ready ring when the ball comes to rest and the warp between holes, as a multiplier.'],
  ['audio.stroke', 0, 2, 'Loudness of putts and wall bounces, as a multiplier.'],
  ['audio.cup', 0, 2, 'Loudness of the cup sounds: holing out and the time-out sink, as a multiplier.'],
  ['audio.celebration', 0, 2, 'Loudness of the hole-in-one fanfare and the event banner chime, as a multiplier.'],
  ['audio.powerup', 0, 2, 'Loudness of the power-up pickup sweep and every power-up accent (pu_*), as a multiplier.'],
  ['audio.hazard', 0, 2, 'Loudness of hazards: water splash, bounce pads, teleporters, lightning strikes and bumper hits and breaks, as a multiplier.'],
]);

/** Values the renderer used before they were parameterized. */
export const DEFAULT_DISPLAY = {
  ball: { visualScale: 1 },
  aim: { arrowMaxLength: 100, arrowShaftHalfWidth: 2.6, arrowHeadHalfWidth: 7, arrowHeadLength: 14, arrowOpacity: 0.92 },
  loading: { spinSpeed: 4, axisTilt: 12, horizonHeight: 0.48, cameraAltitude: 0.4, cloudCover: 0.6, cloudDrift: 1.4, finishTime: 0.8, atmosphere: 0.75, atmosphereHeight: 0.62, citySize: 1, lunaSize: 2, backgroundDim: 0.72, outlineWidth: 1.6, planes: 3, boats: 9, satellites: 2, paintedMaps: 1, ballPulse: 1.6, ballBounce: 3 },
  space: { travelSeconds: 4.5, nebula: 0.6, distance: 1, revolveSeconds: 180, hopZoom: 0.35, hopWait: 0.5, hopDelay: 0.5, hopSlide: 0.8 },
  menu: { buttonScale: 1, stagger: 0.07, bob: 2, tilt: 1.5, shineSeconds: 5, cardTint: 0.22 },
  lobby: { zoom: 1, sway: 4, bob: 0.08, spinSeconds: 0.4 },
  lobbyLook: { glow: 1, flipSeconds: 0.5 },
  atlas: { detail: 0.8, flightSeconds: 1.15, flightArc: 0.15, flags: 1, stagger: 0.07 },
  environment: { aresWind: 1, aresWindDensity: 1, lunaDust: 1, lunaDustDensity: 1, lunaSolar: 1 },
  tornado: { bands: 5, opacity: 0.85, twist: 1.1, spinSpeed: 0.5, baseWidth: 1, topWidth: 1.2, streaks: 0.5, sway: 1, ink: 0.25 },
  audio: { master: 0.7, menu: 1, turn: 1, stroke: 1, cup: 1, celebration: 1, powerup: 1, hazard: 1 },
};

const read = (obj, path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);

/** Dotted paths of every object and leaf in the shape, so unknown keys can be named. */
const KNOWN_PATHS = new Set(DISPLAY_FIELDS.flatMap(([path]) => path.split('.').map((_, i, parts) => parts.slice(0, i + 1).join('.'))));

const GROUP_PATHS = new Set(DISPLAY_FIELDS.flatMap(([path]) => path.split('.').slice(0, -1).map((_, i, parts) => parts.slice(0, i + 1).join('.'))));

/** Shape problems in a (partial) display: unknown keys, and a group such as `aim` that is not an object. */
function shapeProblems(value, prefix = '') {
  if (!isObj(value)) return [];
  return Object.keys(value).flatMap(k => {
    const path = prefix + k;
    if (!KNOWN_PATHS.has(path)) return ['unknown field ' + path];
    if (GROUP_PATHS.has(path)) return isObj(value[k]) ? shapeProblems(value[k], path + '.') : [path + ' must be an object'];
    return [];
  });
}

/** Returns a list of problems (empty when valid). Missing and unknown fields are errors. */
export function displayProblems(display) {
  const problems = shapeProblems(display);
  for (const [path, min, max] of DISPLAY_FIELDS) {
    const v = read(display, path);
    if (typeof v !== 'number' || !Number.isFinite(v)) problems.push(path + ' must be a finite number');
    else if (v < min || v > max) problems.push(path + ' must be within [' + min + ', ' + max + '], got ' + v);
  }
  if (!problems.length && display.aim.arrowShaftHalfWidth > display.aim.arrowHeadHalfWidth) problems.push('aim.arrowShaftHalfWidth must not exceed aim.arrowHeadHalfWidth');
  return problems;
}

/** Throws with every problem listed. */
export function validateDisplay(display) {
  const problems = displayProblems(display);
  if (problems.length) throw new Error('Invalid display: ' + problems.join('; '));
  return display;
}

const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
function merge(base, over) {
  const out = {};
  for (const k of Object.keys(base)) out[k] = isObj(base[k]) ? merge(base[k], isObj(over?.[k]) ? over[k] : {}) : (over && k in over ? over[k] : base[k]);
  return out;
}
function deepFreeze(o) { for (const v of Object.values(o)) if (isObj(v)) deepFreeze(v); return Object.freeze(o); }

/** Builds a validated, frozen display from defaults plus partial overrides. Unknown override keys throw instead of being ignored. */
export function createDisplay(overrides = {}) {
  const shape = shapeProblems(overrides);
  if (shape.length) throw new Error('Invalid display: ' + shape.join('; '));
  return deepFreeze(validateDisplay(merge(DEFAULT_DISPLAY, overrides)));
}

export const DISPLAY = createDisplay();
