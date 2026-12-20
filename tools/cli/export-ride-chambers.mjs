#!/usr/bin/env node
/** Prints a validated course document with the Rapier ride chambers (#448) appended after the shipped maps, for --courses. */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCourseDocument, validateCourseDocument } from '../../src/courses/document.js';
import { rideChamberRecord } from '../../src/courses/ride-chambers.js';

export function createRideChamberDocument() {
  const document = createCourseDocument();
  document.courses.push(rideChamberRecord(document.courses.length));
  const checked = validateCourseDocument(document);
  if (!checked.valid) throw new Error(checked.errors.join('\n'));
  return document;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) console.log(JSON.stringify(createRideChamberDocument(), null, 2));
