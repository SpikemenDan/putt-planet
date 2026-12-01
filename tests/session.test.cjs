const assert = require('node:assert/strict');
(async () => {
  await import('./rooms/session-recovery.test.mjs');
  const { SimulatedClock } = await import('xstate');
  const { createRoomSession, SESSION_TIMING } = await import('../src/session/index.js');
  const { createCourseDocument } = await import('../src/courses/index.js');
  const { GameModes, resolveVote } = await import('../src/shared/session.js');
  const courses = createCourseDocument().courses;
  const scoring = await import('../src/shared/scoring.js');
  const sessions = [];
  const make = (guests = [], options = {}) => {
    const clock = new SimulatedClock();
    const session = createRoomSession({ hostId: 'host', clock, courses, ...options });
    sessions.push(session);
    for (const id of guests) assert.equal(session.send({ type: 'JOIN_ROOM', playerId: id, name: id }), true);
    return { session, clock, state: () => session.getSnapshot(), send: (type, extra = {}, playerId = 'host') => session.send({ type, playerId, ...extra }) };
  };
  const start = (f, mode = GameModes.STANDARD, map = 0, puttIndex = 0) => {
    f.send('SET_MODE', { mode }); f.send('START_VOTING');
    for (const id of Object.keys(f.state().players).filter(id => f.state().players[id].connected)) f.send('CAST_VOTE', { mapIndex: map }, id);
    if (mode === GameModes.PUTT_PRACTICE) f.send('START_ROUND', { puttIndex });
    f.clock.increment(mode === GameModes.PUTT_PRACTICE ? 0 : 2500);
  };
  const score = (f, id = 'host', strokes = 1, timedOut = false) => {
    const s = f.state();
    return f.send('REPORT_SCORE', { roundNumber: s.roundNumber, puttIndex: s.puttIndex, strokes, timedOut }, id);
  };
  const completeMap = f => {
    for (let putt = 0; putt < 6; putt++) {
      f.clock.increment(1500);
      const s = f.state();
      for (const id of s.roster.filter(id => s.players[id].connected)) assert.equal(score(f, id), true);
      if (putt < 5) f.clock.increment(2500);
    }
  };
  let failed = 0;
  const run = (name, fn) => { try { fn(); console.log('PASS:', name); } catch (error) { failed++; console.error('FAIL:', name, error.stack); } };
  run('host commands, membership limits, detached snapshots and disposal are enforced', () => {
    const f = make(['a', 'b', 'c', 'd', 'e', 'f', 'g']);
    assert.equal(f.send('JOIN_ROOM', { name: 'h' }, 'h'), false, 'an eighth guest exceeds MAX_PLAYERS (8)');
    assert.equal(f.send('START_VOTING', {}, 'a'), false);
    assert.equal(f.send('SET_MODE', { mode: GameModes.PRACTICE }), false);
    const s = f.state(); s.players.host.name = 'changed'; s.roster.push('fake');
    assert.equal(f.state().players.host.name, 'Host');
    assert.deepEqual(f.state().roster, []);
    assert.equal(f.send('SET_MODE', { mode: 'invalid' }), false);
    assert.equal(f.send('JOIN_ROOM', { name: '' }, 'new'), false);
    assert.equal(f.session.send({ type: 'SET_MODE', playerId: 'host', mode: () => 1 }), false);
    f.session.dispose(); assert.equal(f.send('START_VOTING'), false);
  });
  run('No Power-Ups (GM1): the host sets the room flag in the lobby only; it defaults on and survives starting', () => {
    const f = make(['a']);
    assert.equal(f.state().powerups, true, 'power-ups are on by default');
    assert.equal(f.send('SET_POWERUPS', { enabled: false }, 'a'), false, 'guests cannot change it');
    assert.equal(f.send('SET_POWERUPS', { enabled: 'no' }), false, 'must be a boolean');
    assert.equal(f.send('SET_POWERUPS', {}), false, 'enabled is required');
    assert.equal(f.state().powerups, true);
    assert.equal(f.send('SET_POWERUPS', { enabled: false }), true);
    assert.equal(f.state().powerups, false);
    start(f, GameModes.TOURNAMENT_3);
    assert.equal(f.state().powerups, false, 'the flag carries into the series');
    assert.equal(f.send('SET_POWERUPS', { enabled: true }), false, 'not changeable once voting or play has started');
    assert.equal(f.state().powerups, false);
  });
  run('first vote starts 15 seconds; subsequent votes do not restart it; ties match legacy', () => {
    const f = make(['a', 'b']); f.send('START_VOTING'); f.clock.increment(30000);
    assert.equal(f.state().phase, 'select'); assert.equal(f.state().votingDeadline, 0);
    f.send('CAST_VOTE', { mapIndex: 8 }); const deadline = f.state().votingDeadline;
    assert.equal(deadline, 45000); f.clock.increment(10000);
    f.send('CAST_VOTE', { mapIndex: 5 }, 'a'); assert.equal(f.state().votingDeadline, deadline);
    f.clock.increment(4999); assert.equal(f.state().phase, 'select'); f.clock.increment(1);
    assert.equal(f.state().phase, 'play');
    assert.equal(f.state().mapIndex, resolveVote({ host: 8, a: 5 }, undefined, { round: 0 }));
    assert.equal(f.state().roundStartTime, 47500);
  });
  run('VIS-V: tie picker picks randomly among tied options with injected randomness and broadcasts tie (#163)', () => {
    // With random returning 0.0, first tied option wins (index 0 among sorted tied [0, 8] -> 0)
    const f0 = make(['a'], { random: () => 0.0 });
    f0.send('START_VOTING');
    f0.send('CAST_VOTE', { mapIndex: 0 }, 'host');
    f0.send('CAST_VOTE', { mapIndex: 8 }, 'a');
    assert.equal(f0.state().phase, 'play');
    assert.equal(f0.state().mapIndex, 0);
    assert.deepEqual(f0.state().tie, { options: [0, 8], winner: 0 });
    f0.clock.increment(2500);
    assert.equal(f0.state().tie, null, 'tie clears when hole active');

    // With random returning 0.99, second tied option wins (index 1 among [0, 8] -> 8)
    const f1 = make(['a'], { random: () => 0.99 });
    f1.send('START_VOTING');
    f1.send('CAST_VOTE', { mapIndex: 0 }, 'host');
    f1.send('CAST_VOTE', { mapIndex: 8 }, 'a');
    assert.equal(f1.state().phase, 'play');
    assert.equal(f1.state().mapIndex, 8);
    assert.deepEqual(f1.state().tie, { options: [0, 8], winner: 8 });

    // Untied vote has null tie
    const fNoTie = make(['a']);
    fNoTie.send('START_VOTING');
    fNoTie.send('CAST_VOTE', { mapIndex: 8 }, 'host');
    fNoTie.send('CAST_VOTE', { mapIndex: 8 }, 'a');
    assert.equal(fNoTie.state().phase, 'play');
    assert.equal(fNoTie.state().mapIndex, 8);
    assert.equal(fNoTie.state().tie, null);
  });
  run('VIS-V: repeat maps stay selectable and accumulate scores in tournaments (#163)', () => {
    const f = make(['a']);
    start(f, GameModes.TOURNAMENT_3, 0);
    completeMap(f);
    assert.equal(f.state().completedMaps.length, 1);
    assert.deepEqual(f.state().completedMaps, [0]);
    f.send('RETURN_TO_LOBBY');
    assert.equal(f.state().phase, 'select');
    // Vote for map 0 AGAIN (repeat map)
    f.send('CAST_VOTE', { mapIndex: 0 }, 'host');
    f.send('CAST_VOTE', { mapIndex: 0 }, 'a');
    f.clock.increment(2500);
    assert.equal(f.state().phase, 'play');
    assert.equal(f.state().mapIndex, 0);
    completeMap(f);
    assert.equal(f.state().completedMaps.length, 2);
    assert.deepEqual(f.state().completedMaps, [0, 0], 'same map completed twice');
    assert.equal(f.state().totals.host.total, 12, 'scores accumulated across repeat maps');
  });
  run('VIS-V: disconnect during voting updates votes and resolves early when all remaining voted (#163)', () => {
    const f = make(['a', 'b']);
    f.send('START_VOTING');
    f.send('CAST_VOTE', { mapIndex: 0 }, 'host');
    f.send('CAST_VOTE', { mapIndex: 8 }, 'a');
    assert.equal(f.state().phase, 'select');
    // b disconnects -> all remaining connected players have voted!
    f.send('LEAVE_ROOM', {}, 'b');
    assert.equal(f.state().phase, 'play', 'advances immediately when all remaining voted');
    assert.ok(f.state().tie, 'tie exists between host and a');
    assert.deepEqual(f.state().tie.options, [0, 8]);
  });
  run('a departed first voter does not reset the original voting deadline', () => {
    const f = make(['a', 'b']); f.send('START_VOTING');
    f.send('CAST_VOTE', { mapIndex: 8 }, 'a'); f.clock.increment(5000);
    f.send('LEAVE_ROOM', {}, 'a'); f.clock.increment(10000);
    assert.equal(f.state().phase, 'select'); assert.equal(f.state().votingDeadline, 15000);
    f.clock.increment(5000); f.send('CAST_VOTE', { mapIndex: 0 }); f.clock.increment(0);
    assert.equal(f.state().phase, 'play'); assert.equal(f.state().mapIndex, 0);
    assert.equal(f.state().roundStartTime, 22500);
  });
  run('external callers cannot spoof XState internal timer events', () => {
    const f = make(['a']); f.send('START_VOTING'); f.send('CAST_VOTE', { mapIndex: 0 });
    assert.equal(f.send('xstate.after.votingRemaining.session.select.timing', {}, 'a'), false);
    assert.equal(f.state().phase, 'select');
    f.clock.increment(15000); assert.equal(f.state().phase, 'play');
  });
  run('everyone voting starts early and disconnected votes are removed', () => {
    const f = make(['a', 'b']); f.send('START_VOTING');
    assert.equal(f.send('CAST_VOTE', { mapIndex: 1 }), false);
    f.send('CAST_VOTE', { mapIndex: 8 }, 'a'); f.send('LEAVE_ROOM', {}, 'a');
    f.send('CAST_VOTE', { mapIndex: 0 }); f.send('CAST_VOTE', { mapIndex: 0 }, 'b');
    assert.equal(f.state().phase, 'play'); assert.equal(f.state().mapIndex, 0);
    assert.deepEqual(f.state().roster, ['host', 'b']);
  });
  run('round token, start delay, minimum play and monotonic strokes reject stale/early results', () => {
    const f = make(); f.send('START_VOTING'); f.send('CAST_VOTE', { mapIndex: 0 });
    assert.equal(score(f), false); f.clock.increment(2500);
    const s = f.state();
    assert.equal(f.send('REPORT_SCORE', { roundNumber: s.roundNumber - 1, puttIndex: 0, strokes: 1 }), false);
    assert.equal(f.send('REPORT_SCORE', { roundNumber: s.roundNumber, puttIndex: 2, strokes: 1 }), false);
    assert.equal(f.send('ADVANCE_PUTT'), false); assert.equal(f.send('FINISH_ROUND'), false);
    assert.equal(f.send('UPDATE_STROKES', { roundNumber: s.roundNumber, puttIndex: 0, strokes: 150 }), true);
    assert.equal(score(f, 'host', 149), false); assert.equal(score(f, 'host', 150), true);
    assert.equal(f.state().puttIndex, 0); assert.equal(score(f, 'host', 150), false);
    f.clock.increment(1500); assert.equal(f.state().puttIndex, 1);
    assert.equal(f.state().players.host.scores[0].score, 150);
  });
  run('timeouts use max(strokes, par+penalty) without a stroke cap and preserve host fallback', () => {
    const f = make(['a']); start(f); const s = f.state();
    f.send('UPDATE_STROKES', { roundNumber: s.roundNumber, puttIndex: 0, strokes: 150 });
    assert.equal(score(f, 'a', 0, true), false);
    f.clock.increment(120000); assert.equal(f.state().puttIndex, 0);
    f.clock.increment(3999); assert.equal(f.state().puttIndex, 0); f.clock.increment(1);
    assert.equal(f.state().puttIndex, 1);
    assert.equal(f.state().players.host.scores[0].score, 150);
    assert.equal(f.state().players.a.scores[0].score, 5);
    assert.equal(f.state().players.a.scores[0].timedOut, true);
  });
  run('normal six-putt map records scorecards and rejects guest result navigation', () => {
    const f = make(['a']); start(f); completeMap(f);
    assert.equal(f.state().phase, 'results'); assert.equal(f.state().players.host.scores.length, 6);
    assert.equal(f.state().last.scores.host, 6); assert.deepEqual(f.state().last.winners, ['host', 'a']);
    assert.equal(f.send('RETURN_TO_LOBBY', {}, 'a'), false);
    f.send('RETURN_TO_LOBBY'); assert.equal(f.state().phase, 'lobby'); assert.deepEqual(f.state().totals, {});
  });
  run('C3: map winners and tournament standings are strokes minus par, with par recorded per player', () => {
    const f = make(['a']); start(f, GameModes.TOURNAMENT_3);
    for (let putt = 0; putt < 6; putt++) {
      f.clock.increment(1500);
      assert.equal(score(f, 'host', 2), true); assert.equal(score(f, 'a', 3), true);
      if (putt < 5) f.clock.increment(2500);
    }
    const s = f.state(), par = s.players.host.scores.reduce((sum, p) => sum + p.par, 0);
    assert.ok(par >= 12 && par <= 36, 'six putts of par 2 to 6');
    assert.deepEqual(s.last.scores, { host: 12, a: 18 }); assert.deepEqual(s.last.pars, { host: par, a: par });
    assert.deepEqual(s.last.winners, ['host']);
    assert.deepEqual(s.totals.host, { name: 'Host', total: 12, par, wins: 1 });
    assert.equal(s.totals.a.par, par); assert.equal(s.totals.a.wins, 0);
  });
  run('VIS-D: late joins enter open hole; disconnects record missed hole penalties and do not block (#162)', () => {
    const f = make(['a']); start(f); f.send('JOIN_ROOM', { name: 'late' }, 'late');
    assert.equal(f.state().roster.includes('late'), true, 'late join entered open hole');
    f.clock.increment(1500); f.send('LEAVE_ROOM', {}, 'a');
    assert.equal(score(f, 'host', 2), true);
    assert.equal(score(f, 'late', 3), true);
    assert.equal(f.state().puttIndex, 1);
    assert.ok(f.state().players.a.scores[0], 'a has score recorded');
    assert.equal(f.state().players.a.scores[0].missed, true, 'disconnected player scored missed hole');
    assert.equal(f.state().players.a.scores[0].score, 2 + 3 + 2, 'missed hole scores par + timeout penalty + missed-hole penalty (#444)');
    assert.equal(f.state().players.late.scores[0].score, 3, 'late join completed putt 0');
  });
  run('VIS-D: rejoin before hole close resumes strokes; duplicate/forged token rejected; hole close scores penalty (#162)', () => {
    const clock = new SimulatedClock();
    const session = createRoomSession({ hostId: 'host', hostName: 'Host', clock, courses });
    sessions.push(session);
    const token = 'player-token-12345678';
    assert.equal(session.send({ type: 'JOIN_ROOM', playerId: 'b', name: 'Bob', token }), true);
    session.send({ type: 'START_VOTING', playerId: 'host' });
    session.send({ type: 'CAST_VOTE', playerId: 'host', mapIndex: 0 });
    session.send({ type: 'CAST_VOTE', playerId: 'b', mapIndex: 0 });
    clock.increment(2500); // start round
    clock.increment(1500); // min play
    assert.equal(session.send({ type: 'UPDATE_STROKES', playerId: 'b', roundNumber: 1, puttIndex: 0, strokes: 2 }), true);
    assert.equal(session.send({ type: 'LEAVE_ROOM', playerId: 'b' }), true);
    assert.equal(session.getSnapshot().players.b.connected, false);
    // Forged token rejected
    assert.equal(session.send({ type: 'JOIN_ROOM', playerId: 'b', name: 'Bob', token: 'forged-token-99999999' }), false);
    // Missing token rejected
    assert.equal(session.send({ type: 'JOIN_ROOM', playerId: 'b', name: 'Bob' }), false);
    // Bob rejoins with valid token before hole closes
    assert.equal(session.send({ type: 'JOIN_ROOM', playerId: 'b', name: 'Bob', token }), true);
    assert.equal(session.getSnapshot().players.b.strokes, 2, 'strokes preserved on rejoin');
    assert.equal(session.send({ type: 'REPORT_SCORE', playerId: 'b', roundNumber: 1, puttIndex: 0, strokes: 3 }), true);
    assert.equal(session.send({ type: 'REPORT_SCORE', playerId: 'host', roundNumber: 1, puttIndex: 0, strokes: 2 }), true);
    assert.equal(session.getSnapshot().puttIndex, 1);
    assert.equal(session.getSnapshot().players.b.scores[0].score, 3);
    assert.equal(session.getSnapshot().players.b.scores[0].missed, undefined);
    // On hole 1, Bob disconnects and hole closes while away
    clock.increment(2500); clock.increment(1500);
    assert.equal(session.send({ type: 'LEAVE_ROOM', playerId: 'b' }), true);
    assert.equal(session.send({ type: 'REPORT_SCORE', playerId: 'host', roundNumber: 2, puttIndex: 1, strokes: 2 }), true);
    assert.equal(session.getSnapshot().puttIndex, 2);
    assert.equal(session.getSnapshot().players.b.scores[1].missed, true, 'missed hole when closed while disconnected');
    assert.equal(session.getSnapshot().players.b.scores[1].score, 2 + 3 + 2, 'par 2 + penalty 3 + missed 2');
  });
  run('VIS-D: late arrival enters with penalties for earlier missed holes and never improves score (#162)', () => {
    const f = make(); start(f);
    // Finish putt 0 and putt 1 with host
    f.clock.increment(1500); score(f, 'host', 2);
    f.clock.increment(2500); f.clock.increment(1500); score(f, 'host', 2);
    assert.equal(f.state().puttIndex, 2);
    // Late arrival joins on putt 2 while open
    assert.equal(f.send('JOIN_ROOM', { name: 'Latecomer', token: 'token-late-12345678' }, 'latecomer'), true);
    const s = f.state();
    assert.equal(s.players.latecomer.scores.length, 2, 'received 2 earlier missed-hole scores');
    assert.equal(s.players.latecomer.scores[0].missed, true);
    assert.equal(s.players.latecomer.scores[1].missed, true);
    assert.equal(s.players.latecomer.scores[0].score, 7, 'par 2 + penalty 3 + missed 2');
    assert.equal(s.players.latecomer.scores[1].score, 7);
    assert.equal(s.roster.includes('latecomer'), true, 'active on current putt 2');
  });
  // Owner decisions 2026-11-29 (#444, #445): a missed hole scores max(strokes taken, par + timeout penalty + missedHolePenalty).
  const missedOf = (mapIndex, k, penalty = 2) => courses[mapIndex].putts[k].par + courses[mapIndex].putts[k].penalty + penalty;
  const missedMap = (mapIndex, penalty = 2) => courses[mapIndex].putts.reduce((sum, _, k) => sum + missedOf(mapIndex, k, penalty), 0);
  const parOf = mapIndex => courses[mapIndex].putts.reduce((sum, p) => sum + p.par, 0);
  const finishHole = f => { const s = f.state(); for (const id of s.roster.filter(id => s.players[id].connected && !s.players[id].done)) assert.equal(score(f, id, 2), true); f.clock.increment(2500); f.clock.increment(1500); };
  run('#444: a missed par 3 with timeout penalty 3 scores 8, shown 8!', () => {
    const { formatScoreEntry } = scoring;
    assert.deepEqual([courses[8].putts[1].par, courses[8].putts[1].penalty], [3, 3], 'Dune Serpent hole 2 is a par 3 with penalty 3');
    const f = make(['a']); start(f, GameModes.STANDARD, 8); f.clock.increment(1500);
    finishHole(f); assert.equal(f.state().puttIndex, 1);
    assert.equal(f.send('LEAVE_ROOM', {}, 'a'), true);
    assert.equal(score(f, 'host', 3), true);
    const entry = f.state().players.a.scores[1];
    assert.deepEqual(entry, { score: 8, timedOut: true, par: 3, penalty: 3, missed: true });
    assert.equal(formatScoreEntry(entry.score, entry.timedOut, entry.par, entry.penalty, entry.missed), '8!');
    assert.equal(scoring.calculateMissedHoleScore(3, 3, 2), 8);
    assert.equal(scoring.calculateMissedHoleScore(3, 3, 0), 6, 'Custom 0 equals the timeout score');
    assert.equal(scoring.calculateMissedHoleScore(3, 3, 5), 11, 'Custom 5');
    const custom = make(['a'], { rules: { ...f.state().rules, missedHolePenalty: 5 } }); start(custom, GameModes.STANDARD, 8); custom.clock.increment(1500);
    custom.send('LEAVE_ROOM', {}, 'a'); score(custom, 'host', 2);
    assert.equal(custom.state().players.a.scores[0].score, 2 + 3 + 5, 'the room rule sets the extra strokes');
  });
  run('#444: a rage-quit never scores below the strokes already taken', () => {
    const f = make(['a']); start(f); f.clock.increment(1500);
    assert.equal(f.send('UPDATE_STROKES', { roundNumber: f.state().roundNumber, puttIndex: 0, strokes: 13 }, 'a'), true);
    assert.equal(f.send('LEAVE_ROOM', {}, 'a'), true, 'past the reconnect grace the transport sends LEAVE_ROOM');
    assert.equal(score(f, 'host', 2), true);
    assert.equal(f.state().players.a.scores[0].score, 13, 'not 7, and not the old flat 12');
    assert.equal(f.state().players.a.scores[0].missed, true);
    // Rejoining after the hole's timer ran out keeps the floor too.
    f.clock.increment(2500); f.clock.increment(1500);
    assert.equal(f.send('JOIN_ROOM', { name: 'a' }, 'a'), true); f.send('LEAVE_ROOM', {}, 'a');
    // (rejoin then drop on hole 2 with 9 strokes taken, back after its timer expired)
    f.send('JOIN_ROOM', { name: 'a' }, 'a');
    assert.equal(f.send('UPDATE_STROKES', { roundNumber: f.state().roundNumber, puttIndex: 1, strokes: 9 }, 'a'), true);
    f.send('LEAVE_ROOM', {}, 'a'); f.clock.increment(120000);
    assert.equal(f.send('JOIN_ROOM', { name: 'a' }, 'a'), true);
    assert.equal(f.state().players.a.score, 9, 'expired hole on rejoin: max(9, 7)');
    assert.equal(f.state().players.a.missed, true);
  });
  run('#444: the rejoin hole timer keeps running on the shared room clock', () => {
    const f = make(['a']); start(f); f.clock.increment(1500);
    const { roundStartTime, roundLimitSeconds, roundNumber } = f.state();
    f.send('LEAVE_ROOM', {}, 'a'); f.clock.increment(60000);
    assert.equal(f.send('JOIN_ROOM', { name: 'a' }, 'a'), true);
    const s = f.state();
    assert.deepEqual([s.roundStartTime, s.roundLimitSeconds, s.roundNumber], [roundStartTime, roundLimitSeconds, roundNumber], 'nothing restarts or pauses for the returning player');
    assert.equal(s.players.a.done, false, 'the hole is still open: they play the time left');
    assert.equal(f.clock.now() - roundStartTime, 61500, 'the time away counted against the hole');
    assert.equal(score(f, 'a', 4), true); assert.equal(score(f, 'host', 2), true);
    assert.equal(f.state().players.a.scores[0].score, 4);
  });
  run('#445: late join at map 2+ of 3/5/7-map tournaments scores earlier maps per putt, par-based', () => {
    const order = [8, 0, 5, 19, 20, 21, 22];
    for (const [mode, maps] of [[GameModes.TOURNAMENT_3, 3], [GameModes.TOURNAMENT_5, 5], [GameModes.TOURNAMENT_7, 7]]) {
      for (let joinAt = 1; joinAt < maps; joinAt++) {
        const f = make(); start(f, mode, order[0]);
        for (let map = 0; map < joinAt; map++) {
          completeMap(f); f.send('RETURN_TO_LOBBY');
          f.send('CAST_VOTE', { mapIndex: order[map + 1] }); f.clock.increment(2500);
        }
        assert.equal(f.state().mapIndex, order[joinAt]);
        f.clock.increment(1500); finishHole(f); // hole 1 of the current map is closed before they arrive
        assert.equal(f.send('JOIN_ROOM', { name: 'Late' }, 'late'), true);
        const earlier = order.slice(0, joinAt);
        const expected = { name: 'Late', total: earlier.reduce((sum, m) => sum + missedMap(m), 0), par: earlier.reduce((sum, m) => sum + parOf(m), 0), wins: 0 };
        assert.deepEqual(f.state().totals.late, expected, `${maps}-map tournament, joined at map ${joinAt + 1}`);
        assert.deepEqual(f.state().players.late.scores.map(e => e.score), [missedOf(order[joinAt], 0)], 'the closed hole of this map is missed too');
        assert.equal(f.state().roster.includes('late'), true);
        assert.equal(score(f, 'late', 2), true, 'then plays on normally');
      }
    }
    // The owner's example shape: one earlier map of six holes adds sum(par) + 6 * (penalty + 2).
    assert.equal(missedMap(8), parOf(8) + 6 * (3 + 2));
  });
  run('#445: joining between tournament maps starts the next map with earlier maps missed', () => {
    const f = make(); start(f, GameModes.TOURNAMENT_3, 8); completeMap(f);
    assert.equal(f.state().phase, 'results');
    assert.equal(f.send('JOIN_ROOM', { name: 'Between' }, 'between'), true);
    assert.equal(f.state().totals.between, undefined, 'nothing until the next map starts');
    f.send('RETURN_TO_LOBBY'); f.send('CAST_VOTE', { mapIndex: 0 }); f.send('CAST_VOTE', { mapIndex: 0 }, 'between');
    assert.equal(f.state().phase, 'play');
    assert.deepEqual(f.state().totals.between, { name: 'Between', total: missedMap(8), par: parOf(8), wins: 0 });
    assert.equal(f.state().totals.host.total, 6, 'earlier totals are untouched');
  });
  run('#445: a rejoin across a map boundary keeps finished holes, misses the rest and resumes play', () => {
    const f = make(['a']); start(f, GameModes.TOURNAMENT_3, 8); f.clock.increment(1500);
    for (let k = 0; k < 3; k++) finishHole(f); // a finishes holes 1-3 on 2 strokes each
    assert.equal(f.state().puttIndex, 3);
    assert.equal(f.send('UPDATE_STROKES', { roundNumber: f.state().roundNumber, puttIndex: 3, strokes: 1 }, 'a'), true);
    f.send('LEAVE_ROOM', {}, 'a');
    for (let k = 3; k < 6; k++) { assert.equal(score(f, 'host', 2), true); if (k < 5) { f.clock.increment(2500); f.clock.increment(1500); } }
    assert.equal(f.state().phase, 'results');
    const mapOne = 2 * 3 + missedOf(8, 3) + missedOf(8, 4) + missedOf(8, 5);
    assert.deepEqual(f.state().totals.a, { name: 'a', total: mapOne, par: parOf(8), wins: 0 }, 'finished holes kept, the rest of map 1 missed');
    f.send('RETURN_TO_LOBBY'); f.send('CAST_VOTE', { mapIndex: 0 }); f.clock.increment(2500); f.clock.increment(1500);
    assert.equal(f.state().roster.includes('a'), true, 'still on the next map\'s roster while away');
    finishHole(f); finishHole(f); // map 2 holes 1-2 close while a is away
    assert.equal(f.state().puttIndex, 2);
    const { roundStartTime } = f.state();
    assert.equal(f.send('JOIN_ROOM', { name: 'a' }, 'a'), true);
    assert.equal(f.state().roundStartTime, roundStartTime);
    assert.equal(f.state().players.a.done, false, 'joins the open hole with the remaining time');
    assert.equal(score(f, 'a', 3), true); assert.equal(score(f, 'host', 2), true);
    assert.deepEqual(f.state().players.a.scores.map(e => e.score), [missedOf(0, 0), missedOf(0, 1), 3]);
    assert.deepEqual(f.state().players.a.scores.map(e => !!e.missed), [true, true, false]);
    // Back after the open hole's timer ran out: that hole is missed and the next one is theirs.
    f.clock.increment(2500); f.clock.increment(1500); f.send('LEAVE_ROOM', {}, 'a');
    f.clock.increment(f.state().roundLimitSeconds * 1000);
    assert.equal(f.send('JOIN_ROOM', { name: 'a' }, 'a'), true);
    assert.equal(f.state().players.a.score, missedOf(0, 3)); assert.equal(f.state().players.a.missed, true);
    assert.equal(score(f, 'host', 2), true);
    assert.equal(f.state().puttIndex, 4); assert.equal(f.state().players.a.done, false, 'plays the next hole');
    assert.equal(f.state().players.a.scores.length, 4, 'one entry per hole');
  });
  run('3/5/7-map tournaments preserve cumulative totals and reset after the final map', () => {
    for (const [mode, maps] of [[GameModes.TOURNAMENT_3, 3], [GameModes.TOURNAMENT_5, 5], [GameModes.TOURNAMENT_7, 7]]) {
      const f = make(); start(f, mode);
      for (let map = 0; map < maps; map++) {
        completeMap(f); assert.equal(f.state().totals.host.total, (map + 1) * 6);
        assert.equal(f.state().totals.host.wins, map + 1); f.send('RETURN_TO_LOBBY');
        if (map < maps - 1) { assert.equal(f.state().phase, 'select'); f.send('CAST_VOTE', { mapIndex: 0 }); f.clock.increment(2500); }
      }
      assert.equal(f.state().phase, 'lobby'); assert.deepEqual(f.state().totals, {});
    }
  });
  run('course practice has immediate selection and returns to its map picker', () => {
    const f = make(); start(f, GameModes.PRACTICE, 19);
    assert.equal(f.state().mapIndex, 19); completeMap(f); assert.equal(f.state().phase, 'results');
    f.send('RETURN_TO_LOBBY'); assert.equal(f.state().phase, 'select'); assert.deepEqual(f.state().totals, {});
    assert.equal(f.send('JOIN_ROOM', { name: 'guest' }, 'guest'), false);
  });
  run('putt practice selects a putt, has no timeout/scoring, loops and supports wrapping controls', () => {
    const f = make(); start(f, GameModes.PUTT_PRACTICE, 20, 2);
    assert.equal(f.state().puttIndex, 2); f.clock.increment(1200000);
    assert.equal(f.state().puttIndex, 2); assert.equal(f.state().players.host.done, false);
    assert.equal(score(f), true); f.clock.increment(2199); assert.equal(f.state().roundNumber, 1);
    f.clock.increment(1); assert.equal(f.state().roundNumber, 2); assert.equal(f.state().puttIndex, 2);
    assert.deepEqual(f.state().players.host.scores, []); assert.deepEqual(f.state().totals, {});
    f.send('PRACTICE_STEP', { step: 1 }); assert.equal(f.state().puttIndex, 3);
    f.send('PRACTICE_STEP', { step: 0 }); assert.equal(f.state().puttIndex, 3);
    f.send('PRACTICE_STEP', { step: -1 }); assert.equal(f.state().puttIndex, 2);
    f.send('PRACTICE_STEP', { step: -1 }); f.send('PRACTICE_STEP', { step: -1 }); f.send('PRACTICE_STEP', { step: -1 });
    assert.equal(f.state().puttIndex, 5);
    f.send('PRACTICE_MAPS'); assert.equal(f.state().phase, 'select');
  });
  run('zero penalties, reconnecting identities and unusual peer IDs preserve owned state', () => {
    const edited = structuredClone(courses); edited[0].putts[0].penalty = 0;
    const clock = new SimulatedClock(); const session = createRoomSession({ hostId: '__proto__', clock, courses: edited });
    sessions.push(session);
    session.send({ type: 'START_VOTING', playerId: '__proto__' });
    session.send({ type: 'CAST_VOTE', playerId: '__proto__', mapIndex: 0 }); clock.increment(2500); clock.increment(1500); clock.increment(122500);
    assert.equal(session.getSnapshot().players.__proto__.scores[0].score, 2);
    const f = make(['constructor']); start(f); f.clock.increment(1500);
    score(f, 'constructor', 7); f.send('LEAVE_ROOM', {}, 'constructor');
    f.send('JOIN_ROOM', { name: 'Back' }, 'constructor');
    assert.equal(f.state().players.constructor.score, 7);
    assert.equal(score(f, 'constructor', 1), false);
    score(f); f.clock.increment(2500); completeRemaining(f);
    assert.equal(Object.hasOwn(f.state().totals, 'constructor'), true);
    assert.deepEqual(f.state().last.winners, ['host']);
    assert.equal(f.state().totals.constructor.wins, 0);
    function completeRemaining(g) {
      for (let putt = 1; putt < 6; putt++) { g.clock.increment(1500); score(g); score(g, 'constructor'); if (putt < 5) g.clock.increment(2500); }
    }
  });
  run('host departure and disposal cancel pending timers without host migration', () => {
    const f = make(['a']); f.send('START_VOTING'); f.send('CAST_VOTE', { mapIndex: 0 });
    f.send('LEAVE_ROOM'); assert.equal(f.state().phase, 'lobby'); f.clock.increment(1000000);
    assert.equal(f.state().phase, 'lobby'); assert.equal(f.send('START_VOTING', {}, 'a'), false);
    const g = make(['a']); g.send('START_VOTING'); g.send('CAST_VOTE', { mapIndex: 0 });
    const before = g.state(); g.session.dispose(); g.clock.increment(1000000); assert.deepEqual(g.state(), before);
  });
  run('server-owned controller changes preserve disconnected seats and keep the round alive', () => {
    const clock = new SimulatedClock();
    const session = createRoomSession({ controllerId: 'owner', serverOwned: true, isReserved: id => id === 'owner', clock, courses });
    sessions.push(session);
    assert.equal(session.send({ type: 'JOIN_ROOM', playerId: 'guest', name: 'Guest' }), true);
    assert.equal(session.getSnapshot().hostId, undefined);
    assert.equal(session.getSnapshot().controllerId, 'owner');
    assert.equal(session.send({ type: 'START_VOTING', playerId: 'guest' }), false);
    assert.equal(session.send({ type: 'START_VOTING', playerId: 'owner' }), true);
    assert.equal(session.send({ type: 'CAST_VOTE', playerId: 'owner', mapIndex: 0 }), true);
    assert.equal(session.send({ type: 'CAST_VOTE', playerId: 'guest', mapIndex: 0 }), true);
    assert.equal(session.getSnapshot().phase, 'play');
    assert.equal(session.send({ type: 'LEAVE_ROOM', playerId: 'owner' }), true);
    assert.equal(session.getSnapshot().phase, 'play');
    assert.equal(session.getSnapshot().players.owner.connected, false);
    assert.equal(session.setController('guest'), true);
    assert.equal(session.getSnapshot().controllerId, 'guest');
    assert.equal(session.send({ type: 'RETURN_TO_LOBBY', playerId: 'guest' }), false);
    clock.increment(2500);
    assert.equal(session.send({ type: 'REPORT_SCORE', playerId: 'guest', roundNumber: session.getSnapshot().roundNumber, puttIndex: 0, strokes: 1 }), true);
    assert.equal(session.getSnapshot().roster.includes('owner'), true);
  });
  run('server abandonment invalidates an empty unfinished round without recording results', () => {
    const clock = new SimulatedClock();
    const session = createRoomSession({ controllerId: 'owner', serverOwned: true, clock, courses });
    sessions.push(session);
    session.send({ type: 'START_VOTING', playerId: 'owner' });
    session.send({ type: 'CAST_VOTE', playerId: 'owner', mapIndex: 0 });
    clock.increment(4000);
    const roundNumber = session.getSnapshot().roundNumber;
    session.send({ type: 'LEAVE_ROOM', playerId: 'owner' });
    assert.equal(session.getSnapshot().phase, 'play');
    assert.equal(session.abandonRoom(), true);
    assert.equal(session.getSnapshot().phase, 'lobby');
    assert.equal(session.getSnapshot().roundNumber, roundNumber + 1);
    assert.deepEqual(session.getSnapshot().totals, {});
    assert.equal(session.getSnapshot().last, null);
  });
  run('server-owned reservations remain on the next map roster through reconnect grace', () => {
    const clock = new SimulatedClock();
    const session = createRoomSession({ controllerId: 'owner', serverOwned: true, isReserved: id => id === 'owner', clock, courses });
    sessions.push(session);
    session.send({ type: 'JOIN_ROOM', playerId: 'guest', name: 'Guest' });
    session.send({ type: 'SET_MODE', playerId: 'owner', mode: GameModes.TOURNAMENT_3 });
    session.send({ type: 'START_VOTING', playerId: 'owner' });
    session.send({ type: 'CAST_VOTE', playerId: 'owner', mapIndex: 0 });
    session.send({ type: 'CAST_VOTE', playerId: 'guest', mapIndex: 0 });
    clock.increment(2500);
    for (let putt = 0; putt < 6; putt++) {
      clock.increment(1500);
      for (const id of ['owner', 'guest']) {
        const state = session.getSnapshot();
        assert.equal(session.send({ type: 'REPORT_SCORE', playerId: id, roundNumber: state.roundNumber, puttIndex: state.puttIndex, strokes: 1 }), true);
      }
      if (putt < 5) clock.increment(2500);
    }
    assert.equal(session.getSnapshot().phase, 'results');
    session.send({ type: 'LEAVE_ROOM', playerId: 'owner' });
    session.setController('guest');
    session.send({ type: 'RETURN_TO_LOBBY', playerId: 'guest' });
    session.send({ type: 'CAST_VOTE', playerId: 'guest', mapIndex: 0 });
    assert.equal(session.getSnapshot().phase, 'play');
    assert.deepEqual(session.getSnapshot().roster, ['owner', 'guest']);
    assert.equal(session.getSnapshot().players.owner.connected, false);
  });
  run('scores and automatic timeouts keep map and tournament totals in safe integer range', () => {
    const f = make(); start(f); f.clock.increment(1500);
    assert.equal(score(f, 'host', Number.MAX_SAFE_INTEGER), true);
    for (let putt = 1; putt < 6; putt++) {
      f.clock.increment(2500);
      const state = f.state();
      assert.equal(f.send('UPDATE_STROKES', { roundNumber: state.roundNumber, puttIndex: state.puttIndex, strokes: 1 }), false);
      assert.equal(score(f, 'host', 1), false);
      f.clock.increment(1500);
      f.clock.increment(122500);
    }
    assert.equal(f.state().phase, 'results');
    assert.equal(f.state().last.scores.host, Number.MAX_SAFE_INTEGER);
    assert.equal(f.state().totals.host.total, Number.MAX_SAFE_INTEGER);
  });
  run('server-owned replay putt selection follows the current controller identity', () => {
    const clock = new SimulatedClock();
    const session = createRoomSession({ controllerId: 'owner', serverOwned: true, clock, courses });
    sessions.push(session);
    session.send({ type: 'SET_MODE', playerId: 'owner', mode: GameModes.PUTT_PRACTICE });
    session.send({ type: 'START_VOTING', playerId: 'owner' });
    session.send({ type: 'CAST_VOTE', playerId: 'owner', mapIndex: 0 });
    assert.equal(session.getSnapshot().state.select, 'choosingPutt');
    assert.equal(session.send({ type: 'START_ROUND', playerId: 'owner', puttIndex: 2 }), true);
    assert.equal(session.getSnapshot().phase, 'play');
    assert.equal(session.getSnapshot().puttIndex, 2);
  });
  for (const session of sessions) session.dispose();
  run('colours: unique per player, preference honoured when free, lowest free colour otherwise (#161)', () => {
    const clock = new SimulatedClock();
    const session = createRoomSession({ hostId: 'host', hostColor: 5, clock, courses });
    sessions.push(session);
    const color = id => session.getSnapshot().players[id].color;
    assert.equal(color('host'), 5, 'the host keeps the colour it asked for');
    assert.equal(session.send({ type: 'JOIN_ROOM', playerId: 'a', name: 'a', color: 5 }), true);
    assert.equal(color('a'), 0, 'a taken preference falls back to the lowest free colour');
    session.send({ type: 'JOIN_ROOM', playerId: 'b', name: 'b', color: 9 });
    assert.equal(color('b'), 9);
    session.send({ type: 'JOIN_ROOM', playerId: 'c', name: 'c' });
    assert.equal(color('c'), 1, 'no preference gives the lowest free colour');
    session.send({ type: 'JOIN_ROOM', playerId: 'd', name: 'd', color: 999 });
    assert.equal(color('d'), 2, 'an out-of-range preference is ignored');
    const all = Object.values(session.getSnapshot().players).map(p => p.color);
    assert.equal(new Set(all).size, all.length, 'no two players share a colour');
  });
  run('colours: SET_COLOR is lobby-only, member-only and refuses taken or invalid colours (#161)', () => {
    const f = make(['a', 'b']);
    const colorOf = id => f.state().players[id].color;
    const hostColor = colorOf('host');
    assert.equal(f.send('SET_COLOR', { color: hostColor }, 'a'), false, 'a colour held by another player is refused');
    assert.equal(f.send('SET_COLOR', { color: 10 }, 'a'), true);
    assert.equal(colorOf('a'), 10);
    assert.equal(f.send('SET_COLOR', { color: 10 }, 'b'), false, 'the colour a just took is now taken');
    assert.equal(f.send('SET_COLOR', { color: 12 }, 'b'), false, 'an index past the 12-colour palette is refused');
    assert.equal(f.send('SET_COLOR', { color: -1 }, 'b'), false);
    assert.equal(f.send('SET_COLOR', { color: 1.5 }, 'b'), false);
    assert.equal(f.send('SET_COLOR', { color: 3 }, 'stranger'), false, 'a non-member cannot choose a colour');
    assert.equal(f.send('SET_COLOR', { color: colorOf('a') }, 'a'), true, 'keeping your own colour is allowed');
    f.send('START_VOTING');
    assert.equal(f.send('SET_COLOR', { color: 9 }, 'a'), false, 'colours are locked once voting starts');
    assert.equal(colorOf('a'), 10);
  });
  run('names: SET_NAME renames a member in the lobby only (owner, 2026-11-17)', () => {
    const f = make(['a', 'b']);
    assert.equal(f.send('SET_NAME', { name: 'Zed' }, 'a'), true);
    assert.equal(f.state().players.a.name, 'Zed');
    assert.equal(f.send('SET_NAME', { name: '   ' }, 'a'), false, 'a blank name is refused');
    assert.equal(f.send('SET_NAME', { name: 'x'.repeat(15) }, 'a'), false, 'a name past the limit is refused');
    assert.equal(f.send('SET_NAME', { name: 'Ghost' }, 'stranger'), false, 'a non-member cannot rename');
    f.send('START_VOTING');
    assert.equal(f.send('SET_NAME', { name: 'Late' }, 'a'), false, 'names are locked once voting starts');
    assert.equal(f.state().players.a.name, 'Zed');
  });
  run('launch: Start counts down, a join cancels it, and its end locks the planet (owner, 2026-11-19)', () => {
    const f = make(['a', 'b']);
    f.send('LOBBY_VOTE', { mode: null, world: 'ares' }, 'a');
    f.send('LOBBY_VOTE', { mode: null, world: 'ares' }, 'b');
    assert.equal(f.send('LAUNCH', {}, 'a'), false, 'only the host starts the countdown');
    assert.equal(f.send('LAUNCH'), true);
    const at = f.state().launchAt;
    assert.ok(at > f.clock.now(), 'the countdown ends in the future');
    assert.equal(f.send('LAUNCH'), false, 'a running countdown is not restarted');
    assert.equal(f.send('START_VOTING'), false, 'the planet does not lock before the countdown ends');
    f.send('LOBBY_VOTE', { mode: null, world: 'luna' }, 'host');
    assert.equal(f.state().phase, 'lobby', 'votes still count while it runs');
    f.send('JOIN_ROOM', { name: 'c' }, 'c');
    assert.equal(f.state().launchAt, 0, 'a join stops the countdown so the newcomer can vote');
    f.send('LOBBY_VOTE', { mode: null, world: 'luna' }, 'c');
    f.send('LEAVE_ROOM', {}, 'a');
    assert.equal(f.send('LAUNCH'), true, 'the host starts it again');
    f.clock.increment(f.state().launchAt - f.clock.now());
    assert.equal(f.send('LOBBY_VOTE', { mode: 'tournament_3', world: 'ares' }, 'b'), false, 'its end makes the vote final');
    assert.equal(f.send('START_VOTING'), false, 'everyone flies to the planet before the map vote');
    f.clock.increment(SESSION_TIMING.landing);
    assert.equal(f.send('START_VOTING'), true, 'then the host opens the map vote');
    assert.equal(f.state().phase, 'select');
    assert.equal(f.state().destination, 'luna', 'the planet locks to the vote among the players still here');
    assert.equal(f.state().launchAt, 0);
    assert.equal(f.send('LOBBY_VOTE', { mode: null, world: 'gaia' }, 'b'), false, 'the planet stays locked');
  });
  run('colours: a returning player keeps their colour and a rostered absentee keeps it reserved (#161)', () => {
    const f = make(['a', 'b']);
    start(f);
    const reserved = f.state().players.a.color;
    f.send('LEAVE_ROOM', {}, 'a');
    assert.equal(f.state().players.a.connected, false);
    f.send('JOIN_ROOM', { name: 'z', color: reserved }, 'z');
    assert.notEqual(f.state().players.z.color, reserved, 'a disconnected rostered player keeps their colour reserved');
    f.send('JOIN_ROOM', { name: 'a', color: 11 }, 'a');
    assert.equal(f.state().players.a.color, reserved, 'rejoining restores the original colour, not a new request');
  });
  run('colours: server-owned seats reserve the colour of a disconnected player (#161)', () => {
    const clock = new SimulatedClock();
    let reserved = false;
    const session = createRoomSession({ controllerId: 'owner', serverOwned: true, isReserved: id => id === 'g' && reserved, hostColor: 0, clock, courses });
    sessions.push(session);
    session.send({ type: 'JOIN_ROOM', playerId: 'g', name: 'g', color: 7 });
    session.send({ type: 'LEAVE_ROOM', playerId: 'g' });
    reserved = true;
    session.send({ type: 'JOIN_ROOM', playerId: 'h', name: 'h', color: 7 });
    assert.notEqual(session.getSnapshot().players.h.color, 7, 'the reserved colour cannot be taken');
    reserved = false;
    session.send({ type: 'JOIN_ROOM', playerId: 'i', name: 'i', color: 7 });
    assert.equal(session.getSnapshot().players.i.color, 7, 'once the seat is released the colour is free again');
  });
  if (failed) process.exitCode = 1;
  else console.log('ALL SESSION LIFECYCLE TESTS PASSED');
})();
