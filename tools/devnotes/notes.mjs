/**
 * Developer notes on disk: .devnotes/<id>.json plus <id>.png, written by the dev server (F1 in the game) and worked through by
 * the /devnotes command. The folder is git-ignored; the note's text lives on in the commit that fixes it.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export const NOTES_DIR = '.devnotes';
export const MAX_NOTE_CHARS = 4000;
const PNG_PREFIX = 'data:image/png;base64,';
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ID = /^\d{8}-\d{6}-\d{3}$/;

const pad = (n, width = 2) => String(n).padStart(width, '0');
/** Local-time id, so the file names match the clock on the wall: 20261219-211530-042. */
export const noteId = date => `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}-${pad(date.getMilliseconds(), 3)}`;

const git = (root, args, input) => execFileSync('git', args, { cwd: root, encoding: 'utf8', input, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'] }).trim();
/** The branch and commit being played, so a note is fixed against the code it was written about. */
export function gitState(root) {
  try { return { branch: git(root, ['rev-parse', '--abbrev-ref', 'HEAD']), commit: git(root, ['rev-parse', 'HEAD']), dirty: git(root, ['status', '--porcelain']) !== '' }; } catch { return null; }
}

/** Validates one submission and writes the pair. Throws a readable Error when it is not acceptable. */
export function saveNote(root, body, { now = new Date(), git: state = gitState(root) } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('A note must be a JSON object');
  const note = typeof body.note === 'string' ? body.note.trim() : '';
  if (!note) throw new Error('The note is empty');
  if (note.length > MAX_NOTE_CHARS) throw new Error(`The note is longer than ${MAX_NOTE_CHARS} characters`);
  if (typeof body.screenshot !== 'string' || !body.screenshot.startsWith(PNG_PREFIX)) throw new Error('The screenshot must be a PNG data URL');
  const png = Buffer.from(body.screenshot.slice(PNG_PREFIX.length), 'base64');
  if (!png.subarray(0, 8).equals(PNG_SIGNATURE)) throw new Error('The screenshot is not a PNG');
  const dir = path.join(root, NOTES_DIR);
  fs.mkdirSync(dir, { recursive: true });
  const context = body.context && typeof body.context === 'object' && !Array.isArray(body.context) ? body.context : {};
  for (let time = now.getTime(); ; time++) {
    const id = noteId(new Date(time));
    try { fs.writeFileSync(path.join(dir, id + '.png'), png, { flag: 'wx' }); } catch (error) { if (error.code === 'EEXIST') continue; throw error; }
    // The JSON goes last: a note only counts once its screenshot is there.
    fs.writeFileSync(path.join(dir, id + '.json'), JSON.stringify({ id, status: 'new', note, screenshot: id + '.png', createdAt: new Date(time).toISOString(), git: state, context }, null, 2) + '\n', { flag: 'wx' });
    return id;
  }
}

const fileOf = (root, id) => { if (!ID.test(id ?? '')) throw new Error(`Not a note id: ${id}`); return path.join(root, NOTES_DIR, id + '.json'); };
export function readNote(root, id) {
  const file = fileOf(root, id);
  if (!fs.existsSync(file)) throw new Error(`No note ${id} in ${NOTES_DIR}`);
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}
const writeNote = (root, note) => fs.writeFileSync(fileOf(root, note.id), JSON.stringify(note, null, 2) + '\n');

/** Notes oldest first. Unprocessed only, unless `all`. A file that cannot be read is reported, not skipped silently. */
export function listNotes(root, { all = false } = {}) {
  const dir = path.join(root, NOTES_DIR);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => f.endsWith('.json') && ID.test(f.slice(0, -5))).sort()
    .map(f => { try { return readNote(root, f.slice(0, -5)); } catch (error) { return { id: f.slice(0, -5), status: 'unreadable', note: error.message }; } })
    .filter(n => all || n.status !== 'processed');
}

const openNote = (root, id) => { const note = readNote(root, id); if (note.status === 'processed') throw new Error(`Note ${id} is already processed (${note.commit ?? 'no commit'})`); return note; };
const summaryOf = summary => { if (typeof summary !== 'string' || !summary.trim()) throw new Error('A summary is required'); return summary.trim(); };

/** Commits what is staged with the note in the message, then marks the note processed. One note, one commit. */
export function commitNote(root, id, { subject, summary, trailer = '', now = new Date() }) {
  const note = openNote(root, id), text = summaryOf(summary);
  if (typeof subject !== 'string' || !subject.trim() || /[\r\n]/.test(subject)) throw new Error('A one-line subject is required');
  const branch = git(root, ['rev-parse', '--abbrev-ref', 'HEAD']);
  if (branch === 'main' || branch === 'HEAD') throw new Error('Fixes go on a task branch, not on main or a detached HEAD');
  if (!git(root, ['diff', '--cached', '--name-only'])) throw new Error('Nothing is staged: stage this note\'s fix first');
  // Quoted line by line, so nothing in the note can be read as a trailer.
  const message = [subject.trim(), '', 'Developer note:', ...note.note.split(/\r?\n/).map(l => ('> ' + l).trimEnd()), '', text, '', `Devnote: ${id}`, ...(trailer.trim() ? [trailer.trim()] : [])].join('\n') + '\n';
  git(root, ['commit', '--cleanup=verbatim', '-F', '-'], message);
  const commit = git(root, ['rev-parse', 'HEAD']);
  writeNote(root, { ...note, status: 'processed', processedAt: now.toISOString(), summary: text, commit });
  return commit;
}

/** Marks a note processed without a commit: there was nothing to change. */
export function closeNote(root, id, { summary, now = new Date() }) {
  writeNote(root, { ...openNote(root, id), status: 'processed', processedAt: now.toISOString(), summary: summaryOf(summary), commit: null });
}
