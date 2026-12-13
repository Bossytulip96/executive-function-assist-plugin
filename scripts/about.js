'use strict';
// about-you.md: the person's few answers, in a small file they can read and change. Setup writes it, the session
// start hands it to Claude next to the rules, and Claude writes an answer there that was still empty.
const path = require('path');
const C = require('./common');

const FIELDS = [
  { key: 'matters', label: 'What matters most right now', ask: 'What matters most to you right now? For example: finding a job.' },
  { key: 'days', label: 'Work days', ask: 'Which days do you work? For example: Monday to Friday.' },
  { key: 'hours', label: 'Work hours', ask: 'From when to when do you work? For example: 9 to 5.' }
];
const WEEKLY = { key: 'weekly', label: 'Weekly memory update' };
const ALL = [...FIELDS, WEEKLY];
const MAX = 1500;        // characters of the file that go to Claude
const file = () => path.join(C.home(), 'about-you.md');
const line = (f, value) => '- ' + f.label + ':' + (value ? ' ' + value : '');
const find = f => new RegExp('^[ \\t]*[-*]?[ \\t]*' + f.label + '[ \\t]*:[ \\t]*(.*?)[ \\t]*$', 'gim');
// The line that counts: a line can stand there twice, and then it is the last one with an answer in it.
function counts(f, text) { const all = [...text.matchAll(find(f))]; return all.filter(m => m[1]).pop() || all[0]; }

// The answers as they stand in the file; an answer that is empty or not there is ''.
function read(text = C.readText(file())) {
  return Object.fromEntries(ALL.map(f => { const m = counts(f, String(text || '').replace(/\r\n?/g, '\n')); return [f.key, m ? m[1] : '']; }));
}
const isNo = v => /^(no|n|off)\b/i.test(v);
const weeklyOn = () => !isNo(read().weekly);

// Changes only the lines of the answers that are given; every other line the person has in the file stays.
function save(answers) {
  const old = C.readText(file());
  const nl = old && old.includes('\r\n') ? '\r\n' : '\n';
  let text = old === null ? ['# About you', '', ...ALL.map(f => line(f, '')), '',
    'You can change these lines any time. Claude reads them at the start of every session.', ''].join('\n') : old.replace(/\r\n?/g, '\n');
  for (const f of ALL) {
    if (answers[f.key] === undefined) continue;
    const fresh = line(f, C.oneLine(answers[f.key], 300));
    const m = counts(f, text);
    text = m ? text.slice(0, m.index) + fresh + text.slice(m.index + m[0].length) : text.replace(/\n*$/, '\n') + fresh + '\n';
  }
  text = text.split('\n').join(nl);
  if (text !== old) C.writeWhole(file(), text);
}

// What the session start says about the person, for rule 5.
function forClaude() {
  const text = C.readText(file());
  const have = read(text);
  const open = FIELDS.filter(f => !have[f.key]).map(f => f.label);
  const at = open.length === 1 ? 'Ask for it once, in one line' : 'Ask for each of them once, one at a time, in one line';
  let show = (text || '').trim();
  if (show.length > MAX) { // the answers whole, wherever they stand, then as much of the rest as fits
    const answers = ALL.filter(f => have[f.key]).map(f => line(f, C.oneLine(have[f.key], 400))).join('\n');
    const rest = ALL.reduce((t, f) => t.replace(find(f), ''), show.replace(/\r\n?/g, '\n')).trim();
    show = answers + '\n\n' + rest.slice(0, Math.max(0, MAX - answers.length)) + '\n(Cut here: the file is longer. The whole text is in ' + file() + '.)';
  }
  return [
    ...(show ? ['About the person, for rule 5 (their own answers, from ' + file() + '):', '', show] : []),
    ...(isNo(have.weekly) ? ['', 'The person turned the weekly memory update off, so rule 8, line 3 is not in force.'] : []),
    ...(open.length ? ['', 'Not answered yet: ' + open.join(', ') + '. ' + at + ', the first time it matters and not before. Then fill in its line in ' +
      file() + ', "- ' + open[0] + ': ...": the line that is there already, not a second one (add it only when it is not there). If they would rather not say, write "not said" there, so nobody asks again.'] : [])
  ].join('\n').trim();
}
module.exports = { FIELDS, WEEKLY, file, read, save, weeklyOn, forClaude };
