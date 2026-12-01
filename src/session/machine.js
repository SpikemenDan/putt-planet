import { setup, assign, createActor } from 'xstate';
import { sessionDomain, sessionValue, sessionNode } from './recovery.js';
import { createInitialSessionState, GameModes, lobbyWinner, resolveVote, resolveVoteDetailed, SessionCommands } from '../shared/session.js';
import { STARTER_COURSE_INDICES, MAX_PLAYERS, MAX_PLAYER_NAME_LENGTH, VOTING_COUNTDOWN_SECONDS, LAUNCH_COUNTDOWN_MS, LAUNCH_LANDING_MS } from '../shared/constants.js';
import { PLAYER_COLOR_COUNT, isColorIndex } from '../shared/colors.js';
import { calculateTimeoutScore, calculateMissedHoleScore } from '../shared/scoring.js';
import { DEFAULT_RULES, holeLimitSeconds, seriesMaps, validateRules } from '../shared/rules.js';
import { createCourseDocument, validateCourseDocument } from '../courses/document.js';
import { createPongSession } from './pong.js';
import { isWorldId, WORLD_IDS } from '../shared/worlds.js';

export const SessionEvents = Object.freeze({ ...SessionCommands, UPDATE_STROKES: 'UPDATE_STROKES', REPORT_SCORE: 'REPORT_SCORE', PRACTICE_STEP: 'PRACTICE_STEP', PRACTICE_MAPS: 'PRACTICE_MAPS' });
const eventTypes = new Set(Object.values(SessionEvents));
// launch and landing: a party's Start countdown and the flight to the voted planet (src/shared/constants.js, owner 2026-11-19).
export const SESSION_TIMING = Object.freeze({ start: 2500, minimumPlay: 1500, fallback: 4000, replay: 2200, launch: LAUNCH_COUNTDOWN_MS, landing: LAUNCH_LANDING_MS });
const modes = Object.values(GameModes);
const own = (object, key) => typeof key === 'string' && Object.hasOwn(object, key);
const practice = c => [GameModes.PRACTICE, GameModes.PUTT_PRACTICE].includes(c.mode);
const replay = c => c.mode === GameModes.PUTT_PRACTICE;
const ids = c => Object.keys(c.players).filter(id => c.players[id].connected);
const validCount = n => Number.isSafeInteger(n) && n >= 0;
const validIdentity = e => typeof e.playerId === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(e.playerId);
const validName = n => typeof n === 'string' && n.trim().length > 0 && n.length <= MAX_PLAYER_NAME_LENGTH;
const validToken = t => typeof t === 'string' && /^[a-zA-Z0-9_-]{8,128}$/.test(t);
const maxSafeTotal = BigInt(Number.MAX_SAFE_INTEGER);

