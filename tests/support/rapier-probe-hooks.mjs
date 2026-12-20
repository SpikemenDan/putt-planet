// Test-only module loader hook: reports on stderr when a process asks for the Rapier package (tests/rides-loading.test.cjs).
import fs from 'node:fs';

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('@dimforge/')) fs.writeSync(2, 'RAPIER-REQUESTED ' + specifier + '\n');
  return nextResolve(specifier, context);
}
