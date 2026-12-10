'use strict';

const fs = require('fs');

function patchCalRuntimeDate(source) {
  let output = String(source);
  const replacements = [
    [
      "function seed(){\n  const today = new Date('2026-06-05');",
      "function seed(){\n  const today = new Date();\n  today.setHours(0,0,0,0);"
    ],
    [
      "const today = () => new Date('2026-06-05');\nconst dateDiff",
      "const today = () => { const d = new Date(); d.setHours(0,0,0,0); return d; };\n" +
        "const dateKey = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };\n" +
        "const dateDiff"
    ],
    [
      "const today = new Date('2026-06-05').toISOString().slice(0,10);",
      "const today = dateKey();"
    ],
    [
      "createdAt:today().toISOString().slice(0,10),",
      "createdAt:dateKey(),"
    ]
  ];
  for (const [before, after] of replacements) {
    if (!output.includes(before)) throw new Error(`CAL runtime date patch marker missing: ${before.slice(0, 48)}`);
    output = output.replace(before, after);
  }
  return output;
}

if (require.main === module) {
  const target = process.argv[2];
  if (!target) throw new Error('usage: node cal-frontend-runtime-date.cjs <index.html>');
  const source = fs.readFileSync(target, 'utf8');
  const output = patchCalRuntimeDate(source);
  fs.writeFileSync(target, output);
}

module.exports = { patchCalRuntimeDate };
