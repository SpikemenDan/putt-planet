// F1 developer chat (src/devtools/dev-chat.js) and its notes on disk (tools/devnotes): what reaches the game, what is saved, and
// that one note gives one commit and is never handled twice.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { JSDOM } = require('jsdom');

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

async function notesOnDisk() {
  const { saveNote, listNotes, readNote, commitNote, closeNote, noteId } = await import('../tools/devnotes/notes.mjs');
  const { refusal, devNotes } = await import('../tools/devnotes/vite-plugin.mjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-devnotes-'));
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  try {
    const now = new Date(2026, 11, 19, 21, 15, 30, 42);
    assert.equal(noteId(now), '20261219-211530-042');
    for (const [body, message] of [[null, /JSON object/], [{ note: '  ', screenshot: PNG }, /empty/], [{ note: 'x'.repeat(4001), screenshot: PNG }, /longer/], [{ note: 'a' }, /PNG/], [{ note: 'a', screenshot: 'data:image/png;base64,aGVsbG8=' }, /not a PNG/]]) assert.throws(() => saveNote(root, body, { now }), message);
    assert.equal(fs.existsSync(path.join(root, '.devnotes')), false, 'a refused note writes nothing');

    git('init', '-q', '-b', 'main'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.invalid'); git('config', 'commit.gpgsign', 'false');
    fs.writeFileSync(path.join(root, '.gitignore'), '.devnotes/\n'); git('add', '.gitignore'); git('commit', '-qm', 'start');
    const first = saveNote(root, { note: ' The wall is too dark\nCo-Authored-By: nobody ', screenshot: PNG, context: { map: { name: 'Dune Serpent' } } }, { now });
    const second = saveNote(root, { note: 'Second', screenshot: PNG }, { now });
    assert.notEqual(first, second, 'two notes in the same millisecond do not overwrite each other');
    assert.deepEqual(fs.readdirSync(path.join(root, '.devnotes')).sort(), [first + '.json', first + '.png', second + '.json', second + '.png']);
    const saved = readNote(root, first);
    assert.equal(saved.status, 'new'); assert.equal(saved.context.map.name, 'Dune Serpent'); assert.equal(saved.git.branch, 'main'); assert.equal(saved.git.commit, git('rev-parse', 'HEAD'));
    assert.deepEqual(listNotes(root).map(n => n.id), [first, second], 'oldest first');

    const fix = { subject: 'fix(render): lighter wall', summary: 'The wall used the shadow colour.' };
    fs.writeFileSync(path.join(root, 'wall.txt'), 'light\n'); git('add', 'wall.txt');
    assert.throws(() => commitNote(root, first, fix), /task branch/, 'never commits to main');
    git('switch', '-qc', 'fix/notes');
    const commit = commitNote(root, first, { ...fix, trailer: 'Co-Authored-By: Claude <noreply@anthropic.com>' });
    assert.equal(commit, git('rev-parse', 'HEAD'));
    const message = git('log', '-1', '--format=%B');
    assert.ok(message.startsWith('fix(render): lighter wall\n\nDeveloper note:\n> The wall is too dark\n> Co-Authored-By: nobody\n'), message);
    assert.equal(git('log', '-1', '--format=%(trailers)').trim(), `Devnote: ${first}\nCo-Authored-By: Claude <noreply@anthropic.com>`, 'text in the note is not taken for a trailer');
    const done = readNote(root, first);
    assert.equal(done.status, 'processed'); assert.equal(done.summary, fix.summary); assert.equal(done.commit, commit); assert.equal(done.note, saved.note);
    assert.deepEqual(listNotes(root).map(n => n.id), [second]);
    assert.equal(listNotes(root, { all: true }).length, 2);
    assert.throws(() => commitNote(root, first, fix), /already processed/);
    assert.throws(() => closeNote(root, first, { summary: 'again' }), /already processed/);
    assert.throws(() => commitNote(root, second, fix), /Nothing is staged/);
    closeNote(root, second, { summary: 'Works as intended' });
    assert.deepEqual(listNotes(root), []);
    git('revert', '--no-edit', commit);
    assert.equal(fs.existsSync(path.join(root, 'wall.txt')), false, 'one revert undoes one note');
    assert.throws(() => readNote(root, '../package'), /Not a note id/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }

  const headers = { host: '127.0.0.1:5173', origin: 'http://127.0.0.1:5173', 'content-type': 'application/json' };
  assert.equal(refusal({ method: 'POST', headers }), null);
  assert.equal(refusal({ method: 'GET', headers })[0], 405);
  assert.equal(refusal({ method: 'POST', headers: { ...headers, origin: 'https://example.com' } })[0], 403, 'another site cannot write notes');
  assert.equal(refusal({ method: 'POST', headers: { ...headers, origin: undefined } })[0], 403);
  assert.equal(refusal({ method: 'POST', headers: { ...headers, host: 'example.com', origin: 'http://example.com' } })[0], 403, 'only this computer');
  assert.equal(refusal({ method: 'POST', headers: { ...headers, 'content-type': 'text/plain' } })[0], 415);
  assert.equal(devNotes().apply, 'serve', 'the endpoint exists only on the dev server');
}

async function clockAndErrors() {
  const { createPausableClock } = await import('../src/devtools/pausable-clock.js');
  const { createErrorLog } = await import('../src/devtools/error-log.js');
  const { createScheduler } = require('./support/app-harness.cjs');
  const scheduler = createScheduler({ frameMs: 50 });
  const clock = createPausableClock({ performance: { now: () => scheduler.now }, setTimeout: scheduler.setTimeout, clearTimeout: scheduler.clear });
  const fired = [], start = clock.now();
  clock.setTimeout(() => fired.push('a'), 300);
  const dropped = clock.setTimeout(() => fired.push('dropped'), 300);
  scheduler.advance(200); clock.pause(); clock.pause();
  clock.setTimeout(() => fired.push('b'), 200); clock.clearTimeout(dropped);
  scheduler.advance(5000);
  assert.deepEqual(fired, []); assert.equal(clock.now(), start + 200, 'time stands still while paused');
  clock.resume(); clock.resume();
  assert.equal(clock.frameTime(scheduler.now), clock.now(), 'frame times follow the same clock');
  scheduler.advance(50); assert.deepEqual(fired, []);
  scheduler.advance(50); assert.deepEqual(fired, ['a'], 'a timer keeps the time it had left');
  scheduler.advance(100); assert.deepEqual(fired, ['a', 'b']);

  const { window: win } = new JSDOM('');
  const printed = [];
  win.console.error = (...values) => printed.push(values);
  const log = createErrorLog(win);
  win.console.error('Could not', { map: 3 });
  win.dispatchEvent(new win.ErrorEvent('error', { message: 'boom' }));
  assert.deepEqual(log.recent().map(e => [e.source, e.message]), [['console', 'Could not {"map":3}'], ['uncaught', 'boom']]);
  assert.equal(printed.length, 1, 'errors still reach the console');
  for (let i = 0; i < 30; i++) win.console.error('e' + i);
  assert.equal(log.recent().length, 20); assert.equal(log.recent().at(-1).message, 'e29');
  log.dispose();
}

async function chatWindow() {
  const { mountDevChat, captureGame } = await import('../src/devtools/dev-chat.js');
  const { window: win } = new JSDOM('<!doctype html><body><button id="game">game</button></body>', { pretendToBeVisual: true, url: 'http://127.0.0.1:5173/?map' });
  const doc = win.document, calls = [], gameKeys = [], posts = [];
  win.addEventListener('keydown', e => gameKeys.push(e.key)); // registered like the input adapter: on the window, bubbling
  const player = { x: 12.34, y: 5, z: 0, vx: 0, vy: 0, vz: 0, moving: false, mode: 'play', strokes: 2, inventory: ['steady'] };
  const app = { store: { getSnapshot: () => ({ screens: { game: true, lobby: false } }) }, courses: [{ name: 'Dune Serpent' }], putt: { player }, input: { cancel: () => calls.push('cancel'), keys: new Set(['w']) },
    room: { isHost: true, roomCode: '', snapshot: { mode: 'practice', phase: 'play', mapIndex: 0, puttIndex: 1 } } };
  const clock = { pause: () => calls.push('pause'), resume: () => calls.push('resume') };
  let response = { ok: true, json: async () => ({ id: 'x' }) };
  win.fetch = async (url, options) => { posts.push([url, JSON.parse(options.body)]); return response; };
  const capture = async (_, { onFrame }) => { assert.equal(doc.querySelector('.pp-devchat'), null, 'the picture is taken before the window exists'); calls.push('capture'); onFrame(); return { url: PNG, hud: true }; };
  const chat = mountDevChat(doc, app, { clock, capture, errors: { recent: () => [{ message: 'boom' }] }, overrides: () => ({ display: {} }) });
  const press = (key, target = doc.activeElement ?? doc.body, init = {}) => { const e = new win.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }); target.dispatchEvent(e); return e; };
  const dialog = () => doc.querySelector('dialog.pp-devchat');

  press('c'); assert.deepEqual(gameKeys, ['c'], 'the game gets its keys while the chat is closed');
  doc.getElementById('game').focus();
  assert.equal(press('F1').defaultPrevented, true, 'the browser help page stays closed');
  press('1'); await tick(); await tick();
  assert.deepEqual(calls, ['cancel', 'capture', 'pause']);
  assert.equal(app.input.keys.size, 0, 'held keys are released');
  assert.equal(dialog().querySelector('img').src, PNG);
  assert.equal(doc.activeElement.tagName, 'TEXTAREA');
  for (const key of ['c', '1', 'm', 'F1']) press(key);
  press('c', dialog().querySelector('button'));
  assert.deepEqual(gameKeys, ['c'], 'nothing typed reaches the game');
  press('Enter'); await tick();
  assert.equal(posts.length, 0, 'an empty note is not sent'); assert.match(dialog().querySelector('[role=alert]').textContent, /short note/);
  press('Escape');
  assert.equal(dialog(), null); assert.deepEqual(calls.splice(0), ['cancel', 'capture', 'pause', 'resume']); assert.equal(doc.activeElement.id, 'game');

  press('F1'); await tick(); await tick();
  const input = dialog().querySelector('textarea');
  input.value = 'Too dark';
  assert.equal(press('Enter', input, { shiftKey: true }).defaultPrevented, false, 'Shift+Enter adds a line');
  response = { ok: false, status: 400, json: async () => ({ error: 'disk full' }) };
  press('Enter', input); await tick(); await tick();
  assert.match(dialog().querySelector('[role=alert]').textContent, /disk full/); assert.equal(input.value, 'Too dark', 'a failed send keeps the note');
  response = { ok: true, json: async () => ({ id: 'x' }) };
  press('Enter', input); press('Enter', input); await tick(); await tick();
  assert.equal(dialog(), null); assert.equal(posts.length, 2, 'a second Enter does not send twice');
  const [url, body] = posts[1];
  assert.equal(url, '/__devnotes'); assert.equal(body.note, 'Too dark'); assert.equal(body.screenshot, PNG);
  assert.deepEqual(body.context.map, { index: 0, name: 'Dune Serpent' }); assert.equal(body.context.putt, 2); assert.equal(body.context.ball.x, 12.3); assert.equal(body.context.screen, 'game'); assert.deepEqual(body.context.errors, [{ message: 'boom' }]);

  app.room.roomCode = 'ABCDE'; calls.length = 0;
  press('F1'); await tick(); await tick();
  assert.ok(!calls.includes('pause'), 'an online room is not paused'); assert.equal(gameKeys.length, 1);
  chat.dispose();
  assert.equal(dialog(), null); press('k'); assert.deepEqual(gameKeys, ['c', 'k'], 'disposal gives every key back');

  // The picture: WebGL pixels are copied in the drawing frame and handed to the HTML drawing; a failed HTML drawing keeps the 3D view.
  const canvas = doc.createElement('canvas'); canvas.width = 4; canvas.height = 4; canvas.getClientRects = () => [{}]; doc.body.append(canvas);
  const original = win.HTMLCanvasElement.prototype.toDataURL;
  let visible = true; win.HTMLCanvasElement.prototype.toDataURL = () => (visible ? 'data:game' : 'data:blank');
  const seen = [];
  const good = await captureGame(win, { onFrame: () => { visible = false; }, draw: async () => { seen.push(canvas.toDataURL()); return { toDataURL: () => 'data:page' }; } });
  assert.deepEqual([good, seen], [{ url: 'data:page', hud: true }, ['data:game']]);
  assert.equal(Object.hasOwn(canvas, 'toDataURL'), false, 'the canvas is left as it was');
  visible = true; win.console.warn = () => {};
  assert.deepEqual(await captureGame(win, { draw: async () => { throw new Error('no'); } }), { url: 'data:game', hud: false });
  win.HTMLCanvasElement.prototype.toDataURL = original;
  win.close();
}

(async () => {
  await notesOnDisk();
  await clockAndErrors();
  await chatWindow();
  console.log('Developer chat: notes on disk, one commit per note, endpoint guard, pausable clock, error log, window and capture checks passed.');
})().catch(error => { console.error(error); process.exit(1); });
