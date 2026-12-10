'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { patchCalRuntimeDate } = require('../server/cal-frontend-runtime-date.cjs');

const fixture = [
  'function seed(){',
  "  const today = new Date('2026-06-05');",
  '}',
  "const today = () => new Date('2026-06-05');",
  'const dateDiff = () => 0;',
  'function advanceTask(){',
  "  const today = new Date('2026-06-05').toISOString().slice(0,10);",
  '}',
  'const item = { createdAt:today().toISOString().slice(0,10), };'
].join('\n');

test('CAL frontend runtime date patch replaces fixed operational dates with the local current date', () => {
  const output = patchCalRuntimeDate(fixture);
  assert.match(output, /today\.setHours\(0,0,0,0\)/u);
  assert.match(output, /const dateKey = \(\) =>/u);
  assert.match(output, /const today = dateKey\(\);/u);
  assert.match(output, /createdAt:dateKey\(\),/u);
  assert.doesNotMatch(output, /new Date\('2026-06-05'\)/u);
});

test('CAL frontend runtime date patch refuses an unknown source layout', () => {
  assert.throws(() => patchCalRuntimeDate('different source'), /patch marker missing/u);
});
