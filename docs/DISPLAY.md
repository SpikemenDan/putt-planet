# Presentation settings

Sizes and looks that change what a player sees live in `src/shared/display.js` (`DISPLAY`, frozen, validated at load). Nothing here is read by the simulation, so a client may override these without desyncing a room or invalidating recorded difficulty. Anything that changes how the ball moves belongs in `TUNING` (docs/TUNING.md) instead. `createDisplay(overrides)` builds a validated variant; invalid values and unknown keys (typos) throw and are never partially applied.

Consumers: `createAimGuide(THREE, display)` (arrow width, head, opacity, length fallback), `createInputAdapter({ display })` (the arrow length reported by `frameAim`) and `createGameRenderer({ display })` (ball scale). The `loading` group is read by the planet behind the main menu and loading screen (`src/ui/Loading.jsx`, `src/render/planet-scene.js`); `mountUi(root, { display })` passes the live object, and the dev panel's "Loading screen preview" button (top left) shows that screen without a room. The `menu` group is read by the main menu (`src/ui/Landing.jsx`, VIS-M2), which copies it onto CSS variables, every frame while a live display object is in use. The `lobby` group is read every frame by the 3D lobby vehicles (`src/render/lobby-flight.js in the planet sky`, shown by `src/ui/LobbyVehicle.jsx`): the Solo helicopter, and the party's plane (Gaia) or rocket (Ares and Luna). The `environment` group (VIS-E #166) is read every frame by the course renderer's world atmosphere (`src/render/atmosphere.js`): Ares wind, and Luna dust and solar activity, drawn on courses whose world (`courseWorld`, `src/shared/worlds.js`) is Ares or Luna. That scenery is visual only: no physics, power-up or room state reads it. The gameplay weather is separate: the Precipitation power-up is Rain or Snow on Gaia (by the map's climate), a Dust Storm on Ares and the Solar Wind on Luna, with the same slippery effect, and Lightning is a Solar Bolt on Luna (`src/gameplay/world-weather.js`). No Ares or Luna course ships yet, so `npm run dev` with `?world` previews the scenery on any course: the world buttons in the top-left box switch it live, while gravity still waits for the putt restart. The `tornado` group is read every frame by the ribbon funnel (`src/render/tornado-funnel.js`) that the course `tornado` element (`src/render/course-scene.js`, updated in `src/render/renderer.js`) and the Tornado power-up (`src/render/global-hazards.js`) both draw: a white, streaky funnel of bands spiralling up, wider at the top. It is visual only: the tornado's pull, lift and reach come from TUNING and the course data. The `audio` group (A1 #442) is read by the audio adapter (`createAudioAdapter({ display })`, `src/audio/adapter.js`) on every sound: each cue's family level (`AUDIO_GROUPS`) multiplies its volume, and `audio.master` times the player's saved volume sets the output gain. It is local to each player and never sent to a room. The dev build's "Sound board" (bottom left) plays every cue at its in-game volume so each family can be balanced by ear. Each defaults to `DISPLAY`; the aim guide reads its display on every frame, so a live display object takes effect immediately.

`aim.arrowMaxLength` here is the only arrow length. The unused TUNING copy (300) was removed in DX1.

Units: world units (ball radius 5) and multipliers. Opacity is 0..1. The shaft half-width must not exceed the head half-width.

| Field | Default | Allowed range | Effect |
| --- | --- | --- | --- |
| `ball.visualScale` | 1 | 0.25 to 4 | Multiplier on the drawn ball size. Visual only: collision and cup fit use TUNING `ball.radius`. |
| `aim.arrowMaxLength` | 100 | 1 to 2000 | World-unit length of the aim arrow at full power (no minimum). |
| `aim.arrowShaftHalfWidth` | 2.6 | 0.1 to 50 | Half the width of the aim arrow shaft. |
| `aim.arrowHeadHalfWidth` | 7 | 0.1 to 100 | Half the width of the aim arrow head. |
| `aim.arrowHeadLength` | 14 | 1 to 200 | Length of the aim arrow head (capped at half the arrow so short arrows stay readable). |
| `aim.arrowOpacity` | 0.92 | 0.05 to 1 | Opacity of the aim arrow. |
| `loading.spinSpeed` | 4 | 0 to 60 | Loading screen: planet rotation speed in degrees/s (0 holds it still). Ignored under reduced motion. |
| `loading.axisTilt` | 12 | -60 to 60 | Loading screen: tilt of the planet axis in degrees, so the poles lean up or down. |
| `loading.horizonHeight` | 0.48 | 0.3 to 0.9 | Loading screen: top of the planet as a fraction of the screen height from the top (higher = lower planet). |
| `loading.cameraAltitude` | 0.4 | 0.15 to 1.5 | Loading screen: camera height above the ground as a fraction of the planet radius. Below about 0.6 (the top of the air) it flies in the atmosphere, above the clouds and planes; about 1.2 is out in space. |
| `loading.cloudCover` | 0.6 | 0 to 1 | Loading screen: how much of the planet the cloud layer covers (0 = clear, 1 = overcast). |
| `loading.cloudDrift` | 1.4 | 0 to 4 | Loading screen: cloud speed relative to the planet spin (1 = with the ground; higher slides ahead of it). |
| `loading.finishTime` | 0.8 | 0.1 to 3 | Loading screen: once the game is ready, seconds all three balls stay lit before the screen closes. |
| `loading.atmosphere` | 0.75 | 0 to 1 | Loading screen: strength of the blue air around the planet. |
| `loading.atmosphereHeight` | 0.62 | 0.1 to 0.8 | Loading screen: how high the blue air reaches above the ground, fraction of the planet radius. |
| `loading.citySize` | 1 | 0.5 to 3 | Loading screen: size of cities, towns, villages, ports and mills, as a multiplier of their audited sizes (docs/GAIA_MAP.md). |
| `loading.lunaSize` | 2 | 1 to 8 | Loading screen: Luna's size in the sky; 1 is its true apparent size at the real Earth-Moon distance. |
| `loading.backgroundDim` | 0.72 | 0.2 to 1 | Loading screen: brightness of Luna and Ares in the horizon sky, so they sit behind Gaia; the space view always shows them at full brightness. |
| `loading.outlineWidth` | 1.6 | 0 to 4 | Loading screen: ink outline width on cities, ships, planes and clouds, px at 1280 wide; 0 is off. |
| `loading.planes` | 3 | 0 to 12 | Loading screen: planes flying between cities with contrails (whole planes; 0 hides them). |
| `loading.boats` | 9 | 0 to 20 | Loading screen: boats on the sea (whole boats; 0 hides them). |
| `loading.satellites` | 2 | 0 to 8 | Loading screen: satellites orbiting the planet (whole satellites; 0 hides them). |
| `loading.paintedMaps` | 1 | 0 to 1 | Loading screen, destination view and level select (atlas): 1 shows the owner's painted surface maps of Gaia, Ares and Luna (`src/render/planet-maps.js`), 0 the older procedural surfaces (rounded to on or off). Until a map has loaded, or on a page opened from file://, the procedural surface shows. |
| `loading.ballPulse` | 1.6 | 0.6 to 4 | Loading screen: seconds for the glow to run once across the three progress balls. Off under reduced motion. |
| `loading.ballBounce` | 3 | 0 to 10 | Loading screen: CSS px each progress ball lifts while it glows (0 keeps them still). |
| `space.travelSeconds` | 4.5 | 0.4 to 8 | Destination view: seconds the journey between Gaia and Luna takes, the camera riding behind the lobby vehicle and swinging round into the view of the planet as it arrives, in one continuous move; the long trips to and from Ares take 1.6 times as long. |
| `space.nebula` | 0.6 | 0 to 1 | Destination view: brightness of the nebula clouds behind the planets (0 hides them). |
| `space.distance` | 1 | 0.6 to 2 | Destination view: camera distance from the planet it shows, multiplier. |
| `space.hopZoom` | 0.35 | 0 to 1.5 | Destination view: on a hop (every trip between planets: owner, 2026-11-19), how far the camera pulls back on the way, as a fraction of its distance (0 flies straight in; much less than a view of all three planets). |
| `space.hopWait` | 0.5 | 0 to 3 | Destination view: on a hop (every trip between planets, both ways: owner, 2026-11-19), how long the camera waits, once the lobby vehicle has flown off the left edge of the screen, before it starts to move. |
| `space.hopDelay` | 0.5 | 0 to 3 | Destination view: on a hop, how long after the camera has zoomed in to the planet ahead the lobby vehicle starts to fly back in from the right edge of the screen. The hop runs in order: the vehicle flies off the left edge, the camera waits (space.hopWait), flies to the planet ahead, waits again (this) and the vehicle flies in (space.hopSlide). |
| `space.hopSlide` | 0.8 | 0.3 to 2 | Destination view: on a hop, how long the lobby vehicle takes to fly in from the right edge of the screen to its parked spot, nose left, easing to rest. |
| `space.revolveSeconds` | 180 | 30 to 600 | Destination view: seconds for one slow swing of Gaia and Ares a few degrees around the sun and back. |
| `menu.buttonScale` | 1 | 0.7 to 1.5 | Main menu: size of the Solo, Party, Custom and Settings buttons, multiplier. |
| `menu.stagger` | 0.07 | 0 to 0.3 | Main menu: seconds between each button dropping in (0 brings them in together). |
| `menu.bob` | 2 | 0 to 8 | Main menu: idle bob of the big buttons, CSS px (0 holds them still; off under reduced motion). |
| `menu.tilt` | 1.5 | 0 to 8 | Main menu: alternating lean of the buttons, degrees (0 keeps them straight). |
| `menu.shineSeconds` | 5 | 0 to 20 | Main menu: seconds between shine sweeps across the Solo, Party and Custom buttons (0 is off). Off under reduced motion. |
| `menu.cardTint` | 0.22 | 0 to 1 | Solo steps: how strongly each choice card is tinted with its own colour (0 white, 1 full colour). |
| `lobby.zoom` | 1 | 0.6 to 1.6 | Lobby vehicles: how big the helicopter, plane or rocket shows in its frame, multiplier (higher is closer). |
| `lobby.sway` | 4 | 0 to 25 | Lobby vehicles: how far the vehicle turns back and forth, degrees (0 holds it at one angle; off under reduced motion). |
| `lobby.bob` | 0.08 | 0 to 0.6 | Lobby vehicles: how far the vehicle rises and sinks, ball diameters (0 holds it level; off under reduced motion). |
| `lobby.spinSeconds` | 0.4 | 0 to 2 | Lobby vehicles: one turn of the helicopter rotor and plane propellers, seconds (0 holds them still; off under reduced motion). |
| `lobbyLook.glow` | 1 | 0 to 2 | Solo lobby look (owner, 2026-11-18: "make it look cool and color"): how strongly the pass glows in the destination colour (0 turns the glow off). Units: multiplier. Off under reduced motion. |
| `lobbyLook.flipSeconds` | 0.5 | 0 to 1.5 | Solo lobby look (owner, 2026-11-18: "make it look cool and color"): how long each letter of the destination code takes to flip into place on the pass (0 shows it at once). Units: seconds. Off under reduced motion. |
| `atlas.detail` | 0.8 | 0 to 2 | Level select (atlas): strength of the fine procedural relief laid over the painted Gaia map in region close-ups, multiplier (0 shows the painting alone). |
| `atlas.flightSeconds` | 1.15 | 0.3 to 3 | Level select: seconds the camera takes to fly between the world view and a region. |
| `atlas.flightArc` | 0.15 | 0 to 0.6 | Level select: how high the camera arcs in the middle of a flight, as a fraction of the distance flown (0 flies straight). |
| `atlas.flags` | 1 | 0 to 2 | Level select: size of the flag standing on each course site of the open region, multiplier (0 hides them). |
| `atlas.stagger` | 0.07 | 0 to 0.3 | Level select: seconds between one flag, region caption or course tag popping in and the next. |
| `environment.aresWind` | 1 | 0 to 2 | Ares courses: wind scenery strength, multiplier: speed and opacity of the wind streaks and blown dust, and the rust haze (0 hides it). |
| `environment.aresWindDensity` | 1 | 0 to 2 | Ares courses: wind streaks and dust grains, multiplier of 1100 streaks and 2400 grains (plus 140 and 360 close around the camera). |
| `environment.lunaDust` | 1 | 0 to 2 | Luna courses: brightness of the floating dust motes, multiplier (0 hides them). |
| `environment.lunaDustDensity` | 1 | 0 to 2 | Luna courses: dust motes and sun particles, multiplier of 2400 motes and 600 particles (plus 420 and 60 close around the camera). |
| `environment.lunaSolar` | 1 | 0 to 2 | Luna courses: solar activity strength, multiplier: the sun particles and the gold wash of each solar flare (0 hides them). |
| `tornado.bands` | 5 | 2 to 16 | Tornado (course element and power-up): ribbon bands spiralling round the funnel (whole bands). |
| `tornado.opacity` | 0.85 | 0 to 1 | Tornado: opacity of the white ribbon funnel (0 hides it; the course tornado keeps its debris). |
| `tornado.twist` | 1.1 | 0 to 4 | Tornado: turns each band makes round the funnel from the ground to the top (0 runs them straight up). |
| `tornado.spinSpeed` | 0.5 | 0 to 3 | Tornado: turns per second of the bands round the funnel (0 holds them still). |
| `tornado.baseWidth` | 1 | 0.2 to 3 | Tornado: funnel width at the ground, multiplier of its usual size (course 10, power-up 7 world units). |
| `tornado.topWidth` | 1.2 | 0.3 to 2.5 | Tornado: funnel width at the top, multiplier of its usual size (course 0.6 of its reach, power-up 45 world units). |
| `tornado.streaks` | 0.5 | 0 to 1 | Tornado: how far the bands break into wisps and streaks (0 draws smooth solid ribbons). |
| `tornado.sway` | 1 | 0 to 3 | Tornado: how far the funnel snakes from side to side, multiplier of 6 world units at the top (0 holds it straight). |
| `tornado.ink` | 0.25 | 0 to 1 | Tornado: dark comic ink line along the trailing edge of each band (0 leaves pure white ribbons). |
| `audio.master` | 0.7 | 0 to 1 | Output level of all game sound, as a gain, before each player's own volume (Settings) multiplies it. Was a fixed 0.7. |
| `audio.menu` | 1 | 0 to 2 | Menu hover and click, loudness multiplier (0 silences them). |
| `audio.turn` | 1 | 0 to 2 | Your-turn sting, ready ring and the warp between holes, loudness multiplier. |
| `audio.stroke` | 1 | 0 to 2 | Putts and wall bounces, loudness multiplier. |
| `audio.cup` | 1 | 0 to 2 | Holing out and the time-out sink, loudness multiplier. |
| `audio.celebration` | 1 | 0 to 2 | Hole-in-one fanfare and the event banner chime, loudness multiplier. |
| `audio.powerup` | 1 | 0 to 2 | Power-up pickup sweep and every power-up accent (M1e, weather, deployable placement), loudness multiplier. |
| `audio.hazard` | 1 | 0 to 2 | Water splash, bounce pads, teleporters, lightning and bumper hits and breaks, loudness multiplier. |

## Development tuning panel

`npm run dev` shows a "Tuning" button (bottom right). Its display section lists every field above as a slider with its unit, range and default, plus per-field Reset, Reset all, Export and Import. Code is in `src/devtools/`; it is only included when vite's `import.meta.env.DEV` is true, so production builds contain none of it.

- Overrides are temporary: they live in this browser tab's `sessionStorage`, a **TEMP OVERRIDES** badge shows while any are active, and they never change `DEFAULT_DISPLAY`. To ship a value, edit the default in `src/shared/display.js` and the table above, then rerun the checks.
- Export gives `{"version": 1, "display": {...}}` containing only non-default values. Import validates the whole document (unknown keys, out-of-range values, shaft wider than head) and applies nothing if any part is invalid.
- Every field here is presentation-only, so every change applies live and nothing needs a restart or reset. The panel does not let you edit `TUNING` (physics, dimensions, shot mapping, session rules): changing those live would desync a match and invalidate difficulty evidence, so they are deliberately out of scope. It lists them read-only instead (see below).
- `window.__ppTuner` is available in dev for browser checks.

### Traceability

Each row in the panel shows the setting's units, range, default, that it applies live, and the source files that read it. A "Differences from shipped defaults" list at the top shows each active override as `default → current`, and the **TEMP OVERRIDES** badge stays on until you reset. Reset (per field or all), validated Export and the existing validated Import are unchanged. A collapsed "Simulation settings (TUNING), read-only" section lists every `TUNING` value with its units, the reload requirement and its readers.

The "read by" lists are derived from the source, never hand-kept: `src/shared/config-meta.js` follows `DISPLAY.a.b`, aliases such as `const a = display.aim`, destructuring and group-wide uses. The same data is available outside the browser:

```sh
npm run config:report                      # DISPLAY and TUNING: defaults, ranges, units, restart rule, readers
npm run config:report -- display --overrides exported-overrides.json   # validate an export and show how it differs
```

Units and the restart rule are the only things written by hand (`config-meta.js`); `tests/config-meta.test.cjs` fails if a setting has none, if a setting is read by nothing (DX1 removed the last two: the superseded `TUNING.aim.arrowMaxLength`, whose 300 never reached the screen because the arrow reads `DISPLAY.aim.arrowMaxLength`, and the legacy `surfaceDragMultiplier` group), or if the derivation stops following a supported pattern. `tests/config-reach.test.cjs` checks that every DISPLAY setting changes its real consumers and that representative TUNING settings reach the simulation, input and effects code.

The Ares and Luna atmosphere (VIS-E #166) at the `environment.*` defaults above was tried in the local `?world` preview and approved by the owner on 2026-11-13 ("Looks good"). The Dust Storm (Ares), Snow (Frost Hollow) and Solar Wind (Luna) power-up looks were approved the same day. The Luna Solar Bolt was approved from a mockup of its colours and shape the same day; a live two-player check remains.

The atlas and level select look (painted Gaia map, course flags, arced flights, region title card, card animations) at the `atlas.*` defaults above was tried in the local preview and approved by the owner on 2026-11-26 ("Looks good").

The ribbon tornado look at the `tornado.*` defaults above (2026-12-05, from an owner reference picture of a white streaky funnel) was accepted by the owner in the local preview on 2026-12-19.

The traceability view (units, live notes, readers, the differences list and the read-only simulation section) was tried in the local preview and approved by the owner on 2026-11-03.

History: the first defaults (length 180, widths 1.3/3.6, head 8) were the pre-panel look. The owner found that arrow too narrow and far too long, so the defaults became length 100 and widths 2.6/7, head 14 (tried in the tuning panel and approved by the owner on 2026-11-02).