/** Lifecycle actor. Transport adapters must bind playerId to authenticated senders. */
export function createRoomSession({ hostId, controllerId = hostId, hostName = 'Host', hostColor, hostToken, serverOwned = false, durable = false, restore = null, isReserved = () => false, clock, courses = createCourseDocument().courses, random = null, rules = DEFAULT_RULES } = {}) {
  // Custom rules (VIS-U #168) are fixed for the room's lifetime; a restored room keeps its own (checkpoints saved before VIS-U have none: standard).
  const roomRules = restore !== null
    ? (restore.context?.rules === undefined ? { ...DEFAULT_RULES, powerups: restore.context?.powerups !== false } : validateRules(restore.context.rules))
    : validateRules(rules);
  const initialControllerId = (serverOwned ? controllerId : hostId) ?? (restore ? Object.keys(restore.context?.players ?? {})[0] : undefined);
  if (!validIdentity({ playerId: initialControllerId }) || !validName(hostName)) throw new Error('Valid room controller identity and name required');
  if (typeof isReserved !== 'function') throw new Error('A reservation lookup is required');
  if (!clock || !['now', 'setTimeout', 'clearTimeout'].every(key => typeof clock[key] === 'function')) throw new Error('An explicit now/setTimeout/clearTimeout clock is required');
  if ((durable || restore !== null) && !serverOwned) throw new Error('Durable recovery requires server ownership');
  if (restore !== null && !durable) throw new Error('Restore requires externally driven durable deadlines');
  // The launch countdown has ended: the lobby vote is final while everyone flies to the winning planet.
  const votesLocked = c => !!c.launchAt && clock.now() >= c.launchAt;
  const timed = (name, transition, on = {}) => durable
    ? { on: { ...on, [`SERVER_TIMER_${name}`]: transition } }
    : { after: { [name]: transition }, on };
  const courseData = structuredClone(courses);
  const checked = validateCourseDocument({ schemaVersion: 1, courses: courseData });
  if (!checked.valid) throw new Error(`Invalid session courses: ${checked.errors.join('; ')}`);
  const active = c => c.roster.filter(id => own(c.players, id) && (c.players[id].connected || (serverOwned && isReserved(id))));
  const allDone = c => active(c).length > 0 && active(c).every(id => c.players[id].done);
  const controller = c => serverOwned ? c.controllerId : c.hostId;
  const rule = c => courseData[c.mapIndex].putts[c.puttIndex];
  const host = (c, e) => e.playerId === controller(c) && c.players[controller(c)]?.connected === true;
  const member = (c, e) => own(c.players, e.playerId) && c.players[e.playerId].connected;
  const participant = (c, e) => member(c, e) && c.roster.includes(e.playerId);
  const validVote = (c, e) => member(c, e) && STARTER_COURSE_INDICES.includes(e.mapIndex);
  const hasVotes = c => ids(c).some(id => Number.isInteger(c.votes[id]));
  const everyoneVoted = c => ids(c).length > 0 && ids(c).every(id => Number.isInteger(c.votes[id]));
  const timeoutScore = (c, p) => Math.max(p.strokes, calculateTimeoutScore(p.strokes, rule(c).par, rule(c).penalty));
  // A missed hole (owner, 2026-11-29, #444/#445): par + the hole's timeout penalty + the room's missed-hole penalty,
  // never less than the strokes already taken on it. Every missed path (closed while away, rejoin after the hole
  // closed, late arrival, earlier maps of a tournament) scores through here.
  const missedEntry = (c, mapIndex, puttIndex, strokes = 0) => {
    const { par, penalty } = courseData[mapIndex].putts[puttIndex];
    return { score: calculateMissedHoleScore(par, penalty, c.rules.missedHolePenalty, strokes), timedOut: true, par, penalty, missed: true };
  };
  const missedScore = (c, strokes = 0) => missedEntry(c, c.mapIndex, c.puttIndex, strokes).score;
  // Standings for a player who was never scored on this series' completed maps: every hole of each one is missed.
  const missedMapsTotal = (c, name) => {
    let total = 0, par = 0;
    for (const mapIndex of c.completedMaps) {
      courseData[mapIndex].putts.forEach((_, k) => { const entry = missedEntry(c, mapIndex, k); total += entry.score; par += entry.par; });
    }
    return { name, total, par, wins: 0 };
  };
  const withMissedMaps = (c, roster) => {
    if (c.completedMaps.length === 0) return c.totals;
    const totals = { ...c.totals };
    for (const id of roster) if (!own(totals, id) && own(c.players, id)) totals[id] = missedMapsTotal(c, c.players[id].name);
    return totals;
  };
  // A player entering a hole already under way: earlier holes of this map they have no score for are missed; the open
  // hole is theirs to play with the time left on the shared clock, or missed too once its timer has run out.
  const enterLate = (c, player) => {
    const scores = [...player.scores];
    for (let k = scores.length; k < c.puttIndex; k++) scores.push(missedEntry(c, c.mapIndex, k));
    return {
      ...player, scores, strokes: 0,
      ...(isHoleTimerExpired(c)
        ? { done: true, timedOut: true, missed: true, score: missedScore(c) }
        : { done: false, timedOut: false, missed: false, score: null }),
    };
  };
  const isHoleTimerExpired = c => Number.isFinite(c.roundStartTime) && c.roundLimitSeconds > 0 && clock.now() >= c.roundStartTime + c.roundLimitSeconds * 1000;
  const scoreTotal = (c, id) => BigInt(c.totals[id]?.total ?? 0)
    + c.players[id].scores.reduce((total, entry) => total + BigInt(entry?.score ?? 0), 0n);
  const remainingScoreCapacity = (c, id) => Number(maxSafeTotal - scoreTotal(c, id));
  const scoreFitsTotal = (c, id, score) => BigInt(score) <= maxSafeTotal - scoreTotal(c, id);
  // A tournament player who dropped out stays on the next map's roster (owner, 2026-11-29, #445), so every hole they
  // miss while away scores as missed and they can rejoin into play. Server rooms remove a player whose seat expired.
  const newMapRoster = c => [...new Set([
    ...(serverOwned ? c.roster.filter(id => isReserved(id)) : []),
    ...ids(c),
    ...c.roster.filter(id => own(c.players, id) && own(c.totals, id)),
  ])];
  const fresh = (id, name, color, token) => ({ id, name, color, ...(token ? { token } : {}), connected: true, strokes: 0, done: false, timedOut: false, missed: false, score: null, scores: [] });
  // Colours held by other players: connected, reserved (server seats), or on the current roster. A disconnected
  // player's colour stays reserved while they can still return; long-gone history does not block the palette.
  const heldColors = (c, exceptId) => new Set(Object.entries(c.players)
    .filter(([id, p]) => id !== exceptId && (p.connected || c.roster.includes(id) || (serverOwned && isReserved(id))))
    .map(([, p]) => p.color));
  // The wanted colour when it is valid and free, otherwise the lowest free palette index.
  const pickColor = (c, id, wanted) => {
    const held = heldColors(c, id);
    if (isColorIndex(wanted) && !held.has(wanted)) return wanted;
    for (let i = 0; i < PLAYER_COLOR_COUNT; i++) if (!held.has(i)) return i;
    return 0;
  };
  const resetPlayers = (c, clearScores) => Object.fromEntries(Object.entries(c.players).map(([id, p]) => [id, { ...p, strokes: 0, done: false, timedOut: false, missed: false, score: null, scores: clearScores ? [] : p.scores }]));
  const round = (c, mapIndex, puttIndex, newMap) => {
    const nextRound = {
      mapIndex, puttIndex, roundNumber: c.roundNumber + 1,
      roundLimitSeconds: holeLimitSeconds(c.rules, courseData[mapIndex].putts[puttIndex].limitSeconds),
      roundStartTime: clock.now() + (replay(c) ? 0 : SESSION_TIMING.start),
      roster: newMap ? newMapRoster(c) : c.roster,
      players: resetPlayers(c, newMap), votes: {}, votingDeadline: 0,
    };
    // Someone who joined between maps of a tournament starts with every hole of the earlier maps missed (#445).
    if (newMap) nextRound.totals = withMissedMaps(c, nextRound.roster);
    if (c.mode === GameModes.PONG) {
      const roster = newMap ? newMapRoster(c) : c.roster;
      const homeId = roster[0] || controller(c);
      const awayId = roster[1] || (roster[0] === controller(c) ? 'opponent' : controller(c));
      const homePlayer = { id: homeId, name: c.players[homeId]?.name || 'Home', color: c.players[homeId]?.color };
      const awayPlayer = { id: awayId, name: c.players[awayId]?.name || 'Away', color: c.players[awayId]?.color };
      const pongSession = createPongSession({ homePlayer, awayPlayer, rackSize: 10 });
      nextRound.pong = pongSession.getSnapshot();
    }
    return nextRound;
  };
  const recordPutt = c => replay(c) ? {} : { players: Object.fromEntries(Object.entries(c.players).map(([id, p]) => [id, {
    ...p, scores: c.roster.includes(id) ? [
      ...p.scores,
      (p.done || p.connected || (serverOwned && isReserved(id)))
        ? { score: p.score ?? timeoutScore(c, p), timedOut: p.timedOut || !p.done, par: rule(c).par, penalty: rule(c).penalty, ...(p.missed ? { missed: true } : {}) }
        : missedEntry(c, c.mapIndex, c.puttIndex, p.strokes)
    ] : p.scores,
  }])) };
  const finishMap = c => {
    const rosterIds = c.roster.filter(id => own(c.players, id));
    const scores = Object.fromEntries(rosterIds.map(id => [id, c.players[id].scores.reduce((sum, p) => sum + (p?.score ?? 0), 0)]));
    // Par of the putts a player actually completed or was rostered for, so standings are strokes minus par.
    const pars = Object.fromEntries(rosterIds.map(id => [id, c.players[id].scores.reduce((sum, p) => sum + (p?.par ?? 0), 0)]));
    const best = Math.min(...Object.keys(scores).map(id => scores[id] - pars[id]));
    let winners = Object.keys(scores).filter(id => scores[id] - pars[id] === best);
    if (c.mode === GameModes.PONG && c.pong?.winner) {
      winners = [c.pong.winner];
    }
    let totals = { ...c.totals };
    for (const [id, score] of Object.entries(scores)) {
      const previous = own(totals, id) ? totals[id] : undefined;
      totals = { ...totals, [id]: { name: c.players[id].name, total: (previous?.total ?? 0) + score, par: (previous?.par ?? 0) + pars[id], wins: (previous?.wins ?? 0) + Number(winners.includes(id)) } };
    }
    return { totals, completedMaps: [...c.completedMaps, c.mapIndex], last: { mapIndex: c.mapIndex, scores, pars, winners } };
  };
  const scoreEvent = (c, e) => participant(c, e) && e.roundNumber === c.roundNumber && e.puttIndex === c.puttIndex
    && clock.now() >= c.roundStartTime && !c.players[e.playerId].done && !c.players[e.playerId].missed && validCount(e.strokes)
    && e.strokes >= c.players[e.playerId].strokes && (e.timedOut === undefined || typeof e.timedOut === 'boolean')
    && scoreFitsTotal(c, e.playerId, e.timedOut === true ? timeoutScore(c, { strokes: e.strokes }) : e.strokes)
    && (!e.timedOut || (!replay(c) && clock.now() >= c.roundStartTime + c.roundLimitSeconds * 1000));
  const clearSeries = c => ({ votes: {}, votingDeadline: 0, tie: null, totals: {}, completedMaps: [], last: null, roster: [], players: resetPlayers(c, true) });

  const machine = setup({
    delays: {
      votingRemaining: ({ context: c }) => Math.max(0, c.votingDeadline - clock.now()),
      startRemaining: ({ context: c }) => Math.max(0, c.roundStartTime - clock.now()),
      minimumPlay: ({ context: c }) => Math.max(0, c.roundStartTime + SESSION_TIMING.minimumPlay - clock.now()),
      fallbackRemaining: ({ context: c }) => Math.max(0, c.roundStartTime + c.roundLimitSeconds * 1000 + SESSION_TIMING.fallback - clock.now()),
      replay: SESSION_TIMING.replay,
    },
    guards: {
      host: ({ context: c, event: e }) => host(c, e),
      canJoin: ({ context: c, event: e }) => {
        if (!validIdentity(e) || !validName(e.name)) return false;
        if (e.token !== undefined && !validToken(e.token)) return false;
        if (own(c.players, e.playerId)) {
          const existing = c.players[e.playerId];
          if (existing.connected) return false;
          if (existing.token && (!e.token || e.token !== existing.token)) return false;
          return true;
        }
        if (ids(c).length >= MAX_PLAYERS) return false;
        if (practice(c) && ids(c).length > 0) return false;
        return true;
      },
      canLeave: ({ context: c, event: e }) => member(c, e),
      canSetName: ({ context: c, event: e }) => member(c, e) && validName(e.name),
      canSetColor: ({ context: c, event: e }) => member(c, e) && isColorIndex(e.color) && !heldColors(c, e.playerId).has(e.color),
      // Online rooms fix their rules (power-ups included) when they are created (VIS-U, VIS-M3): No Power-Ups is a Custom rule.
      powerups: ({ context: c, event: e }) => !serverOwned && host(c, e) && typeof e.enabled === 'boolean',
      // Putt Pong is 1v1 (solo plays it as practice): it never starts with more than two players.
      canStartVoting: ({ context: c, event: e }) => host(c, e) && (c.mode !== GameModes.PONG || ids(c).length <= 2) && !(c.launchAt && clock.now() < c.launchAt + SESSION_TIMING.landing),
      // A party's Start (owner, 2026-11-19): starts the launch countdown; the host's START_VOTING once it ends locks the planet.
      canLaunch: ({ context: c, event: e }) => host(c, e) && !c.launchAt,
      destination: ({ context: c, event: e }) => host(c, e) && isWorldId(e.world),
      // Lobby votes (owner, 2026-11-17): any player, a mode and/or a planet; null leaves that part of their vote as it was.
      lobbyVote: ({ context: c, event: e }) => member(c, e) && (e.mode == null || modes.includes(e.mode)) && (e.world == null || isWorldId(e.world)) && (e.mode != null || e.world != null) && !votesLocked(c),
      mode: ({ context: c, event: e }) => host(c, e) && modes.includes(e.mode) && (![GameModes.PRACTICE, GameModes.PUTT_PRACTICE].includes(e.mode) || ids(c).length === 1),
      vote: ({ context: c, event: e }) => validVote(c, e),
      practice: ({ context: c }) => c.mode === GameModes.PRACTICE,
      replay: ({ context: c }) => replay(c),
      everyoneVoted: ({ context: c }) => everyoneVoted(c),
      hasVotes: ({ context: c }) => hasVotes(c),
      choosePutt: ({ context: c, event: e }) => host(c, e) && replay(c) && Number.isInteger(c.votes[controller(c)]) && Number.isInteger(e.puttIndex) && e.puttIndex >= 0 && e.puttIndex < courseData[c.votes[controller(c)]].putts.length,
      score: ({ context: c, event: e }) => scoreEvent(c, e) && (e.timedOut === true || e.strokes > 0),
      strokes: ({ context: c, event: e }) => scoreEvent(c, e) && e.timedOut !== true,
      doneReplay: ({ context: c }) => replay(c) && allDone(c),
      doneLast: ({ context: c }) => allDone(c) && c.puttIndex + 1 === courseData[c.mapIndex].putts.length,
      done: ({ context: c }) => allDone(c),
      notReplay: ({ context: c }) => !replay(c),
      replayHost: ({ context: c, event: e }) => replay(c) && host(c, e),
      replayStep: ({ context: c, event: e }) => replay(c) && host(c, e) && [-1, 0, 1].includes(e.step),
      canPongShot: ({ context: c, event: e }) => {
        if (c.mode !== GameModes.PONG || !c.pong || c.pong.isGameOver) return false;
        return participant(c, e) && (e.playerId === c.pong.activePlayerId || ids(c).length === 1);
      },
      donePong: ({ context: c }) => c.mode === GameModes.PONG && c.pong?.isGameOver === true,
      moreMaps: ({ context: c, event: e }) => host(c, e) && c.completedMaps.length < seriesMaps(c.mode, c.rules),
      practiceHost: ({ context: c, event: e }) => host(c, e) && practice(c),
      canExpirePlayer: ({ context: c, event: e }) => serverOwned && typeof e.playerId === 'string' && own(c.players, e.playerId) && !c.players[e.playerId].connected,
      canAbandonRoom: ({ context: c }) => serverOwned && active(c).length === 0,
    },
    actions: {
      join: assign(({ context: c, event: e }) => {
        const token = e.token || (e.resume && validToken(e.resume) ? e.resume : undefined);
        const inPlay = c.roster.length > 0 && c.roundStartTime > 0 && (!c.last || c.last.mapIndex !== c.mapIndex || c.roundNumber > c.completedMaps.length * 6);
        if (own(c.players, e.playerId)) {
          const existing = c.players[e.playerId];
          const back = { ...existing, name: e.name, connected: true, ...(token && !existing.token ? { token } : {}) };
          if (inPlay && !practice(c) && !c.roster.includes(e.playerId)) {
            // Back after their seat left the roster (or they never played this map): a late arrival (#445).
            const roster = [...c.roster, e.playerId];
            const players = { ...c.players, [e.playerId]: enterLate(c, back) };
            return { roster, players, totals: withMissedMaps({ ...c, players }, [e.playerId]) };
          }
          // Holes that closed while away were scored missed when they closed. The rejoin timer kept running on the
          // shared room clock (#444): an open hole is played with the time left; once it has run out it is missed too.
          const missedCurrent = inPlay && isHoleTimerExpired(c) && !existing.done;
          return {
            players: {
              ...c.players,
              [e.playerId]: {
                ...back,
                ...(missedCurrent ? { done: true, timedOut: true, missed: true, score: missedScore(c, existing.strokes) } : {}),
              },
            },
          };
        }
        const color = pickColor(c, e.playerId, e.color);
        if (inPlay) {
          // Late arrival (#444/#445): earlier holes of this map and every hole of earlier tournament maps are missed.
          const players = { ...c.players, [e.playerId]: enterLate(c, fresh(e.playerId, e.name, color, token)) };
          return { roster: [...c.roster, e.playerId], players, totals: withMissedMaps({ ...c, players }, [e.playerId]) };
        }
        return {
          players: { ...c.players, [e.playerId]: fresh(e.playerId, e.name, color, token) },
        };
      }),
      setName: assign(({ context: c, event: e }) => ({ players: { ...c.players, [e.playerId]: { ...c.players[e.playerId], name: e.name } } })),
      setColor: assign(({ context: c, event: e }) => ({ players: { ...c.players, [e.playerId]: { ...c.players[e.playerId], color: e.color } } })),
      leave: assign(({ context: c, event: e }) => ({ players: { ...c.players, [e.playerId]: { ...c.players[e.playerId], connected: false } }, votes: Object.fromEntries(Object.entries(c.votes).filter(([id]) => id !== e.playerId)), lobbyVotes: Object.fromEntries(Object.entries(c.lobbyVotes ?? {}).filter(([id]) => id !== e.playerId)) })),
      mode: assign(({ event: e }) => ({ mode: e.mode })),
      destination: assign(({ event: e }) => ({ destination: e.world })),
      // The planet follows the vote at once (most votes, a tie to the host), so the lobby shows the plane or rocket it leads to.
      lobbyVote: assign(({ context: c, event: e }) => {
        const mine = { ...(c.lobbyVotes?.[e.playerId] ?? {}) };
        if (e.mode != null) mine.mode = e.mode;
        if (e.world != null) mine.world = e.world;
        const lobbyVotes = { ...(c.lobbyVotes ?? {}), [e.playerId]: mine };
        return { lobbyVotes, destination: lobbyWinner(lobbyVotes, 'world', ids(c), controller(c), WORLD_IDS, c.destination) };
      }),
      powerups: assign(({ context: c, event: e }) => ({ powerups: e.enabled, rules: { ...c.rules, powerups: e.enabled } })),
      clearSeries: assign(({ context: c }) => clearSeries(c)),
      launch: assign({ launchAt: () => clock.now() + SESSION_TIMING.launch }),
      // Someone joined: the countdown stops so they can vote; the host starts it again.
      cancelLaunch: assign({ launchAt: 0 }),
      // The planet locks to the vote's winner among the players still here (a leaver's ballot no longer counts).
      lockPlanet: assign(({ context: c }) => ({ launchAt: 0, destination: lobbyWinner(c.lobbyVotes ?? {}, 'world', ids(c), controller(c), WORLD_IDS, c.destination) })),
      clearVotes: assign({ votes: () => ({}), votingDeadline: 0, tie: null }),
      clearTie: assign({ tie: null }),
      lobby: assign(({ context: c }) => ({ ...clearSeries(c), mode: GameModes.STANDARD, launchAt: 0 })),
      vote: assign(({ context: c, event: e }) => ({ votes: { ...c.votes, [e.playerId]: e.mapIndex } })),
      deadline: assign(({ context: c }) => ({ votingDeadline: practice(c) ? 0 : c.votingDeadline || clock.now() + VOTING_COUNTDOWN_SECONDS * 1000 })),
      votedMap: assign(({ context: c }) => {
        const { winner, tie } = resolveVoteDetailed(c.votes, STARTER_COURSE_INDICES, { round: c.roundNumber, connectedIds: ids(c), random });
        return { ...round(c, winner, 0, true), tie: tie || null };
      }),
      chosenPutt: assign(({ context: c, event: e }) => ({ ...round(c, c.votes[controller(c)], e.puttIndex, true), tie: null })),
      strokes: assign(({ context: c, event: e }) => ({ players: { ...c.players, [e.playerId]: { ...c.players[e.playerId], strokes: e.strokes } } })),
      score: assign(({ context: c, event: e }) => ({ players: { ...c.players, [e.playerId]: { ...c.players[e.playerId], strokes: e.strokes, done: true, timedOut: e.timedOut === true, score: e.timedOut ? timeoutScore(c, { strokes: e.strokes }) : e.strokes } } })),
      forceTimeout: assign(({ context: c }) => ({ players: Object.fromEntries(Object.entries(c.players).map(([id, p]) => [id, active(c).includes(id) && !p.done ? {
        ...p, done: true, timedOut: true, score: Math.min(timeoutScore(c, p), remainingScoreCapacity(c, id)),
      } : p])) })),
      record: assign(({ context: c }) => recordPutt(c)),
      next: assign(({ context: c }) => round(c, c.mapIndex, c.puttIndex + 1, false)),
      finish: assign(({ context: c }) => finishMap(c)),
      loop: assign(({ context: c }) => round(c, c.mapIndex, c.puttIndex, false)),
      step: assign(({ context: c, event: e }) => round(c, c.mapIndex, (c.puttIndex + e.step + courseData[c.mapIndex].putts.length) % courseData[c.mapIndex].putts.length, false)),
      pongShot: assign(({ context: c, event: e }) => {
        if (c.mode !== GameModes.PONG || !c.pong) return {};
        const pongSession = createPongSession({
          homePlayer: c.pong.homePlayer,
          awayPlayer: c.pong.awayPlayer,
          context: c.pong,
        });
        pongSession.send({
          type: 'PONG_SHOT',
          playerId: e.playerId,
          cupId: e.cupId,
          hit: !!e.hit,
          timedOut: !!e.timedOut,
        });
        return { pong: pongSession.getSnapshot() };
      }),
      setController: assign(({ event: e }) => ({ controllerId: e.playerId })),
      expirePlayer: assign(({ context: c, event: e }) => ({
        roster: c.roster.filter(id => id !== e.playerId),
        votes: Object.fromEntries(Object.entries(c.votes).filter(([id]) => id !== e.playerId)),
      })),
      abandon: assign(({ context: c }) => ({
        mode: GameModes.STANDARD, votes: {}, votingDeadline: 0, launchAt: 0, roster: [],
        roundNumber: c.roundNumber + 1, players: resetPlayers(c, false),
      })),
    },
  }).createMachine({
    id: 'session', initial: 'lobby',
    context: {
      ...createInitialSessionState({ rules: roomRules }),
      ...(serverOwned ? { controllerId: initialControllerId } : { hostId: initialControllerId }),
      players: { [initialControllerId]: fresh(initialControllerId, hostName, isColorIndex(hostColor) ? hostColor : 0, hostToken) }, totals: {}, last: null, tie: restore?.context?.tie ?? null,
    },
    on: {
      JOIN_ROOM: { guard: 'canJoin', actions: ['join', 'cancelLaunch'] },
      LEAVE_ROOM: [{ guard: ({ context: c, event: e }) => !serverOwned && host(c, e), target: '.lobby', actions: ['leave', 'lobby'] }, { guard: 'canLeave', actions: 'leave' }],
      ...(serverOwned ? {
        SERVER_SET_CONTROLLER: { actions: 'setController' },
        SERVER_EXPIRE_PLAYER: { guard: 'canExpirePlayer', actions: 'expirePlayer' },
        SERVER_ABANDON_ROOM: { guard: 'canAbandonRoom', target: '#session.lobby', actions: 'abandon' },
      } : {}),
    },
    states: {
      lobby: { on: { SET_COLOR: { guard: 'canSetColor', actions: 'setColor' }, SET_NAME: { guard: 'canSetName', actions: 'setName' }, SET_MODE: { guard: 'mode', actions: 'mode' }, SET_POWERUPS: { guard: 'powerups', actions: 'powerups' }, SET_DESTINATION: { guard: 'destination', actions: 'destination' }, LOBBY_VOTE: { guard: 'lobbyVote', actions: 'lobbyVote' }, LAUNCH: { guard: 'canLaunch', actions: 'launch' }, START_VOTING: { guard: 'canStartVoting', target: 'select', actions: ['lockPlanet', 'clearSeries'] } } },
      select: {
        initial: 'waiting',
        states: {
          waiting: { on: { CAST_VOTE: { guard: 'vote', target: 'timing', actions: 'vote' } } },
          timing: {
            entry: 'deadline',
            always: [{ guard: 'practice', target: '#session.play', actions: 'votedMap' }, { guard: 'replay', target: 'choosingPutt' }, { guard: 'everyoneVoted', target: '#session.play', actions: 'votedMap' }],
            ...timed('votingRemaining', [{ guard: 'hasVotes', target: '#session.play', actions: 'votedMap' }, { target: 'waiting' }],
              { CAST_VOTE: { guard: 'vote', actions: 'vote' } }),
          },
          choosingPutt: { on: { CAST_VOTE: { guard: 'vote', actions: 'vote' }, START_ROUND: { guard: 'choosePutt', target: '#session.play', actions: 'chosenPutt' } } },
        },
      },
      play: {
        initial: 'starting',
        on: {
          UPDATE_STROKES: { guard: 'strokes', actions: 'strokes' },
          REPORT_SCORE: { guard: 'score', actions: 'score' },
          PONG_SHOT: { guard: 'canPongShot', actions: 'pongShot' },
          PRACTICE_STEP: { guard: 'replayStep', target: '.starting', actions: 'step' },
          PRACTICE_MAPS: { guard: 'replayHost', target: 'select', actions: 'clearSeries' },
          RETURN_TO_LOBBY: { guard: 'replayHost', target: 'lobby', actions: 'lobby' },
        },
        states: {
          starting: { ...timed('startRemaining', { target: 'active', actions: 'clearTie' }) },
          active: {
            initial: 'settling',
            states: {
              settling: { ...timed('minimumPlay', 'running') },
              running: {
                always: [
                  { guard: 'doneReplay', target: 'replaying' },
                  { guard: 'donePong', target: '#session.results', actions: ['record', 'finish'] },
                  { guard: 'doneLast', target: '#session.results', actions: ['record', 'finish'] },
                  { guard: 'done', target: '#session.play.starting', actions: ['record', 'next'] },
                ],
                ...timed('fallbackRemaining', { guard: 'notReplay', actions: 'forceTimeout' }),
              },
              replaying: { ...timed('replay', { target: '#session.play.starting', actions: 'loop' }) },
            },
          },
        },
      },
      results: { on: { RETURN_TO_LOBBY: [
        { guard: 'practiceHost', target: 'select', actions: 'clearSeries' },
        { guard: 'moreMaps', target: 'select', actions: 'clearVotes' },
        { guard: 'host', target: 'lobby', actions: 'lobby' },
      ] } },
    },
  });
  let restoredState;
  if (restore !== null) {
    const c = structuredClone(restore.context);
    if (!c || !modes.includes(c.mode) || !Number.isInteger(c.mapIndex) || !courseData[c.mapIndex]
      || !Number.isInteger(c.puttIndex) || !courseData[c.mapIndex].putts[c.puttIndex]
      || !Array.isArray(c.roster) || !c.players || !validCount(c.roundNumber)) {
      throw new Error('Invalid session recovery context');
    }
    restoredState = machine.resolveState({ value: sessionValue(restore.node), context: { ...c, rules: { ...roomRules }, controllerId } });
  }
  const actor = createActor(machine, { clock, ...(restoredState ? { snapshot: restoredState } : {}) });
  const snapshot = value => {
    const phase = typeof value.value === 'string' ? value.value : Object.keys(value.value)[0];
    return structuredClone({ ...value.context, phase, state: value.value });
  };
  let disposed = false;
  actor.start();
  return {
    getSnapshot: () => snapshot(actor.getSnapshot()),
    ...(durable ? {
      exportDomain: () => sessionDomain(snapshot(actor.getSnapshot())),
      advanceDeadline(kind, expectedRound, at) {
        if (disposed || expectedRound !== actor.getSnapshot().context.roundNumber || clock.now() < at) return false;
        const value = actor.getSnapshot();
        const c = value.context;
        const node = sessionNode(value.value);
        const timers = {
          voteAt: ['select.timing', 'votingRemaining', c.votingDeadline],
          startAt: ['play.starting', 'startRemaining', c.roundStartTime],
          minimumPlayAt: ['play.active.settling', 'minimumPlay', c.roundStartTime + SESSION_TIMING.minimumPlay],
          fallbackAt: ['play.active.running', 'fallbackRemaining', c.roundStartTime + c.roundLimitSeconds * 1000 + SESSION_TIMING.fallback],
          replayAt: ['play.active.replaying', 'replay', at],
        };
        const timer = timers[kind];
        if (!timer || node !== timer[0] || at !== timer[2] || !Number.isSafeInteger(at) || at < 0) return false;
        actor.send({ type: `SERVER_TIMER_${timer[1]}` });
        return value !== actor.getSnapshot();
      },
    } : {}),
    send(event) {
      if (disposed || !event || typeof event !== 'object' || typeof event.type !== 'string' || !eventTypes.has(event.type)) return false;
      const before = actor.getSnapshot();
      let message;
      try { message = structuredClone(event); } catch { return false; }
      actor.send(message);
      return before.context !== actor.getSnapshot().context;
    },
    subscribe(listener) { const subscription = actor.subscribe(value => listener(snapshot(value))); return () => subscription.unsubscribe(); },
    ...(serverOwned ? {
      setController(playerId) {
        if (disposed || (playerId !== null && !validIdentity({ playerId }))) return false;
        const before = actor.getSnapshot();
        actor.send({ type: 'SERVER_SET_CONTROLLER', playerId });
        return before.context !== actor.getSnapshot().context;
      },
      expirePlayer(playerId) {
        if (disposed || !validIdentity({ playerId })) return false;
        const before = actor.getSnapshot();
        actor.send({ type: 'SERVER_EXPIRE_PLAYER', playerId });
        return before.context !== actor.getSnapshot().context;
      },
      abandonRoom() {
        if (disposed) return false;
        const before = actor.getSnapshot();
        actor.send({ type: 'SERVER_ABANDON_ROOM' });
        return before.context !== actor.getSnapshot().context;
      },
    } : {}),
    dispose() { disposed = true; actor.stop(); },
  };
}
