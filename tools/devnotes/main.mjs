#!/usr/bin/env node
/** Works through developer notes: list [--all] | show <id> | commit <id> --subject --summary [--trailer] | close <id> --summary. */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { closeNote, commitNote, listNotes, NOTES_DIR, readNote } from './notes.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
try {
  const { values, positionals: [command = 'list', id] } = parseArgs({ allowPositionals: true, options: { all: { type: 'boolean' }, subject: { type: 'string' }, summary: { type: 'string' }, trailer: { type: 'string' } } });
  if (command === 'list') {
    const notes = listNotes(root, { all: values.all });
    console.log(notes.length ? notes.map(n => `${n.id}  [${n.status}]  ${String(n.note).replace(/\s+/g, ' ').slice(0, 120)}`).join('\n') : 'No new notes.');
  } else if (command === 'show') {
    const note = readNote(root, id);
    console.log(JSON.stringify(note, null, 2) + '\nScreenshot: ' + path.join(root, NOTES_DIR, note.id + '.png'));
  } else if (command === 'commit') console.log(`Committed ${commitNote(root, id, values)} and marked ${id} processed.`);
  else if (command === 'close') { closeNote(root, id, values); console.log(`Marked ${id} processed without a commit.`); }
  else throw new Error(`Unknown command: ${command}. Use list, show, commit or close.`);
} catch (error) { console.error(error.message); process.exitCode = 1; }
